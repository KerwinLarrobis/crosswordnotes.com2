# Crossword Notes

[Open Crossword Notes](https://www.crosswordnotes.com/) · [Interactive walkthrough](https://www.crosswordnotes.com/how-it-works) · [How to play](https://www.crosswordnotes.com/how-to-play)

Turn English notes, vocabulary and flashcards into editable crosswords. The browser builds the clues and grid on the device. You can inspect the evidence behind an answer, revise a clue, solve by keyboard or touch, print a worksheet and reopen a portable puzzle.

![Crossword Notes showing the composer and a playable crossword](frontend/public/studio.png)

## Making a puzzle

- **Detect** identifies different input formats within a document. **Notes** extracts concepts from prose. **Word list** keeps your vocabulary and suggests dictionary clues. **Words + clues** accepts your own definitions.
- Paste text or import TXT, text-based PDF, DOCX or PPTX. Review terms before generating. Large lists can be split into a collection.
- Click a square in the preview to start there. Use pencil marks, undo, checking and optional reveals while solving. Light, Dark, Paper and System share one responsive interface.

## Inside the generator

```mermaid
flowchart LR
  A[Text or file] --> B[Browser worker]
  B --> C[Sections, terms and evidence]
  C --> D[Rank and check clues]
  E[Local dictionary] --> D
  D --> F[Connected grid search]
  F --> G[Independent cell scan]
  G --> H[SVG solver and editor]
```

**Input and ranking.** The [classifier](frontend/src/input.ts) examines lines, headers, separators, sentence structure and question/answer pairs. [Prose rules](frontend/src/prose.ts) identify actions and definitions. Ranking combines evidence, heading matches, repeated mentions, section coverage and phrase length. Shared letters contribute a smaller compatibility signal. Explicit terms and pins carry extra weight.

**Clues.** The [worker](frontend/src/worker.ts) loads a compressed WordNet index on demand. Local sense rules and surrounding vocabulary help choose among definitions. A conservative plural fallback checks for a singular entry. The [generator](frontend/src/generation.ts) tests alternatives for duplicate clues, answer leakage and phrasing. Unsupported terms can remain unresolved. This is rule-based NLP with lexical lookup. There is no remote model or per-puzzle inference charge.

**Placement.** [Letter buckets](frontend/src/grid.ts) identify connected groups and possible crossings. Search uses signed coordinates, multiple starts and bounded backtracking. It keeps valid improvements and weighs coverage, vocabulary priority, crossings, area, aspect balance and long unchecked stretches. A [separate validator](frontend/src/validate.ts) reconstructs runs from occupied cells. The search can stop early and makes no guarantee of an optimal layout.

**Performance.** The main thread handles editing, pointer input and SVG rendering. Document decoders and the dictionary load separately. A completed dictionary worker can be reused for up to one minute. Cancellation terminates active work. The walkthrough replays recorded search steps, including a 15-word fixture tested across six input combinations. Run the tests below to reproduce coverage and geometry checks.

## Local development

Use Node.js 24 and pnpm 11.25.0. No application keys or backend are required.

```sh
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

Run these commands from the same directory.

```sh
pnpm check
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm preview
```

In a second terminal, run `pnpm browser` from `frontend` with the preview running on port 4326. The tests use isolated profiles and synthetic uploads. The build emits static pages in `frontend/dist`. Vercel settings live in [vercel.json](frontend/vercel.json). The site uses the www domain as its canonical origin.

The scripts `node bench/passages.ts`, `node bench/example.ts` and `node bench/replay.ts` regenerate measurements and walkthrough data. Review the recorded steps when changing the engine. Timings vary by device.

## Privacy and limits

The host receives normal requests for pages, scripts, fonts and static resources. The application sends no notes, uploaded files, solutions or clues to a generation service. Some assets require a connection on first use. There is no offline reload guarantee. Browser saves expire after seven days of inactivity. Source excerpts are opt-in. Clues and portable files may still contain sensitive information. [Privacy](https://www.crosswordnotes.com/privacy) · [Manage local data](https://www.crosswordnotes.com/local-data)

Standard puzzles target 2–100 answers. The inventory limit is 2,000 terms. File limits are 8 MB, 80 sections and 500,000 extracted characters, with up to 80,000 characters selected. Scans require OCR elsewhere. Disconnected words may need more vocabulary. Ambiguous terms, specialist language and complex sentences may require manual edits. Collection exports cover the active puzzle.

## Credits

Created by [Kerwin Larrobis Jr.](https://kerwinlarrobisjr.com/) · [GitHub](https://github.com/KerwinLarrobis)

The index contains adapted [Princeton WordNet 3.0](https://wordnet.princeton.edu/) data. Keep its [copyright and license](frontend/public/lex/LICENSE.txt) with distributions. To rebuild the included index, extract [WNdb-3.0](https://wordnetcode.princeton.edu/3.0/WNdb-3.0.tar.gz) into `frontend/.private` and run `node bench/lexicon.mjs` from `frontend`.

[Inter Tight](frontend/public/inter-tight-LICENSE.txt) and [DM Sans](frontend/public/dm-sans-LICENSE.txt) are self-hosted under the SIL Open Font License. React, Lucide, PDF.js, fflate and fast-xml-parser are among the bundled libraries. [Dependency notices](https://www.crosswordnotes.com/third-party-licenses.md) ship with the production build.
