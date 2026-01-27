export const metadata = {
  title: "About — Crossword Notes",
  description:
    "About Crossword Notes: an educational tool that turns study notes into interactive crossword puzzles for retrieval practice.",
};

export default function AboutPage() {
  return (
    <div className="page">
      <div className="topBar">
        <div className="topBarLeft">
          <span className="badgeNEW">NEW!</span>
          <span
            style={{
              fontFamily: "Comic Sans MS, Comic Sans, cursive",
              fontWeight: 900,
            }}
          >
            About Zone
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

      <div className="legalWrap">
        <div className="win">
          <div className="winTitle">
            <div>ABOUT</div>
            <div className="winTitleRight">what this is</div>
          </div>

          <div className="winBody">
            <h1 className="legalTitle">About Crossword Notes</h1>

            <p className="legalP">
              Crossword Notes is an educational website that converts study notes
              into an interactive crossword puzzle. The goal is not
              entertainment alone; it is to support learning through{" "}
              <b>active recall</b>. When you solve a crossword, you repeatedly
              retrieve key terms and concepts from memory using limited cues.
              This process aligns with well-studied principles in cognitive
              psychology showing that retrieval practice strengthens long-term
              retention and improves the ability to apply knowledge under time
              pressure.
            </p>

            <p className="legalP">
              The site is designed to be fast and practical: you paste course
              notes, choose a target number of answers, and generate a compact
              square grid with intersecting entries. The resulting puzzle can be
              used as a study activity before quizzes and exams, as a way to
              check conceptual understanding, or as a structured review for
              cumulative finals.
            </p>

            <p className="legalP">
              Crossword Notes is an independently developed software project by
              a Computer Science student at the University of Florida. The
              project emphasizes production-grade engineering: deterministic
              extraction for answers and grid construction, plus a bounded
              clue-generation component intended to keep clues grounded in the
              input material.
            </p>

            <p className="legalP">
              If you have feedback, bug reports, or suggestions for improving
              the learning experience, you can reach the developer by email at{" "}
              <b>kerwinjrlarrobis@gmail.com</b>.
            </p>

            <div className="sparkLine" />

            <div
              className="footerLinks"
              style={{
                fontFamily: "Comic Sans MS, Comic Sans, cursive",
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
