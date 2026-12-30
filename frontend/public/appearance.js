// Blocking head script. Resolve the canvas before loading the app or its styles.
;(() => {
  const root = document.documentElement
  const params = new URLSearchParams(location.search)
  function preference(name, choices, fallback) {
    const review = params.get(name)
    if (choices.includes(review)) return review
    try {
      const stored = localStorage.getItem('crossword.' + name)
      if (choices.includes(stored)) return stored
    } catch {
      /* Storage is optional. */
    }
    return fallback
  }
  const mode = preference('theme', ['system', 'light', 'dark', 'paper'], 'system')
  root.dataset.mode = mode
  root.dataset.title = preference('title', ['static', 'animated'], 'animated')
  root.dataset.theme =
    mode === 'system'
      ? matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : mode
})()
