"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Script from "next/script";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/+$/, "") ||
  "http://127.0.0.1:8000";

/**
 * LOADER PREVIEWS:
 * Change this to "spinner" / "dots" / "hourglass"
 */
const LOADER_STYLE: "spinner" | "dots" | "hourglass" = "spinner";

// Text limits (frontend UX). Backend also enforces HARD_LIMIT.
const SOFT_LIMIT = 25000;
const HARD_LIMIT = 50000;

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
  const s = grid
    .map((r) => r.map((c) => (c ? c : "#")).join(""))
    .join("\n");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

/* -----------------------------
   Loader variants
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

  const rowRef = useRef<HTMLDivElement | null>(null);
  const notesRef = useRef<HTMLDivElement | null>(null);
  const cluesRef = useRef<HTMLDivElement | null>(null);
  const [puzzleAvailW, setPuzzleAvailW] = useState<number>(0);

  // clue box height that locks to the grid after generation, but remains user-resizable.
  const clueBoxRef = useRef<HTMLDivElement | null>(null);
  const [clueBoxPx, setClueBoxPx] = useState<number | null>(null);

  const isLarge = nTerms >= 35;

  const charCount = notes.length;
  const overSoft = charCount > SOFT_LIMIT;
  const overHard = charCount > HARD_LIMIT;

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

  // whenever a new puzzle is set, reset clue box height so we can lock it to grid height once.
  useEffect(() => {
    if (puzzle) setClueBoxPx(null);
  }, [puzzle]);

  // after puzzle renders and gridPx is known, set clue box height = grid height (once).
  useEffect(() => {
    if (!puzzle || loading) return;
    if (clueBoxPx == null && gridPx > 0) {
      setClueBoxPx(gridPx);
    }
  }, [puzzle, loading, gridPx, clueBoxPx]);

  function captureClueBoxHeight() {
    const el = clueBoxRef.current;
    if (!el) return;
    const h = Math.ceil(el.getBoundingClientRect().height);
    if (h > 0) setClueBoxPx(h);
  }

  async function onGenerate() {
    const trimmed = notes.trim();

    if (trimmed.length > HARD_LIMIT) {
      alert(
        `Text is too long (${trimmed.length.toLocaleString()} characters).\n\n` +
          `Max allowed is ${HARD_LIMIT.toLocaleString()} characters.\n` +
          `Please paste a smaller section (a chapter/section works best).`
      );
      return;
    }

    setLoading(true);
    setInstance(Date.now());

    const text =
      trimmed.length > 0 ? trimmed : "Crossword puzzle generated from notes.";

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
      {/* TOP BAR */}
      <div className="topBar">
        <div className="topBarLeft">
          <span className="badgeNEW">NEW!</span>
          <span className="topBarTextStrong">Crossword Notes</span>
          <span className="topBarTextSoft">
            {" "}
            Turn study notes into interactive crossword puzzles.
          </span>
        </div>

        <div className="topBarLinks">
          <a href="/">Home</a>
          <span>|</span>
          <a href="/privacy">Privacy</a>
          <span>|</span>
          <a href="/terms">Terms</a>
          <span>|</span>
          <a href="/how-it-works">How It Works</a>
          <span>|</span>
          <a href="/about">About</a>
        </div>
      </div>

      {/* HERO HEADER */}
      <div className="heroHeader heroWithGifs">
        {/* MID/TOP: crosswordnotes.com gif (BIGGER) */}
        <img
          className="heroGifMid"
          src="/crosswordnotesgif.gif"
          alt="crosswordnotes.com"
          draggable={false}
        />

        {/* TOP-RIGHT: NEW gif (BIGGER) */}
        <img
          className="heroGifTopRight"
          src="/3dgifmaker03674.gif"
          alt="NEW"
          draggable={false}
        />

        <div className="heroTitleRow">
          <h1 className="title">Notes → Crossword Puzzle</h1>
        </div>

        <div className="subtitle">
          Paste notes, choose the number of answers, then generate a crossword.
        </div>
      </div>

      <div className="hr" />

      <div className="row" ref={rowRef}>
        {/* NOTES COLUMN */}
        <div className="colNotes" ref={notesRef}>
          <div className="win">
            <div className="winTitle winTitleNotes">
              <div>NOTES</div>
              <div className="winTitleRight"></div>
            </div>
            <div className="winBody">
              <div className="label">
                Paste your notes / textbook / study guide here:
              </div>

              <textarea
                className="textarea"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Paste any text here…"
                maxLength={HARD_LIMIT}
              />

              {/* Character counter + warning (kept minimal, no UI redesign) */}
              <div
                className="small subtleMono"
                style={{
                  marginTop: 8,
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 10,
                  alignItems: "baseline",
                }}
              >
                <span style={{ opacity: 0.9 }}>
                  {charCount.toLocaleString()} / {HARD_LIMIT.toLocaleString()}{" "}
                  chars
                </span>

                {overSoft && !overHard && (
                  <span style={{ opacity: 0.95 }}>
                    Large pastes can be slower — consider trimming.
                  </span>
                )}

                {overHard && (
                  <span style={{ opacity: 0.95 }}>
                    Too long — please paste less text.
                  </span>
                )}
              </div>

              <div className="sparkLine" />

              <div className="sliderBlock">
                <div className="label">How many answers?</div>

                <div className="sliderRow">
                  <div className="sliderValue">{nTerms}</div>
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
                  <div className="small subtleMono" style={{ marginTop: 8 }}>
                    <b>Large puzzles may take some time.</b> (40+ answers can be
                    slower)
                  </div>
                )}
              </div>

              <div className="btnRow">
                <button
                  className="btn"
                  onClick={onGenerate}
                  disabled={loading || overHard}
                >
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
          </div>
        </div>

        {/* PUZZLE COLUMN */}
        <div className="colPuzzle">
          <div className="win">
            <div className="winTitle winTitlePuzzle">
              <div>CROSSWORD</div>
              <div className="winTitleRight"></div>
            </div>
            <div className="winBody">
              {!puzzle && !loading && (
                <div className="small subtleMono">
                  Generate a crossword to see it here.
                </div>
              )}

              <div className="puzzleStage">
                {puzzle && !loading && (
                  <>
                    <div className="statusLine">
                      Placed {puzzle.placed_count} answers.
                    </div>
                    <CrosswordGrid
                      puzzle={puzzle}
                      reveal={reveal}
                      instance={instance}
                      gridRef={gridRef}
                      availableW={puzzleAvailW}
                    />
                  </>
                )}

                {!puzzle && loading && (
                  <div style={{ height: 520, maxWidth: "100%" }} />
                )}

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

              <div className="pixelDivider" />
            </div>
          </div>
        </div>

        {/* CLUES COLUMN */}
        <div className="colClues" ref={cluesRef}>
          <div className="win">
            <div className="winTitle winTitleClues">
              <div>CLUES</div>
              <div className="winTitleRight"></div>
            </div>
            <div className="winBody">
              {puzzle && !loading ? (
                <>
                  <div className="small clueTop">
                    <b>Total clues:</b>{" "}
                    {puzzle.across.length + puzzle.down.length}
                  </div>

                  <div
                    ref={clueBoxRef}
                    className="clueBox"
                    style={{
                      height: `${(clueBoxPx ?? gridPx)}px`,
                      resize: "vertical",
                    }}
                    onMouseUp={captureClueBoxHeight}
                    onTouchEnd={captureClueBoxHeight}
                  >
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
              ) : (
                <div className="small subtleMono">
                  Clues will appear after generation.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ✅ PUBLISHER CONTENT BLOCK (AdSense review) */}
      <div className="hr" />
      <div className="win">
        <div className="winTitle">
          <div>STUDYING WITH CROSSWORDS</div>
          <div className="winTitleRight">educational context</div>
        </div>
        <div className="winBody">
          <div className="small" style={{ lineHeight: 1.6 }}>
            <p>
              <b>Crossword puzzles can function as retrieval practice.</b> In
              cognitive psychology, retrieval practice refers to the act of
              actively recalling information from memory rather than passively
              re-reading notes. This distinction matters: repeated retrieval
              strengthens memory traces and improves long-term retention, making
              it easier to recall terms and concepts under time pressure.
            </p>

            <p>
              Crossword Notes is designed as a practical study activity. You
              paste notes, choose a target number of answers, and generate a
              compact crossword with intersecting entries. Solving the puzzle
              encourages you to reconstruct definitions, relationships, and key
              details from partial cues, which is closer to how quizzes and exams
              typically assess knowledge.
            </p>

            <p>
              For best results, provide notes that include <b>explanations</b>,
              not only lists of terms. Definitions, comparisons, mechanisms,
              examples, and cause–effect statements produce stronger evidence
              windows and more informative clues. In contrast, short keyword
              lists often lack enough context to generate distinctive prompts.
            </p>

            <p>
              A useful study pattern is to treat each puzzle as a short session:
              attempt answers from memory, identify gaps, and then return to your
              notes for targeted review. When used this way, a crossword can be
              an efficient method for consolidating vocabulary and strengthening
              conceptual recall.
            </p>

            <p style={{ marginBottom: 0 }}>
              Learn more about the system design on the{" "}
              <a href="/how-it-works">How It Works</a> page, or read the{" "}
              <a href="/about">About</a> page for the project’s educational
              intent.
            </p>
          </div>
        </div>
      </div>

      {/* Tips + Ad aligned */}
      <div className="bottomRow">
        <div className="bottomTips">
          <div className="win">
            <div className="winTitle winTitleTips">
              <div>TIPS</div>
              <div className="winTitleRight"></div>
            </div>
            <div className="winBody">
              <div className="small">
                <b>Tips for better crosswords:</b>
                <ul>
                  <li>
                    <b>Paste more text</b> (a few paragraphs is ideal).
                  </li>
                  <li>
                    <b>Use definition-style notes</b>: “Cache: a small, fast
                    memory…”
                  </li>
                  <li>
                    <b>Include context</b> (examples, explanations, comparisons).
                  </li>
                  <li>
                    <b>Choose a realistic answer count</b>: the app may cap if
                    impossible.
                  </li>
                  <li>
                    <b>Want denser puzzles?</b> 15–30 answers with medium-length
                    notes works best.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        <div className="bottomAd">
          <div className="win">
            <div className="winTitle winTitleAd">
              <div>SPONSORED</div>
              <div className="winTitleRight"></div>
            </div>
            <div className="winBody">
              {/* ✅ Load AdSense script ONLY on the Home page */}
              <Script
                async
                strategy="afterInteractive"
                src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-XXXXXXXXXXXXXXX"
                crossOrigin="anonymous"
              />

              {/* ✅ Single ad unit container (keep it simple during review) */}
              <ins
                className="adsbygoogle"
                style={{ display: "block" }}
                data-ad-client="ca-pub-XXXXXXXXXXXXXXX"
                data-ad-slot="1234567890"
                data-ad-format="auto"
                data-full-width-responsive="true"
              />

              <Script id="adsbygoogle-init" strategy="afterInteractive">
                {`(window.adsbygoogle = window.adsbygoogle || []).push({});`}
              </Script>

              {/* If you want a non-ad placeholder while unapproved, keep your old adBox.
                  Once approved, remove the placeholder line below. */}
              {/* <div className="adBox">Advertisement</div> */}
            </div>
          </div>
        </div>
      </div>

      <div className="hr" />

      {/* How to Play */}
      <div className="win">
        <div className="winTitle winTitleHow">
          <div>HOW TO PLAY</div>
          <div className="winTitleRight"></div>
        </div>
        <div className="winBody">
          <div className="small">
            <b>Goal:</b> Fill the grid using the Across and Down clues.
            <br />
            <br />
            <b>Typing:</b> Click a white square and type a letter (A–Z). Your
            cursor auto-advances down (preferred) or right.
            <br />
            <b>Reveal answers:</b> When ON, the solution letters show and your
            typed letters are checked:
            <ul>
              <li>
                <b>Correct</b> cells tint <b>green</b>
              </li>
              <li>
                <b>Wrong or empty</b> cells tint <b>red</b>
              </li>
            </ul>
            <b>Answer rules:</b>
            <ul>
              <li>
                <b>Letters only:</b> Answers are stored as A–Z. Punctuation and
                symbols are removed.
              </li>
              <li>
                <b>Multi-word answers:</b> Enter them as one continuous string
                (e.g., <b>BABY KEEM</b> → <b>BABYKEEM</b>).
              </li>
              <li>
                <b>Capitalization:</b> Answers are shown/entered in uppercase.
              </li>
              <li>
                <b>Clues:</b> Clues are generated from your notes. More
                explanatory text usually produces more accurate clues.
              </li>
              <li>
                <b>Best-effort generation:</b> If your request is too large for
                the text, it builds the densest valid puzzle it can.
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="hr" />
      <div className="small" style={{ paddingBottom: 24 }}>
        <div className="footerTitle">Notes to Crossword Generator</div>
        <div>Turning study notes into interactive puzzles.</div>

        <div style={{ height: 10 }} />
        <div className="footerLinks">
          <a href="/privacy">Privacy Policy</a> ·{" "}
          <a href="/terms">Terms of Service</a> · <a href="/about">About</a>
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
          <a
            href="https://github.com/KerwinLarrobis"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>{" "}
          · <a href="mailto:kerwinjrlarrobis@gmail.com">Email</a>
        </div>
        <div style={{ height: 10 }} />
        <div>
          An independently developed software project by a Computer Science
          student at the University of Florida.
        </div>
      </div>

      <img src="/cockroach-dancing.gif" alt="decoration" className="cornerGif" />
    </div>
  );
}

