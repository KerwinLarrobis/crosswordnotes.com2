import { useLayoutEffect, useRef } from 'react'
import { useTyping } from './appearance.tsx'
import { media, reduced } from './motion.ts'
import { lines, sequence } from './typing.ts'

export function Masthead({ paused }: { paused: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const enabled = useTyping()
  const recent = useRef<string[]>([])
  useLayoutEffect(() => {
    if (!enabled || paused || !window.IntersectionObserver || !window.ResizeObserver) return
    const el = heading.current!
    const rows = el.querySelectorAll('span')
    const layers = Array.from(rows, (row) => row.querySelector('i')!)
    let visible = false,
      ready = false,
      disposed = false,
      timer = 0
    function reset() {
      clearTimeout(timer)
      delete el.dataset.success
      rows.forEach((row) => {
        row.removeAttribute('data-edit')
        row.querySelector('i')!.textContent = ''
      })
    }
    function allowed() {
      return (
        !disposed &&
        ready &&
        visible &&
        !reduced() &&
        !document.hidden &&
        !document.querySelector(
          'dialog[open],.appearancePanel:popover-open,.write :focus:is(input,textarea,select)',
        )
      )
    }
    function schedule() {
      reset()
      if (!allowed()) return
      timer = window.setTimeout(play, 930)
    }
    function play() {
      try {
        // Measure actual shaped words in the reserved rows before playing the script.
        rows.forEach((row) => (row.dataset.edit = 'still'))
        function fits(line: number, text: string) {
          layers[line].textContent = text
          const width = layers[line].getBoundingClientRect().width
          return width > 0 && width <= rows[line].clientWidth
        }
        const frames = sequence(recent.current, fits)
        const valid = lines.every((word, line) => fits(line, word))
        if (!frames.length || !valid) return reset()
        delete el.dataset.success
        let index = 0
        function advance() {
          try {
            if (!allowed()) return reset()
            const { line, text, ms, success } = frames[index++]
            const layer = layers[line]
            rows[1 - line].dataset.edit = 'still'
            layer.textContent = text
            rows[line].dataset.edit = ms > 250 ? 'pause' : 'type'
            const width = layer.getBoundingClientRect().width
            if (!width || width > rows[line].clientWidth) return reset()
            layer.style.setProperty('--tip', width + 'px')
            if (success) {
              rows[line].dataset.edit = 'still'
              el.dataset.success = ''
            }
            timer = window.setTimeout(success ? play : advance, ms)
          } catch {
            reset()
          }
        }
        advance()
      } catch {
        reset()
      }
    }
    const viewport = new IntersectionObserver(
      ([entry]) => {
        visible = entry.intersectionRatio >= 0.65
        schedule()
      },
      { threshold: 0.65 },
    )
    const size = new ResizeObserver(schedule)
    viewport.observe(el)
    size.observe(el)
    const events = ['visibilitychange', 'focusin', 'focusout', 'palette', 'popstate']
    events.forEach((name) => window.addEventListener(name, schedule, true))
    media.addEventListener('change', schedule)
    document.fonts.load('450 32px Inter').then((fonts) => {
      if (disposed || !fonts.length) return
      ready = true
      schedule()
    }, reset)
    return () => {
      disposed = true
      reset()
      viewport.disconnect()
      size.disconnect()
      events.forEach((name) => window.removeEventListener(name, schedule, true))
      media.removeEventListener('change', schedule)
    }
  }, [enabled, paused])
  return (
    <h1 ref={heading} aria-label="Crossword Notes">
      {lines.map((line) => (
        <span key={line}>
          {line}
          <i aria-hidden="true" />
        </span>
      ))}
    </h1>
  )
}
