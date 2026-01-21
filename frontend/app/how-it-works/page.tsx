export const metadata = {
  title: "How It Works — Crossword Notes",
  description:
    "How Crossword Notes turns study notes into interactive crossword puzzles (deterministic extraction, grid generation, and validated clue pipeline).",
};

export default function HowItWorksPage() {
  return (
    <main style={styles.page}>
      <div className="topBar">
        <div className="topBarLeft">
          <span className="badgeNEW">NEW!</span>
          <span style={{ fontFamily: `"Courier New", Courier, monospace`, fontWeight: 900 }}>
            How It Works Zone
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
        </div>
        </div>  
      <div style={styles.container}>
        <header style={styles.header}>
          <h1 style={styles.h1}>How Crossword Notes Works</h1>
          <p style={styles.lede}>
            Crossword Notes is a full-stack web application that transforms study notes into
            interactive crossword puzzles using deterministic text analysis, heuristic ranking,
            and constraint-based grid generation. Answers are extracted and placed using
            reproducible algorithms, while clue phrasing is produced through a controlled
            language-model pipeline with strict validation, grounding, and fallback guarantees to
            ensure accuracy and consistency. The system is built for performance, reliability, and
            real-world deployment, combining algorithmic problem-solving, backend API design, and
            production-grade frontend presentation.
          </p>
        </header>

        <section style={styles.section}>
          <h2 style={styles.h2}>Step-by-step generation process</h2>

          <h3 style={styles.h3}>1) Text ingestion & sentence modeling</h3>
          <p style={styles.p}>
            Notes are cleaned and segmented into sentence-level units using lightweight heuristics.
            This keeps the system fast and deploy-friendly while still enabling grounded clue
            context.
          </p>

          <h3 style={styles.h3}>2) Concept extraction & ranking</h3>
          <p style={styles.p}>
            Candidate answers are identified using statistical keyword extraction plus frequency
            scoring, then filtered by length and quality rules to produce a clean answer pool.
            Multi-word phrases are normalized for placement.
          </p>

          <h3 style={styles.h3}>3) Constraint-based grid generation</h3>
          <p style={styles.p}>
            The system searches over candidate layouts using deterministic seeding and heuristic
            scoring, preferring compact, highly intersecting grids. Only connected grids (no
            islands) are accepted.
          </p>

          <h3 style={styles.h3}>4) Evidence window construction</h3>
          <p style={styles.p}>
            For each placed answer, the system extracts a local evidence window from nearby
            sentences to keep clues tied to the user’s content.
          </p>

          <h3 style={styles.h3}>5) Controlled clue pipeline (validated + repair + fallback)</h3>
          <p style={styles.p}>
            Clue phrasing is generated from evidence, then checked for leakage, repetition, and
            low-quality patterns. Failed clues are repaired; if still invalid, a deterministic
            fallback produces a safe, grounded clue so every placed answer always has one.
          </p>

          <h3 style={styles.h3}>6) Final formatting & delivery</h3>
          <p style={styles.p}>
            The crossword is numbered, across/down lists are built, and the complete puzzle is
            returned via the API for real-time interactive rendering.
          </p>
        </section>

        <section style={styles.section}>
          <h2 style={styles.h2}>Reliability guarantees</h2>
          <ul style={styles.ul}>
            <li style={styles.li}>Every placed answer always has a clue.</li>
            <li style={styles.li}>Clues never contain the answer.</li>
            <li style={styles.li}>Answers are deterministic and reproducible.</li>
            <li style={styles.li}>Grid is always a single connected component.</li>
          </ul>
        </section>

        <footer style={styles.footer}>
          <div style={styles.footerTitle}>Notes to Crossword Generator</div>
          <div style={styles.footerSub}>Turning study notes into interactive puzzles.</div>
          <div style={styles.footerSub}>© 2026 Kerwin Larrobis. All rights reserved.</div>
          <div style={styles.footerSub}>
            An independently developed software project by a Computer Science student at the
            University of Florida.
          </div>
        </footer>
      </div>
    </main>
  );
}

const styles = {
  page: {
    minHeight: "100vh",
    background: "#efe6c7", // keep neutral/retro beige without touching global CSS
    color: "#111",
    fontFamily: `"Times New Roman", Georgia, serif`,
    padding: "24px 14px",
  },
  container: {
    maxWidth: 980,
    margin: "0 auto",
    marginTop: 18,
    border: "2px solid #111",
    background: "#fffdf2",
    boxShadow: "4px 4px 0 #111",
    padding: "18px 18px 22px",
  },
  header: { borderBottom: "2px solid #111", paddingBottom: 12, marginBottom: 14 },
  h1: { margin: 0, fontSize: 30, lineHeight: 1.1 },
  lede: { margin: "10px 0 0", fontSize: 16, lineHeight: 1.5 },
  section: { marginTop: 16 },
  h2: { margin: "0 0 10px", fontSize: 20 },
  h3: { margin: "14px 0 6px", fontSize: 16 },
  p: { margin: "0 0 8px", fontSize: 15, lineHeight: 1.55 },
  ul: { margin: "8px 0 0 18px", padding: 0, fontSize: 15, lineHeight: 1.55 },
  li: { marginBottom: 6 },
  footer: {
    marginTop: 18,
    borderTop: "2px solid #111",
    paddingTop: 12,
    fontSize: 14,
    lineHeight: 1.45,
  },
  footerTitle: { fontWeight: "bold" },
  footerSub: { marginTop: 4 },
};