/**
 * CrosswordGrid:
 * - Crisp grid visuals
 * - Future-ready overlays (shading / correct / wrong / revealed)
 */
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
    const outerOverhead = 6;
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
  const lastAdvanceDir = useRef<"right" | "down" | null>(null);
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

    if (upOk) {
      lastBackDir.current = "up";
      return focusCell(r - 1, c);
    }
    if (leftOk) {
      lastBackDir.current = "left";
      return focusCell(r, c - 1);
    }
  }

  // Future: this is ready for manual per-cell shading.
  const shadeByCell = useRef<Record<string, string>>({});

  let idx = 0;

  return (
    <div
      style={{ width: "100%", display: "flex", justifyContent: "flex-start" }}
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
              if (!cell)
                return (
                  <div key={`${r}-${c}`} className="cell cellBlack" />
                );

              const n = nums?.[r]?.[c] ?? 0;
              const myIdx = idx++;
              const key = String(myIdx);
              const typed = (entries[key] || "").toUpperCase();
              const ans = String(cell).toUpperCase();

              const fontSize = clampInt(Math.floor(cellPx * 0.62), 12, 20);

              const cellKey = `${r},${c}`;
              const shade = shadeByCell.current[cellKey] || "transparent";

              let revealMark: "" | "correct" | "wrong" = "";
              if (reveal) {
                revealMark = typed === ans ? "correct" : "wrong";
              }

              const markClass =
                revealMark === "correct"
                  ? "cellCorrect"
                  : revealMark === "wrong"
                  ? "cellWrong"
                  : "";

              const shadedClass = shade !== "transparent" ? "cellShaded" : "";

              return (
                <div
                  key={`${r}-${c}`}
                  className={`cell cellWhiteHover ${markClass} ${shadedClass}`}
                  style={{ ["--shade" as any]: shade }}
                >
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
                      style={{
                        fontSize,
                        lineHeight: `${cellPx}px`,
                      }}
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
                          if (typed) {
                            const next = { ...entries, [key]: "" };
                            save(next);
                          } else {
                            e.preventDefault();
                            focusPrevFrom(r, c);
                          }
                        }
                      }}
                    />
                  )}

                  {reveal && (
                    <div
                      className="reveal"
                      style={{
                        fontSize,
                        lineHeight: `${cellPx}px`,
                      }}
                    >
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
