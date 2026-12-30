import {
  memo,
  useMemo,
  useCallback,
  useRef,
  useState,
  useLayoutEffect,
  type Dispatch,
  type SetStateAction,
} from 'react'
import {
  ArrowRight,
  Delete,
  ChevronLeft,
  ChevronRight,
  Undo2,
  Redo2,
  Pencil,
  Check,
  Eye,
  Settings2,
  Printer,
  BookOpen,
  Ellipsis,
  Pause,
  Play,
  List,
} from 'lucide-react'
import { cells, label, path, type Puzzle, spell } from './contracts.ts'
import { Grid } from './atlas.tsx'
export { Grid }
import { act, done, settings, type Game } from './play.ts'
export function Board({
  g,
  set,
  opt,
  modal,
  announce,
}: {
  g: Game
  set: Dispatch<SetStateAction<Game>>
  opt: typeof settings
  announce: (s: string) => void
  modal: (s: string) => void
}) {
  const rs = g.p.runs,
    r = rs[g.index],
    paths = useMemo(() => rs.map(path), [rs]),
    ps = paths[g.index],
    at = ps[g.pos],
    answer = useMemo(() => cells(rs), [rs]),
    finished = done(g)
  const [virtual, setVirtual] = useState(
    () => matchMedia('(max-width:800px) and (min-height:625px)').matches,
  )
  useLayoutEffect(() => {
    const media = matchMedia('(max-width:800px) and (min-height:625px)')
    function sync() {
      setVirtual(media.matches)
    }
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const ref = useRef<HTMLInputElement>(null),
    list = useRef<HTMLButtonElement>(null),
    composing = useRef(false)
  const linear = opt.linear,
    [mode, setMode] = useState(false),
    [drawer, setDrawer] = useState(false)
  const [split, resize] = useState(49),
    [sheet, lift] = useState(40),
    [expanded, expand] = useState(false)
  const moving = useRef<{ start: number; value: number; extent: number; expand: boolean } | null>(
    null,
  )
  const separator = (desktop: boolean) => {
    const value = desktop ? split : sheet,
      min = desktop ? 32 : 24,
      max = desktop ? 76 : 70
    function adjust(n: number) {
      ;(desktop ? resize : lift)(Math.max(min, Math.min(max, n)))
    }
    return (
      <div
        role="separator"
        className={desktop ? 'grip' : 'sheetGrip'}
        tabIndex={0}
        aria-label={desktop ? 'Board width' : 'Clue sheet height'}
        aria-orientation={desktop ? 'vertical' : 'horizontal'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value)}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight', 'Home', 'End'].includes(e.key))
            return
          e.preventDefault()
          adjust(
            e.key === 'Home'
              ? min
              : e.key === 'End'
                ? max
                : value + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 4 : -4),
          )
        }}
        onPointerDown={(e) => {
          if (e.button) return
          const a = e.currentTarget.closest('.solver')!.getBoundingClientRect()
          moving.current = {
            start: desktop ? e.clientX : e.clientY,
            value,
            extent: desktop ? a.width : a.height,
            expand: false,
          }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = moving.current
          if (!d) return
          const next =
            d.value + (100 * (desktop ? e.clientX - d.start : d.start - e.clientY)) / d.extent
          if (!desktop && expanded && next > d.value + 2) expand(false)
          adjust(next)
          d.expand = desktop ? next > 79 : next < 19
        }}
        onPointerUp={() => {
          const d = moving.current
          if (d?.expand) {
            adjust(d.value)
            expand(true)
            focus()
          }
          moving.current = null
        }}
        onPointerCancel={() => (moving.current = null)}
      />
    )
  }
  useLayoutEffect(() => {
    if (!expanded) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) expand(false)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [expanded])
  const reverse = useRef(false)
  const jump = useRef(false)
  const issue = (key: string) => {
    announce('')
    reverse.current = key === 'prev'
    jump.current = key.startsWith('clue:') || key.startsWith('cell:')
    set((old) => act(old, key, opt))
  }
  function focus() {
    ref.current?.focus({ preventScroll: true })
    setMode(true)
  }
  const move = useCallback(
    (k: string) => {
      issue(k)
      focus()
    },
    [set, opt],
  )
  function paste(value: string) {
    announce('')
    const s = spell(value).replace(/[^A-Z]/g, '')
    if (!s) return
    set((old) => {
      let next = old
      const full = s.length === ps.length,
        start = full ? 0 : old.pos
      for (const [i, c] of Array.from(s.slice(0, ps.length - start)).entries())
        next = act({ ...next, pos: start + i }, c, { ...opt, skip: false, jump: false })
      return {
        ...next,
        past: [...old.past.slice(-79), { values: old.values, marks: old.marks, wrong: old.wrong }],
      }
    })
  }
  useLayoutEffect(() => {
    const el = list.current,
      parent =
        el?.parentElement && getComputedStyle(el.parentElement).overflowY === 'visible'
          ? el.closest<HTMLElement>('.clues')
          : el?.parentElement
    if (!el || !parent) return
    const delta = el.getBoundingClientRect().top - parent.getBoundingClientRect().top
    if (delta < 0 || delta + el.offsetHeight > parent.clientHeight) parent.scrollTop += delta - 30
  }, [g.index, drawer])
  useLayoutEffect(() => {
    ref.current?.focus({ preventScroll: true })
    const viewport = window.visualViewport
    function size() {
      document.documentElement.style.setProperty('--vh', (viewport?.height || innerHeight) + 'px')
    }
    size()
    viewport?.addEventListener('resize', size)
    return () => {
      viewport?.removeEventListener('resize', size)
      document.documentElement.style.removeProperty('--vh')
    }
  }, [])
  const [x, y] = at.split(',').map(Number)
  const strip = (
    <div className="strip">
      <button aria-label="Previous clue" onClick={() => move('prev')}>
        <ChevronLeft />
      </button>
      <div aria-live="polite">
        <b>{label(r)}</b>{' '}
        <span
          key={r.key}
          className={jump.current ? 'track jump' : reverse.current ? 'track reverse' : 'track'}
        >
          {r.clue}{' '}
          <small>
            (
            {r.answer
              .split(/[ -]/)
              .map((w) => spell(w).length)
              .join(', ')}
            )
          </small>
        </span>
      </div>
      <button aria-label="Next clue" onClick={() => move('next')}>
        <ChevronRight />
      </button>
    </div>
  )
  const input = (
    <input
      ref={ref}
      className="capture"
      enterKeyHint="next"
      inputMode={!opt.native && virtual && !finished && !drawer ? 'none' : 'text'}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      autoCapitalize="characters"
      aria-label={
        label(r) +
        ', row ' +
        (y + 1) +
        ', column ' +
        (x + 1) +
        ', ' +
        (g.values[at] || 'empty') +
        ', ' +
        r.clue
      }
      onFocus={() => setMode(true)}
      onBlur={() => setMode(false)}
      onCompositionStart={() => (composing.current = true)}
      onCompositionEnd={(e) => {
        composing.current = false
        paste(e.currentTarget.value)
        e.currentTarget.value = ''
      }}
      onBeforeInput={(e) => {
        const t = (e.nativeEvent as InputEvent).inputType
        if (t === 'deleteContentBackward') {
          e.preventDefault()
          issue('Backspace')
        }
      }}
      onPaste={(e) => {
        e.preventDefault()
        paste(e.clipboardData.getData('text'))
      }}
      onInput={(e) => {
        if (!composing.current) {
          const s = e.currentTarget.value
          e.currentTarget.value = ''
          if (s.length === 1) issue(s)
          else paste(s)
        }
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || composing.current || e.altKey) return
        let k = e.key
        if (e.metaKey || e.ctrlKey) {
          if (k.toLowerCase() !== 'z') return
          k = e.shiftKey ? 'redo' : 'undo'
        }
        if (k === 'Escape') {
          setMode(false)
          return
        }
        if (k === 'Tab' && !mode) return
        if (k === 'Tab' || k === 'Enter') k = e.shiftKey ? 'prev' : 'next'
        if (/^(?:[A-Za-z ]|Backspace|Delete|Arrow\w+|prev|next|undo|redo)$/.test(k)) {
          e.preventDefault()
          issue(k)
        }
      }}
    />
  )
  const filled = paths.map((keys) => (keys.every((k) => g.values[k]) ? '1' : '0')).join('')
  const clues = useMemo(
    () => (
      <div className={'clues ' + (rs.length <= 5 ? 'few ' : '') + (drawer ? 'shown' : '')}>
        {[0, 1].map((d) => (
          <section key={d}>
            <h3>{d ? 'Down' : 'Across'}</h3>
            <div>
              {rs.map(
                (w, i) =>
                  w.d === d && (
                    <button
                      ref={w === r ? list : null}
                      key={i}
                      className={
                        (w === r ? 'selected' : '') + (filled[i] === '1' ? ' complete' : '')
                      }
                      onClick={() => {
                        move('clue:' + i)
                        if (drawer) lift(40)
                        setDrawer(false)
                      }}
                    >
                      <b>{w.n}</b>
                      <span>{w.clue}</span>
                    </button>
                  ),
              )}
            </div>
          </section>
        ))}
      </div>
    ),
    [rs, r, filled, drawer, move],
  )
  return (
    <>
      <>
        <div className="tools">
          <button title="Undo" disabled={!g.past.length} onClick={() => move('undo')}>
            <Undo2 />
          </button>
          <button title="Redo" disabled={!g.future.length} onClick={() => move('redo')}>
            <Redo2 />
          </button>
          <button
            aria-label="Pencil"
            className="pencilToggle"
            aria-pressed={g.pencil}
            onClick={() => set({ ...g, pencil: !g.pencil })}
          >
            <Pencil /> Pencil
          </button>
          <button aria-label="Check" onClick={() => modal('Check')}>
            <Check /> Check
          </button>
          <button aria-label="Reveal" onClick={() => modal('Reveal')}>
            <Eye /> Reveal
          </button>
          <button aria-label="Review" onClick={() => modal('Review')}>
            <BookOpen /> Review
          </button>
          <button title="Print" onClick={() => modal('Print')}>
            <Printer />
          </button>
          <button title="Puzzle options" onClick={() => modal('Puzzle options')}>
            <Ellipsis />
          </button>
          {opt.timer && (
            <button className="timer" onClick={() => set({ ...g, running: !g.running })}>
              {g.running ? <Pause /> : <Play />}
              {Math.floor(g.seconds / 60)}:{String(g.seconds % 60).padStart(2, '0')}
            </button>
          )}
        </div>
        {finished ? (
          <p className="notice">
            Solved · {Object.keys(g.help).length} assisted squares{' '}
            <button onClick={() => modal('Review')}>
              Review answers <ArrowRight />
            </button>
          </p>
        ) : (
          Object.keys(g.values).length === Object.keys(answer).length && (
            <p className="notice">Almost there. A few letters need another look.</p>
          )
        )}
      </>
      <div
        className={expanded ? 'solver expanded' : 'solver'}
        style={{ '--split': split + '%', '--sheet': sheet + '%' } as React.CSSProperties}
      >
        <div className="board">
          <div className={'field ' + (mode ? 'typing ' : '') + (linear ? 'wordMode' : '')}>
            {input}
            <Grid p={g.p} g={g} controls click={(p) => move('cell:' + p)} />
            {linear && (
              <div className="linear" aria-label="Active word">
                {ps.map((p) => (
                  <button
                    key={p}
                    onClick={() => move('cell:' + p)}
                    className={p === at ? 'current' : ''}
                  >
                    {g.values[p] || '_'}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="demoFoot">
            <button
              className="direction"
              onClick={() => move(' ')}
              disabled={paths.filter((points) => points.includes(at)).length < 2}
            >
              {r.d ? '↓ Down' : '→ Across'}
            </button>
            <button
              className="mobile"
              onClick={() => {
                setDrawer(!drawer)
                lift(drawer ? 40 : 70)
                expand(false)
              }}
            >
              <List />
              Clues
            </button>
            <button title="Settings" onClick={() => modal('Settings')}>
              <Settings2 />
            </button>
          </div>
          {mode && <small className="shortcut">Tab changes clues · Esc exits solve mode</small>}
        </div>
        {separator(true)}
        <div className="pane">
          {separator(false)}
          {strip}
          {clues}
          <div className="splitActions">
            <button
              onClick={() => {
                expand(!expanded)
                focus()
              }}
            >
              {expanded ? 'Show clues' : 'Expand board ↗'}
            </button>
            <button
              onClick={() => {
                resize(49)
                lift(40)
              }}
            >
              Reset split
            </button>
          </div>
        </div>
      </div>
      {virtual && !opt.native && !finished && !drawer && <Keys move={move} />}
    </>
  )
}
const Keys = memo(function Keys({ move }: { move: (key: string) => void }) {
  return (
    <div className="keypad" aria-label="Puzzle keyboard">
      {['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'].map((row, i) => (
        <div key={row}>
          {i === 2 && (
            <button aria-label="Switch direction" onClick={() => move(' ')}>
              ↕
            </button>
          )}
          {Array.from(row).map((letter) => (
            <button key={letter} onClick={() => move(letter)}>
              {letter}
            </button>
          ))}
          {i === 2 && (
            <button aria-label="Backspace" onClick={() => move('Backspace')}>
              <Delete />
            </button>
          )}
        </div>
      ))}
    </div>
  )
})
export const Print = memo(function Print({
  p,
  title,
  answers,
}: {
  p: Puzzle
  title: string
  answers: boolean
}) {
  return (
    <div className="print">
      {[false, ...(answers ? [true] : [])].map((show) => (
        <article key={String(show)}>
          <h2>
            {title}
            {show ? ' · Answer key' : ''}
          </h2>
          <Grid p={p} show={show} />
          {!show && (
            <div>
              {[0, 1].map((d) => (
                <section key={d}>
                  <h3>{d ? 'Down' : 'Across'}</h3>
                  {p.runs
                    .filter((r) => r.d === d)
                    .map((r) => (
                      <p key={r.key}>
                        <b>{r.n}</b> {r.clue}
                      </p>
                    ))}
                </section>
              ))}
            </div>
          )}
        </article>
      ))}
    </div>
  )
})
