import { useState } from 'react'
import { modes, type Mode, type Term } from './input.ts'
import { type Puzzle, spell } from './contracts.ts'
const descriptions: Record<Mode, string> = {
  Auto: "Paste your material and we'll identify the best way to turn it into a crossword.",
  Notes:
    "Paste paragraphs, articles or class notes. We'll identify important concepts and write clues using your material.",
  List: "You choose the answers. We'll write the clues.",
  Pairs: "Provide your own words and clues, and we'll arrange them into a crossword.",
}
export function ModeBar({
  mode,
  select,
  open,
}: {
  mode: Mode
  select: (m: Mode) => void
  open: () => void
}) {
  const options = Object.keys(modes) as Mode[]
  return (
    <div className="modeBar">
      <div className="modeTabs" role="group" aria-label="Input format">
        {options.map((m) => (
          <button key={m} aria-current={mode === m} onClick={() => select(m)}>
            {modes[m]}
          </button>
        ))}
        <i style={{ transform: 'translateX(' + 100 * options.indexOf(mode) + '%)' }} />
      </div>
      <div className="modeCopy">
        <span key={mode}>{descriptions[mode]}</span> <button onClick={open}>See examples</button>
      </div>
    </div>
  )
}
export function Examples() {
  return (
    <>
      {(Object.keys(modes) as Mode[]).map((k, i) => (
        <div key={k}>
          <h3>{modes[k]}</h3>
          <p>{descriptions[k]}</p>
          <blockquote>
            {
              [
                'A paragraph followed by a glossary or a bulleted list.',
                'A dam holds back water. The reservoir stores water for dry seasons.',
                'Rain gauge, thermometer, barometer',
                'Cirrus — A thin, wispy cloud',
              ][i]
            }
          </blockquote>
        </div>
      ))}
      <p>
        For phrases, put one answer per line. Separate clues with a colon, a spaced dash or a tab.
        Include a Term and Definition header for spreadsheet columns.
      </p>
      <p>
        Word lists use a local dictionary downloaded on demand (4.1 MB). Check the meaning before
        studying.{' '}
        <a href="/lex/LICENSE.txt" target="_blank" rel="noreferrer">
          WordNet license ↗
        </a>
      </p>
    </>
  )
}
export function Inventory({
  terms,
  report,
  apply,
}: {
  terms: Term[]
  report: Puzzle | null
  apply: (terms: Term[]) => void
}) {
  const [rows, edit] = useState(terms),
    [page, go] = useState(0),
    [query, find] = useState('')
  const found = rows
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.answer.toLowerCase().includes(query.toLowerCase()))
  const entries = new Map(
    [...(report?.runs || []), ...(report?.cards || [])].map((e) => [e.key, e]),
  )
  function patch(i: number, t: Term) {
    edit(rows.map((v, j) => (i === j ? t : v)))
  }
  return (
    <>
      <p>Correct phrases or add a clue. Applying edits updates these lines in your draft.</p>
      <input
        className="termSearch"
        placeholder="Find an answer"
        aria-label="Find an answer"
        value={query}
        onChange={(e) => {
          find(e.target.value)
          go(0)
        }}
      />
      {found.slice(page * 25, page * 25 + 25).map(({ t, i }) => {
        const e = entries.get(spell(t.answer))
        return (
          <div className="termRow" key={i}>
            <input
              aria-label={'Answer ' + (i + 1)}
              value={t.answer}
              onChange={(ev) => patch(i, { ...t, answer: ev.target.value })}
            />
            <input
              aria-label={'Clue ' + (i + 1)}
              value={t.clue}
              placeholder={e?.clue || 'Add a clue'}
              onChange={(ev) => patch(i, { ...t, clue: ev.target.value })}
            />
            <button
              aria-label={'Remove ' + t.answer}
              onClick={() => edit(rows.filter((_, j) => i !== j))}
            >
              ×
            </button>
            {(t.problem || e?.sense) && <small>{t.problem || e?.sense}</small>}
          </div>
        )
      })}
      <div className="inventoryActions">
        <button disabled={!page} onClick={() => go(page - 1)}>
          ←
        </button>
        <span>
          {page + 1} / {Math.max(1, Math.ceil(found.length / 25))}
        </span>
        <button disabled={(page + 1) * 25 >= found.length} onClick={() => go(page + 1)}>
          →
        </button>
        <button className="primary" onClick={() => apply(rows)}>
          Apply edits
        </button>
      </div>
    </>
  )
}
