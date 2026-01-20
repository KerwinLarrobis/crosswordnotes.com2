import json
import os
import re
import hashlib
from typing import Dict, List, Tuple, Any, Optional
from collections import Counter, OrderedDict
from openai import OpenAI


# ------------------------------------------------------------
# Client reuse + cache (speed)
# ------------------------------------------------------------
_CLIENT: Optional[OpenAI] = None

def _client(api_key: str) -> OpenAI:
    global _CLIENT
    if _CLIENT is None:
        _CLIENT = OpenAI(api_key=api_key)
    return _CLIENT

_BUNDLE_CACHE: "OrderedDict[str, Dict[str, Dict[str, Any]]]" = OrderedDict()
_BUNDLE_CACHE_MAX = 140

def _cache_get(k: str):
    v = _BUNDLE_CACHE.get(k)
    if v is None:
        return None
    _BUNDLE_CACHE.move_to_end(k)
    return v

def _cache_set(k: str, v):
    _BUNDLE_CACHE[k] = v
    _BUNDLE_CACHE.move_to_end(k)
    while len(_BUNDLE_CACHE) > _BUNDLE_CACHE_MAX:
        _BUNDLE_CACHE.popitem(last=False)


# -----------------------------
# Text utilities
# -----------------------------
def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())

def _contains(sent: str, token: str) -> bool:
    if not sent or not token:
        return False
    s = sent.lower()
    t = token.lower().strip()
    if re.fullmatch(r"[a-z ]+", t):
        return re.search(r"\b" + re.escape(t) + r"\b", s) is not None
    return t in s

_STOP = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","you","your","we","our","they","their","him","her","his","its",
    "then","from","into","out","up","down","over","what","when","where","why","how","which"
}

_BAD_GENERIC = re.compile(
    r"\b(from your notes|context clue|text mentions|the answer)\b|\*answer\*|<answer>|{answer}",
    re.IGNORECASE,
)


# -----------------------------
# Evidence selection (NEVER empty if sentences exist)
# -----------------------------
def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    if not sentences:
        return ""

    term = (term or "").strip()
    answer = (answer or "").strip()

    scored: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ss = _normalize_ws(s)
        if len(ss) < 10:
            continue

        score = 0.0
        if term and _contains(ss, term):
            score += 6.0
        if answer and _contains(ss, answer):
            score += 3.5

        if re.search(r"\b(is|means|defined|called|property|represents|equal|opposite|sum|net)\b", ss, re.IGNORECASE):
            score += 1.3
        if ":" in ss and len(ss) <= 160:
            score += 0.7

        L = len(ss)
        if 40 <= L <= 230:
            score += 0.6
        elif L > 360:
            score -= 0.6

        if score > 0:
            scored.append((score, i))

    if scored:
        scored.sort(reverse=True)
        _, best_i = scored[0]
        s1 = _normalize_ws(sentences[best_i])

        s2 = ""
        for j in (best_i + 1, best_i - 1):
            if 0 <= j < len(sentences):
                cand = _normalize_ws(sentences[j])
                if 20 <= len(cand) <= 260 and cand.lower() not in s1.lower():
                    s2 = cand
                    break

        joined = (s1 + (" " + s2 if s2 else "")).strip()
        return joined[:520]

    # fallback: longest reasonable sentence
    best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 520))
    return _normalize_ws(sentences[best_i])[:520]


# -----------------------------
# Clue cleanup / validation
# -----------------------------
def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()

def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 170:
        clue = clue[:167].rstrip() + "…"
    # block direct answer leakage
    if answer and re.search(r"\b" + re.escape(answer.lower()) + r"\b", clue.lower()):
        return ""
    # block substring leakage too (joined answers can appear without word boundaries)
    if answer and answer.lower() in clue.lower():
        return ""
    return clue

def _evidence_keywords(evidence: str, max_n: int = 12) -> List[str]:
    ev = (evidence or "").lower()
    words = re.findall(r"[a-z]{4,}", ev)
    words = [w for w in words if w not in _STOP]
    if not words:
        return []
    counts = Counter(words)
    ranked = sorted(counts.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)
    return [w for w, _ in ranked[:max_n]]

