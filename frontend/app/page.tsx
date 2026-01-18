"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/+$/, "") || "http://127.0.0.1:8000";

type PuzzlePayload = {
  grid: (string | null)[][];
  nums: number[][];
  across: Array<[number, string, string]>;
  down: Array<[number, string, string]>;
  requested: number;
  placed_count: number;
  used_target?: number;
  eligible_count?: number;
};

function clampInt(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v | 0));
}

function keyFromGrid(grid: (string | null)[][]) {
  const s = grid.map((r) => r.map((c) => (c ? c : "#")).join("")).join("\n");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

export default function Page() {
  const [notes, setNotes] = useState("");
  const [nTerms, setNTerms] = useState(15);
  const [reveal, setReveal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [puzzle, setPuzzle] = useState<PuzzlePayload | null>(null);
  const [instance, setInstance] = useState<number>(() => Date.now());

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [gridPx, setGridPx] = useState<number>(520);

  // measure row + columns to compute real leftover width for crossword
  const rowRef = useRef<HTMLDivElement | null>(null);
  const notesRef = useRef<HTMLDivElement | null>(null);
  const cluesRef = useRef<HTMLDivElement | null>(null);
  const [puzzleAvailW, setPuzzleAvailW] = useState<number>(0);

  useEffect(() => {
    if (!gridRef.current) return;
    const el = gridRef.current;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setGridPx(Math.ceil(r.height));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [puzzle]);

  useEffect(() => {
    const rowEl = rowRef.current;
    const notesEl = notesRef.current;
    const cluesEl = cluesRef.current;
    if (!rowEl || !notesEl || !cluesEl) return;

    const readGapPx = () => {
      const cs = window.getComputedStyle(rowEl);
      const g = parseFloat((cs.columnGap || cs.gap || "0") as string);
      return Number.isFinite(g) ? g : 0;
    };

    const measure = () => {
      const rowW = rowEl.getBoundingClientRect().width;
      const notesW = notesEl.getBoundingClientRect().width;
      const cluesW = cluesEl.getBoundingClientRect().width;
      const gap = readGapPx();
      const available = rowW - notesW - cluesW - 2 * gap;
      // safety buffer so it never kisses the clue border
      setPuzzleAvailW(Math.max(0, Math.floor(available - 6)));
    };

    const ro = new ResizeObserver(measure);
    ro.observe(rowEl);
    ro.observe(notesEl);
    ro.observe(cluesEl);

    measure();
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

async function onGenerate() {
  setLoading(true);
  setInstance(Date.now());

  const text =
    notes.trim().length > 0
      ? notes.trim()
      : "Crossword puzzle generated from notes.";

  try {
    const res = await fetch(`${API_BASE}/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        n_terms: nTerms,
      }),
    });

    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg);
    }

    const data = await res.json();
    setPuzzle(data);
  } catch (err) {
    console.error("Generate failed:", err);
    alert("Crossword generation failed. Check backend connection.");
    setPuzzle(null);
  } finally {
    setLoading(false);
  }
}


  return (
    <div className="page">
      {/* --- IMPORTANT: these overrides prevent overlap & keep your board look --- */}
      <style jsx global>{`
        .row {
          display: grid !important;
          /* keep your shrunken widths */
          grid-template-columns: 480px 1fr 390px;
          gap: 18px;
          align-items: start;
        }
        @media (max-width: 1100px) {
          .row {
            grid-template-columns: 1fr !important;
          }
        }

        /* Keep columns from overflowing into each other */
        .colNotes,
        .colPuzzle,
        .colClues {
          min-width: 0;
        }

        /* IMPORTANT: do NOT clip the gridWrap, or the outer 1px border can disappear */
        .gridWrap {
          width: fit-content; /* shrink-to-fit the actual grid */
          max-width: 100%;
          overflow: visible; /* <-- key fix */
        }

        /* Board look: thin lines */
        .grid {
          display: grid;
          background: #000;
          padding: 1px; /* <-- tiny padding ensures full outer edge */
          border: 1px solid #000; /* <-- guaranteed outer border (never missing) */
          box-sizing: content-box; /* keep sizing predictable */
          margin: 0;
        }
        .cell {
          position: relative;
          background: #fff;
          border: 1px solid #000;
          box-sizing: border-box;
        }
        .cellBlack {
          background: #000;
          border: 1px solid #000;
        }
        .num {
          position: absolute;
          top: 2px;
          left: 3px;
          font-size: 11px;
          font-weight: 700;
          line-height: 1;
          user-select: none;
          pointer-events: none;
        }
        .entry {
          width: 100%;
          height: 100%;
          border: none;
          outline: none;
          background: transparent;
          text-align: center;
          font-family: Georgia, "Times New Roman", Times, serif;
          font-weight: 700;
          color: #000;
        }
        .reveal {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: Georgia, "Times New Roman", Times, serif;
          font-weight: 700;
          color: #000;
        }
      `}</style>

      <h1 className="title">Notes → Crossword Puzzle</h1>
      <div className="small">Paste notes, choose the number of answers, then generate a crossword.</div>
      <div className="hr" />

      <div className="row" ref={rowRef}>
        {/* NOTES COLUMN */}
        <div className="colNotes" ref={notesRef}>
          <div className="label">Paste your notes / textbook / study guide here:</div>
          <textarea
            className="textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Paste any text here…"
          />

          <div className="sliderBlock">
            <div className="label" style={{ fontWeight: 400 }}>
              How many answers?
            </div>

            <div className="sliderRow">
              <div style={{ textAlign: "center", fontWeight: 700 }}>{nTerms}</div>
              <input
                className="range"
                type="range"
                min={2}
                max={69}
                step={1}
                value={nTerms}
                onChange={(e) => setNTerms(clampInt(parseInt(e.target.value, 10), 2, 69))}
              />
            </div>
          </div>

          <div className="btnRow">
            <button className="btn" onClick={onGenerate} disabled={loading}>
              Generate Crossword
            </button>

            <label className="checkboxLine">
              <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} />
              Reveal answers
            </label>
          </div>

          <div style={{ height: 10 }} />

          <div className="small">
            <b>Tips for better crosswords:</b>
            <ul>
              <li>
                <b>Paste more text</b> (a few paragraphs is ideal).
              </li>
              <li>
                <b>Use definition-style notes</b>: “Cache: a small, fast memory…”
              </li>
              <li>
                <b>Include context</b> (examples, explanations, comparisons).
              </li>
              <li>
                <b>Choose a realistic answer count</b>: the app may cap if impossible.
              </li>
              <li>
                <b>Want denser puzzles?</b> 15–30 answers with medium-length notes works best.
              </li>
            </ul>
          </div>
        </div>

        {/* PUZZLE COLUMN */}
        <div className="colPuzzle">
          {loading && (
            <div style={{ fontSize: 22, fontWeight: 900, textAlign: "center", marginTop: 14 }}>
              Crossword loading…
            </div>
          )}

          {!loading && !puzzle && <div className="small">Generate a crossword to see it here.</div>}

          {!loading && puzzle && (
            <>
              <div className="statusLine">Placed {puzzle.placed_count} answers.</div>

              <CrosswordGrid
                puzzle={puzzle}
                reveal={reveal}
                instance={instance}
                gridRef={gridRef}
                availableW={puzzleAvailW}
              />
            </>
          )}
        </div>

        {/* CLUES COLUMN */}
        <div className="colClues" ref={cluesRef}>
          {puzzle && !loading && (
            <>
              <div className="small clueTop">
                <b>Total clues:</b> {puzzle.across.length + puzzle.down.length}
              </div>

              <div className="clueBox" style={{ height: `${gridPx}px` }}>
                <div className="clueTitle">Across</div>

                {puzzle.across.length ? (
                  puzzle.across.map(([num, clue]) => (
                    <div className="clueItem" key={`A${num}`}>
                      <b>{num}.</b> {clue}
                    </div>
                  ))
                ) : (
                  <div className="clueItem">—</div>
                )}

                <div className="clueHr" />

                <div className="clueTitle">Down</div>

                {puzzle.down.length ? (
                  puzzle.down.map(([num, clue]) => (
                    <div className="clueItem" key={`D${num}`}>
                      <b>{num}.</b> {clue}
                    </div>
                  ))
                ) : (
                  <div className="clueItem">—</div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="hr" />
      <h2 style={{ margin: "10px 0 6px 0", fontWeight: 900 }}>
        How to Play
      </h2>
      <div className="small">
        <b>Goal:</b> Fill the grid using the Across and Down clues.
        <br />
        <br />
        <b>Typing:</b> Click a white square and type a letter (A–Z). Your entries are saved while you toggle “Reveal
        answers.”
        <br />
        <b>Reveal answers:</b> When ON, the solution letters show and your typed letters are hidden (not deleted).
        <br />
        <br />
        <b>Answer rules:</b>
        <ul>
          <li>
            <b>Letters only:</b> Answers are stored as A–Z. Punctuation and symbols are removed.
          </li>
          <li>
            <b>Multi-word answers:</b> Enter them as one continuous string (e.g., <b>BABY KEEM</b> → <b>BABYKEEM</b>).
          </li>
          <li>
            <b>Capitalization:</b> Answers are shown/entered in uppercase.
          </li>
          <li>
            <b>Clues:</b> Clues are generated from your notes. More explanatory text usually produces more accurate clues.
          </li>
          <li>
            <b>Best-effort generation:</b> If your request is too large for the text, it builds the densest valid puzzle it can.
          </li>
        </ul>
      </div>
    </div>
  );
}

function CrosswordGrid({
  puzzle,
  reveal,
  instance,
  gridRef,
  availableW,
}: {
  puzzle: PuzzlePayload;
  reveal: boolean;
  instance: number;
  gridRef: React.RefObject<HTMLDivElement | null>;
  availableW: number;
}) {
  const { grid, nums } = puzzle;
  const R = grid.length;
  const C = grid[0]?.length ?? 0;

  // Compute cell size from REAL leftover width between notes and clues
  const cellPx = useMemo(() => {
    const maxCell = 28; // slightly smaller than before
    const minCell = 16;

    if (!C) return maxCell;
    if (!availableW) return maxCell;

    // IMPORTANT: subtract for the grid's new outer border + padding:
    // - grid has 1px padding on each side => 2px
    // - grid has 1px border on each side => 2px
    const outerOverhead = 4;

    const usable = Math.max(0, Math.floor(availableW - outerOverhead));
    const raw = Math.floor(usable / C);

    return clampInt(raw, minCell, maxCell);
  }, [availableW, C]);

  const storageKey = useMemo(() => `cw_entries_${keyFromGrid(grid)}_${instance}`, [grid, instance]);
  const [entries, setEntries] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return setEntries({});
      const obj = JSON.parse(raw);
      setEntries(obj && typeof obj === "object" ? obj : {});
    } catch {
      setEntries({});
    }
  }, [storageKey]);

  function save(next: Record<string, string>) {
    setEntries(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  }

  let idx = 0;

  return (
    <div
      style={{
        width: "100%",
        display: "flex",
        justifyContent: "flex-start",
      }}
    >
      <div ref={gridRef} className="gridWrap">
        <div
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${C}, ${cellPx}px)`,
            gridTemplateRows: `repeat(${R}, ${cellPx}px)`,
          }}
        >
          {grid.map((row, r) =>
            row.map((cell, c) => {
              if (!cell) return <div key={`${r}-${c}`} className="cell cellBlack" />;

              const n = nums?.[r]?.[c] ?? 0;
              const myIdx = idx++;
              const key = String(myIdx);
              const typed = entries[key] || "";
              const ans = cell;

              const fontSize = clampInt(Math.floor(cellPx * 0.62), 12, 20);

              return (
                <div key={`${r}-${c}`} className="cell">
                  {n > 0 && <div className="num">{n}</div>}

                  {!reveal && (
                    <input
                      className="entry"
                      maxLength={1}
                      inputMode="text"
                      autoComplete="off"
                      value={typed}
                      style={{ fontSize }}
                      onChange={(e) => {
                        const val = (e.target.value || "")
                          .toUpperCase()
                          .replace(/[^A-Z]/g, "")
                          .slice(0, 1);
                        save({ ...entries, [key]: val });
                      }}
                    />
                  )}

                  {reveal && (
                    <div className="reveal" style={{ fontSize }}>
                      {ans}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
