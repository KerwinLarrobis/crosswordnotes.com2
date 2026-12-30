export const media = matchMedia('(prefers-reduced-motion: reduce)')
function valid(value: string | null) {
  return value === 'full' || value === 'reduced' || value === 'system' ? value : null
}
let saved: string | null = null
try {
  saved = valid(localStorage.getItem('crossword.motion'))
} catch {
  // Explicit choices still work in memory when storage is blocked.
}
export function motion() {
  const override = valid(new URLSearchParams(location.search).get('motion'))
  // Never persist an inferred default as an explicit override of device accessibility.
  return override ?? saved ?? (media.matches ? 'system' : 'full')
}
export function setMotion(value: string) {
  if (!valid(value)) return
  const url = new URL(location.href)
  if (url.searchParams.has('motion')) {
    url.searchParams.set('motion', value)
    history.replaceState(history.state, '', url)
  } else {
    saved = value
    try {
      localStorage.setItem('crossword.motion', value)
    } catch {
      // Session only.
    }
  }
  syncMotion()
}
export function reduced() {
  const mode = motion()
  return mode === 'reduced' || (mode === 'system' && media.matches)
}
function syncMotion() {
  document.documentElement.classList.toggle('reduced', reduced())
  if (reduced()) document.getAnimations().forEach((a) => a.finish())
}
syncMotion()
media.addEventListener('change', syncMotion)
window.addEventListener('popstate', syncMotion)
export function capture(fresh = false) {
  const world = document.querySelector<SVGGElement>('.preview .grid>g,.field .grid>g')
  const title = document.querySelector('.puzzleName')?.getBoundingClientRect()
  const from = world?.firstElementChild?.getBoundingClientRect()
  const visible = world?.ownerSVGElement?.getBoundingClientRect()
  return (home: boolean) => {
    if (reduced()) return
    const el = document.querySelector<SVGGElement>('.preview .grid>g,.field .grid>g')
    const svg = el?.ownerSVGElement,
      to = el?.firstElementChild?.getBoundingClientRect()
    const options = { duration: 410, easing: 'cubic-bezier(.22,.72,.2,1)' }
    if (fresh) svg?.animate([{ clipPath: 'inset(0 0 100%)' }, { clipPath: 'inset(0)' }], options)
    else if (from && visible && to && svg && to.width && to.height) {
      const box = svg.getBoundingClientRect()
      const width = Math.min(from.width, visible.width),
        height = Math.min(from.height, visible.height)
      const s = Math.min(width / to.width, height / to.height)
      const x = from.width > visible.width ? visible.left : from.left
      const y = from.height > visible.height ? visible.top : from.top
      const dx = x + (width - to.width * s) / 2 - box.left - (to.left - box.left) * s
      const dy = y + (height - to.height * s) / 2 - box.top - (to.top - box.top) * s
      svg.animate(
        [
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + s + ')' },
          { transform: 'none' },
        ],
        options,
      )
    }
    const name = document.querySelector('.puzzleName'),
      rect = name?.getBoundingClientRect()
    if (!fresh && name && rect && title)
      name.animate(
        [
          {
            transform:
              'translate(' +
              (title.left - rect.left) +
              'px,' +
              (title.top - rect.top) +
              'px) scale(' +
              title.height / rect.height +
              ')',
          },
          { transform: 'none' },
        ],
        options,
      )
    document
      .querySelectorAll(
        home ? '.write,.progress,.issue,.return' : '.pane,.tools,.demoFoot,.camera,.grip',
      )
      .forEach((node, i) => {
        const clipPath = home ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)'
        node.animate([{ clipPath }, { clipPath, offset: 0.48 }, { clipPath: 'inset(-5px)' }], {
          duration: 370 + 14 * i,
        })
      })
  }
}