def _grounded_loose(clue: str, evidence: str) -> bool:
    """
    Key fix: don't reject good paraphrases.
    Require: (a) some anchor token overlap OR (b) evidence too small to check OR (c) cloze quote.
    """
    if not clue or not evidence:
        return False
    if "____" in clue:
        return True
    kw = _evidence_keywords(evidence, max_n=12)
    if len(kw) < 4:
        return True
    cl = clue.lower()
    # allow any of top 8 keywords (not just top 1–2)
    return any(k in cl for k in kw[:8])

def _classify_type(clue: str) -> str:
    c = (clue or "").lower()
    if "____" in c:
        return "fill-blank"
    if c.endswith("?"):
        return "descriptive"
    # super light heuristics
    if re.match(r"^(a|an|the)\b", c) and len(c.split()) <= 10:
        return "definition"
    if re.search(r"\bsynonym\b|\balso called\b", c):
        return "synonym"
    return "descriptive"

def _cloze_from_evidence(answer: str, evidence: str) -> str:
    ev = _normalize_ws(evidence)
    if not ev:
        return "Complete the missing term: ____"
    chunk = ev[:190].rsplit(" ", 1)[0].strip(" .")
    if answer:
        chunk = re.sub(re.escape(answer), "____", chunk, flags=re.IGNORECASE)
        chunk = chunk.replace(answer, "____")
    return f"Complete this note: {chunk}"


# -----------------------------
# Prompts (diverse + grounded)
# -----------------------------
_SYSTEM_MAIN = """You write crossword clues grounded STRICTLY in the provided evidence.

Rules:
- Use ONLY the evidence. No outside knowledge.
- Do NOT include the answer word (or obvious variants).
- Avoid generic/meta phrasing like "from your notes" or "text mentions".
- Prefer informative, context-aware crossword clues.
- Do NOT overuse fill-in-the-blank. Only use "____" when evidence is too thin.
- 6–16 words.

Return ONLY valid JSON:
{"clues":[{"answer":"WORD","clue":"...","type":"descriptive|definition|synonym|fill-blank|context"}]}
"""

_SYSTEM_RESCUE = """Fix missing/bad clues.

Rules:
- Use ONLY evidence.
- Do NOT include the answer.
- Avoid "from your notes" or generic placeholders.
- Prefer descriptive/definition/synonym; use "____" only if necessary.
- 6–16 words.

Return ONLY JSON:
{"clues":[{"answer":"WORD","clue":"...","type":"descriptive|definition|synonym|fill-blank|context"}]}
"""

def _openai_call(model: str, api_key: str, system_msg: str, payload: dict) -> str:
    c = _client(api_key)
    resp = c.chat.completions.create(
        model=model,
        temperature=0.22,
        messages=[
            {"role": "system", "content": system_msg},
            {"role": "user", "content": json.dumps(payload)},
        ],
        response_format={"type": "json_object"},
        max_tokens=1100,
    )
    return resp.choices[0].message.content or ""


