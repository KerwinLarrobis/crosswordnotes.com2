export default function TermsPage() {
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
          <span>|</span>
          <a href="/about">About</a>
        </div>
      </div>

      <div className="legalWrap">
        <div className="win">
          <div className="winTitle">
            <div>TERMS OF SERVICE</div>
            <div className="winTitleRight">be normal</div>
          </div>

          <div className="winBody">
            <h1 className="legalTitle">Terms of Service</h1>

            <p className="legalP">
              By using Crossword Notes, you agree to use the site responsibly
              and for lawful purposes.
            </p>

            <p className="legalP">
              Crossword Notes is provided “as is” without warranties of any kind.
              The developer is not liable for any damages resulting from the use
              of the site.
            </p>

            <p className="legalP">
              You are responsible for the content you paste into the site. Do
              not submit sensitive personal information.
            </p>

            <p className="legalP">
              The site may display ads and may be updated at any time.
            </p>

            <p className="legalP">
              If you do not agree with these terms, please do not use the site.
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
