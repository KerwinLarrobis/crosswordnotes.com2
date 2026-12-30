import { useRef, useState } from 'react'
import { Grid } from './atlas.tsx'
import { path, label, type Puzzle } from './contracts.ts'
import { act, start, result, settings } from './play.ts'
export function Practice({ p, index = 0 }: { p: Puzzle; index?: number }) {
  const [game, set] = useState(() => ({ ...start(p, 'Practice'), index }))
  const [status, say] = useState(''),
    input = useRef<HTMLInputElement>(null)
  const run = p.runs[game.index]
  function move(key: string) {
    say(/^(?:check|reveal)/.test(key) ? result(game, key) : '')
    set((g) => act(g, key, { ...settings, jump: false }))
    input.current?.focus({ preventScroll: true })
  }
  return (
    <div className="practice">
      <div className="diagram">
        <Grid p={p} g={game} click={(k) => move('cell:' + k)} />
        <input
          ref={input}
          aria-label="Type practice letters"
          className="practiceInput"
          autoComplete="off"
          value=""
          onChange={(e) => {
            for (const c of e.target.value) if (/[a-z]/i.test(c)) move(c)
          }}
          onKeyDown={(e) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return
            if (/^(?: |Backspace|Delete|Arrow\w+|[a-z])$/i.test(e.key)) {
              e.preventDefault()
              move(e.key)
            }
          }}
        />
      </div>
      <p>
        <b>{label(run)}</b>　{run.clue} (
        {run.answer
          .split(' ')
          .map((s) => s.length)
          .join(', ')}
        )
      </p>
      <div className="choices">
        <button onClick={() => input.current?.focus({ preventScroll: true })}>Type</button>
        <button
          onClick={() => {
            const crossing = path(run).find((k) =>
              p.runs.some((w) => w !== run && path(w).includes(k)),
            )!
            if (p.runs.filter((w) => path(w).includes(path(run)[game.pos])).length > 1) move(' ')
            else {
              move('cell:' + crossing)
              move(' ')
            }
          }}
        >
          Switch direction
        </button>
        <button onClick={() => move('check word')}>Check</button>
        <button onClick={() => move('reveal word')}>Reveal</button>
        <button onClick={() => move('next')}>Next clue</button>
      </div>
      <small role="status">{status || 'Select a square and type.'}</small>
    </div>
  )
}
