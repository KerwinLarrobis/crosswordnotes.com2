const pages: Record<string, [string, string]> = {
  '/how-to-play': [
    'How to play',
    'Learn how to enter letters, change direction, check answers and resume a saved crossword.',
  ],
  '/tips': [
    'Better notes',
    'See how headings, vocabulary lists, definitions and clearer sentences improve your crossword clues.',
  ],
  '/how-it-works': [
    'How it works',
    'Explore local text processing, dictionary clues and a recorded crossword grid search step by step.',
  ],
  '/about': ['About', 'Meet the creator of Crossword Notes and try a short interactive puzzle.'],
  '/privacy': [
    'Privacy',
    'Learn what your browser processes, what the site downloads and how to clear local crossword data.',
  ],
  '/terms': [
    'Terms',
    'Read the terms for using study material, creating puzzles and sharing crossword files.',
  ],
  '/local-data': [
    'Local data',
    'Manage your saved puzzle, download a portable copy or clear data in this browser.',
  ],
}
export const links = Object.fromEntries(
  Object.entries(pages).map(([route, [label]]) => [route, label]),
)
export const origin = 'https://www.crosswordnotes.com'
export function metadata(route: string) {
  const home = route === '/'
  const [name, description] = Object.hasOwn(pages, route)
    ? pages[route]
    : home
      ? [
          'Personal puzzle studio',
          'Make and solve a crossword from course notes, definitions or vocabulary lists in your browser.',
        ]
      : ['Page unavailable', 'Return to Crossword Notes to make a puzzle.']
  return {
    title: home ? 'Crossword Notes — ' + name : name + ' — Crossword Notes',
    description,
    url: origin + (home || Object.hasOwn(pages, route) ? route : '/'),
  }
}
