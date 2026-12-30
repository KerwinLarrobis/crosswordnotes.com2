import { generic } from './table.ts'
import { permitted } from './editorial.ts'
export function leaks(clue: string, key: string) {
  const words =
    clue
      .toUpperCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[A-Z]+/g) || []
  return words.some(
    (w, i) =>
      [
        w,
        w.replace(/(?:ES|S|ED|ING|LY)$/, ''),
        w.replace(/IES$/, 'Y'),
        w.replace(/(?:D|S)$/, ''),
      ].includes(key) || [2, 3, 4, 5].some((n) => words.slice(i, i + n).join('') === key),
  )
}
export function fair(c: string, k: string) {
  return (
    permitted(c, k) ||
    (!generic.test(c.trim()) &&
      /[a-z]{2}/i.test(c) &&
      !/^[–—:=-]/.test(c) &&
      !/^(?:something|stuff|related to|associated with|see above|definition of|unknown|undefined|term for|key idea)\b|^(?:someone|somebody|a thing|a person|thing|various|n\/a)$/i.test(
        c,
      ) &&
      !/[<>]|\b(?:him|her|their|its)\s*$/i.test(c) &&
      c.length > 3 &&
      c.length <= 260 &&
      !leaks(c, k) &&
      !/__|\b\d+[- ](?:across|down)|^(?:it|they|he|she|this|that|these|those|term associated with|not|a data structure$|data structure$)\b|ignore (all|previous)|system prompt|https?:/i.test(
        c,
      ))
  )
}
