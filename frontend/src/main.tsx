declare const __WORDNET_NOTICE__: string

import { useState, useRef, useMemo, useEffect, type ReactNode } from 'react'
import { capture, reduced, motion, setMotion, media } from './motion.ts'
import { Reader } from './reader.tsx'
import { links, metadata } from './routes.ts'
import { Grid } from './atlas.tsx'
import { titles, edition } from './editions.tsx'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import {
  CircleHelp,
  Settings,
  FolderOpen,
  Upload,
  Clipboard,
  ArrowRight,
  ArrowLeft,
  SlidersHorizontal,
  FileText,
  X,
  RotateCcw,
  Download,
  Printer,
  BookOpen,
  PenLine,
  RefreshCw,
  Check,
  Pin,
} from 'lucide-react'
import {
  target,
  limits,
  defaults,
  type Options,
  type Page,
  type Puzzle,
  type Entry,
  path,
} from './contracts.ts'
import { ModeBar, Examples, Inventory } from './composer.tsx'
import { analyze, modes, type Mode, type Term } from './input.ts'
import { shortfall, type Setup } from './generation.ts'
import { sample, leaks, fair } from './engine.ts'
import { result, act, start, done } from './play.ts'
import { Board, Print } from './board.tsx'
import { readPuzzle, portable, restore, save, storageKey } from './storage.ts'
import './style.css'
import './formats.css'
import './appearance.css'
import { Appearance } from './appearance.tsx'
import { Masthead } from './masthead.tsx'
const boot = restore()
function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!,
      trigger = document.activeElement as HTMLElement
    const origin = trigger?.getBoundingClientRect()
    el.showModal()
    if (origin && ['Check', 'Reveal'].includes(title))
      el.style.left =
        Math.max(
          6,
          Math.min(
            innerWidth - el.offsetWidth - 6,
            origin.left + origin.width / 2 - el.offsetWidth / 2,
          ),
        ) + 'px'
    if (origin) {
      const panel = el.getBoundingClientRect()
      el.style.transformOrigin =
        origin.x +
        origin.width / 2 -
        panel.x +
        'px ' +
        (origin.y + origin.height / 2 - panel.y) +
        'px'
    }
    return () => {
      el.close()
      if (title !== 'Collection') trigger?.focus({ preventScroll: true })
    }
  }, [])
  const dismiss = () => {
    const el = ref.current
    if (!el || title === 'Editor' || reduced() || title === 'Confirm') {
      close()
      return
    }
    if (el.dataset.closing) return
    el.dataset.closing = 'true'
    const exit = el.animate(
      [
        { transform: getComputedStyle(el).transform, opacity: getComputedStyle(el).opacity },
        { transform: 'scale(.95)', opacity: 0 },
      ],
      { duration: 140, easing: 'ease-out', fill: 'forwards' },
    )
    exit.onfinish = () => {
      if (el.isConnected) close()
    }
  }
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      onClick={(e) => {
        if (e.target === ref.current) dismiss()
      }}
    >
      <section>
        <div className="row">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={dismiss}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  )
}
function App() {
  const [parts, setParts] = useState(boot.parts),
    [part, setPart] = useState(boot.part)
  const [current, showCurrent] = useState<Puzzle | null>(null)
  const [report, setReport] = useState<Puzzle | null>(null)
  const [question, ask] = useState<{ text: string; resolve: (yes: boolean) => void } | null>(null)
  function confirmAction(text: string) {
    return new Promise<boolean>((resolve) => ask({ text, resolve }))
  }
  function decide(yes: boolean) {
    question?.resolve(yes)
    ask(null)
  }
  const [filename, setFilename] = useState(''),
    [drag, setDrag] = useState(false)
  const [newAnswer, setNewAnswer] = useState('')
  const [editing, setEditing] = useState(''),
    [replacement, setReplacement] = useState(''),
    [feedback, setFeedback] = useState('')
  const [savedGame, saveGame] = useState(boot.g)
  const [trial, tryGame] = useState<typeof boot.g | null>(null)
  const g = trial ?? savedGame
  const set: React.Dispatch<React.SetStateAction<typeof g>> = trial
    ? (value) => tryGame((old) => (typeof value === 'function' ? value(old ?? savedGame) : value))
    : saveGame
  const [route, go] = useState(location.pathname)
  const countInput = useRef<HTMLInputElement>(null)
  const [name, rename] = useState(''),
    [status, announce] = useState(''),
    [menu, toggle] = useState(false)
  function number(value: number) {
    if (busy) return
    const count = Math.min(limits.max, Math.max(limits.min, Math.round(value)))
    if (countInput.current) countInput.current.value = String(count)
    if (count === requested) return
    setSettings((o) => ({ ...o, count, explicit: true }))
    setReport(null)
    setError('')
  }
  const origin = useRef<HTMLElement | null>(null)
  const direction = useRef(1)
  const helpOrigin = useRef<DOMRect | null>(null)
  function remember() {
    history.replaceState({ ...history.state, y: window.scrollY }, '')
  }
  const frame = useRef(0)
  function restoreFrame(y = history.state?.y ?? 0) {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      window.scrollTo(0, y)
      if (location.hash) {
        document.getElementById(location.hash.slice(1))?.scrollIntoView()
        return
      }
      const reading = location.pathname !== '/'
      const focus = reading
        ? document.querySelector<HTMLElement>('.reader h1')
        : history.state?.solving
          ? document.querySelector<HTMLElement>('.capture')
          : origin.current
      focus?.focus({ preventScroll: true })
      if (!reduced()) {
        if (reading && helpOrigin.current && focus && direction.current === 1) {
          const box = focus.getBoundingClientRect(),
            from = helpOrigin.current
          focus.animate(
            [
              {
                transformOrigin: 'left top',
                transform:
                  'translate(' + (from.x - box.x) + 'px,' + (from.y - box.y) + 'px) scale(.26)',
              },
              { transformOrigin: 'left top', transform: 'none' },
            ],
            { duration: 240, easing: 'cubic-bezier(.2,.75,.2,1)' },
          )
          helpOrigin.current = null
        }
        const node = document.querySelector(reading ? '.reading' : '.studio .strip')
        node?.animate(
          [
            { opacity: 0.4, transform: 'translateY(' + direction.current * 12 + 'px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 240, easing: 'ease-out' },
        )
      }
    })
  }
  const [preference, choose] = useState(motion)
  useEffect(() => {
    const update = () => choose(motion())
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (location.pathname === '/' && history.state?.solving == null)
      history.replaceState({ solving: !boot.home }, '')
  }, [])
  function visit(url: string) {
    if (busy) cancel()
    toggle(false)
    if (route === '/') {
      origin.current = document.activeElement as HTMLElement
      helpOrigin.current =
        !home && url === '/how-to-play' ? origin.current.getBoundingClientRect() : null
    }
    close()
    remember()
    const search = new URLSearchParams(location.search)
    search.delete('stage')
    direction.current = 1
    history.pushState(
      {
        solving: url === '/' ? false : !home,
        depth:
          url === '/' ? 0 : route === '/' ? 1 : history.state?.depth ? history.state.depth + 1 : 0,
      },
      '',
      url + (search.size ? '?' + search : ''),
    )
    if (url === '/') setHome(true)
    window.scrollTo(0, 0)
    go(url)
    restoreFrame(0)
  }
  useEffect(() => {
    const { title, description, url } = metadata(route)
    document.title = title
    document.querySelector('link[rel=canonical]')?.setAttribute('href', url)
    for (const [key, value] of Object.entries({ title, description, url })) {
      document
        .querySelectorAll('meta[property="og:' + key + '"],meta[name="' + key + '"]')
        .forEach((el) => el.setAttribute('content', value))
    }
  }, [route])
  const [home, setHome] = useState(boot.home),
    [opt, setSettings] = useState(boot.opt),
    [options, setOptions] = useState(defaults),
    [modal, setModal] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(''),
    [draft, setDraft] = useState(''),
    [pages, setPages] = useState<Page[]>([]),
    [range, setRange] = useState([1, 1]),
    [storage, setStorage] = useState(true),
    [intro, setIntro] = useState(boot.first)
  const detected = useMemo(() => analyze(draft, 'Auto', opt.count), [draft, opt.count])
  const mode = options.format
  const input = useMemo(
    () => (mode === 'Auto' ? detected : analyze(draft, mode, opt.count)),
    [draft, mode, opt.count, detected],
  )
  const mismatch =
    draft.trim() && mode !== 'Auto' && detected.kind !== 'Auto' && mode !== detected.kind
  const suggested = input.explicit && input.total >= 2 ? Math.min(limits.max, input.total) : 20
  const requested = opt.explicit ? opt.count : suggested
  useEffect(() => {
    if (countInput.current) countInput.current.value = String(requested)
  }, [requested])
  function selectMode(format: Mode) {
    if (busy) cancel()
    setOptions({ ...options, format, size: 0 })
    setReport(null)
    setError('')
  }
  function applyTerms(rows: Term[]) {
    const lines = draft.split('\n')
    const ids = new Set(input.terms.map((t) => t.line))
    const byLine = new Map<number, string[]>()
    for (const row of rows) {
      if (!byLine.has(row.line)) byLine.set(row.line, [])
      if (row.answer.trim())
        byLine
          .get(row.line)!
          .push(row.answer.trim() + (row.clue.trim() ? ' — ' + row.clue.trim() : ''))
    }
    if (input.explicit) update([...byLine.values()].flat().join('\n'))
    else
      update(
        lines.flatMap((line, i) => (ids.has(i + 1) ? byLine.get(i + 1) || [] : [line])).join('\n'),
      )
    selectMode('Auto')
    close()
  }
  function switchPart(next: number) {
    const all = parts.slice()
    all[part] = savedGame
    setParts(all)
    setPart(next)
    saveGame(all[next])
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('.capture')?.focus({ preventScroll: true }),
    )
    announce('')
    close()
  }
  const worker = useRef<Worker | null>(null),
    file = useRef<HTMLInputElement>(null),
    load = useRef<HTMLInputElement>(null),
    area = useRef<HTMLTextAreaElement>(null)
  const { p } = g,
    rs = p.runs,
    finished = done(g),
    prepared = (g.prepared ?? g.title === 'The Mini') && titles.includes(g.title)
  const total = useMemo(() => new Set(rs.flatMap(path)).size, [rs])
  function openEditor() {
    rename(g.title)
    setModal('Editor')
  }
  const changing = [...rs, ...p.cards].find((e) => e.key === editing)
  const dirty = changing && (changing.answer !== newAnswer || changing.clue !== replacement)
  async function discard() {
    if (
      (dirty || (modal === 'Editor' && name !== g.title)) &&
      !(await confirmAction('Discard unsaved edits?'))
    )
      return
    close()
  }
  const close = () => {
    if (busy === 'Rebuilding') cancel()
    setModal('')
    setFeedback('')
    setEditing('')
  }
  const saved = useRef({ start: 0, end: 0, scroll: 0, page: 0 })
  useEffect(() => {
    history.scrollRestoration = 'manual'
    let last = 0
    let trailing = 0
    const track = () => {
      clearTimeout(trailing)
      if (location.pathname === '/') return
      if (performance.now() - last < 80) {
        const href = location.href
        trailing = window.setTimeout(() => {
          if (location.href === href) remember()
        }, 90)
        return
      }
      remember()
      last = performance.now()
    }
    window.addEventListener('scroll', track, { passive: true })
    function pop() {
      direction.current = -1
      restoreFrame()
      go(location.pathname)
      choose(motion())
      ask((q) => {
        q?.resolve(false)
        return null
      })
      close()
      if (location.pathname === '/') setHome(!history.state?.solving)
    }
    window.addEventListener('popstate', pop)
    return () => {
      clearTimeout(trailing)
      window.removeEventListener('scroll', track)
      window.removeEventListener('popstate', pop)
    }
  }, [])
  useEffect(() => {
    if (home && area.current) {
      const a = area.current,
        s = saved.current
      a.setSelectionRange(s.start, s.end)
      a.scrollTop = s.scroll
      window.scrollTo(0, s.page)
    }
  }, [home])
  useEffect(() => {
    try {
      save(savedGame, opt, trial ? true : home, parts, part)
    } catch {
      setStorage(false)
    }
  }, [savedGame, opt, home, !!trial, parts, part])
  useEffect(() => {
    if (route !== '/' || !opt.timer || home || finished || !g.running) return
    const t = setInterval(() => set((v) => ({ ...v, seconds: v.seconds + 1 })), 1000)
    return () => clearInterval(t)
  }, [route, home, finished, opt.timer, g.running])
  function scene(next: boolean, commit?: () => void, fresh = !!commit) {
    const swap = () => {
      commit?.()
      setHome(next)
    }
    if (!next && area.current) {
      const a = area.current
      saved.current = {
        start: a.selectionStart,
        end: a.selectionEnd,
        scroll: a.scrollTop,
        page: window.scrollY,
      }
      remember()
      history.pushState({ solving: true, fromMaker: true }, '')
    }
    if (next && history.state?.solving) {
      if (history.state.fromMaker) history.back()
      else history.replaceState({ solving: false }, '')
    }
    setIntro(false)
    announce('')
    const animate = capture(!next && fresh)
    flushSync(swap)
    // Keep the preview word fully lit as the same board moves into the solver.
    if (!next && !fresh)
      document
        .querySelector('.field .wash')
        ?.getAnimations()
        .forEach((a) => a.finish())
    if (!next) window.scrollTo(0, 0)
    animate(next)
  }
  function enter(p: Puzzle, title: string, others: Puzzle[] = []) {
    cancel()
    scene(false, () => {
      tryGame(null)
      const game = { ...start(p, others.length ? 'Puzzle 1' : title), prepared: false }
      setParts(
        others.length ? [game, ...others.map((item, i) => start(item, 'Puzzle ' + (i + 2)))] : [],
      )
      setPart(0)
      saveGame(game)
      setReport(null)
    })
    setError('')
    close()
  }
  const deadline = useRef(0)
  const opening = useRef(false)
  function cancel() {
    clearTimeout(deadline.current)
    worker.current?.terminate()
    worker.current = null
    showCurrent(null)
    setBusy('')
  }
  function signalInput() {
    if (!reduced())
      area.current?.animate(
        [
          { opacity: 0.3, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 170, easing: 'ease-out' },
      )
  }
  function update(text: string) {
    if (text.length > limits.extracted + limits.sections) {
      setError('Paste up to 500,000 characters at a time.')
      return
    }
    if (busy) cancel()
    setReport(null)
    setDraft(text)
    setFilename('')
    setPages([])
    setError('')
  }
  function select(pages: Page[], a: number, b: number) {
    setReport(null)
    setRange([a, b])
    setDraft(
      pages
        .slice(a - 1, b)
        .map((p) => p.text)
        .join('\n'),
    )
    setPages(pages)
  }
  const idle = useRef<Worker | null>(null)
  const expiry = useRef(0)
  useEffect(
    () => () => {
      clearTimeout(deadline.current)
      clearTimeout(expiry.current)
      worker.current?.terminate()
      idle.current?.terminate()
    },
    [],
  )
  function job(request: { file: File } | { pages: Page[]; options: Options; setup: Setup }) {
    cancel()
    setError('')
    setReport(null)
    setBusy('file' in request ? 'Reading document' : 'Reading notes')
    clearTimeout(expiry.current)
    const w =
      idle.current ?? new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    idle.current = null
    worker.current = w
    function fail(message: string) {
      if (worker.current !== w) return
      cancel()
      setError(message)
    }
    deadline.current = window.setTimeout(
      () => fail('Processing timed out. Try a smaller section.'),
      30000,
    )
    w.onmessageerror = w.onerror = () => fail('Processing failed. Try pasting a smaller section.')
    w.onmessage = async ({ data }) => {
      if (worker.current !== w) return
      if (data.stage) {
        if (data.current && (!report || data.current.runs.length >= report.runs.length))
          showCurrent(data.current)
        setBusy(data.stage)
        return
      }
      if (data.error) {
        fail(data.error)
        return
      }
      if (!data.pages && !data.p) return
      clearTimeout(deadline.current)
      // Park only a completed dictionary worker. Drop event closures over the draft.
      if (data.p && input.terms.length && 'options' in request) {
        worker.current = null
        w.onmessage = null
        w.onmessageerror = w.onerror = null
        idle.current = w
        expiry.current = window.setTimeout(() => {
          w.terminate()
          idle.current = null
        }, 60000)
      }
      cancel()
      if (data.pages) {
        if ('file' in request)
          setFilename(request.file.name.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 255))
        select(data.pages, 1, data.pages.length)
        signalInput()
        return
      }
      const puzzle: Puzzle =
        'setup' in request &&
        request.setup.extended &&
        report &&
        report.runs.length > data.p.runs.length
          ? { ...report, seed: request.setup.seed }
          : data.p
      if (data.parts?.length) {
        const placed = [puzzle, ...data.parts].reduce(
          (n: number, p: Puzzle) => n + p.runs.length,
          0,
        )
        if (
          await confirmAction(
            1 +
              data.parts.length +
              ' puzzles · ' +
              placed +
              ' placed · ' +
              puzzle.eligible +
              ' usable · ' +
              puzzle.missing +
              ' need review · ' +
              ((puzzle.eligible ?? 0) - placed) +
              ' remaining. Open collection?',
          )
        )
          enter(puzzle, 'Puzzle 1', data.parts)
        return
      }
      if (
        !puzzle.runs.length ||
        (!puzzle.mini &&
          puzzle.target &&
          (puzzle.runs.length < puzzle.target * 0.75 ||
            (input.explicit && puzzle.runs.length < puzzle.target)))
      ) {
        setReport(puzzle)
        setError(
          !puzzle.runs.length && puzzle.groups === 0
            ? 'No usable clues yet. Add a clue or more context. Your puzzle is unchanged.'
            : shortfall(puzzle),
        )
        return
      }
      if (
        options.size &&
        !(await confirmAction(
          puzzle.mini
            ? puzzle.runs.filter((r) => r.kind !== 'Extra').length +
                ' source entries and ' +
                puzzle.runs.filter((r) => r.kind === 'Extra').length +
                ' extras. Open Mini?'
            : 'No Mini fit. Open the standard grid?',
        ))
      )
        return
      enter(puzzle, puzzle.mini ? 'My Mini' : puzzle.runs.length ? 'My crossword' : 'Study cards')
    }
    w.postMessage(request)
  }
  async function importNotes(file: File) {
    if (busy || worker.current || opening.current) return
    if (!draft.trim() || (await confirmAction('Replace your draft if the document is readable?')))
      job({ file })
  }
  const protectedGame =
    !savedGame.prepared ||
    !!savedGame.past.length ||
    savedGame.p.runs.some((r) => !r.choices.includes(r.clue))
  async function create(setup: Setup = {}) {
    if (busy || worker.current || opening.current) return
    if (!draft.trim()) {
      setError('Paste notes or try the sample first.')
      area.current?.focus()
      return
    }
    if (draft.length > limits.characters) {
      setError('Narrow the selection to 80,000 characters or less.')
      return
    }
    const count = target(countInput.current?.value)
    if (input.terms.length > limits.inventory) {
      setError('Select up to ' + limits.inventory + ' terms at a time.')
      return
    }
    if (
      mismatch &&
      !(await confirmAction(
        'This looks like ' +
          detected.summary.toLowerCase() +
          '. Continue in ' +
          modes[mode] +
          ' mode?',
      ))
    )
      return
    if (protectedGame && !(await confirmAction('Replace your current puzzle and progress?'))) return
    job({
      pages: pages.length ? pages.slice(range[0] - 1, range[1]) : [{ label: 'Notes', text: draft }],
      options: { ...options, count },
      setup,
    })
  }
  async function openFile(f?: File) {
    if (!f || opening.current || worker.current) return
    opening.current = true
    try {
      const data = await readPuzzle(f)
      if (worker.current || location.pathname !== '/') return
      if (!protectedGame || (await confirmAction('Replace the current puzzle?')))
        enter(data, data.title || 'Imported puzzle')
    } catch {
      setModal('Unable to open puzzle')
    } finally {
      opening.current = false
    }
  }
  function exportFile(game = g) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ ...portable(game.p, game.title), dictionaryNotice: __WORDNET_NOTICE__ })],
        { type: 'application/json' },
      ),
    )
    a.download = 'crossword.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  async function edit(e: Entry, regen = false) {
    const safe = (s: string) =>
      fair(s, e.key) && !rs.some((w) => leaks(s, w.key) || (w !== e && w.clue === s))
    const clue = regen ? e.choices.find((c) => c !== e.clue && safe(c)) : replacement.trim()
    if (!clue) {
      setFeedback(
        regen ? 'No other verified phrasing. Try editing the clue.' : 'Enter a clue first.',
      )
      return
    }
    if (!regen && newAnswer.trim() !== e.answer && !prepared && !p.mini && 'n' in e) {
      if (
        !(await confirmAction(
          'Rebuild with this answer? Letters on unchanged answers carry over. History resets. Unplaced words become cards.',
        ))
      )
        return
      if (worker.current) return
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.current = w
      setBusy('Rebuilding')
      setFeedback('')
      const fail = (msg: string) => {
        if (worker.current === w) {
          cancel()
          setFeedback(msg)
        }
      }
      w.onmessageerror = w.onerror = () => fail('Could not rebuild. Try a different answer.')
      deadline.current = window.setTimeout(
        () => fail('Rebuild timed out. Try a shorter answer.'),
        5000,
      )
      w.onmessage = ({ data }) => {
        if (worker.current !== w) return
        if (data.error) {
          fail(data.error)
          return
        }
        cancel()
        const next = start(data.p, modal === 'Editor' ? name.trim() || g.title : g.title)
        next.prepared = false
        next.seconds = g.seconds
        for (const run of next.p.runs) {
          const old = rs.find((w) => w.key === run.key)
          if (!old) continue
          const prior = path(old)
          path(run).forEach((k, i) => {
            const from = prior[i]
            if (!g.values[from]) return
            if (
              next.values[k] &&
              next.values[k] !== g.values[from] &&
              g.values[from] !== run.key[i]
            )
              return
            for (const field of ['values', 'marks', 'wrong', 'help'] as const) {
              if (g[field][from]) next[field][k] = g[field][from]
              else delete next[field][k]
            }
          })
        }
        set(next)
        close()
      }
      w.postMessage({ reflow: p, key: e.key, answer: newAnswer.trim(), clue, pins: options.pins })
      return
    }
    if (!safe(clue)) {
      setFeedback('Avoid answers, repeated clues, blanks and unsupported references.')
      return
    }
    setEditing('')
    setFeedback('')
    set({
      ...g,
      p: {
        ...p,
        runs: rs.map((w) => (w === e ? { ...w, clue } : w)),
        cards: p.cards.map((w) => (w === e ? { ...w, clue } : w)),
      },
    })
  }
  const review = (e: Entry, index: number) => {
    const q = e.source.quote,
      i = q?.toLowerCase().indexOf(e.answer.toLowerCase()) ?? -1
    return (
      <details key={e.source.id + e.key + index}>
        <summary>
          {'n' in e && 'd' in e && (
            <small>
              {String(e.n)} {e.d ? 'Down' : 'Across'}{' '}
            </small>
          )}
          {e.clue || e.answer + ' · Needs a clue'}{' '}
          {rs.includes(e as (typeof rs)[number]) &&
          path(e as (typeof rs)[number]).some((k) => g.help[k])
            ? ' · assisted'
            : ''}
        </summary>
        <strong>
          {e.answer}
          {e.answer.toUpperCase() !== e.key ? ' · ' + e.key : ''}
        </strong>
        <p>
          {e.kind === 'Supplied'
            ? 'Your clue'
            : e.kind === 'Edited'
              ? 'Your edit'
              : e.kind === 'Notes'
                ? e.source.label || 'Notes'
                : e.kind === 'Imported'
                  ? 'Portable puzzle'
                  : e.kind === 'Extra'
                    ? e.source.label || 'Supplemental'
                    : 'Local dictionary'}{' '}
          {e.source.paragraph ? ' · line ' + e.source.paragraph : ''}
        </p>
        {e.sense && <p>{e.sense}</p>}
        <details>
          <summary>Source evidence</summary>
          {q ? (
            <blockquote>
              {i < 0 ? (
                q
              ) : (
                <>
                  {q.slice(0, i)}
                  <mark>{q.slice(i, i + e.answer.length)}</mark>
                  {q.slice(i + e.answer.length)}
                </>
              )}
            </blockquote>
          ) : (
            e.kind === 'Notes' && <p>Excerpt unavailable after refresh.</p>
          )}
        </details>
        {editing === e.key && (
          <form
            onSubmit={(ev) => {
              ev.preventDefault()
              edit(e)
            }}
          >
            {!p.mini && !prepared && 'n' in e && (
              <label>
                Answer
                <input
                  maxLength={45}
                  value={newAnswer}
                  onChange={(ev) => setNewAnswer(ev.target.value)}
                />
              </label>
            )}
            {e.choices.length > 1 && (
              <label>
                Alternative clues
                <select
                  value={e.choices.includes(replacement) ? replacement : ''}
                  onChange={(event) => setReplacement(event.target.value)}
                >
                  <option value="" disabled>
                    Custom clue
                  </option>
                  {e.choices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Clue
              <textarea
                autoFocus
                value={replacement}
                onChange={(ev) => setReplacement(ev.target.value)}
              />
            </label>
            {feedback && <p role="alert">{feedback}</p>}
            {busy ? (
              <button type="button" onClick={cancel}>
                Cancel rebuild
              </button>
            ) : (
              <button type="submit">
                {newAnswer.trim() === e.answer ? 'Save clue' : 'Rebuild puzzle'} <Check />
              </button>
            )}
          </form>
        )}
        <div className="buttons">
          <button
            onClick={async () => {
              if (dirty && !(await confirmAction('Discard the unfinished clue edit?'))) return
              setEditing(e.key)
              setNewAnswer(e.answer)
              setReplacement(e.clue)
              setFeedback('')
            }}
          >
            <PenLine />
            Edit
          </button>
          <button
            disabled={!e.choices.some((c) => c !== e.clue && !rs.some((w) => leaks(c, w.key)))}
            onClick={() => edit(e, true)}
          >
            <RefreshCw />
            Rephrase
          </button>
          {draft && !prepared && (
            <button
              aria-pressed={options.pins.includes(e.key)}
              onClick={() =>
                setOptions({
                  ...options,
                  pins: options.pins.includes(e.key)
                    ? options.pins.filter((k) => k !== e.key)
                    : [...options.pins, e.key],
                })
              }
            >
              <Pin />
              Pin for next grid
            </button>
          )}
        </div>
      </details>
    )
  }
  async function erase() {
    if (await confirmAction('Erase the saved puzzle, draft and settings?')) {
      try {
        localStorage.removeItem(storageKey)
        localStorage.removeItem('crossword.theme')
        localStorage.removeItem('crossword.title')
        localStorage.removeItem('crossword.motion')
        location.replace('/')
      } catch {
        setStorage(false)
      }
    }
  }
  const back = async () => {
    if (
      (dirty || (modal === 'Editor' && name !== g.title)) &&
      !(await confirmAction('Discard unsaved edits?'))
    )
      return
    close()
    scene(true, () => {
      if (trial) tryGame(null)
    })
  }
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menu) toggle(false)
      }}
      className={'shell ' + (intro ? 'intro' : '')}
    >
      {route !== '/' && (
        <Reader
          route={route}
          visit={visit}
          solving={!home}
          leave={() => {
            if (history.state?.depth) history.go(-history.state.depth)
            else if (!home) {
              history.pushState({ solving: true }, '', '/' + location.search)
              go('/')
              restoreFrame(0)
            } else visit('/')
          }}
          title={savedGame.title}
          available={storage}
          excerpts={opt.excerpts}
          download={() => exportFile(savedGame)}
          erase={erase}
        />
      )}
      <div hidden={route !== '/'} className="studio">
        <header hidden={!home}>
          <a
            href="/"
            className="brand"
            onClick={(e) => {
              if (!e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                window.scrollTo(0, 0)
                toggle(false)
              }
            }}
          >
            <svg width="28" height="28" viewBox="0 0 30 30" role="img" aria-label="Crossword Notes">
              <path d="M0 0h9v9H0zm10 0h9v9h-9zM0 10h9v9H0zm20 0h9v9h-9zM10 20h9v9h-9zm10 0h9v9h-9z" />
            </svg>
          </a>
          <button className="compactMenu" aria-expanded={menu} onClick={() => toggle(!menu)}>
            Menu
          </button>
          <nav className={menu ? 'open' : ''} onClick={() => toggle(false)}>
            <button
              onClick={() => {
                const i = (titles.indexOf(g.title) + 1) % 4
                if (trial && (i === 0 || titles[i] === savedGame.title)) {
                  tryGame(null)
                  return
                }
                tryGame(edition(i))
              }}
            >
              Samples
            </button>
            <a
              href="/how-it-works"
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey) return
                e.preventDefault()
                visit('/how-it-works')
              }}
            >
              How it works
            </a>
            <a
              href="/tips"
              onClick={(e) => {
                if (!e.ctrlKey && !e.metaKey) {
                  e.preventDefault()
                  visit('/tips')
                }
              }}
            >
              Better notes
            </a>
            <button disabled={!!busy} onClick={() => load.current?.click()} title="Open puzzle">
              <FolderOpen />
              <span>Open puzzle</span>
            </button>
            <button title="How to play" onClick={() => visit('/how-to-play')}>
              Help
            </button>
            <button onClick={() => setModal('Settings')} title="Settings">
              <Settings />
            </button>
          </nav>
          <button
            aria-haspopup="dialog"
            onClick={() => {
              toggle(false)
              setModal('Motion')
            }}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
            >
              <path d="M2 8c7 0 12-7 20-3M2 13c7 0 12-7 20-3M2 18c7 0 12-7 20-3" />
            </svg>
            Motion
          </button>
          <Appearance />
          <input
            hidden
            type="file"
            accept=".json"
            ref={load}
            onChange={(e) => {
              openFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </header>
        {!storage && <p role="alert">Storage unavailable. Progress lasts only in this tab.</p>}
        {home ? (
          <main className="home">
            <section className="write">
              <Masthead paused={route !== '/' || !!(modal || question || menu || busy) || drag} />
              <div className="formatHead">
                <p className="dek">Turn your notes into a crossword.</p>
                <ModeBar mode={mode} select={selectMode} open={() => setModal('Input formats')} />
              </div>
              <div
                className={'paper ' + (drag ? 'dragging' : '')}
                onDragLeave={() => setDrag(false)}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDrag(true)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  setDrag(false)
                  const file = e.dataTransfer.files[0]
                  if (file) void importNotes(file)
                }}
              >
                <div className="paperHead">
                  <label htmlFor="notes">
                    {drag
                      ? 'Drop document'
                      : mode === 'List'
                        ? 'Your words'
                        : mode === 'Pairs'
                          ? 'Words and clues'
                          : 'Your notes'}
                  </label>
                  <button
                    onClick={async () => {
                      try {
                        const t = await navigator.clipboard.readText()
                        if (t) update(draft ? draft + '\n' + t : t)
                        else setError('Clipboard is empty.')
                      } catch {
                        setError('Use Ctrl+V or Command+V to paste.')
                      }
                      area.current?.focus()
                    }}
                  >
                    <Clipboard />
                    Paste
                  </button>
                  <button
                    title="Upload TXT, PDF, DOCX or PPTX"
                    onClick={() => file.current?.click()}
                  >
                    <Upload />
                    <span title={filename}>Upload</span>
                  </button>
                </div>
                <input
                  type="file"
                  hidden
                  ref={file}
                  accept=".txt,.pdf,.docx,.pptx"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void importNotes(file)
                    e.target.value = ''
                  }}
                />
                <textarea
                  id="notes"
                  ref={area}
                  value={draft}
                  disabled={!!busy}
                  onChange={(e) => update(e.target.value)}
                  placeholder={
                    mode === 'List'
                      ? 'One phrase per line, or separate words with commas…'
                      : mode === 'Pairs'
                        ? 'Answer — Your clue'
                        : 'Paste or write your notes here…'
                  }
                />
                <div className="paperFoot">
                  {draft ? (
                    <button onClick={() => update('')}>
                      <X />
                      Clear
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        update(sample)
                        signalInput()
                        area.current?.focus()
                      }}
                    >
                      <FileText />
                      Try sample notes
                    </button>
                  )}
                  <button onClick={() => setModal('Preferences')}>
                    <SlidersHorizontal /> Preferences
                  </button>
                  {input.terms.length > 0 && (
                    <button onClick={() => setModal('Review terms')}>
                      Review terms ({input.terms.length})
                    </button>
                  )}
                </div>
                <div className="detected" aria-live="polite">
                  {mismatch ? (
                    <button onClick={() => selectMode(detected.kind)}>
                      Looks like {detected.summary.toLowerCase()}. Use {modes[detected.kind]} ↗
                    </button>
                  ) : (
                    <span key={detected.kind}>
                      {!draft.trim()
                        ? 'TXT, PDF, DOCX, PPTX'
                        : mode === 'Auto'
                          ? 'Detected ' + detected.summary.toLowerCase()
                          : input.explicit
                            ? input.total + ' distinct answers'
                            : draft.trim().split(/\s+/).length + ' words'}
                    </span>
                  )}
                  {input.flags.length > 0 && (
                    <button onClick={() => setModal('Review terms')}>
                      {input.flags.length} to check
                    </button>
                  )}
                  {input.explicit && input.total < requested && (
                    <span>Only {input.total} supplied</span>
                  )}
                  {input.explicit && input.total >= 2 && suggested !== requested && (
                    <button onClick={() => number(suggested)}>Use {suggested}</button>
                  )}
                  {input.explicit && input.total > requested && (
                    <button disabled={!!busy} onClick={() => create({ collection: true })}>
                      Create collection ↗
                    </button>
                  )}
                </div>
              </div>
              {!!pages.length && (
                <div className="fileInfo">
                  Check reading order before creating. Editing merges the selection into plain
                  notes.{' '}
                  {pages
                    .filter((p) => !p.text.trim())
                    .map((p) => p.label + ' has no text. Use OCR. ')
                    .join('')}
                  {pages.length > 1 && (
                    <div>
                      {['From', 'Through'].map((s, i) => (
                        <label key={s}>
                          {s}{' '}
                          <select
                            value={range[i]}
                            onChange={(e) => {
                              const n = +e.target.value
                              select(
                                pages,
                                i ? Math.min(range[0], n) : n,
                                i ? n : Math.max(n, range[1]),
                              )
                            }}
                          >
                            {pages.map((p, j) => (
                              <option key={j} value={j + 1}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              {report && (
                <div className="shortfall">
                  {!!report.runs.length && (
                    <button onClick={() => enter(report, 'My crossword')}>
                      Open {report.runs.length}-answer puzzle <ArrowRight />
                    </button>
                  )}
                  {!!input.terms.length && (
                    <button onClick={() => setModal('Review terms')}>Edit terms</button>
                  )}
                  {!!report.missing && (
                    <button onClick={() => create({ fillMissing: true })}>
                      Find missing clues
                    </button>
                  )}
                  {!!report.runs.length && (
                    <>
                      <button
                        onClick={() => create({ extended: true, seed: (report.seed ?? 7) + 1 })}
                      >
                        Continue search
                      </button>
                      <button onClick={() => create({ collection: true })}>
                        Create collection
                      </button>
                    </>
                  )}
                  {!input.terms.length && report.cards.length > 0 && (
                    <details>
                      <summary>Review unused terms</summary>
                      {report.cards.map((e) => (
                        <p key={e.key}>
                          {e.answer} · {e.clue}
                        </p>
                      ))}
                    </details>
                  )}
                </div>
              )}
              <div className="actions">
                <div className="count">
                  <label htmlFor="count">{options.size ? 'Mini fallback' : 'Answers'}</label>
                  <button
                    disabled={!!busy || requested <= limits.min}
                    aria-label="Fewer answers"
                    onClick={() => number(requested - 1)}
                  >
                    −
                  </button>
                  <input
                    id="count"
                    type="number"
                    inputMode="numeric"
                    min={limits.min}
                    max={limits.max}
                    disabled={!!busy}
                    ref={countInput}
                    defaultValue={requested}
                    onChange={(e) => {
                      const n = e.target.valueAsNumber
                      if (n >= limits.min && n <= limits.max && Number.isInteger(n)) number(n)
                    }}
                    onBlur={(e) => number(e.target.valueAsNumber || requested)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') create()
                    }}
                  />
                  <button
                    disabled={!!busy || requested >= limits.max}
                    aria-label="More answers"
                    onClick={() => number(requested + 1)}
                  >
                    +
                  </button>
                </div>
                {busy ? (
                  <button className="primary" onClick={cancel}>
                    {busy} · Cancel <X />
                  </button>
                ) : (
                  <button
                    className={'primary ' + (draft.trim() ? 'ready' : '')}
                    onClick={() => create()}
                  >
                    Create puzzle <ArrowRight />
                  </button>
                )}
              </div>
              {current && (
                <button className="useCurrent" onClick={() => enter(current, 'My crossword')}>
                  Use current puzzle ({current.runs.length}) →
                </button>
              )}
            </section>
            <aside>
              <div className="row">
                <h2 className="puzzleName">
                  <span>{g.title}</span>
                </h2>
                <span className="issue">
                  {finished ? 'Completed' : prepared ? 'Sample' : 'In progress'}
                </span>
              </div>
              <button
                disabled={!!busy}
                className="preview"
                aria-label={'Open ' + g.title}
                onClick={() => scene(false)}
              >
                {rs.length ? (
                  <Grid
                    key={g.title}
                    p={p}
                    g={g}
                    preview
                    openCell={
                      busy
                        ? undefined
                        : (index, pos) => scene(false, () => set({ ...g, index, pos }), false)
                    }
                  />
                ) : (
                  <span>{p.cards.length} study cards</span>
                )}
              </button>
              <div className="progress">
                <span>
                  {Object.keys(g.values).length} / {total} letters
                </span>
                <button
                  disabled={!!busy}
                  className="primary"
                  title="Open full puzzle"
                  onClick={() => scene(false)}
                >
                  {finished
                    ? 'Review puzzle'
                    : prepared && !g.past.length
                      ? 'Play sample'
                      : 'Continue puzzle'}{' '}
                  <ArrowRight />
                </button>
              </div>
              {trial && (
                <button className="return" onClick={() => tryGame(null)}>
                  Return to {savedGame.title}
                </button>
              )}
            </aside>
          </main>
        ) : (
          <main className="play">
            <div className="row heading">
              <button aria-label="Puzzle maker" onClick={back}>
                <ArrowLeft /> <span>Back</span>
              </button>
              <button
                className="puzzleName"
                aria-label={'Edit title, ' + g.title}
                onClick={openEditor}
              >
                <span>{g.title}</span> <PenLine />
              </button>
              <div className="utilities">
                <Appearance solver />
                <span>
                  {Object.keys(g.values).length} / {total} letters
                </span>
                <button onClick={() => visit('/how-to-play')}>Help</button>
                <button aria-label="Editor" onClick={openEditor}>
                  <PenLine /> Editor
                </button>
              </div>
            </div>
            {rs.length ? (
              <>
                <Board key={part} announce={announce} g={g} set={set} opt={opt} modal={setModal} />
                <div className="response">
                  {!trial && parts.length > 0 && (
                    <button onClick={() => setModal('Collection')}>
                      Part {part + 1} / {parts.length} ↗
                    </button>
                  )}
                  <span role="status">{status}</span>
                  <button className="summary" onClick={() => setModal('Review')}>
                    {p.target ? rs.length + ' of ' + p.target + ' answers fit · ' : ''}Review{' '}
                    <ArrowRight />
                  </button>
                </div>
              </>
            ) : (
              <section className="cards">
                <p>
                  Too few compatible entries for a connected grid. Open a clue to study its answer.
                </p>
                {p.cards.map(review)}
                {p.issues.map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
              </section>
            )}
          </main>
        )}
        {home && (
          <footer>
            {Object.entries(links).map(([url, text]) => (
              <a
                key={url}
                href={url}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) return
                  e.preventDefault()
                  visit(url)
                }}
              >
                {text}
              </a>
            ))}
          </footer>
        )}
      </div>
      {modal && (
        <Dialog key={modal} title={modal} close={discard}>
          {modal === 'Input formats' && <Examples />}
          {modal === 'Review terms' && (
            <Inventory terms={input.terms} report={report} apply={applyTerms} />
          )}
          {modal === 'Collection' && (
            <>
              <p>
                {parts[0].p.recognized} supplied · {parts[0].p.eligible} usable ·{' '}
                {parts.reduce((n, it) => n + it.p.runs.length, 0)} placed · {parts[0].p.missing}{' '}
                need review · {parts[0].p.cards.length} remaining
              </p>
              {parts.map((item, i) => (
                <button key={i} aria-current={part === i} onClick={() => switchPart(i)}>
                  {part === i ? g.title : item.title}
                  <small>
                    {Object.keys((part === i ? g : item).values).length} letters entered
                  </small>
                </button>
              ))}
            </>
          )}
          {feedback && !editing && <p role="alert">{feedback}</p>}
          {modal === 'Unable to open puzzle' && (
            <>
              <p>Choose a valid Crossword Notes JSON file. Your current work is safe.</p>
              <button
                onClick={() => {
                  close()
                  load.current?.click()
                }}
              >
                Choose another file <FolderOpen />
              </button>
            </>
          )}
          {modal === 'Preferences' && (
            <>
              <p>
                The standard grid fits words from your notes. Short lists can use local dictionary
                clues.
              </p>
              <p>
                Up to 80,000 characters per puzzle. Upload up to 8 MB, 80 sections and 500,000
                extracted characters.
              </p>
              <label>
                Grid
                <select
                  value={options.size}
                  onChange={(e) => setOptions({ ...options, size: +e.target.value })}
                >
                  <option value={0}>Standard</option>
                  <option value={5}>5 × 5 Mini</option>
                  <option value={7}>7 × 7 Mini</option>
                </select>
              </label>
              {!!options.size && (
                <>
                  <p>
                    Minis need at least 20% source entries. Try “day, page, red” at 5 × 5 with
                    extras. If a Mini cannot fit, the answer count applies to the standard grid.
                  </p>
                  <label>
                    Allow supplemental vocabulary
                    <input
                      type="checkbox"
                      checked={options.extras}
                      onChange={(e) => setOptions({ ...options, extras: e.target.checked })}
                    />
                  </label>
                </>
              )}
              <label>
                Subject for word lists{' '}
                <input
                  placeholder="e.g. astronomy"
                  value={options.subject}
                  onChange={(e) => setOptions({ ...options, subject: e.target.value })}
                />
              </label>
              <p>For example, “astronomy” tells the dictionary which meaning of Mercury to use.</p>
              <button className="primary" onClick={close}>
                Done <Check />
              </button>
            </>
          )}
          {modal === 'Motion' && (
            <>
              {Object.entries({
                full: 'Animate the title, puzzle and page transitions.',
                reduced: 'Limit movement and show a still title.',
                system: 'Follow your device’s motion preference.',
              }).map(([value, description]) => (
                <label className="motionChoice" key={value}>
                  <span>
                    {value[0].toUpperCase() + value.slice(1)}
                    <small>{description}</small>
                  </span>
                  <input
                    type="radio"
                    name="motion"
                    value={value}
                    checked={preference === value}
                    onChange={() => {
                      setMotion(value)
                      choose(motion())
                    }}
                  />
                </label>
              ))}
              <button className="primary" onClick={close}>
                Done <Check />
              </button>
            </>
          )}
          {modal === 'Settings' && (
            <>
              <label>
                Motion
                <select
                  value={preference}
                  onChange={(e) => {
                    setMotion(e.target.value)
                    choose(motion())
                  }}
                >
                  {['system', 'full', 'reduced'].map((v) => (
                    <option key={v} value={v}>
                      {v[0].toUpperCase() + v.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
              {Object.entries({
                linear: 'Show active word as a row of letters',
                native: 'Use phone keyboard instead of puzzle keys',
                skip: 'Skip filled squares',
                jump: 'Advance to next unfinished clue',
                auto: 'Check as I type',
                timer: 'Show timer',
                excerpts: 'Save source excerpts locally',
              }).map(([k, v]) => (
                <label key={k}>
                  {v}
                  <input
                    type="checkbox"
                    checked={Boolean(opt[k as keyof typeof opt])}
                    onChange={(e) => setSettings({ ...opt, [k]: e.target.checked })}
                  />
                </label>
              ))}
              <p>
                Processing happens in this browser. Puzzle saves expire seven days after use.
                Appearance preferences stay until cleared. Drafts and source excerpts disappear on
                reload by default.
              </p>
              <button onClick={() => visit('/local-data')}>Local data</button>
              <button onClick={erase}>Clear local data</button>
            </>
          )}
          {['Check', 'Reveal'].includes(modal) && (
            <>
              {['letter', 'word', 'puzzle'].map((k) => (
                <button
                  key={k}
                  onClick={async () => {
                    if (
                      modal === 'Reveal' &&
                      k === 'puzzle' &&
                      !(await confirmAction('Show every answer?'))
                    )
                      return
                    const key = modal.toLowerCase() + ' ' + k
                    announce(result(g, key))
                    set(act(g, key, opt))
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLInputElement>('.capture')
                        ?.focus({ preventScroll: true }),
                    )
                    close()
                  }}
                >
                  {modal} {k}
                </button>
              ))}
              {modal === 'Check' && (
                <button
                  onClick={() => {
                    announce('Errors cleared')
                    set(act(g, 'clear errors'))
                    close()
                  }}
                >
                  Clear errors
                </button>
              )}
              <p>Wrong letters have a slash. Revealed letters have a corner mark.</p>
            </>
          )}
          {['Review', 'Editor'].includes(modal) && (
            <>
              {modal === 'Editor' && (
                <form
                  className="nameForm"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!name.trim()) {
                      setFeedback('Give your puzzle a title.')
                      return
                    }
                    set((v) => ({
                      ...v,
                      title: name.trim(),
                      prepared: name.trim() === v.title ? v.prepared : false,
                    }))
                    if (!dirty) close()
                    else setFeedback('Title saved. Finish your clue below.')
                  }}
                >
                  <label>
                    Puzzle title
                    <input
                      required
                      maxLength={52}
                      value={name}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  <button className="primary">
                    Save <Check />
                  </button>
                </form>
              )}
              {modal === 'Review' && p.eligible !== undefined && (
                <p>
                  {p.eligible} supported clues · {rs.length} in this puzzle.{' '}
                  {p.target && rs.length < p.target
                    ? p.eligible < p.target
                      ? 'Add more definitions for a larger puzzle.'
                      : 'Some words could not connect.'
                    : ''}
                </p>
              )}
              <p>Open a clue to see its answer. Excerpts may reveal other answers.</p>
              {modal === 'Review' && Object.keys(g.help).length > 0 && (
                <p>Assisted clues are marked below. Open Puzzle options to start again.</p>
              )}
              {rs.map(review)}
              {!!p.cards.length && <h3>Unplaced cards</h3>}
              {p.cards.map(review)}
              {p.issues.map((s, i) => (
                <p key={i}>{s}</p>
              ))}
              {draft && (
                <button onClick={back}>
                  Edit notes and rebuild <ArrowRight />
                </button>
              )}
            </>
          )}
          {modal === 'Puzzle options' && (
            <>
              <button
                onClick={async () => {
                  if (await confirmAction('Clear all letters, timer and history?')) {
                    set({ ...start(p, g.title), prepared: g.prepared })
                    close()
                  }
                }}
              >
                <RotateCcw /> Start again
              </button>
              <button onClick={() => setModal('Settings')}>
                <Settings />
                Settings
              </button>
              <button onClick={() => visit('/how-to-play')}>
                <CircleHelp />
                How to play
              </button>
              <p>Portable files include answers and clues. Excerpts and progress are omitted.</p>
              <button onClick={() => exportFile()}>
                <Download /> Export puzzle
              </button>
              <button onClick={() => setModal('Review')}>
                <BookOpen />
                Review cards
              </button>
            </>
          )}
          {modal === 'Print' && (
            <>
              <label>
                Separate answer key
                <input
                  type="checkbox"
                  checked={opt.key}
                  onChange={(e) => setSettings({ ...opt, key: e.target.checked })}
                />
              </label>
              <button
                onClick={() => {
                  close()
                  setTimeout(() => window.print(), 100)
                }}
              >
                <Printer />
                Print puzzle
              </button>
            </>
          )}
        </Dialog>
      )}
      {question && (
        <Dialog title="Confirm" close={() => decide(false)}>
          <p>{question.text}</p>
          <button onClick={() => decide(true)}>
            {question.text === 'Show every answer?'
              ? 'Reveal puzzle'
              : question.text.startsWith('Erase')
                ? 'Erase data'
                : 'Continue'}{' '}
            <ArrowRight />
          </button>
          <button onClick={() => decide(false)}>Cancel</button>
        </Dialog>
      )}
      {!home && !!rs.length && <Print p={p} title={g.title} answers={opt.key} />}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
