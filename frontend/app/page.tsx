"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/+$/, "") || "http://127.0.0.1:8000";

/**
 * LOADER PREVIEWS:
 * Change this to "spinner" / "dots" / "hourglass"
 * and redeploy to preview different animations.
 */
const LOADER_STYLE: "spinner" | "dots" | "hourglass" = "spinner";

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

/* -----------------------------
   Loader variants (simple, clean)
------------------------------ */
function LoaderSpinner() {
  return <div className="ldrSpinner" aria-hidden="true" />;
}

function LoaderDots() {
  return (
    <div className="ldrDots" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  );
}

function LoaderHourglass() {
  return <div className="ldrHourglass" aria-hidden="true" />;
}

function Loader() {
  if (LOADER_STYLE === "dots") return <LoaderDots />;
  if (LOADER_STYLE === "hourglass") return <LoaderHourglass />;
  return <LoaderSpinner />;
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

  const isLarge = nTerms >= 35;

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
      const g = parseFloat((cs.columnGap || (cs as any).gap || "0") as string);
      return Number.isFinite(g) ? g : 0;
    };

    const measure = () => {
      const rowW = rowEl.getBoundingClientRect().width;
      const notesW = notesEl.getBoundingClientRect().width;
      const cluesW = cluesEl.getBoundingClientRect().width;
      const gap = readGapPx();
      const available = rowW - notesW - cluesW - 2 * gap;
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, n_terms: nTerms }),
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
      <style jsx global>{`
        .row {
          display: grid !important;
          grid-template-columns: 480px 1fr 390px;
          gap: 18px;
          align-items: start;
        }
        @media (max-width: 1100px) {
          .row {
            grid-template-columns: 1fr !important;
          }
        }

        .colNotes,
        .colPuzzle,
        .colClues {
          min-width: 0;
        }

        .gridWrap {
          width: fit-content;
          max-width: 100%;
          overflow: visible;
        }

        .grid {
          display: grid;
          background: #000;
          padding: 1px;
          border: 1px solid #000;
          box-sizing: content-box;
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

        /* ---- Loader overlay (NO box) ---- */
        .puzzleStage {
          position: relative;
          min-height: 240px;
        }
        .loadingOverlay {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          pointer-events: none;
        }
        .loadingStack {
          display: grid;
          justify-items: center;
          gap: 10px;
        }
        .loadingMsg {
          font-size: 13px;
          opacity: 0.75;
          text-align: center;
          max-width: 360px;
        }

        /* ---- Loader styles ---- */
        .ldrSpinner {
          width: 26px;
          height: 26px;
          border-radius: 999px;
          border: 3px solid rgba(0, 0, 0, 0.15);
          border-top-color: rgba(0, 0, 0, 0.85);
          animation: spin 0.8s linear infinite;
        }
        .ldrDots {
          display: flex;
          gap: 6px;
          align-items: center;
          justify-content: center;
        }
        .ldrDots span {
          width: 7px;
          height: 7px;
          border-radius: 999px;
          background: rgba(0, 0, 0, 0.8);
          animation: dot 0.9s ease-in-out infinite;
        }
        .ldrDots span:nth-child(2) {
          animation-delay: 0.15s;
        }
        .ldrDots span:nth-child(3) {
          animation-delay: 0.3s;
        }
        .ldrHourglass {
          width: 22px;
          height: 22px;
          border: 2px solid rgba(0, 0, 0, 0.85);
          border-radius: 4px;
          position: relative;
          overflow: hidden;
          transform: rotate(0deg);
          animation: hgRotate 1.1s ease-in-out infinite;
        }
        .ldrHourglass:before,
        .ldrHourglass:after {
          content: "";
          position: absolute;
          left: 0;
          right: 0;
          margin: auto;
          width: 0;
          height: 0;
          border-left: 9px solid transparent;
          border-right: 9px solid transparent;
        }
        .ldrHourglass:before {
          top: -1px;
          border-top: 0;
          border-bottom: 9px solid rgba(0, 0, 0, 0.85);
          animation: hgTop 1.1s ease-in-out infinite;
        }
        .ldrHourglass:after {
          bottom: -1px;
          border-bottom: 0;
          border-top: 9px solid rgba(0, 0, 0, 0.15);
          animation: hgBottom 1.1s ease-in-out infinite;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }
        @keyframes dot {
          0%,
          100% {
            transform: translateY(0);
            opacity: 0.35;
          }
          50% {
            transform: translateY(-3px);
            opacity: 1;
          }
        }
        @keyframes hgRotate {
          0%,
          100% {
            transform: rotate(0deg);
          }
          50% {
            transform: rotate(180deg);
          }
        }
        @keyframes hgTop {
          0% {
            border-bottom-color: rgba(0, 0, 0, 0.85);
          }
          50% {
            border-bottom-color: rgba(0, 0, 0, 0.15);
          }
          100% {
            border-bottom-color: rgba(0, 0, 0, 0.85);
          }
        }
        @keyframes hgBottom {
          0% {
            border-top-color: rgba(0, 0, 0, 0.15);
          }
          50% {
            border-top-color: rgba(0, 0, 0, 0.85);
          }
          100% {
            border-top-color: rgba(0, 0, 0, 0.15);
          }
        }

        /* ---- BOTTOM ALIGN ROW (Tips left + Ad right) ---- */
        .bottomRow {
          display: grid;
          grid-template-columns: 480px 1fr 390px;
          gap: 18px;
          align-items: end; /* ✅ line up bottoms */
          margin-top: 14px;
          margin-bottom: 6px;
        }
        @media (max-width: 1100px) {
          .bottomRow {
            grid-template-columns: 1fr;
            align-items: start;
          }
        }

        .bottomTips {
          grid-column: 1;
        }
        .bottomAd {
          grid-column: 2 / span 2; /* under crossword + clues */
        }
        @media (max-width: 1100px) {
          .bottomTips,
          .bottomAd {
            grid-column: auto;
          }
        }

        .adBox {
          width: 100%;
          max-width: 100%;
          min-height: 90px;
          border: 1px dashed #999;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 14px;
          opacity: 0.6;
        }

        .footerLinks a {
          text-decoration: underline;
        }
        .footerLinks a:hover {
          opacity: 0.8;
        }
      `}</style>

      <h1 className="title">Notes → Crossword Puzzle</h1>
      <div className="small">
        Paste notes, choose the number of answers, then generate a crossword.
      </div>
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
                onChange={(e) =>
                  setNTerms(clampInt(parseInt(e.target.value, 10), 2, 69))
                }
              />
            </div>

            {isLarge && (
              <div className="small" style={{ marginTop: 8, opacity: 0.8 }}>
                <b>Large puzzles may take some time.</b> (40+ answers can be slower)
              </div>
            )}
          </div>

          <div className="btnRow">
            <button className="btn" onClick={onGenerate} disabled={loading}>
              Generate Crossword
            </button>

            <label className="checkboxLine">
              <input
                type="checkbox"
                checked={reveal}
                onChange={(e) => setReveal(e.target.checked)}
              />
              Reveal answers
            </label>
          </div>

          <div style={{ height: 10 }} />
        </div>

        {/* PUZZLE COLUMN */}
        <div className="colPuzzle">
          {!puzzle && !loading && (
            <div className="small">Generate a crossword to see it here.</div>
          )}

          <div className="puzzleStage">
            {puzzle && !loading && (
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

            {!puzzle && loading && <div style={{ height: 520, maxWidth: "100%" }} />}

            {loading && (
              <div className="loadingOverlay">
                <div className="loadingStack">
                  <Loader />
                  <div className="loadingMsg">
                    Generating crossword…
                    <br />
                    {isLarge
                      ? "Large puzzles may take some time."
                      : "This usually takes a few seconds."}
                  </div>
                </div>
              </div>
            )}
          </div>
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

      {/* ✅ Tips (left) aligned with Ad (right) */}
      <div className="bottomRow">
        <div className="bottomTips">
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

        <div className="bottomAd">
          <div className="adBox">Advertisement</div>
        </div>
      </div>

      <div className="hr" />

      {/* How to Play (unchanged) */}
      <h2 style={{ margin: "10px 0 6px 0", fontWeight: 900 }}>How to Play</h2>
      <div className="small">
        <b>Goal:</b> Fill the grid using the Across and Down clues.
        <br />
        <br />
        <b>Typing:</b> Click a white square and type a letter (A–Z). Your cursor auto-advances down (preferred) or right.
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

      {/* Footer */}
      <div className="hr" />
      <div className="small" style={{ paddingBottom: 24 }}>
        <div style={{ fontWeight: 900 }}>Notes to Crossword Generator</div>
        <div>Turning study notes into interactive puzzles.</div>

        <div style={{ height: 10 }} />
        <div className="footerLinks">
          <a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>
        </div>

        <div style={{ height: 10 }} />
        <div>© 2026 Kerwin Larrobis. All rights reserved.</div>
        <div style={{ height: 6 }} />
        <div className="footerLinks">
          <a
            href="https://www.linkedin.com/in/kerwin-larrobis-7485a2193/"
            target="_blank"
            rel="noreferrer"
          >
            LinkedIn
          </a>{" "}
          ·{" "}
          <a href="https://github.com/KerwinLarrobis" target="_blank" rel="noreferrer">
            GitHub
          </a>{" "}
          ·{" "}
          <a href="mailto:kerwinjrlarrobis@gmail.com">Email</a>
        </div>
        <div style={{ height: 10 }} />
        <div>
          An independently developed software project by a Computer Science student at the University
          of Florida.
        </div>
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

  const cellPx = useMemo(() => {
    const maxCell = 28;
    const minCell = 16;
    if (!C) return maxCell;
    if (!availableW) return maxCell;
    const outerOverhead = 4;
    const usable = Math.max(0, Math.floor(availableW - outerOverhead));
    const raw = Math.floor(usable / C);
    return clampInt(raw, minCell, maxCell);
  }, [availableW, C]);

  const storageKey = useMemo(
    () => `cw_entries_${keyFromGrid(grid)}_${instance}`,
    [grid, instance]
  );
  const [entries, setEntries] = useState<Record<string, string>>({});

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Forward direction memory (typing)
  const lastAdvanceDir = useRef<"right" | "down" | null>(null);

  // Reverse direction memory (backspace)
  const lastBackDir = useRef<"left" | "up" | null>(null);

  const autoAdvancing = useRef(false);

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

  function isWhite(r: number, c: number) {
    return r >= 0 && r < R && c >= 0 && c < C && grid[r][c] != null;
  }

  function focusCell(r: number, c: number) {
    const el = inputRefs.current[`${r},${c}`];
    if (el) {
      autoAdvancing.current = true;
      el.focus();
      el.select();
      requestAnimationFrame(() => {
        autoAdvancing.current = false;
      });
    }
  }

  function focusNextFrom(r: number, c: number) {
    const downOk = isWhite(r + 1, c);
    const rightOk = isWhite(r, c + 1);
    const pref = lastAdvanceDir.current;

    if (pref === "right") {
      if (rightOk) {
        lastAdvanceDir.current = "right";
        return focusCell(r, c + 1);
      }
      if (downOk) {
        lastAdvanceDir.current = "down";
        return focusCell(r + 1, c);
      }
      return;
    }

    if (pref === "down") {
      if (downOk) {
        lastAdvanceDir.current = "down";
        return focusCell(r + 1, c);
      }
      if (rightOk) {
        lastAdvanceDir.current = "right";
        return focusCell(r, c + 1);
      }
      return;
    }

    // default: down first, then right
    if (downOk) {
      lastAdvanceDir.current = "down";
      return focusCell(r + 1, c);
    }
    if (rightOk) {
      lastAdvanceDir.current = "right";
      return focusCell(r, c + 1);
    }
  }

  function focusPrevFrom(r: number, c: number) {
    const upOk = isWhite(r - 1, c);
    const leftOk = isWhite(r, c - 1);
    const pref = lastBackDir.current;

    if (pref === "left") {
      if (leftOk) {
        lastBackDir.current = "left";
        return focusCell(r, c - 1);
      }
      if (upOk) {
        lastBackDir.current = "up";
        return focusCell(r - 1, c);
      }
      return;
    }

    if (pref === "up") {
      if (upOk) {
        lastBackDir.current = "up";
        return focusCell(r - 1, c);
      }
      if (leftOk) {
        lastBackDir.current = "left";
        return focusCell(r, c - 1);
      }
      return;
    }

    // default: up first, then left
    if (upOk) {
      lastBackDir.current = "up";
      return focusCell(r - 1, c);
    }
    if (leftOk) {
      lastBackDir.current = "left";
      return focusCell(r, c - 1);
    }
  }

  let idx = 0;

  return (
    <div style={{ width: "100%", display: "flex", justifyContent: "flex-start" }}>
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
                      ref={(el) => {
                        inputRefs.current[`${r},${c}`] = el;
                      }}
                      className="entry"
                      maxLength={1}
                      inputMode="text"
                      autoComplete="off"
                      value={typed}
                      style={{ fontSize }}
                      onFocus={(e) => {
                        if (!autoAdvancing.current) {
                          lastAdvanceDir.current = null;
                          lastBackDir.current = null;
                        }
                        e.currentTarget.select();
                      }}
                      onChange={(e) => {
                        const val = (e.target.value || "")
                          .toUpperCase()
                          .replace(/[^A-Z]/g, "")
                          .slice(0, 1);

                        const next = { ...entries, [key]: val };
                        save(next);

                        if (val) {
                          requestAnimationFrame(() => focusNextFrom(r, c));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          focusNextFrom(r, c);
                          return;
                        }

                        if (e.key === "Backspace") {
                          e.preventDefault();
                          const next = { ...entries, [key]: "" };
                          save(next);
                          requestAnimationFrame(() => focusPrevFrom(r, c));
                        }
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
