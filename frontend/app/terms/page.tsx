export default function TermsPage() {
  return (
    <div className="page">
      <div className="topBar">
        <div className="topBarLeft">
          <span className="badgeNEW">NEW!</span>
          <span style={{ fontFamily: `"Comic Sans MS", "Comic Sans", cursive`, fontWeight: 900 }}>
            Terms Zone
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
            <div>TERMS OF SERVICE</div>
            <div className="winTitleRight">read the fine print</div>
          </div>
          <div className="winBody">
            <h1 className="legalTitle">Terms of Service</h1>

            <p className="legalP">
              Crossword Notes is a free educational tool designed to generate crossword
              puzzles from user-provided notes.
            </p>

            <p className="legalP">
              Users are responsible for the content they submit. This website is not
              responsible for inaccuracies in generated puzzles or clues.
            </p>

            <p className="legalP">
              This service is provided "as is" without warranties of any kind.
            </p>

            <p className="legalP">
              By using this site, you agree not to misuse the service or attempt to
              disrupt its operation.
            </p>

            <p className="legalP">
              These terms may be updated at any time without notice.
            </p>

            <p className="legalP">Contact: kerwinjrlarrobis@gmail.com</p>

            <div className="sparkLine" />

            <div
              className="footerLinks"
              style={{ fontFamily: `"Comic Sans MS", "Comic Sans", cursive`, fontWeight: 900 }}
            >
              <a href="/">← Back to Homepage</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
