import { useState } from 'react'
import { frames, inputs } from './replay.ts'
export function Formats() {
  const [i, choose] = useState(0),
    e = inputs[i]
  return (
    <div className="compareInput">
      <div className="choices">
        {['Paragraph', 'Word list', 'Words + clues'].map((s, j) => (
          <button key={s} aria-pressed={i === j} onClick={() => choose(j)}>
            {s}
          </button>
        ))}
      </div>
      <div key={i}>
        <p>{e.sample}</p>
        <small>{['From the passage', 'From the local dictionary', 'Your original clue'][i]}</small>
        <p>
          <b>{e.answer.toUpperCase()}</b>　{e.clue}
        </p>
      </div>
    </div>
  )
}
export function SearchView() {
  const [i, seek] = useState(0),
    f = frames[i]
  const unit = 100 / Math.max(f.width, f.height)
  const prev = frames[Math.max(0, i - 1)],
    arrivals = prev.absent.filter((k) => !f.absent.includes(k))
  return (
    <section className="searchDemo" id="search-demo">
      <div>
        <small>Recorded search · 15 words</small>
        <h2>One list, different grids</h2>
        <p>
          Move through the layouts the search kept. Each step is a real improvement in fit or in the
          balance between crossings and space.
        </p>
        <div className="choices">
          <button aria-pressed={i === 0} onClick={() => seek(0)}>
            First layout
          </button>
          <button aria-pressed={i === frames.length - 1} onClick={() => seek(frames.length - 1)}>
            Best found
          </button>
        </div>
        <input
          type="range"
          aria-label="Search checkpoint"
          min="0"
          max={frames.length - 1}
          value={i}
          onChange={(e) => seek(+e.target.value)}
        />
        <div className="stepButtons">
          <button disabled={!i} onClick={() => seek(i - 1)}>
            ← Earlier
          </button>
          <span>
            {i + 1} / {frames.length}
          </span>
          <button disabled={i === frames.length - 1} onClick={() => seek(i + 1)}>
            Later →
          </button>
        </div>
        <p aria-live="polite">
          {f.placed} of 15 placed · {f.crossings} crossings
          <br />
          {f.width} × {f.height} · {Math.round(f.density * 100)}% occupied · {f.ms} ms
        </p>
        <p>
          {f.absent.length
            ? f.absent[0] +
              ' could not join this layout. A different start gives it another chance.'
            : arrivals.length
              ? arrivals[0] + ' fits now, along with ' + (arrivals.length - 1) + ' other arrivals.'
              : 'All words fit. The search can trade a crossing for a smaller rectangle.'}
        </p>
        <details>
          <summary>Engineering details</summary>
          <p>
            I index letters to find groups that can connect. A shared letter gives two words a
            chance to cross. The search checks their neighbors and endpoints before placing either
            word. It keeps alternative placements, revisits earlier choices and tries new starting
            words. A separate scan checks the completed grid.
          </p>
          <p>
            Seed 7 · start {f.iteration} · {f.work.toLocaleString('en')} candidate checks. Time is
            cumulative layout time in a single Node 24 run, excluding dictionary loading.
            Checkpoints are spaced by improvement, not time. The heuristic has no guarantee of
            optimality.
          </p>
        </details>
      </div>
      <div className="replay" aria-label="Recorded crossword arrangement">
        {f.words.flatMap((w) =>
          Array.from(w.key).map((c, j) => (
            <span
              key={w.key + j}
              title={w.key}
              className={arrivals.includes(w.key) ? 'arrived' : ''}
              style={{
                width: unit + '%',
                height: unit + '%',
                left: 50 + (w.x + j * (1 - w.d) - f.width / 2) * unit + '%',
                top: 50 + (w.y + j * w.d - f.height / 2) * unit + '%',
                fontSize: unit * 0.58 + 'cqw',
              }}
            >
              {c}
            </span>
          )),
        )}
      </div>
    </section>
  )
}
