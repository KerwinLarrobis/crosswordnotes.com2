# Crossword Notes

Crossword Notes is a production-grade, AI-assisted web application that converts study notes into interactive crossword puzzles with contextual, high-quality crossword clues.

This is a real, public, monetizable product — not a demo or academic prototype.

---

## Product Objectives

- Deterministic answer extraction
- Context-aware clue generation
- High crossword interconnectivity
- Guaranteed clue correctness
- Fast generation time
- Cost-efficient AI usage
- Production API reliability
- Resume-quality system design

---

# System Architecture Overview

The system follows a **hybrid deterministic + AI pipeline**:

| Stage | Method |
|------|-------|
Answer extraction | Deterministic NLP heuristics |
Answer ranking | Statistical + frequency scoring |
Grid generation | Heuristic constraint satisfaction |
Clue generation | AI with validation + repair |
Fallback | Deterministic grounding |
Delivery | FastAPI JSON API |

AI is used **only for clue wording**, never for answer selection or grid logic.

---

# 1. Text Ingestion & Sentence Modeling

File: `src/ingest.py`

### Purpose

The ingestion stage converts raw user notes into structured textual units that can be:

- Used for keyword extraction
- Used as AI grounding evidence
- Used for fallback clue generation

### Method

1. Whitespace normalization
2. Line preservation for bullet-like semantics
3. Sentence segmentation using punctuation heuristics
4. Removal of empty / trivial fragments

### Why not heavy NLP?

Using spaCy or transformer tokenizers would:

- Increase cold-start time
- Increase deployment size
- Require model downloads
- Add unnecessary latency

This project intentionally favors **lightweight heuristic parsing** for production reliability.

### CS Concepts

- Heuristic sentence segmentation
- Text normalization
- Lightweight parsing pipelines

---

# 2. Concept Extraction & Answer Candidate Ranking

File: `src/concepts.py`

This stage is responsible for identifying **potential crossword answers** from the text.

### Two independent ranking signals are combined:

---

### A. YAKE Keyword Extraction

YAKE (Yet Another Keyword Extractor) uses:

- Term frequency
- Term position
- Word casing
- Sentence distribution

to statistically identify important phrases without training data.

This provides phrase-level candidates.

---

### B. Frequency-Based Token Scoring

A parallel frequency table is built across sentence segments to score:

- Single tokens
- Multi-token sequences
- Capitalized proper nouns

---

### C. Candidate Filtering

Candidates are rejected if they:

- Are stopwords
- Are too generic
- Are too short or too long
- Contain non-alphabetic noise
- Match banned vocabulary

---

### D. Multi-Word Answer Normalization

Up to 4-word phrases are joined:

"Isaac Newton" → ISAACNEWTON

The original phrase is preserved in `term_map`.

This allows:

- Correct grid placement
- Correct clue word-count labeling
- Accurate leakage detection

---

### Output

ranked_answers: List[str]
term_map: Dict[ANSWER] -> original phrase
---

### CS Concepts

- Statistical keyword extraction
- Heuristic ranking functions
- Token normalization
- Phrase collapsing
- Deterministic candidate generation

---

# 3. Crossword Grid Generation

Files: `src/generator.py`, `src/crossword.py`

### Problem Type

This is a **constraint satisfaction optimization problem**.

Constraints:

- Square grid
- No isolated islands
- High intersection density
- Compact bounding box
- Word length constraints

---

### Algorithm Strategy

1. Determine candidate grid sizes based on answer count.
2. Use deterministic random seeding for reproducibility.
3. Attempt multiple placements using randomized word ordering.
4. Score each placement using a weighted heuristic.

---

### Scoring Function Factors

- Number of words placed
- Total intersections
- Grid fill compactness
- Bounding box tightness
- Connectivity validity

---

### Connectivity Check

A BFS/DFS component check ensures the grid forms a **single connected component**.

This prevents isolated crossword islands.

---

### Grid Cropping

After placement, the grid is cropped to the smallest square bounding box containing all letters.

---

### CS Concepts

- Constraint satisfaction
- Heuristic search
- Deterministic randomness
- Scoring functions
- Graph connectivity validation
- Search optimization

---

# 4. Evidence Window Construction

For each placed answer:

The system finds nearby sentences to build an **evidence window**:
previous sentence + current sentence + next sentence

