import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Grid } from './atlas.tsx'
import { Practice } from './practice.tsx'
import { example, puzzle, attempt } from './example.ts'
import { measurements } from './measurements.ts'
import { start } from './play.ts'
import { cells, path, label } from './contracts.ts'
import { Formats, SearchView } from './searchView.tsx'
import { reduced } from './motion.ts'
const stages = ['Read', 'Choose', 'Refine', 'Fit', 'Play']
const captions = [
  'Read the notes',
  'Choose useful answers',
  'Improve the clue',
  'Make the words fit',
  'Try the result',
]
const engineering = [
  'The [1] is a citation. Data cleaning removes it from the working sentence and keeps the original text and offsets for Review. The parser separates tables and definitions from paragraphs. Wrapped lines can still blur sentence boundaries.',
  'ORBIT gets credit for a concise fact early in the paragraph. Rule-based natural language processing finds definitions and actions. Candidate ranking also rewards source diversity and letters shared with other answers. Rarer names may connect less often. Rank is a sorting order, never a probability.',
  'SKY appears in the longer ORBIT clue. Evidence selection keeps clue variants with their source. Validation checks normalized answer forms and duplicate clues across the pool, including earlier choices. If no alternative works, the conflicting term stays out of the grid. These checks cannot prove the meaning is right.',
  'I group entries by shared letters. Each connected group is a candidate for one board. I use a heuristic search that indexes matching letters, tries different starting entries and can revisit an earlier choice. It favors more words first, then weighs shared squares, area and balance. Larger grids get a stronger penalty for long, narrow shapes. The validator scans the finished grid for stray words, bad endpoints and disconnections. The time budget limits exploration.',
  'Checking reads just the entered squares. Revealing writes the missing or incorrect letters once per coordinate, so both words see the same letter. This example uses a separate in-memory game. The maker keeps your real progress in browser storage.',
]
const stageURL = () =>
  Math.max(
    0,
    stages.findIndex((s) => s.toLowerCase() === new URLSearchParams(location.search).get('stage')),
  )
