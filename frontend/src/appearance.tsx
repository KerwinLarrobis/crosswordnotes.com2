import { useId, useRef, useSyncExternalStore } from 'react'
import { Check, Contrast, Moon, Sun, BookOpen } from 'lucide-react'
import { reduced } from './motion.ts'

const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')
const icons = { system: Contrast, light: Sun, dark: Moon, paper: BookOpen }
type Mode = keyof typeof icons
const modes = Object.keys(icons) as Mode[]
let timer = 0

function resolve() {
  const mode = root.dataset.mode ?? 'paper'
  const color = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
  if (color === root.dataset.theme) return
  if (!reduced()) {
    root.classList.add('blend')
    clearTimeout(timer)
    timer = window.setTimeout(() => root.classList.remove('blend'), 300)
  }
  root.dataset.theme = color
}
system.addEventListener('change', resolve)
resolve()

function choose(key: 'theme' | 'title', value: string) {
  const url = new URL(location.href)
  if (url.searchParams.has(key)) {
    url.searchParams.set(key, value)
    history.replaceState(history.state, '', url)
  } else {
    try {
      localStorage.setItem('crossword.' + key, value)
    } catch {
      /* Session only */
    }
  }
  if (key === 'theme') root.dataset.mode = value
  else root.dataset.title = value
  resolve()
  window.dispatchEvent(new Event('appearance'))
}

function subscribe(update: () => void) {
  window.addEventListener('appearance', update)
  return () => window.removeEventListener('appearance', update)
}
export function useTyping() {
  return useSyncExternalStore(subscribe, () => root.dataset.title !== 'static')
}

export function Appearance({ solver = false }: { solver?: boolean }) {
  const id = useId()
  const mode = useSyncExternalStore(subscribe, () => (root.dataset.mode ?? 'paper') as Mode)
  const typing = useTyping()
  const Icon = icons[mode] || BookOpen
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  function dismiss() {
    panel.current?.hidePopover()
    const target = solver ? document.querySelector<HTMLInputElement>('.capture') : null
    ;(target ?? trigger.current)?.focus({ preventScroll: true })
  }
  return (
    <section className="appearance">
      <button
        className="paletteToggle"
        ref={trigger}
        title="Appearance"
        aria-label="Appearance"
        popoverTarget={id}
        onClick={() => {
          const menu = panel.current!
          const box = trigger.current!.getBoundingClientRect()
          menu.style.top = box.bottom + 4 + 'px'
          menu.style.right = Math.max(10, Math.min(innerWidth - 214, innerWidth - box.right)) + 'px'
        }}
      >
        <Icon key={mode} />
      </button>
      <div
        id={id}
        popover="auto"
        className="appearancePanel"
        ref={panel}
        onToggle={(e) => {
          const open = e.currentTarget.matches(':popover-open')
          if (open)
            e.currentTarget
              .querySelector<HTMLButtonElement>('[aria-checked=true]')
              ?.focus({ preventScroll: true })
          window.dispatchEvent(new Event('palette'))
        }}
        onBlur={(e) => {
          if (
            e.relatedTarget &&
            !e.currentTarget.contains(e.relatedTarget) &&
            e.relatedTarget !== trigger.current
          )
            e.currentTarget.hidePopover()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            dismiss()
          }
          const step = ['ArrowDown', 'ArrowRight'].includes(e.key)
            ? 1
            : ['ArrowUp', 'ArrowLeft'].includes(e.key)
              ? -1
              : 0
          if (!step) return
          e.preventDefault()
          const list = Array.from(e.currentTarget.querySelectorAll('button'))
          list[
            (list.indexOf(e.target as HTMLButtonElement) + step + list.length) % list.length
          ].focus()
        }}
      >
        <div role="radiogroup" aria-label="Theme">
          {modes.map((value) => (
            <button
              key={value}
              role="radio"
              aria-checked={mode === value}
              onClick={() => {
                choose('theme', value)
                dismiss()
              }}
            >
              <i className={'sample-' + value} />
              {value[0].toUpperCase() + value.slice(1)}
              {mode === value && <Check />}
            </button>
          ))}
        </div>
        <button
          className="animateTitle"
          role="switch"
          aria-checked={typing}
          onClick={() => choose('title', typing ? 'static' : 'animated')}
        >
          Animated title {typing && <Check />}
        </button>
      </div>
    </section>
  )
}