This acts as a lightweight retrieval-augmented grounding context.

---

# 5. AI Clue Generation Pipeline

File: `src/ai_clues.py`

### Design Rule

AI **never sees answers**.  
AI **only sees evidence**.

---

### Batch Processing

Answers are processed in batches to:

- Reduce API calls
- Improve latency
- Control cost

---

### Prompt Constraints

The AI is instructed to:

- Never include the answer
- Never include answer tokens
- Avoid template phrasing
- Avoid mentioning "notes", "text", or "passage"
- Produce natural crossword-style clues

---

### Validation Filters

Each clue is rejected if:

- Too short / too long
- Generic phrasing
- Template language
- Answer leakage
- Phrase token leakage
- Evidence copying
- Duplicate across batch

---

### Repair Loop

Rejected clues are sent back to AI with stricter constraints.

---

### Deterministic Fallback

If AI fails twice:

The system builds a grounded clue using evidence window heuristics.

This guarantees:

- No missing clues
- No leakage
- No crashes

---

### CS Concepts

- Retrieval-augmented generation
- Rejection sampling
- Validation pipelines
- Repair loops
- Deterministic fallback strategies
- Postcondition guarantees

---

# 6. Word Count Labeling

File: `main.py`

The system only appends:
(N words)
when:
joined_phrase == placed_answer

This prevents incorrect word counts.

AI never handles this.

---

# 7. Crossword Numbering & Formatting

File: `src/numbering.py`

The system:

- Numbers crossword start cells
- Maps across/down clues
- Sorts clue lists
- Produces final JSON output

---

# 8. API Layer

Backend: FastAPI

Endpoints:

| Endpoint | Purpose |
|--------|--------|
| / | Root |
| /health | Shows AI availability |
| /generate | Main crossword generation |

---

# 9. Caching Strategy

### Level 1 — Response Cache

Hash(text + n_terms) → puzzle JSON  
TTL based.

### Level 2 — AI Cache

Clue batches cached by hash.

---

### CS Concepts

- Memoization
- TTL caching
- Hash-key caching
- Cost optimization

---

# 10. Web Architecture

## Frontend

Next.js App Router:

- Input UI
- Crossword rendering
- Clue panels
- Ads
- Styling

No secrets stored.

---

## Backend

FastAPI:

- API logic
- Pipeline execution
- AI integration
- Caching

---

## Environment Variables

OPENAI_API_KEY
OPENAI_MODEL

---

# 11. Local Development

```bash
uvicorn main:app --reload
npm run dev

---

## 12. Production Deployment

### Frontend

Deployed using:

- Vercel  
- Cloudflare Pages  

Responsibilities:

- UI rendering  
- User input handling  
- Crossword visualization  
- Clue display  
- Ad placement  
- Styling and layout  

The frontend contains **no API keys** and only communicates with the backend via HTTPS.

---

### Backend

Deployed using:

- Render (FastAPI + Uvicorn)

Responsibilities:

- API request handling  
- Pipeline execution  
- Grid generation  
- AI clue generation  
- Validation and fallback logic  
- Caching  

---

### Domain Routing

Typical production routing:

crosswordnotes.com
api.crosswordnotes.com


Where:

- `crosswordnotes.com` → frontend  
- `api.crosswordnotes.com` → backend  

This separation allows independent scaling and deployment.

---

## 13. Reliability Guarantees

The system enforces the following guarantees:

- Every placed answer always has a clue  
- No clue ever contains the answer  
- Answers are always deterministically generated  
- AI output is strictly bounded by validation rules  
- Crossword grid is always fully connected  

Failures in AI generation never break the puzzle.

Fallback logic ensures puzzle completeness at all times.

---

## 14. Resume Value

This project demonstrates applied experience in:

- Constraint satisfaction problems  
- Heuristic optimization algorithms  
- Retrieval-grounded AI generation  
- Validation and repair pipelines  
- Full-stack web architecture  
- Production API design  
- Multi-layer caching strategies  

The system reflects real-world production engineering tradeoffs rather than academic prototypes.

---

## 15. Attribution

Notes to Crossword Generator  
Turning study notes into interactive puzzles.

© 2026 Kerwin Larrobis. All rights reserved.

An independently developed software project by a Computer Science student at the University of Florida.

---
