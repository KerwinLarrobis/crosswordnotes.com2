import json
import os
import re
import hashlib
from typing import Dict, List, Tuple, Optional
from collections import Counter, OrderedDict
from concurrent.futures import ThreadPoolExecutor, as_completed

from openai import OpenAI


# ============================================================
# LRU caches (fast repeat generations)
# ============================================================
# Cache clue maps keyed by (sentences hash + answers + term_map hash)
_CLUE_CACHE: "OrderedDict[str, Dict[str, str]]" = OrderedDict()
_CLUE_CACHE_MAX = 140

# Reuse OpenAI client
_CLIENT: Optional[OpenAI] = None


def _get_client(api_key: str) -> OpenAI:
    global _CLIENT
    if _CLIENT is None:
        _CLIENT = OpenAI(api_key=api_key)
    return _CLIENT


def _cache_get(k: str) -> Optional[Dict[str, str]]:
    v = _CLUE_CACHE.get(k)
    if v is None:
        return None
    _CLUE_CACHE.move_to_end(k)
    return v


def _cache_set(k: str, v: Dict[str, str]) -> None:
    _CLUE_CACHE[k] = v
    _CLUE_CACHE.move_to_end(k)
    while len(_CLUE_CACHE) > _CLUE_CACHE_MAX:
        _CLUE_CACHE.popitem(last=False)


# ============================================================
# Text utilities
# ============================================================
def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _contains_word_boundary(hay: str, needle: str) -> bool:
    if not hay or not needle:
        return False
    h = hay.lower()
    n = needle.lower().strip()
    if not n:
        return False
    # If it's a plain alpha phrase, prefer word boundaries
    if re.fullmatch(r"[a-z ]+", n):
        return re.search(r"\b" + re.escape(n) + r"\b", h) is not None
    return n in h


def _safe_tokens(s: str) -> List[str]:
    return re.findall(r"[a-z]{3,}", (s or "").lower())


# ============================================================
# Evidence selection (fast + strong)
# ============================================================
_DEF_RE = re.compile(
    r"\b(is|means|defined|called|refers to|property|represents|equals|net|sum|difference|"
    r"causes?|results? in|increases?|decreases?)\b",
    re.IGNORECASE,
)


