import { lazy, Suspense, useState } from 'react'
const Journey = lazy(() => import('./journey.tsx'))
import { defaults, limits } from './contracts.ts'
import { generate, extract } from './engine.ts'
import { Practice } from './practice.tsx'
import './reading.css'
import { Appearance } from './appearance.tsx'
import { links } from './routes.ts'
const contact = <a href="mailto:kerwinjrlarrobis@gmail.com">kerwinjrlarrobis@gmail.com</a>
const pairs = [
  [
    'Name the subject',
    'Mercury: Closest planet to the Sun',
    'Mercury: Metal that is liquid at room temperature',
    'The same word has two meanings. Keep the one you want to study.',
  ],
  [
    'Give the word a job',
    'Caliper',
    'Caliper: Tool for measuring the diameter of a pipe',
    'A name alone may have no local clue. Its use gives you something to recall.',
  ],
  [
    'Keep the useful fact',
    'A prism is a transparent solid that separates light into colors.[12][15]',
    'Prism: Transparent solid that separates light into colors',
    'Citation numbers add no information here. A short definition keeps the fact easy to check.',
  ],
]
function Tips() {
  const [which, select] = useState(0),
    [after, flip] = useState(true),
    [text, edit] = useState<string | null>(null)
  const pair = pairs[which],
    notes = pair[after ? 2 : 1]
  const example = (s: string) =>
    extract([{ label: 'Practice', text: s }]).pool[0]?.clue || 'No supported clue yet'
  return (
    <div className="spread">
      <div>
        <h2>One fact at a time</h2>
        <p>
          Use one line per phrase in Word list. If a term has several meanings, add related words or
          switch to Words + clues to define it yourself.
        </p>
        <p>Try changing a single line and compare the clues.</p>
        {pairs.map(([title], i) => (
          <button
            key={title}
            className="topic"
            aria-current={which === i}
            onClick={() => {
              select(i)
              flip(true)
              edit(null)
            }}
          >
            {title} <span>↗</span>
          </button>
        ))}
      </div>
      <div className="ruled">
        <div className="choices">
          <button
            aria-pressed={!after}
            onClick={() => {
              flip(false)
              edit(null)
            }}
          >
            {which ? 'Before' : 'Planet'}
          </button>
          <button
            aria-pressed={after}
            onClick={() => {
              flip(true)
              edit(null)
            }}
          >
            {which ? 'After' : 'Element'}
          </button>
        </div>
        <blockquote key={notes}>{notes}</blockquote>
        <small>Generated clue</small>
        <h3>{example(notes)}</h3>
        <p>{pair[3]}</p>
        <button className="under" onClick={() => edit(notes)}>
          Try example ↗
        </button>
        {text !== null && (
          <label>
            Scratchpad · separate from your draft
            <textarea
              autoFocus
              value={text}
              onChange={(e) => edit(e.target.value)}
              maxLength={240}
            />
            {example(text)}
          </label>
        )}
      </div>
    </div>
  )
}
function Tiles() {
  return (
    <div className="tiles" aria-label="New York in seven squares">
      {Array.from('NEWYORK', (char, i) => (
        <span key={i}>{char}</span>
      ))}
    </div>
  )
}
function Personal() {
  const [p] = useState(() =>
    generate(
      [
        {
          label: 'About',
          text: 'Kerwin: My first name\nFlorida: The state in my university’s name\nNotes: What you paste here',
        },
      ],
      { ...defaults, count: 3 },
    ),
  )
  return <Practice p={p} />
}
function Lesson() {
  const [p] = useState(() =>
    generate([
      {
        label: 'Practice',
        text: 'New York: State that contains Manhattan\nYak: Shaggy animal of the Himalayas',
      },
    ]),
  )
  return (
    <div className="spread lesson">
      <div>
        <ol>
          <li>Paste your notes or upload a file.</li>
          <li>Choose a format and answer count.</li>
          <li>Pick a clue and type.</li>
        </ol>
        <p>Across goes right. Down goes down. Tap the selected crossing to change direction.</p>
        <Tiles />
        <p>
          NEW YORK (3, 4) uses seven squares. Spaces, periods, apostrophes, hyphens and accents drop
          out. The grid uses A–Z.
        </p>
        <details>
          <summary>Formats and collections</summary>
          <p>
            Detect reads the structure of each section. Use Notes for paragraphs, Word list for
            exact answers or Words + clues for your own definitions. Put phrases on separate lines.
            Notes starts at 20. Lists use all terms up to {limits.max} unless you set a count.
            Create a collection for larger lists, then open Part to switch puzzles. Review any
            missing clues before you start.
          </p>
        </details>
        <details>
          <summary>TXT, text-based PDF, DOCX and PPTX · limits</summary>
          <p>
            TXT, text-based PDF, DOCX or PPTX up to {limits.bytes / 1e6} MB. Choose {limits.min}–
            {limits.max} answers from up to {limits.characters.toLocaleString('en')} characters.
            Lists support up to {limits.inventory} entries. Files can contain {limits.sections}{' '}
            sections and {limits.extracted.toLocaleString('en')} extracted characters. Keep lines
            under {limits.line.toLocaleString('en')} characters.
          </p>
        </details>
        <details>
          <summary>Keyboard and assistance</summary>
          <p>
            In a puzzle, use the arrow keys to move, Space to turn at a crossing and Tab or Enter
            for another clue. Shift reverses the order. Escape leaves typing mode. Checking mistakes
            and revealing letters count as help even after Undo.
          </p>
        </details>
      </div>
      <div className="ruled">
        <small>Practice here · your puzzle stays separate</small>
        <Practice p={p} index={p.runs.findIndex((r) => r.key === 'NEWYORK')} />
      </div>
    </div>
  )
}
type Props = {
  route: string
  visit: (url: string) => void
  leave: () => void
  solving: boolean
  title: string
  available: boolean
  excerpts: boolean
  download: () => void
  erase: () => void
}
export function Reader({
  route,
  visit,
  leave,
  solving,
  title,
  available,
  excerpts,
  download,
  erase,
}: Props) {
  function link(url: string, text = links[url]) {
    return (
      <a
        key={url}
        href={url}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
          e.preventDefault()
          if (url !== route) visit(url)
          else window.scrollTo(0, 0)
        }}
      >
        {text}
      </a>
    )
  }
  const sections =
    route === '/privacy'
      ? ['Processing', 'Storage', 'Copies']
      : route === '/terms'
        ? ['Your material', 'Accuracy', 'Availability']
        : []
  return (
    <main className="reader">
      <div className="mast">
        {link('/', 'Crossword Notes')}
        <div>
          {Object.keys(links)
            .slice(0, 3)
            .map((u) => link(u))}
        </div>
        <Appearance />
        <button onClick={leave}>← {solving ? 'Return to puzzle' : 'Back to notes'}</button>
      </div>
      <div key={route} className="reading">
        {route === '/how-it-works' ? (
          <Suspense fallback={<h1 tabIndex={-1}>How it works</h1>}>
            <Journey make={() => visit('/')} />
          </Suspense>
        ) : (
          <>
            <h1 tabIndex={-1}>{links[route] || 'Page unavailable'}</h1>
            {route === '/how-to-play' && <Lesson />}
            {route === '/tips' && <Tips />}
            {route === '/about' && (
              <div className="spread">
                <div>
                  <h2>From reading to recall</h2>
                  <p>
                    I’m Kerwin Larrobis Jr., a computer science student at the University of
                    Florida. I built Crossword Notes because I wanted to study from my own notes. I
                    like that one letter you remember can help you find a word you’ve forgotten.
                  </p>
                  <p>{link('/how-it-works', 'Follow a clue from notes to grid →')}</p>
                  <p>
                    <a href="https://kerwinlarrobisjr.com/">Portfolio ↗</a> ·{' '}
                    <a href="https://github.com/KerwinLarrobis">GitHub ↗</a> ·{' '}
                    <a href="https://www.linkedin.com/in/kerwin-larrobis/">LinkedIn ↗</a>
                    <br />
                    {contact}
                  </p>
                </div>
                <div className="ruled">
                  <small>Three clues about me and this project</small>
                  <Personal />
                </div>
              </div>
            )}
            {!!sections.length && (
              <div className="spread">
                <div className="contents">
                  {sections.map((s, i) => (
                    <a key={s} href={'#part-' + i}>
                      {s} ↓
                    </a>
                  ))}
                </div>
                <article>
                  {sections.map((s, i) => (
                    <section key={s} id={'part-' + i}>
                      <h2>{s}</h2>
                      {route === '/privacy' ? (
                        [
                          <>
                            <div className="flow">Notes　→　Browser　→　Puzzle</div>
                            <p>
                              Your browser reads files and builds clues locally. It requests the app
                              and its assets, including the same compressed dictionary for all word
                              lists, from the host. The host receives ordinary request information.
                              The app sends no notes and uses no analytics. New visits, document
                              readers and dictionary lookups may need a connection to load their
                              files.
                            </p>
                          </>,
                          <p>
                            Reloading clears the draft. The current puzzle or collection, titles,
                            answers, clues, progress and preferences stay in this browser. Source
                            excerpts are optional. Clues can still contain private text. Saves
                            expire seven days after their last update and are removed on the next
                            open. Appearance and motion preferences stay until cleared.{' '}
                            {link('/local-data', 'Manage local data →')}
                          </p>,
                          <p>
                            Exported files include answers, clues, title and positions. They omit
                            excerpts, progress, unused cards and preferences. Printed keys contain
                            solutions. Clearing this site leaves those copies in your hands.
                          </p>,
                        ][i]
                      ) : (
                        <p>
                          {
                            [
                              'Use only notes and files you are entitled to process. Check your right to share material before distributing puzzles.',
                              'Use this for study. Check clues against the original before relying on them. Extraction can introduce mistakes, ambiguity or omissions.',
                              'Browser data can expire or be cleared. Keep your original study materials and export important puzzles.',
                            ][i]
                          }
                        </p>
                      )}
                    </section>
                  ))}
                  <p>Questions? {contact}</p>
                </article>
              </div>
            )}
            {route === '/local-data' && (
              <article className="column">
                <h2>{available ? title : 'Storage unavailable'}</h2>
                <p>
                  {available
                    ? 'This browser saves one puzzle or collection, its progress and your settings. The save expires seven days after the last update and is removed on the next visit. Appearance and motion preferences stay until cleared.'
                    : 'Changes last only in this tab.'}
                </p>
                <p>
                  Your notes draft disappears when you reload. Saving source excerpts is{' '}
                  {excerpts ? 'on' : 'off'}. Motion follows the page URL.
                </p>
                <p>
                  Export covers the active part only. It includes the saved title, answers, clues
                  and layout. It leaves out your draft, source excerpts, progress, settings and
                  unused cards.
                </p>
                <button className="primary" onClick={download}>
                  Export saved puzzle ↓
                </button>
                <p>
                  Erasing clears the puzzle, preferences and current draft here. Downloaded files
                  stay on your device.
                </p>
                <button className="under" onClick={erase}>
                  Erase local data
                </button>
              </article>
            )}
          </>
        )}
      </div>
      <footer>{Object.keys(links).map((u) => link(u))}</footer>
    </main>
  )
}
