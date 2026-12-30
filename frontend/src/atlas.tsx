import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { reduced } from './motion.ts'
import { Minus, Plus, Scan } from 'lucide-react'
import { path, type Puzzle } from './contracts.ts'
import { anchor, clamp, fit, geometry, type Camera } from './geometry.ts'
import type { Game } from './play.ts'
type Point = { x: number; y: number }
type Props = {
  p: Puzzle
  g?: Game
  click?: (p: string) => void
  show?: boolean
  controls?: boolean
  preview?: boolean
  openCell?: (index: number, pos: number) => void
}
export function Grid({
  p,
  g,
  click,
  openCell,
  show = false,
  preview = false,
  controls = false,
}: Props) {
  const { width: n, height: m, tiles, inner, outer, answers } = useMemo(() => geometry(p), [p])
  const blocks = useMemo(
    () =>
      tiles.map((t) => (
        <rect className="square" data-cell={t.k} key={t.k} x={t.x} y={t.y} width="1" height="1" />
      )),
    [tiles],
  )
  const [face, refresh] = useState(0)
  useLayoutEffect(() => {
    let live = true
    document.fonts.load('490 24px Inter').then(
      () => {
        if (live) {
          centers.clear()
          refresh(1)
        }
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  const [selection, setHover] = useState<{ index: number; cell: string; puzzle: typeof p }>()
  const hover = selection?.puzzle === p ? selection : undefined
  const approach = useRef({ x: 0, y: 0, axis: -1 })
  function previewTarget(e: React.MouseEvent<SVGSVGElement>, moving = false) {
    const matrix = world.current?.getScreenCTM()
    if (!matrix) return
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const cell = Math.floor(q.x) + ',' + Math.floor(q.y)
    const prev = approach.current,
      dx = Math.abs(e.clientX - prev.x),
      dy = Math.abs(e.clientY - prev.y)
    if (moving && dx + dy > 5)
      approach.current = {
        x: e.clientX,
        y: e.clientY,
        axis: !prev.x || Math.abs(dx - dy) < 2 ? -1 : dx > dy ? 0 : 1,
      }
    if (!answers[cell]) {
      return
    }
    if (moving && hover?.cell === cell) return
    const ids = p.runs.flatMap((r, i) => (path(r).includes(cell) ? [i] : []))
    const axis = approach.current.axis
    const index =
      ids.find((i) => i === hover?.index) ??
      ids.find((i) => p.runs[i].d === axis) ??
      ids.find((i) => p.runs[i].d === g?.p.runs[g.index].d) ??
      ids[0]
    if (moving) setHover({ index, cell, puzzle: p })
    else if (openCell && index !== undefined) {
      e.stopPropagation()
      openCell(index, path(p.runs[index]).indexOf(cell))
    }
  }
  const svg = useRef<SVGSVGElement>(null),
    world = useRef<SVGGElement>(null)
  const r = hover ? p.runs[hover.index] : g?.p.runs[g.index],
    ps = r ? path(r) : [],
    at = hover?.cell ?? ps[g?.pos || 0]
  const [x, y] = (at || '0,0').split(',').map(Number)
  const cam = useRef<Camera>({ x: 0, y: 0, s: 0 }),
    frame = useRef(0),
    size = useRef({ w: 0, h: 0, base: 0 })
  const prev = useRef({ x, y })
  useLayoutEffect(() => {
    if (!preview || !r || reduced()) return
    const cross = p.runs.find((entry) => entry.d !== r.d && path(entry).some((k) => ps.includes(k)))
    const band = world.current?.querySelector<SVGRectElement>('.wash')
    if (!cross || !band || !outgoing.current) return
    const turn = path(cross)
      .find((k) => ps.includes(k))!
      .split(',')
      .map(Number)
    const streak = outgoing.current
    const pivot = turn.map((n) => n + 0.5 + 'px').join(' ')
    streak.style.transformOrigin = pivot
    const a = streak.animate(
      [
        { opacity: 0, transform: cross.d ? 'scaleY(.02)' : 'scaleX(.02)' },
        { opacity: 1, transform: 'none', offset: 0.5 },
        { opacity: 0, transform: cross.d ? 'scaleY(.02)' : 'scaleX(.02)' },
      ],
      { duration: 425, easing: 'ease-in-out' },
    )
    streak.setAttribute('x', String(cross.x))
    streak.setAttribute('y', String(cross.y))
    streak.setAttribute('width', String(cross.d ? 1 : cross.key.length))
    streak.setAttribute('height', String(cross.d ? cross.key.length : 1))
    const b = band.animate(
      [
        { opacity: 0, transform: r.d ? 'scaleY(.03)' : 'scaleX(.03)', transformOrigin: pivot },
        { opacity: 0, offset: 0.4 },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 690, easing: 'ease-in-out' },
    )
    function cancel() {
      a.cancel()
      b.cancel()
    }
    const board = svg.current!
    board.addEventListener('pointermove', cancel, { once: true })
    return () => {
      cancel()
      board.removeEventListener('pointermove', cancel)
    }
  }, [p, preview])
  const line = useRef<SVGRectElement>(null)
  const travel = useRef<{ animation: Animation; dx: number; dy: number } | undefined>(undefined)
  const previousRun = useRef(r),
    outgoing = useRef<SVGRectElement>(null)
  useLayoutEffect(() => {
    const old = previousRun.current,
      el = outgoing.current
    previousRun.current = r
    if (preview || !el || !old || !r || old.key === r.key) return
    el.getAnimations().forEach((a) => a.cancel())
    if (reduced() || old.d === r.d || !path(old).includes(at)) return
    el.setAttribute('x', String(old.x))
    el.setAttribute('y', String(old.y))
    el.setAttribute('width', String(old.d ? 1 : old.key.length))
    el.setAttribute('height', String(old.d ? old.key.length : 1))
    el.style.transformOrigin = x + 0.5 + 'px ' + (y + 0.5) + 'px'
    el.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: old.d ? 'scaleY(.04)' : 'scaleX(.04)', opacity: 0 },
      ],
      { duration: 110, easing: 'ease-out' },
    )
  }, [r])
  useLayoutEffect(() => {
    const dx = prev.current.x - x,
      dy = prev.current.y - y,
      node = line.current
    prev.current = { x, y }
    if (!node) return
    const prior = travel.current,
      progress = prior?.animation.effect?.getComputedTiming().progress ?? 1
    prior?.animation.cancel()
    if (Math.abs(dx) + Math.abs(dy) !== 1 || reduced()) {
      travel.current = undefined
      return
    }
    const tx = dx + (prior?.dx ?? 0) * (1 - progress),
      ty = dy + (prior?.dy ?? 0) * (1 - progress)
    const animation = node.animate(
      [{ transform: 'translate(' + tx + 'px,' + ty + 'px)' }, { transform: 'none' }],
      { duration: 115, easing: 'cubic-bezier(.18,.7,.25,1)' },
    )
    travel.current = { animation, dx: tx, dy: ty }
  }, [x, y])
  const settled = useRef<Camera>({ x: 0, y: 0, s: 0 })
  const manual = useRef(false)
  const percent = useRef<HTMLSpanElement>(null),
    targetScale = useRef(0)
  const velocity = useRef({ x: 0, y: 0, t: 0 })
  const pointers = useRef(new Map<number, Point>()),
    drag = useRef(false),
    origin = useRef({ x: 0, y: 0 })
  const latest = useRef({ x, y })
  latest.current = { x, y }
  function apply(raw: Camera) {
    const { w, h, base } = size.current,
      c = clamp(raw, w, h, n, m)
    cam.current = c
    if (line.current) {
      const inset = Math.min(0.12, Math.max(0.033, 2.1 / c.s))
      line.current.style.strokeWidth = String(Math.min(2.4, Math.max(1.5, c.s * 0.039)))

      line.current.style.transformOrigin =
        latest.current.x + 0.5 + 'px ' + (latest.current.y + 0.5) + 'px'
      line.current.style.scale = String(1 - 2 * inset)
    }
    world.current?.setAttribute(
      'transform',
      'translate(' + c.x + ' ' + c.y + ') scale(' + c.s + ')',
    )
    const zoom = Math.abs(c.s - base) > 0.01
    if (svg.current && svg.current.dataset.zoom !== String(zoom))
      svg.current.dataset.zoom = String(zoom)
    const text = Math.round((c.s / base) * 100) + '%'
    if (percent.current && percent.current.textContent !== text) percent.current.textContent = text
  }
  function interrupt() {
    targetScale.current = 0
    cancelAnimationFrame(frame.current)
    frame.current = 0
  }
  function follow(c: Camera, force = false) {
    const { w, h } = size.current
    const { x, y } = latest.current
    const adjust = (p: number, cell: number, len: number) => {
      const target = (cell + 0.5) * c.s + p,
        margin = Math.min(len / 2, c.s * 0.58)
      if (force) return len / 2 - (cell + 0.5) * c.s
      return p + Math.max(margin - target, 0) - Math.max(target - len + margin, 0)
    }
    return { ...c, x: adjust(c.x, x, w), y: adjust(c.y, y, h) }
  }
  function limit(scale: number) {
    return Math.min(Math.max(48, size.current.base * 4), Math.max(size.current.base * 0.65, scale))
  }
  function zoom(scale: number, center?: Point, instant = false, custom?: Camera) {
    interrupt()
    const { w, h } = size.current
    const c = cam.current,
      s = limit(scale)
    manual.current = scale !== 0
    const target =
      custom ??
      (scale === 0
        ? settled.current
        : clamp(center ? anchor(c, s, center.x, center.y) : follow({ ...c, s }, true), w, h, n, m))
    if (instant || reduced()) {
      apply(target)
      return
    }
    const t = performance.now()
    function tick(now: number) {
      const k = reduced() ? 1 : 1 - Math.pow(1 - Math.max(0, Math.min(1, (now - t) / 190)), 3)
      apply({
        x: c.x + (target.x - c.x) * k,
        y: c.y + (target.y - c.y) * k,
        s: c.s + (target.s - c.s) * k,
      })
      if (k < 1) frame.current = requestAnimationFrame(tick)
      else frame.current = 0
    }
    frame.current = requestAnimationFrame(tick)
  }
  useLayoutEffect(() => {
    const el = svg.current!
    if (!click && !preview) return
    let viewport = innerWidth
    function measure() {
      const { width: w, height: h, left, top } = el.getBoundingClientRect()
      if (!w || !h) return
      const animation = el.getAnimations().find((a) => a.playState === 'running')
      if (animation) {
        animation.finished.then(
          () => {
            if (el.isConnected) measure()
          },
          () => {},
        )
        return
      }
      const old = size.current,
        dpr = devicePixelRatio
      const max = fit(w, h, n, m),
        pitch = Math.floor(max * dpr)
      const base = pitch >= max * dpr * 0.94 ? pitch / dpr : max
      const offset = (Math.round(dpr) % 2) * 0.5
      const snap = (v: number, o: number) => (Math.round((o + v) * dpr - offset) + offset) / dpr - o
      settled.current = {
        x: snap((w - n * base) / 2, left),
        y: snap((h - m * base) / 2, top),
        s: base,
      }
      el.style.setProperty('--edge', String(Math.max(1, Math.round(dpr)) / dpr))
      if (old.w === w && old.h === h && old.base === base && manual.current) return
      interrupt()
      size.current = { w, h, base }
      if (!controls || !old.base || !manual.current) apply(settled.current)
      else {
        const factor = viewport === innerWidth ? 1 : base / old.base,
          c = cam.current
        apply({
          s: c.s * factor,
          x: w / 2 + (c.x - old.w / 2) * factor,
          y: h / 2 + (c.y - old.h / 2) * factor,
        })
      }
      viewport = innerWidth
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    function wheel(e: WheelEvent) {
      if (!controls || e.ctrlKey || e.metaKey || !e.deltaY || pointers.current.size) return
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? size.current.h : 1)
      const from = targetScale.current || cam.current.s
      const target = limit(from * Math.exp(Math.max(-1.6, Math.min(1.6, -dy * 0.002))))
      if (Math.abs(target - from) < 0.00001) return
      e.preventDefault()
      const box = el.getBoundingClientRect()
      interrupt()
      manual.current = true
      targetScale.current = target
      const x = e.clientX - box.left,
        y = e.clientY - box.top
      let t = performance.now() - 10
      function tick(now: number) {
        const c = cam.current
        const s = target + (c.s - target) * Math.exp(-Math.max(0, now - t) / 34)
        t = now
        const done = reduced() || Math.abs(s - target) < 0.015
        apply(anchor(c, done ? target : s, x, y))
        if (!done) frame.current = requestAnimationFrame(tick)
        else interrupt()
      }
      tick(performance.now())
    }
    function clear() {
      pointers.current.clear()
      delete el.dataset.drag
      interrupt()
    }
    // Chromium can suppress the next control's click after a pan unless the
    // board consumes the touch move. Leave the rest of the page native.
    function consume(e: TouchEvent) {
      if (controls && e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchmove', consume, { passive: false })
    window.addEventListener('blur', clear)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      window.removeEventListener('blur', clear)
      interrupt()
      el.removeEventListener('touchmove', consume)
      el.removeEventListener('wheel', wheel)
    }
  }, [n, m, controls, preview, !!click])
  useLayoutEffect(() => {
    if (line.current) {
      line.current.style.transformOrigin = x + 0.5 + 'px ' + (y + 0.5) + 'px'
    }
    if (controls && size.current.w && !pointers.current.size) {
      interrupt()
      const c = cam.current
      const visible =
        c.x + x * c.s >= 0 &&
        c.y + y * c.s >= 0 &&
        c.x + (x + 1) * c.s <= size.current.w &&
        c.y + (y + 1) * c.s <= size.current.h
      if (!visible) apply(follow(c))
    }
  }, [at, g?.index])
  const pts = pointers.current
  const local = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const drawing = (
    <svg
      className="grid"
      aria-hidden="true"
      ref={svg}
      viewBox={click || preview ? undefined : '-0.05 -0.05 ' + (n + 0.1) + ' ' + (m + 0.1)}
      style={{ aspectRatio: n + '/' + m }}
      onClick={openCell ? (e) => previewTarget(e) : undefined}
      onMouseDown={(e) => e.preventDefault()}
      onPointerLeave={() => {
        if (preview) {
          approach.current = { x: 0, y: 0, axis: -1 }
        }
      }}
      onPointerDown={(e) => {
        if (!click || e.button !== 0 || pts.size >= 2) return
        interrupt()
        const point = local(e)
        if (!pts.size) {
          drag.current = false
          origin.current = point
          velocity.current = { x: 0, y: 0, t: e.timeStamp }
        } else {
          drag.current = true
          velocity.current.t = 0
        }
        pts.set(e.pointerId, point)
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (preview) {
          if (e.pointerType !== 'touch') previewTarget(e, true)
          return
        }
        const old = pts.get(e.pointerId)
        if (!old) return
        const next = local(e),
          c = cam.current
        if (!drag.current && Math.hypot(next.x - origin.current.x, next.y - origin.current.y) < 6)
          return
        drag.current = true
        const other = [...pts.entries()].find(([id]) => id !== e.pointerId)?.[1]
        pts.set(e.pointerId, next)
        if (!controls) return
        manual.current = true
        e.currentTarget.dataset.drag = 'true'
        if (other) {
          const dist = (a: Point) => Math.hypot(a.x - other.x, a.y - other.y)
          const factor = dist(next) / Math.max(1, dist(old))
          const z = anchor(c, limit(c.s * factor), (old.x + other.x) / 2, (old.y + other.y) / 2)
          apply({ ...z, x: z.x + (next.x - old.x) / 2, y: z.y + (next.y - old.y) / 2 })
        } else {
          const dx = next.x - old.x,
            dy = next.y - old.y
          const dt = Math.max(8, e.timeStamp - velocity.current.t)
          velocity.current = { x: dx / dt, y: dy / dt, t: e.timeStamp }
          apply({ ...c, x: c.x + dx, y: c.y + dy })
        }
      }}
      onLostPointerCapture={(e) => {
        if (pts.delete(e.pointerId)) drag.current = true
        if (!pts.size) delete e.currentTarget.dataset.drag
      }}
      onPointerCancel={(e) => {
        delete e.currentTarget.dataset.drag
        pts.delete(e.pointerId)
        drag.current = true
      }}
      onPointerUp={(e) => {
        if (!pts.delete(e.pointerId) || !click) return
        if (pts.size) return
        delete e.currentTarget.dataset.drag
        if (drag.current) {
          if (e.pointerType === 'mouse')
            e.currentTarget.parentElement
              ?.querySelector<HTMLInputElement>('.capture')
              ?.focus({ preventScroll: true })
          const v = velocity.current,
            speed = Math.hypot(v.x, v.y)
          if (controls && !reduced() && speed > 0.85 && e.timeStamp - v.t < 42) {
            const start = performance.now(),
              c = cam.current
            const coast = (t: number) => {
              const k = Math.min(48, 70 / speed) * (1 - Math.exp(-Math.max(0, t - start) / 60))
              apply({ ...c, x: c.x + v.x * k, y: c.y + v.y * k })
              if (!reduced() && t - start < 330) frame.current = requestAnimationFrame(coast)
            }
            frame.current = requestAnimationFrame(coast)
          }
          return
        }
        const matrix = world.current?.getScreenCTM()
        if (!matrix) return
        const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
        const k = Math.floor(point.x) + ',' + Math.floor(point.y)
        if (answers[k]) {
          if (controls && cam.current.s < 34 && e.pointerType !== 'mouse') {
            latest.current = { x: Math.floor(point.x), y: Math.floor(point.y) }
            zoom(44, undefined, true)
          }
          click(k)
        }
      }}
    >
      <g ref={world}>
        <rect width={n} height={m} fill={p.mini ? 'var(--block)' : 'var(--sparse)'} />
        {blocks}
        <g pointerEvents="none">
          <rect ref={outgoing} className="outgoing" opacity="0" fill="var(--wash)" />
          {r && (
            <rect
              key={preview ? 'preview' : r.key}
              className={'wash ' + (r.d ? 'vertical' : '')}
              x={r.x}
              y={r.y}
              width={r.d ? 1 : ps.length}
              height={r.d ? ps.length : 1}
              style={{ transformOrigin: x + 0.5 + 'px ' + (y + 0.5) + 'px' }}
            />
          )}
          {at && <rect className="current" x={x} y={y} width="1" height="1" />}
          {[inner, outer].map((d, i) => (
            <path
              key={i}
              className={i ? 'edges contour' : 'edges'}
              d={d}
              fill="none"
              stroke={i ? 'var(--contour)' : 'var(--line)'}
              strokeLinecap="square"
              strokeWidth={click || preview ? undefined : 0.035}
              vectorEffect={click || preview ? 'non-scaling-stroke' : undefined}
            />
          ))}
          {tiles.map((t) => (
            <Glyph
              key={t.k + ':' + face}
              t={t}
              n={n}
              active={at === t.k}
              mark={g?.marks[t.k]}
              wrong={g?.wrong[t.k]}
              letter={show ? answers[t.k] : g?.values[t.k]}
            />
          ))}
          {at && (
            <rect
              ref={line}
              className="traveler"
              x={x}
              y={y}
              width="1"
              height="1"
              fill="none"
              stroke="var(--cursor)"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      </g>
    </svg>
  )
  return (
    <>
      {drawing}
      {controls && (
        <div
          className="camera"
          onClick={(e) => {
            if (e.detail > 0)
              svg.current?.parentElement
                ?.querySelector<HTMLInputElement>('.capture')
                ?.focus({ preventScroll: true })
          }}
        >
          <button title="Zoom out" onClick={() => zoom(cam.current.s / 1.35)}>
            <Minus />
          </button>
          <button title="Fit grid" aria-label="Fit grid" onClick={() => zoom(0)}>
            <Scan /> <span>Fit</span>
          </button>
          <span className="percent" ref={percent}>
            100%
          </span>
          <button title="Zoom in" aria-label="Zoom" onClick={() => zoom(cam.current.s * 1.35)}>
            <Plus />
          </button>
          <button
            onClick={() => {
              const { w, h } = size.current,
                s = cam.current.s
              zoom(s, undefined, false, { s, x: (w - n * s) / 2, y: (h - m * s) / 2 })
            }}
          >
            Recenter
          </button>
          <button
            onClick={() => {
              if (!r) return
              const { w, h, base } = size.current,
                s = Math.max(base, Math.min(78, Math.max(32, ((r.d ? h : w) - 12) / ps.length))),
                mid = ps.length * s > (r.d ? h : w) ? (g?.pos || 0) + 0.5 : ps.length / 2
              zoom(s, undefined, false, {
                s,
                x: w / 2 - (r.x + (r.d ? 0.5 : mid)) * s,
                y: h / 2 - (r.y + (r.d ? mid : 0.5)) * s,
              })
            }}
          >
            Word focus
          </button>
        </div>
      )}
    </>
  )
}

const centers = new Map<string, [number, number]>()
function center(s: string): [number, number] {
  if (!centers.has(s)) {
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = '490 610px Inter,Arial'
    const t = ctx.measureText(s)
    centers.set(s, [
      0.5 + (t.actualBoundingBoxLeft - t.actualBoundingBoxRight) / 2000,
      0.5 + (t.actualBoundingBoxAscent - t.actualBoundingBoxDescent) / 2000,
    ])
  }
  return centers.get(s)!
}
document.fonts.ready.then(() => centers.clear())
const Glyph = memo(function Glyph({
  t,
  n,
  active,
  mark,
  wrong,
  letter,
}: {
  t: ReturnType<typeof geometry>['tiles'][number]
  n: number
  active: boolean
  mark?: string
  wrong?: string
  letter?: string
}) {
  return (
    <g transform={'translate(' + t.x + ' ' + t.y + ')'} className={active ? 'activeGlyph' : ''}>
      {t.n && (
        <text
          x={active ? 0.115 : 0.05}
          y={active ? 0.26 : 0.19}
          fontSize={n >= 10 ? 0.19 : 0.17}
          fontWeight="600"
        >
          {t.n}
        </text>
      )}
      {letter && (
        <text
          key={letter}
          className={'glyph ' + (mark || '')}
          x={center(letter)[0]}
          y={center(letter)[1]}
          fontSize=".61"
          fontWeight="490"
        >
          {letter}
        </text>
      )}
      {wrong && <path d="M.11 .92L.89 .08" stroke="var(--error)" strokeWidth=".054" />}
      {mark === 'revealed' && <path fill="var(--reveal)" d="M.73 1H1V.73Z" />}
    </g>
  )
})