function Measurements() {
  return (
    <details className="metrics">
      <summary>What we measured</summary>
      <p>
        Recorded example · {example.chars} characters, {puzzle.runs.length} of {puzzle.target}{' '}
        answers, {example.final} crossings, {example.elapsed} ms for one generation.
      </p>
      <h3>Earlier evaluation · three passages</h3>
      <p>
        One local Node 24 run per sample using the prose benchmark. Target 20, seed 7, up to 20
        starts and 650 ms for layout. Times cover extraction and construction, excluding file
        reading and display.
      </p>
      <div className="tableBox">
        <table>
          <thead>
            <tr>
              {['Passage', 'Characters', 'Placed', 'Crossings', 'Density', 'Time'].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {measurements.map((m) => (
              <tr key={m.name}>
                <td>{m.name}</td>
                <td>{m.chars}</td>
                <td>{m.placed}/20</td>
                <td>{m.crossings}</td>
                <td>{Math.round(m.density * 100)}%</td>
                <td>{m.ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Density is the share of the surrounding rectangle occupied by letters. These are individual
        measurements. Device speed varies.
      </p>
      <p>
        Even a valid grid can be a poor study puzzle. The earlier engine turned “Today” into an
        answer. The print shop example asked “Who” for glue. That’s why Review lets you inspect the
        source and edit a clue. These counts measure fit, with no human quality rating.
      </p>
    </details>
  )
}
export default function Journey({ make }: { make: () => void }) {
  const [stage, change] = useState(stageURL),
    [term, select] = useState('ORBIT'),
    [raw, compare] = useState(false)
  const [wide, resize] = useState(
    () => matchMedia('(min-width: 901px) and (min-height: 690px)').matches,
  )
  const rows = useRef<(HTMLElement | null)[]>([]),
    head = useRef<HTMLDivElement>(null),
    image = useRef<HTMLDivElement>(null),
    previous = useRef(stage)
  const t = example.trace.find((x) => x.key === term)!,
    index = puzzle.runs.findIndex((r) => r.key === term),
    run = puzzle.runs[index]
  const game = {
    ...start(puzzle, 'Example', Object.fromEntries(path(run).map((k, i) => [k, run.key[i]]))),
    index,
  }
  const crossing = puzzle.runs.find((w) => w !== run && path(w).some((k) => path(run).includes(k)))!
  const joint = path(run).find((k) => path(crossing).includes(k))!
  function set(i: number) {
    const url = new URL(location.href)
    url.searchParams.set('stage', stages[i].toLowerCase())
    history.replaceState(history.state, '', url)
    change(i)
  }
  function jump(i: number) {
    const row = rows.current[i]
    if (!row) return
    set(i)
    if (i === 0) window.scrollTo(0, 0)
    else
      window.scrollBy(
        0,
        row.getBoundingClientRect().top -
          (wide ? head.current!.getBoundingClientRect().bottom + 22 : 68),
      )
  }
  useLayoutEffect(() => {
    const mq = matchMedia('(min-width: 901px) and (min-height: 690px)')
    const size = () => resize(mq.matches)
    mq.addEventListener('change', size)
    if (history.state?.y) window.scrollTo(0, history.state.y)
    else if (stageURL()) jump(stageURL())
    return () => mq.removeEventListener('change', size)
  }, [wide])
  useEffect(() => {
    function scroll() {
      const y = wide
        ? head.current!.getBoundingClientRect().bottom + Math.min(173, innerHeight * 0.2)
        : innerHeight * 0.32
      const current = rows.current.reduce(
        (n, el, i) => (el && el.getBoundingClientRect().top <= y ? i : n),
        0,
      )
      if (current !== stageURL()) set(current)
    }
    window.addEventListener('scroll', scroll, { passive: true })
    return () => window.removeEventListener('scroll', scroll)
  }, [wide])
  useLayoutEffect(() => {
    const direction = stage >= previous.current ? 1 : -1
    previous.current = stage
    const el = image.current
    if (!el || reduced()) return
    for (const a of el.getAnimations({ subtree: true })) if (a.id === 'entry') a.cancel()
    const selection = rows.current[stage]?.querySelector('u,.selected,blockquote')
    selection?.animate(
      [
        { opacity: 0.2, translate: '0 ' + direction * 9 + 'px' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 225, easing: 'ease-out' },
    )
    for (const glyph of el.querySelectorAll<SVGGElement>('.glyph')) {
      const group = glyph.parentElement?.getAttribute('transform') || ''
      const active = path(run).some((k) => group.includes('(' + k + ')'))
      const partner = path(crossing).some((k) => group.includes('(' + k + ')'))
      const delta = direction * (active ? 0.44 : partner ? 0.85 : 0.26)
      const anim = glyph.animate(
        [
          {
            opacity: 0,
            translate: run.d === Number(active) ? '0 ' + delta + 'px' : delta + 'px 0',
          },
          { opacity: 1, translate: '0 0' },
        ],
        {
          duration: 270,
          delay: active ? 0 : partner ? 42 : 125 + (group.charCodeAt(10) % 4) * 38,
          fill: 'backwards',
          easing: 'ease-out',
        },
      )
      anim.id = 'entry'
    }
  }, [stage, term])
  function tabs() {
    return (
      <div className="choices">
        {['ORBIT', 'MOON', 'GRAVITY'].map((k) => (
          <button key={k} aria-pressed={term === k} onClick={() => select(k)}>
            {k}
          </button>
        ))}
      </div>
    )
  }
  function diagram(i: number) {
    if (i === 4) return <Practice key={term} p={puzzle} index={index} />
    return (
      <div className="illustration">
        <div className="diagram">
          <Grid p={puzzle} g={game} show={i === 3} />
        </div>
        <p>
          <b>{label(run)}</b>　{t.clue}
        </p>
      </div>
    )
  }
  const orbit = example.trace.find((t) => t.key === 'ORBIT')!
  const parts = t.clean.split(new RegExp('(' + term + ')', 'i'))
  return (
    <div className="journey">
      <div className="storyFlow">
        <div className="storyHead" ref={head}>
          <div className="headline">
            <div>
              <h1 tabIndex={-1}>How it works</h1>
              <p>See how a paragraph becomes a playable crossword.</p>
            </div>
            <div className="choices">
              <button className="under" onClick={make}>
                Make your own
              </button>
              <button className="primary" onClick={() => jump(4)}>
                Play this example ↘
              </button>
            </div>
          </div>
          <div
            className="stages"
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault()
                jump(stage + (e.key === 'ArrowRight' ? 1 : -1))
              }
            }}
          >
            <div>
              {stages.map((s, i) => (
                <button
                  key={s}
                  aria-current={stage === i ? 'step' : undefined}
                  onClick={() => jump(i)}
                >
                  {s}
                </button>
              ))}
              <i style={{ transform: 'translateX(' + stage * 100 + '%)' }} />
            </div>
            <div className="choices">
              <button disabled={!stage} onClick={() => jump(stage - 1)}>
                ← Previous
              </button>
              <button disabled={stage === 4} onClick={() => jump(stage + 1)}>
                Next →
              </button>
            </div>
          </div>
        </div>
        <div className="story">
          <div>
            {stages.map((s, i) => (
              <section
                className="step"
                key={s}
                ref={(el) => {
                  rows.current[i] = el
                }}
              >
                <h2>{captions[i]}</h2>
                {i === 0 && (
                  <>
                    <p>Keep the fact and set aside the footnote.</p>
                    <blockquote>
                      {parts[0]}
                      <u>{parts[1]}</u>
                      {parts[2]}
                      {t.raw.includes('[1]') && <span className={raw ? '' : 'fadeNote'}>[1]</span>}
                    </blockquote>
                    <button className="under" onClick={() => compare(!raw)}>
                      {raw ? 'Show cleaned text' : 'Show original'}
                    </button>
                    {raw && (
                      <p>
                        {example.trace
                          .filter((x) => x.key !== term)
                          .map((x) => x.raw.trim())
                          .join(' ')}{' '}
                        Nebula: Important association
                      </p>
                    )}
                  </>
                )}
                {i === 0 && (
                  <details>
                    <summary>Compare input formats</summary>
                    <Formats />
                  </details>
                )}
                {i === 1 && (
                  <>
                    <p>Nine of ten notes gave us a clue we could use.</p>
                    <div className="ranking">
                      {example.trace.map((x, j) => (
                        <span key={x.key} className={term === x.key ? 'selected' : ''}>
                          {j + 1}　{x.key}
                        </span>
                      ))}
                    </div>
                    <p>
                      <s>NEBULA</s>　“Important association” gives you nothing specific to recall.
                    </p>
                  </>
                )}
                {i === 2 && (
                  <>
                    <p>Remove the words that give another answer away.</p>
                    <blockquote>
                      <s>{orbit.conflict}</s>
                      <br />↓<br />
                      {orbit.clue}
                    </blockquote>
                    <details>
                      <summary>Why?</summary>
                      <p>
                        “Sky” has its own clue. The shorter version keeps the meaning of “
                        {orbit.clean}”
                      </p>
                    </details>
                    {term !== 'ORBIT' && (
                      <p>
                        {t.key} needed no repair. “{t.clean}”
                      </p>
                    )}
                  </>
                )}
                {i === 3 && (
                  <>
                    <p>
                      {term} and {crossing.key} share the letter {cells(puzzle.runs)[joint]}.
                    </p>
                    <div className="comparison">
                      {[attempt, puzzle].map((p, j) => (
                        <figure key={j}>
                          <Grid p={p} show />
                          <figcaption>
                            {j ? 'Best found' : 'First'} · {p.runs.length}/{p.target} words
                            <br />
                            {j ? example.final : example.initial} crossings
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                    <p>
                      Both layouts fit nine answers. The second gives you one more crossing.{' '}
                      <a href="#search-demo">Explore a 15-word search ↓</a>
                    </p>
                  </>
                )}
                {i === 4 && (
                  <>
                    <p>
                      Type the answer to {label(run)}, or tap a crossing to turn. This puzzle is
                      yours to experiment with.
                    </p>
                    <button className="under" onClick={() => jump(0)}>
                      ↑ Return to walkthrough
                    </button>
                  </>
                )}
                {!wide && (
                  <div className="inlineArt" ref={stage === i ? image : null}>
                    <small>Recorded example</small>
                    {tabs()}
                    {diagram(i)}
                  </div>
                )}
                <details>
                  <summary>Engineering details</summary>
                  <p>{engineering[i]}</p>
                  <p>
                    Recorded example · local rules run in your browser so notes stay on your device.
                    No AI service receives the text.
                  </p>
                </details>
                {!wide && (
                  <div className="inlineNav">
                    {i > 0 && <button onClick={() => jump(i - 1)}>← {stages[i - 1]}</button>}
                    {i < 4 && <button onClick={() => jump(i + 1)}>{stages[i + 1]} →</button>}
                  </div>
                )}
              </section>
            ))}
          </div>
          {wide && (
            <div className="scene" ref={image}>
              <div className="sceneTop">
                <small>Recorded example</small>
                {tabs()}
              </div>
              {diagram(stage)}
            </div>
          )}
        </div>
      </div>
      <SearchView />
      <Measurements />
    </div>
  )
}
