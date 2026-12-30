import { reflow } from './reflow.ts'
import { readFile } from './files.ts'
import { construct } from './generation.ts'
import { dictionary } from './lexicon.ts'
import { analyze } from './input.ts'
self.onmessage = async ({ data }) => {
  try {
    if (data.reflow)
      self.postMessage({ p: reflow(data.reflow, data.key, data.answer, data.clue, data.pins) })
    else if (data.file) self.postMessage({ pages: await readFile(data.file) })
    else {
      const { pages, options, setup } = data
      const a = analyze(
        pages.map((p: { text: string }) => p.text).join('\n'),
        options.format,
        options.count,
      )
      const need = a.terms.some((t) => !t.clue) && (a.kind !== 'Pairs' || setup?.fillMissing)
      if (need) self.postMessage({ stage: 'Opening the local dictionary' })
      const lex = need ? await dictionary() : {}
      const parts = construct(pages, options, lex, setup, (stage, current) =>
        self.postMessage({ stage, current }),
      )
      self.postMessage({ p: parts[0], parts: parts.slice(1) })
    }
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Unable to read notes.' })
  }
}
