import { label, type Run } from './contracts.ts'
export type Device = {
  family:
    | 'anagram'
    | 'reversal'
    | 'initials'
    | 'hidden'
    | 'completion'
    | 'wordplay'
    | 'partners'
    | 'response'
    | 'translation'
    | 'example'
    | 'abbreviation'
  clue: string
  proof?: string
}
const catalog: Record<string, Device> = {
  TEA: { family: 'anagram', clue: 'Eat, scrambled', proof: 'EAT' },
  STAR: { family: 'reversal', clue: 'Rats running backward', proof: 'RATS' },
  CPU: {
    family: 'initials',
    clue: 'Central processing unit, initially',
    proof: 'Central Processing Unit',
  },
  ART: { family: 'hidden', clue: 'Hidden in a smart reply', proof: 'SMART' },
  GRAVITATION: {
    family: 'completion',
    clue: 'Newton’s law of universal ___',
    proof: 'Newton’s law of universal gravitation',
  },
  BAT: { family: 'wordplay', clue: 'One that flies at night or swings by day?' },
  PAPER: { family: 'partners', clue: 'Word after wall or news' },
  YES: { family: 'response', clue: '“Count me in!”' },
  HOLA: { family: 'translation', clue: 'Hello, in Spanish' },
  CAT: { family: 'example', clue: 'A tabby, for example' },
  RAM: { family: 'abbreviation', clue: 'Volatile working storage, briefly' },
}
export function device(k: string) {
  const d = catalog[k]
  if (!d) return
  const s = d.proof || ''
  if (d.family === 'anagram' && [...s].sort().join('') !== [...k].sort().join('')) return
  if (d.family === 'reversal' && [...s].reverse().join('') !== k) return
  if (
    d.family === 'initials' &&
    s
      .split(' ')
      .map((w) => w[0])
      .join('') !== k
  )
    return
  if (d.family === 'hidden' && (!s.includes(k) || !d.clue.toUpperCase().includes(s))) return
  if (d.family === 'completion' && d.clue.replace('___', k).toUpperCase() !== s.toUpperCase())
    return
  return d
}
export function permitted(c: string, k: string) {
  return device(k)?.clue === c
}
export function linked(rs: Run[]) {
  const source = rs.find((r) => r.key === 'PEN' && r.kind === 'Dictionary')
  if (!source) return rs
  return rs.map((r) =>
    r.key === 'INK' && r.kind === 'Dictionary'
      ? { ...r, clue: 'Writing fluid for ' + label(source), link: source.source.id }
      : r,
  )
}
