export default function PrivacyPage() {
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
            Privacy Zone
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
            <div>PRIVACY POLICY</div>
            <div className="winTitleRight">no weird stuff</div>
          </div>

          <div className="winBody">
            <h1 className="legalTitle">Privacy Policy</h1>

            <p className="legalP">
              Crossword Notes respects your privacy. This website does not
              collect personally identifiable information from users.
            </p>

            <p className="legalP">
              Submitted text is used only to generate crossword puzzles and is
              not stored, sold, or shared.
            </p>

            <p className="legalP">
              This site may display advertisements provided by Google AdSense.
              Google may use cookies or web beacons to display relevant ads.
            </p>

            <p className="legalP">
              Users may disable cookies through their individual browser options.
            </p>

            <p className="legalP">
              By using this website, you consent to this privacy policy.
            </p>

            <p className="legalP">Contact: kerwinjrlarrobis@gmail.com</p>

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