def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Pick 1–2 sentences that best "anchor" the term in your text.
    Always returns something non-empty if sentences exist.
    """
    if not sentences:
        return ""

    term = (term or "").strip()
    answer = (answer or "").strip()

    # Use both term + a spaced version of the answer (helps when answer is JOINED)
    spaced_answer = ""
    if answer and answer.isalpha() and len(answer) >= 6:
        # naive split points are unknown; we just try a "contains substring" on answer too
        spaced_answer = answer

    scored: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ss = _normalize_ws(s)
        if len(ss) < 12:
            continue

        score = 0.0
        if term and _contains_word_boundary(ss, term):
            score += 8.0
        if answer and _contains_word_boundary(ss, answer):
            score += 4.0
        if spaced_answer and spaced_answer.lower() in ss.lower():
            score += 2.0

        if _DEF_RE.search(ss):
            score += 1.6

        # header-like lines and short definition lines
        if ":" in ss and len(ss) <= 170:
            score += 0.9

        L = len(ss)
        if 40 <= L <= 240:
            score += 0.6
        elif L > 420:
            score -= 0.8

        if score > 0:
            scored.append((score, i))

    if scored:
        scored.sort(reverse=True)
        _, best_i = scored[0]
        s1 = _normalize_ws(sentences[best_i])

        # Optional neighbor sentence (adds context, still cheap)
        s2 = ""
        for j in (best_i + 1, best_i - 1):
            if 0 <= j < len(sentences):
                cand = _normalize_ws(sentences[j])
                if 22 <= len(cand) <= 260 and cand.lower() not in s1.lower():
                    s2 = cand
                    break

        ev = (s1 + (" " + s2 if s2 else "")).strip()
        return ev[:520]

    # Fallback: longest reasonable sentence
    best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 520))
    return _normalize_ws(sentences[best_i])[:520]


# ============================================================
# Clue cleanup / validation
# ============================================================
def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()


def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 160:
        clue = clue[:157].rstrip() + "…"
    if answer:
        # block exact answer token leakage (joined answer)
        if re.search(r"\b" + re.escape(answer.lower()) + r"\b", clue.lower()):
            return ""
        # also block obvious "ANSWER: ____" patterns with the word present
        if answer.lower() in clue.lower():
            return ""
    return clue


_GENERIC_BAD = re.compile(
    r"\b(from|in)\s+your\s+notes\b|"
    r"\bcontext\s+clue\b|"
    r"\btext\s+mentions\b|"
    r"\bterm\s+from\s+(the\s+)?text\b|"
    r"\bthe\s+answer\b|"
    r"\bplaceholder\b|"
    r"\*answer\*|<answer>|{answer}",
    re.IGNORECASE,
)


def _is_generic_bad(clue: str) -> bool:
    if not clue:
        return True
    if _GENERIC_BAD.search(clue):
        return True
    if len(clue) < 6:
        return True
    return False


_STOP = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","you","your","we","our","they","their","him","her","his","its",
    "then","from","into","out","up","down","over","what","when","where","why","how","which",
}


def _evidence_keywords(evidence: str, max_n: int = 12) -> List[str]:
    ev = (evidence or "").lower()
    words = re.findall(r"[a-z]{4,}", ev)
    words = [w for w in words if w not in _STOP]
    if not words:
        return []
    counts = Counter(words)
    ranked = sorted(counts.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)
    return [w for w, _ in ranked[:max_n]]


def _grounded_minimally(clue: str, evidence: str) -> bool:
    """
    Enforce at least one concrete anchor token from evidence.
    (Lightweight, but blocks totally generic hallucinations.)
    """
    if not clue or not evidence:
        return False
    kw = _evidence_keywords(evidence, max_n=12)
    if not kw:
        return True
    cl = clue.lower()
    return any(k in cl for k in kw[:8])


def _cloze_from_evidence(answer: str, evidence: str) -> str:
    """
    Deterministic, always-grounded, never "fake" fallback.
    Makes a cloze clue by blanking the best evidence sentence.
    """
    ev = _normalize_ws(evidence)
    if not ev:
        # If we truly have nothing, this is the least bad fallback
        return "Fill in the missing term from the passage."

    # Choose a sentence-like chunk
    chunk = ev
    # Prefer first clause up to 170 chars
    if len(chunk) > 200:
        chunk = chunk[:200].rsplit(" ", 1)[0]

    # Remove quotes
    chunk = chunk.replace('"', "").replace("“", "").replace("”", "")

    # Blank obvious answer occurrences
    if answer:
        chunk = re.sub(r"\b" + re.escape(answer) + r"\b", "____", chunk, flags=re.IGNORECASE)
        chunk = chunk.replace(answer, "____")

    # Avoid leading meta phrases
    chunk = re.sub(r"^\s*(from|in)\s+your\s+notes\s*:\s*", "", chunk, flags=re.IGNORECASE)
    chunk = chunk.strip(" .")

    # Ensure it looks like a clue
    words = re.findall(r"[A-Za-z0-9_]+", chunk)
    if len(words) < 6:
        # extend from evidence if too short
        more = _normalize_ws(ev)
        chunk = (chunk + " " + more).strip()
        chunk = chunk[:220].rsplit(" ", 1)[0].strip(" .")

    clue = f"Complete this note: {chunk}"
    clue = _strip_answer_leak(clue, answer) or "Complete this note: ____"
    return clue


# ============================================================
# Prompts (NO fake phrases allowed)
# ============================================================
_SYSTEM = """You write crossword clues grounded STRICTLY in the evidence provided per item.

NON-NEGOTIABLE:
- Use ONLY the evidence string. No outside knowledge.
- Do NOT include the answer word or obvious variants.
- Do NOT use generic openers like "from your notes", "text mentions", "context clue".
- If evidence is weak, write a cloze-style clue using a short quote with a blank (____).
- 6–16 words. Natural, crossword-like.
- Must include at least ONE anchor keyword from the evidence.

Return ONLY valid JSON.
"""

_SYSTEM_RETRY = """Fix missing/bad clues.

Rules:
- Use ONLY evidence.
- No answer leakage.
- No generic/meta openers ("from your notes", "text mentions", "context clue").
- Must include at least ONE anchor keyword from evidence.
- If weak evidence: cloze-style with ____.
- 6–16 words.

