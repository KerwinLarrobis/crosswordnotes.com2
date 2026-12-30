import { start } from './play.ts'
import { demo, starters } from './mini.ts'
import { path, defaults, type Run } from './contracts.ts'
import { number } from './grid.ts'
import { generate } from './engine.ts'
export const titles = ['New Waves', 'Solar Wind', 'Seven by seven', 'Night sky', 'The Mini']
const sky: [string, number, number, 0 | 1, string][] = [
  ['SUPERNOVA', 1, 0, 0, 'Explosive end of some stars'],
  ['PULSAR', 12, 2, 0, 'Spinning source of regular radio flashes'],
  ['HELIOSPHERE', 0, 3, 0, 'Bubble surrounding our planetary system'],
  ['LUNARECLIPSE', 1, 5, 0, 'When Earth casts its shadow on the Moon'],
  ['BLACKHOLE', 9, 8, 0, 'Object with an inescapable gravitational pull'],
  ['REDGIANT', 2, 10, 0, 'Cool expanded star late in its life'],
  ['NEUTRONSTAR', 13, 11, 0, 'Dense remnant of a massive stellar collapse'],
  ['EVENTHORIZON', 1, 12, 0, 'Boundary beyond which light cannot escape'],
  ['MILKYWAY', 11, 15, 0, 'Our home galaxy'],
  ['SATELLITE', 1, 0, 1, 'Object circling a larger body'],
  ['DARKMATTER', 17, 0, 1, 'Invisible mass inferred from its pull on visible objects'],
  ['SOLARWIND', 4, 2, 1, 'Stream of particles from our star'],
  ['ORBIT', 9, 2, 1, 'Path around a star'],
  ['CONSTELLATION', 21, 2, 1, 'Recognized pattern in the night sky'],
  ['ASTRONAUT', 15, 4, 1, 'Space traveler'],
  ['EXOPLANET', 19, 5, 1, 'World orbiting another star'],
  ['ASTEROIDBELT', 23, 7, 1, 'Rocky region between Mars and Jupiter'],
  ['ASTRONOMY', 11, 8, 1, 'Study of objects beyond Earth'],
  ['GRAVITY', 2, 9, 1, 'Attraction between masses'],
  ['LIGHTYEAR', 6, 9, 1, 'Distance a beam travels in one year'],
  ['ANDROMEDA', 8, 9, 1, 'Nearest large spiral galaxy to ours'],
  ['NEBULA', 4, 12, 1, 'Interstellar cloud'],
]
const phrases: Record<string, string> = {
  SOLARWIND: 'Solar wind',
  MILKYWAY: 'Milky Way',
  BLACKHOLE: 'Black hole',
  REDGIANT: 'Red giant',
  DARKMATTER: 'Dark matter',
  LIGHTYEAR: 'Light year',
  LUNARECLIPSE: 'Lunar eclipse',
  EVENTHORIZON: 'Event horizon',
  NEUTRONSTAR: 'Neutron star',
  ASTEROIDBELT: 'Asteroid belt',
}
export function edition(i: number) {
  if (!i || i === 4)
    return { ...start(demo, titles[i], starters), prepared: true, index: 2, pos: 2 }
  const p =
    i === 1
      ? {
          ...demo,
          mini: false,
          runs: number(
            sky.map(([key, x, y, d, clue], j): Run => ({
              key,
              answer: phrases[key] || key,
              x,
              y,
              d,
              n: 0,
              clue,
              choices: [clue],
              kind: 'Extra',
              sense: '',
              weight: 1,
              source: { label: 'Astronomy sample', id: 'a' + j, paragraph: 0, start: 0, end: 0 },
            })),
          ),
        }
      : generate(
          [
            {
              label: 'Example',
              text: i === 2 ? 'idea near test' : 'moon, comet, eclipse, orbit, galaxy, star',
            },
          ],
          { ...defaults, size: i === 2 ? 7 : 0, extras: true, count: 6 },
        )
  const values = Object.fromEntries(
    p.runs.slice(1, 3).flatMap((r) => path(r).map((k, j) => [k, r.key[j]])),
  )
  return { ...start(p, titles[i], values), prepared: true }
}
