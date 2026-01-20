from __future__ import annotations

import json
import os
import re
from typing import Dict, List, Tuple, Any
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed

from openai import OpenAI


# -----------------------------
# Utilities
# -----------------------------
def _normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").strip())


def _clue_key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower()).strip()


def _contains_word(text: str, word: str) -> bool:
    if not text or not word:
        return False
    return re.search(r"\b" + re.escape(word.lower()) + r"\b", text.lower()) is not None


def _leaks_answer(clue: str, answer: str) -> bool:
    """
    Strong-ish leak guard:
    - blocks exact answer
    - blocks large substrings/prefixes
    """
    if not clue or not answer:
        return False

    cl = clue.lower()
    a = re.sub(r"[^a-z]", "", answer.lower())
    if not a:
        return False

    # exact word
    if re.search(r"\b" + re.escape(a) + r"\b", re.sub(r"[^a-z ]", " ", cl)):
        return True

    # block big prefixes/suffixes
    k = max(4, len(a) // 2)
    if len(a) >= k:
        if a[:k] in cl or a[-k:] in cl:
            return True

    # block direct substring match (covers many cases)
    if a in re.sub(r"[^a-z]", "", cl):
        return True

    return False


def _strip_answer_leak(clue: str, answer: str) -> str:
    clue = _normalize_ws(clue).strip(" .")
    if not clue:
        return ""
    if len(clue) > 170:
        clue = clue[:167].rstrip() + "…"
    if _leaks_answer(clue, answer):
        return ""
    return clue


# -----------------------------
# Evidence selection
# -----------------------------
_STOP = {
    "the","and","or","to","of","in","a","an","is","it","that","this","with","for","on","as","at",
    "be","are","was","were","been","being","you","your","we","our","they","their","him","her","his","its",
    "then","from","into","out","up","down","over","what","when","where","why","how","which","also","than",
    "can","could","should","would","may","might","will","just","most","more","less","very"
}


def _evidence_keywords(evidence: str, max_n: int = 8) -> List[str]:
    ev = (evidence or "").lower()
    words = re.findall(r"[a-z]{4,}", ev)
    words = [w for w in words if w not in _STOP]
    if not words:
        return []
    counts = Counter(words)
    ranked = sorted(counts.items(), key=lambda kv: (kv[1], len(kv[0])), reverse=True)
    return [w for w, _ in ranked[:max_n]]


def _pick_evidence(sentences: List[str], term: str, answer: str) -> str:
    """
    Picks 1–2 high-signal sentences.
    Keeps evidence SHORT (speed + grounding).
    """
    if not sentences:
        return ""

    term = (term or "").strip()
    ans = (answer or "").strip()

    scored: List[Tuple[float, int]] = []
    for i, s in enumerate(sentences):
        ss = _normalize_ws(s)
        if len(ss) < 12:
            continue

        score = 0.0
        if term and term.lower() in ss.lower():
            score += 6.0
        if ans and ans.lower() in ss.lower():
            score += 3.0

        # definitional / instructional boost
        if re.search(r"\b(is|means|defined|refers to|called|represents|equals|opposite|sum|net)\b", ss, re.IGNORECASE):
            score += 1.5
        if ":" in ss and len(ss) <= 190:
            score += 0.8

        L = len(ss)
        if 45 <= L <= 260:
            score += 0.6
        elif L > 420:
            score -= 0.9

        if score > 0:
            scored.append((score, i))

    if not scored:
        # fallback: choose a reasonable-length sentence
        best_i = max(range(len(sentences)), key=lambda k: min(len(_normalize_ws(sentences[k])), 340))
        return _normalize_ws(sentences[best_i])[:340]

    scored.sort(reverse=True)
    _, i0 = scored[0]
    s1 = _normalize_ws(sentences[i0])

    s2 = ""
    for j in (i0 + 1, i0 - 1):
        if 0 <= j < len(sentences):
            cand = _normalize_ws(sentences[j])
            if 20 <= len(cand) <= 260 and cand.lower() not in s1.lower():
                s2 = cand
                break

    ev = (s1 + (" " + s2 if s2 else "")).strip()
    return ev[:340]


# -----------------------------
# Bad/generic clue detection
# -----------------------------
_GENERIC_BAD = re.compile(
    r"\bcomplete\s+this\s+note\b|\bfrom\s+your\s+notes\b|\bin\s+your\s+notes\b|"
    r"\btext\s+mentions\b|\bcontext\s+clue\b|\bterm\s+from\s+the\s+text\b|"
    r"\bfill\s+in\s+the\s+blank\b",
    re.IGNORECASE,
)


def _is_generic_bad(clue: str) -> bool:
    if not clue:
        return True
    if _GENERIC_BAD.search(clue):
        return True
    if len(clue.strip()) < 8:
        return True
    # very low info patterns
    if re.fullmatch(r"(a|an|the)\s+\w+\b\.?", clue.strip(), re.IGNORECASE):
        return True
    return False


def _looks_fill_blank(clue: str) -> bool:
    if not clue:
        return False
    c = clue.lower()
    return ("____" in c) or ("___" in c) or ("blank" in c and "fill" in c)


def _grounded_by_anchor(clue: str, anchors: List[str]) -> bool:
    """
    Clue must contain at least one anchor keyword (light, but effective).
    """
    if not clue:
        return False
    if not anchors:
        return True
    cl = clue.lower()
    for a in anchors[:6]:
        if a and a.lower() in cl:
            return True
    return False


# -----------------------------
# Deterministic fallback (NO fake clues)
# -----------------------------
def _extract_definition_phrase(evidence: str, answer: str) -> str:
    """
    Try to pull a definitional tail like:
    'X is ...', 'X means ...', 'X refers to ...'
    Returns a short phrase that doesn't include the answer.
    """
    ev = _normalize_ws(evidence)
    if not ev:
        return ""

    # remove direct answer occurrences to avoid leaks
    ev_safe = re.sub(re.escape(answer), "", ev, flags=re.IGNORECASE)

    # definitional triggers
    m = re.search(r"\b(is|means|refers to|defined as|defined)\b\s+([^.;:]{12,140})", ev_safe, re.IGNORECASE)
    if not m:
        return ""

    tail = m.group(2).strip()
    tail = re.sub(r"\s+", " ", tail)
    tail = tail.strip(" .,:;")
    if len(tail) < 12:
        return ""
    return tail[:140].rstrip()


def _deterministic_fallback(answer: str, evidence: str, anchors: List[str]) -> Dict[str, str]:
    """
    Always returns a non-generic clue, grounded in evidence.
    """
    phrase = _extract_definition_phrase(evidence, answer)
    if phrase:
        return {"clue": f"Defined as: {phrase}", "type": "definition"}

    # Otherwise: anchor-based descriptive clue
    kws = anchors[:3]
    if len(kws) >= 2:
        return {"clue": f"Concept tied to {kws[0]} and {kws[1]}", "type": "descriptive"}
    if len(kws) == 1:
        return {"clue": f"Key idea involving {kws[0]}", "type": "descriptive"}

    # last resort (still not fake)
    words = re.findall(r"[A-Za-z]{4,}", (evidence or ""))
    words = [w for w in words if w.lower() not in _STOP]
    if words:
        return {"clue": f"Key term related to {words[0]}", "type": "descriptive"}

    return {"clue": "Key term from the passage", "type": "descriptive"}


# -----------------------------
# OpenAI prompt + call
# -----------------------------
_ALLOWED_TYPES = [
    "definition",
    "descriptive",
    "relationship",
    "cause-effect",
    "example",
    "synonym",
    "process",
    "formula",
    "fill-blank",
]


_SYSTEM = f"""You write crossword clues grounded STRICTLY in the evidence provided per item.

NON-NEGOTIABLE:
- Use ONLY the evidence string. No outside knowledge.
- Do NOT include the answer word or obvious variants.
- Do NOT write generic openers like: "Complete this note", "From your notes", "Text mentions", "Context clue".
- Each clue MUST include at least ONE anchor keyword from the anchors list.
- Keep it crossword-like: 6–16 words, natural, specific.
- IMPORTANT: Limit fill-in-the-blank clues. Use "fill-blank" for AT MOST 20% of items. Prefer varied clue styles.

Return ONLY valid JSON.
You MUST output clue_type as one of: {", ".join(_ALLOWED_TYPES)}.
"""

_SYSTEM_REPAIR = f"""Repair these crossword clues.

Rules:
- Use ONLY the evidence.
- No answer leakage.
- No generic openers ("Complete this note", "From your notes", "Text mentions", "Context clue").
- Must include at least ONE anchor keyword from anchors.
- 6–16 words.
- DO NOT use fill-in-the-blank unless absolutely necessary. Prefer non-fill-blank.

Return ONLY JSON and clue_type must be one of: {", ".join(_ALLOWED_TYPES)}.
"""


def _openai_call(model: str, api_key: str, system_msg: str, payload: dict, temperature: float) -> str:
    client = OpenAI(api_key=api_key)
    # response_format is great when supported, but keep compatibility if it errors
    try:
        resp = client.chat.completions.create(
            model=model,
            temperature=temperature,
            messages=[
                {"role": "system", "content": system_msg},
                {"role": "user", "content": json.dumps(payload)},
            ],
            response_format={"type": "json_object"},
        )
        return resp.choices[0].message.content or ""
    except TypeError:
        resp = client.chat.completions.create(
            model=model,
            temperature=temperature,
            messages=[
                {"role": "system", "content": system_msg},
                {"role": "user", "content": json.dumps(payload)},
            ],
        )
        return resp.choices[0].message.content or ""
    except Exception as e:
        print(f"[ai_clues] OpenAI call failed: {e}", flush=True)
        return ""


def _parse_rows(raw: str) -> List[Dict[str, Any]]:
    try:
        data = json.loads(raw)
    except Exception:
        return []
    rows = data.get("clues") or data.get("items") or []
    out: List[Dict[str, Any]] = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        out.append(r)
    return out


def _clean_type(t: str) -> str:
    t = (t or "").strip().lower()
    if t in _ALLOWED_TYPES:
        return t
    # normalize some common variants
    if t in ("cause", "causal", "causeeffect", "cause_effect"):
        return "cause-effect"
    if t in ("rel", "relation", "related"):
        return "relationship"
    if t in ("def", "define"):
        return "definition"
    if t in ("syn", "synonyms"):
        return "synonym"
    if t in ("cloze", "blank"):
        return "fill-blank"
    return "descriptive"


def _validate_one(answer: str, clue: str, clue_type: str, anchors: List[str], evidence: str) -> Tuple[str, str]:
    clue = _strip_answer_leak(clue, answer)
    if not clue:
        return "", ""
    if _is_generic_bad(clue):
        return "", ""
    if not _grounded_by_anchor(clue, anchors):
        return "", ""
    # if it looks fill-blank but type isn't, fix type
    if _looks_fill_blank(clue):
        clue_type = "fill-blank"
    clue_type = _clean_type(clue_type)
    return clue, clue_type


def _batch_payload(items: List[Dict[str, Any]]) -> dict:
    """
    Each item:
      answer, evidence, anchors
    """
    return {
        "clues": [
            {
                "answer": it["answer"],
                "evidence": it["evidence"],
                "anchors": it["anchors"],
                "instructions": "Write one clue + clue_type. Must include at least one anchor keyword."
            }
            for it in items
        ]
    }


def _rewrite_fill_blanks(
    model: str,
    api_key: str,
    items: List[Dict[str, Any]],
    out_map: Dict[str, Dict[str, str]],
) -> None:
    """
    Rewrite a subset of fill-blank clues into non-fill-blank for diversity.
    """
    # pick fill-blank answers to rewrite
    fill_answers = [a for a, v in out_map.items() if (v.get("type") == "fill-blank")]
    if not fill_answers:
        return

    # rewrite at most half of them
    rewrite_n = max(1, len(fill_answers) // 2)
    targets = set(fill_answers[:rewrite_n])

    rewrite_items = [it for it in items if it["answer"] in targets]
    if not rewrite_items:
        return

    payload = {
        "clues": [
            {
                "answer": it["answer"],
                "evidence": it["evidence"],
                "anchors": it["anchors"],
                "bad_clue": out_map[it["answer"]]["clue"],
                "instructions": "Rewrite into a NON fill-in-the-blank clue. Keep it grounded and include an anchor keyword."
            }
            for it in rewrite_items
        ]
    }

    raw = _openai_call(model, api_key, _SYSTEM_REPAIR, payload, temperature=0.08)
    rows = _parse_rows(raw)

    for r in rows:
        ans = str(r.get("answer") or "").strip().upper()
        clue = str(r.get("clue") or "").strip()
        ctype = str(r.get("clue_type") or r.get("type") or "").strip()
        if not ans or ans not in targets:
            continue

        # validate as non-fill-blank
        it = next((x for x in rewrite_items if x["answer"] == ans), None)
        if not it:
            continue
        clue2, t2 = _validate_one(ans, clue, ctype, it["anchors"], it["evidence"])
        if not clue2:
            continue
        if _looks_fill_blank(clue2) or t2 == "fill-blank":
            continue
        out_map[ans] = {"clue": clue2, "type": t2}


def build_ai_clue_map(
    sentences: List[str],
    term_map: Dict[str, str],
    answers: List[str],
) -> Dict[str, Dict[str, str]]:
    """
    Returns: {ANSWER: {"clue": "...", "type": "..."}}
    """
    api_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        print("[ai_clues] OPENAI_API_KEY is missing", flush=True)
        return {}

    model = (os.getenv("OPENAI_MODEL") or "gpt-4o-mini").strip() or "gpt-4o-mini"
    sentences = sentences or []

    # Build items with evidence + anchors for EVERY answer
    items: List[Dict[str, Any]] = []
    allowed = {a.strip().upper() for a in answers if a and a.strip()}

    for ans in answers:
        a = (ans or "").strip().upper()
        if not a:
            continue
        term = (term_map.get(a) or term_map.get(ans) or a).strip()
        ev = _pick_evidence(sentences, term=term, answer=a)
        if not ev:
            ev = term if term else a

        anchors = _evidence_keywords(ev, max_n=8)
        # add a weak anchor if empty (still grounded-ish)
        if not anchors:
            anchors = [w.lower() for w in re.findall(r"[A-Za-z]{5,}", ev)[:3]]

        items.append({"answer": a, "evidence": ev, "anchors": anchors})

    if not items:
        return {}

    # ---- Batch strategy: 1 call <= 34, else split 2 calls in parallel ----
    if len(items) <= 34:
        batches = [items]
        workers = 1
    else:
        mid = (len(items) + 1) // 2
        batches = [items[:mid], items[mid:]]
        workers = 2

    out: Dict[str, Dict[str, str]] = {}
    used_keys = set()

    def run_batch(batch_items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        payload = _batch_payload(batch_items)
        raw = _openai_call(model, api_key, _SYSTEM, payload, temperature=0.12)
        rows = _parse_rows(raw)
        return rows

    # First pass
    rows_all: List[Dict[str, Any]] = []
    if workers == 1:
        rows_all = run_batch(batches[0])
    else:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = [ex.submit(run_batch, b) for b in batches]
            for f in as_completed(futs):
                try:
                    rows_all.extend(f.result() or [])
                except Exception:
                    pass

    # Index items by answer
    item_by_ans = {it["answer"]: it for it in items}

    # Validate rows
    for r in rows_all:
        ans = str(r.get("answer") or "").strip().upper()
        if not ans or ans not in allowed:
            continue

        clue = str(r.get("clue") or "").strip()
        ctype = str(r.get("clue_type") or r.get("type") or "").strip()

        it = item_by_ans.get(ans)
        if not it:
            continue

        clue2, t2 = _validate_one(ans, clue, ctype, it["anchors"], it["evidence"])
        if not clue2:
            continue

        k = _clue_key(clue2)
        if not k or k in used_keys:
            continue
        used_keys.add(k)
        out[ans] = {"clue": clue2, "type": t2}

    # Identify missing/bad
    missing = [it for it in items if it["answer"] not in out]

    # Repair pass for missing (single call)
    if missing:
        payload = {
            "clues": [
                {
                    "answer": it["answer"],
                    "evidence": it["evidence"],
                    "anchors": it["anchors"],
                    "instructions": "Create a grounded crossword clue + clue_type. Must include at least one anchor keyword."
                }
                for it in missing
            ]
        }
        raw = _openai_call(model, api_key, _SYSTEM_REPAIR, payload, temperature=0.08)
        rows = _parse_rows(raw)

        for r in rows:
            ans = str(r.get("answer") or "").strip().upper()
            if not ans or ans not in allowed or ans in out:
                continue
            clue = str(r.get("clue") or "").strip()
            ctype = str(r.get("clue_type") or r.get("type") or "").strip()

            it = item_by_ans.get(ans)
            if not it:
                continue
            clue2, t2 = _validate_one(ans, clue, ctype, it["anchors"], it["evidence"])
            if not clue2:
                continue

            k = _clue_key(clue2)
            if not k or k in used_keys:
                continue
            used_keys.add(k)
            out[ans] = {"clue": clue2, "type": t2}

    # Diversity enforcement: if fill-blank too high, rewrite some
    if out:
        fill_ct = sum(1 for v in out.values() if v.get("type") == "fill-blank")
        ratio = fill_ct / max(1, len(out))
        if ratio > 0.25:
            # sort to make it deterministic
            ordered_items = sorted(items, key=lambda x: x["answer"])
            _rewrite_fill_blanks(model, api_key, ordered_items, out)

    # Deterministic fallback for anything still missing (NO fake clues)
    for it in items:
        ans = it["answer"]
        if ans in out:
            continue
        out[ans] = _deterministic_fallback(ans, it["evidence"], it["anchors"])

    return out