Return ONLY JSON.
"""

_USER_RULES = [
    "Return JSON exactly: {\"clues\": [{\"answer\": \"...\", \"clue\": \"...\"}, ...]}",
    "One clue per item.",
    "No explanation, no markdown.",
]


def _openai_call(client: OpenAI, model: str, system_msg: str, payload: dict) -> str:
    resp = client.chat.completions.create(
        model=model,
        temperature=0.12,
        max_tokens=900,
        messages=[
            {"role": "system", "content": system_msg},
            {"role": "user", "content": json.dumps(payload)},
        ],
        response_format={"type": "json_object"},
    )
    return resp.choices[0].message.content or ""


def _parse_clues(raw: str) -> List[Tuple[str, str]]:
    try:
        data = json.loads(raw)
    except Exception:
        return []
    out: List[Tuple[str, str]] = []
    for row in (data.get("clues") or []):
        ans = str(row.get("answer") or "").strip().upper()
        clue = str(row.get("clue") or "").strip()
        if ans and clue:
            out.append((ans, clue))
    return out


def build_ai_clue_map(
    sentences: List[str],
    term_map: Dict[str, str],
    answers: List[str],
) -> Dict[str, str]:
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        print("[ai_clues] OPENAI_API_KEY is missing", flush=True)
        return {}

    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"
    client = _get_client(api_key)

    sentences = sentences or []
    allowed = {a.strip().upper() for a in answers if a and a.strip()}
    if not allowed:
        return {}

    # Cache key (very fast repeats)
    sent_blob = "\n".join(sentences[:220])  # enough to identify doc content
    sent_h = hashlib.sha1(sent_blob.encode("utf-8", errors="ignore")).hexdigest()
    ans_h = hashlib.sha1(("|".join(sorted(allowed))).encode("utf-8")).hexdigest()

    # term_map affects evidence selection; hash a small stable view
    tm_items = sorted((k, term_map.get(k, "")) for k in list(allowed)[:80])
    tm_h = hashlib.sha1(json.dumps(tm_items, ensure_ascii=False).encode("utf-8", errors="ignore")).hexdigest()

    cache_key = f"{sent_h}:{ans_h}:{tm_h}:{model}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    # Build items with evidence for EVERY answer (never skip)
    items = []
    evidence_map: Dict[str, str] = {}
    for a in answers:
        ans = (a or "").strip().upper()
        if not ans or ans not in allowed:
            continue
        term = (term_map.get(ans) or term_map.get(a) or ans).strip()
        ev = _pick_evidence(sentences, term=term, answer=ans)
        if not ev:
            ev = term if term else ans
        items.append({"answer": ans, "evidence": ev})
        evidence_map[ans] = ev

    if not items:
        return {}

    # Batch strategy:
    # - <= 34: one call
    # - bigger: two parallel calls
    if len(items) <= 34:
        batches = [items]
        workers = 1
    else:
        mid = len(items) // 2
        batches = [items[:mid], items[mid:]]
        workers = 2

    def run_batch(batch_items, system_msg):
        payload = {"rules": _USER_RULES, "items": batch_items}
        raw = _openai_call(client=client, model=model, system_msg=system_msg, payload=payload)
        return _parse_clues(raw)

    out: Dict[str, str] = {}
    used = set()

    # Pass 1
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(run_batch, b, _SYSTEM) for b in batches]
        for fut in as_completed(futs):
            for ans, clue in fut.result() or []:
                if ans not in allowed:
                    continue
                clue2 = _strip_answer_leak(clue, ans)
                if not clue2:
                    continue
                if _is_generic_bad(clue2):
                    continue
                if not _grounded_minimally(clue2, evidence_map.get(ans, "")):
                    continue
                k = _clue_key(clue2)
                if not k or k in used:
                    continue
                used.add(k)
                out[ans] = clue2

    # Retry missing only (single call if small, else 2 in parallel)
    missing = [it for it in items if it["answer"] not in out]
    if missing:
        if len(missing) <= 26:
            retry_batches = [missing]
            retry_workers = 1
        else:
            mid = len(missing) // 2
            retry_batches = [missing[:mid], missing[mid:]]
            retry_workers = 2

        with ThreadPoolExecutor(max_workers=retry_workers) as ex:
            futs = [ex.submit(run_batch, b, _SYSTEM_RETRY) for b in retry_batches]
            for fut in as_completed(futs):
                for ans, clue in fut.result() or []:
                    if ans not in allowed or ans in out:
                        continue
                    clue2 = _strip_answer_leak(clue, ans)
                    if not clue2:
                        continue
                    if _is_generic_bad(clue2):
                        continue
                    if not _grounded_minimally(clue2, evidence_map.get(ans, "")):
                        continue
                    k = _clue_key(clue2)
                    if not k or k in used:
                        continue
                    used.add(k)
                    out[ans] = clue2

    # Deterministic final fallback (never fake; always evidence-derived)
    for it in items:
        ans = it["answer"]
        if ans not in out:
            ev = it.get("evidence", "") or evidence_map.get(ans, "")
            fb = _cloze_from_evidence(ans, ev)
            fb = _strip_answer_leak(fb, ans) or "Complete this note: ____"
            out[ans] = fb

    print(f"[ai_clues] Generated {len(out)}/{len(items)} clues using model={model}", flush=True)
    _cache_set(cache_key, out)
    return out
