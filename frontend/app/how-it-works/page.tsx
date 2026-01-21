export const metadata = {
  title: "How It Works — Crossword Notes",
  description:
    "How Crossword Notes turns study notes into interactive crossword puzzles using deterministic extraction, grid generation, and validated clue pipelines.",
};

export default function HowItWorksPage() {
  return (
    <div className="page">
      <div className="topBar">
        <div className="topBarLeft">
          <span className="badgeNEW">NEW!</span>
          <span
            style={{
              fontFamily: `"Courier New", Courier, monospace`,
              fontWeight: 900,
            }}
          >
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

      <div className="legalWrap">
        <div className="win">
          <div className="winTitle">
            <div>HOW IT WORKS</div>
            <div className="winTitleRight">inside the system</div>
          </div>

          <div className="winBody">
            <h1 className="legalTitle">How Crossword Notes Works</h1>

            <p className="legalP">
              Crossword Notes is a full-stack web application that transforms study
              notes into interactive crossword puzzles using deterministic text
              analysis, heuristic ranking, and constraint-based grid generation.
              Answers are extracted and placed using reproducible algorithms, while
              clue phrasing is produced through a controlled language-model pipeline
              with strict validation, grounding, and fallback guarantees to ensure
              accuracy and consistency.
            </p>

            <p className="legalP">
              The system is built for performance, reliability, and real-world
              deployment, combining algorithmic problem-solving, backend API design,
              and production-grade frontend presentation.
            </p>

            <div className="sparkLine" />

            <h2 className="legalSubTitle">Step-by-step generation process</h2>

            <p className="legalP">
              <strong>1. Text ingestion & sentence modeling:</strong> Notes are cleaned
              and segmented into sentence-level units using lightweight heuristics to
              provide structured context without heavy NLP dependencies.
            </p>

            <p className="legalP">
              <strong>2. Concept extraction & ranking:</strong> Candidate answers are
              identified using statistical keyword extraction and frequency-based
              scoring, then filtered by quality and length rules.
            </p>

            <p className="legalP">
              <strong>3. Constraint-based grid generation:</strong> The system searches
              for optimal crossword layouts using deterministic seeding and heuristic
              scoring, selecting compact, highly intersecting, and fully connected
              grids.
            </p>

            <p className="legalP">
              <strong>4. Evidence window construction:</strong> Local sentence context
              is extracted for each placed answer to keep clues grounded in the
              original content.
            </p>

            <p className="legalP">
              <strong>5. Controlled clue pipeline:</strong> Clues are generated from
              evidence and passed through validation, repair, and fallback layers to
              guarantee quality and completeness.
            </p>

            <p className="legalP">
              <strong>6. Final formatting & delivery:</strong> The crossword is
              numbered, formatted, and delivered to the frontend as a complete
              interactive puzzle.
            </p>

            <div className="sparkLine" />

            <h2 className="legalSubTitle">Reliability guarantees</h2>

            <p className="legalP">• Every placed answer always has a clue.</p>
            <p className="legalP">• Clues never contain the answer.</p>
            <p className="legalP">• Answers are deterministic and reproducible.</p>
            <p className="legalP">• The grid is always a single connected component.</p>

            <div className="sparkLine" />

            <div
              className="footerLinks"
              style={{
                fontFamily: `"Courier New", Courier, monospace`,
                fontWeight: 900,
              }}
            >
              <a href="/">← Back to Homepage</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