def build_ai_clue_bundle(
    sentences: List[str],
    term_map: Dict[str, str],
    answer_meta: Dict[str, Dict[str, Any]],
    answers: List[str],
) -> Dict[str, Dict[str, Any]]:
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        print("[ai_clues] OPENAI_API_KEY is missing", flush=True)
        return {}

    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"

    if not sentences:
        sentences = []

    allowed = {a.strip().upper() for a in answers if a and a.strip()}
    if not allowed:
        return {}

    # Cache key
    sent_blob = "\n".join((_normalize_ws(s) for s in sentences[:200]))
    key = hashlib.sha1((model + "|" + sent_blob + "|" + "|".join(sorted(allowed))).encode("utf-8", errors="ignore")).hexdigest()
    cached = _cache_get(key)
    if cached is not None:
        return cached

    # Build items with evidence + metadata
    items = []
    evidence_map: Dict[str, str] = {}
    for ans in answers:
        a = (ans or "").strip().upper()
        if not a or a not in allowed:
            continue
        term = (term_map.get(a) or a).strip()
        ev = _pick_evidence(sentences, term=term, answer=a)
        if not ev:
            ev = term if term else a

        meta = answer_meta.get(a) or {}
        items.append({
            "answer": a,
            "evidence": ev,
            "n_words": int(meta.get("n_words") or 1),
        })
        evidence_map[a] = ev

    payload = {"items": items}

    def parse(raw: str) -> Dict[str, Dict[str, Any]]:
        if not raw:
            return {}
        try:
            data = json.loads(raw)
        except Exception as e:
            print(f"[ai_clues] JSON parse failed: {type(e).__name__}: {e}. Raw starts: {raw[:200]!r}", flush=True)
            return {}

        out: Dict[str, Dict[str, Any]] = {}
        used = set()
        for row in (data.get("clues") or []):
            ans = str(row.get("answer") or "").strip().upper()
            clue = str(row.get("clue") or "").strip()
            ctype = str(row.get("type") or "").strip().lower()

            if not ans or ans not in allowed:
                continue

            clue = _strip_answer_leak(clue, ans)
            if not clue:
                continue

            if _BAD_GENERIC.search(clue):
                continue

            ev = evidence_map.get(ans, "")
            if not _grounded_loose(clue, ev):
                continue

            if not ctype:
                ctype = _classify_type(clue)
            else:
                if ctype not in {"descriptive","definition","synonym","fill-blank","context"}:
                    ctype = _classify_type(clue)

            k = _clue_key(clue)
            if not k or k in used:
                continue
            used.add(k)

            out[ans] = {
                "clue": clue,
                "type": ctype,
                "n_words": int((answer_meta.get(ans) or {}).get("n_words") or 1),
            }

        return out

    # Main pass
    try:
        raw1 = _openai_call(model=model, api_key=api_key, system_msg=_SYSTEM_MAIN, payload=payload)
    except Exception as e:
        print(f"[ai_clues] OpenAI call failed (main): {type(e).__name__}: {e}", flush=True)
        return {}

    out = parse(raw1)

    # Rescue missing
    missing = [it for it in items if it["answer"] not in out]
    if missing:
        try:
            raw2 = _openai_call(model=model, api_key=api_key, system_msg=_SYSTEM_RESCUE, payload={"items": missing})
            out2 = parse(raw2)
        except Exception as e:
            print(f"[ai_clues] OpenAI call failed (rescue): {type(e).__name__}: {e}", flush=True)
            out2 = {}

        for k, v in out2.items():
            if k not in out:
                out[k] = v

    # Limit cloze dominance: if too many are fill-blank, rewrite some
    fill_blank = [a for a, b in out.items() if (b.get("type") == "fill-blank" or "____" in (b.get("clue") or ""))]
    if len(out) >= 10 and len(fill_blank) / max(1, len(out)) > 0.35:
        # rewrite up to 40% of fill-blank into descriptive, if possible
        to_rewrite = fill_blank[: max(1, int(len(fill_blank) * 0.4))]
        rewrite_items = []
        for a in to_rewrite:
            rewrite_items.append({
                "answer": a,
                "evidence": evidence_map.get(a, ""),
                "n_words": int((answer_meta.get(a) or {}).get("n_words") or 1),
            })

        if rewrite_items:
            system_rewrite = """Rewrite each clue into a natural descriptive/definition/synonym clue.

Rules:
- Use ONLY evidence.
- Do NOT include the answer.
- Do NOT use blanks (____).
- 6–16 words.
Return JSON:
{"clues":[{"answer":"WORD","clue":"...","type":"descriptive|definition|synonym|context"}]}
"""
            try:
                raw3 = _openai_call(model=model, api_key=api_key, system_msg=system_rewrite, payload={"items": rewrite_items})
                out3 = parse(raw3)
                for a, b in out3.items():
                    # only replace if we actually removed blank
                    if a in out and "____" not in (b.get("clue") or ""):
                        out[a] = b
            except Exception as e:
                print(f"[ai_clues] OpenAI call failed (rewrite): {type(e).__name__}: {e}", flush=True)

    # Deterministic fallback for any missing
    for it in items:
        a = it["answer"]
        if a not in out:
            clue = _cloze_from_evidence(a, it.get("evidence") or "")
            out[a] = {
                "clue": clue,
                "type": "fill-blank",
                "n_words": int((answer_meta.get(a) or {}).get("n_words") or 1),
            }

    print(f"[ai_clues] Generated {len(out)}/{len(items)} clues using model={model}", flush=True)
    _cache_set(key, out)
    return out
