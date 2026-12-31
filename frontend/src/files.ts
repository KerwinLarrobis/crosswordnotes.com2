import { limits } from './contracts.ts'
import type { Page } from './contracts.ts'
class DocumentError extends Error {}
export async function readFile(file: File): Promise<Page[]> {
  try {
    return await extract(file)
  } catch (error) {
    if (error instanceof DocumentError) throw error
    throw new DocumentError('Unable to read this file. Check its format or paste the text.')
  }
}
async function extract(file: File): Promise<Page[]> {
  if (!file.size || file.size > limits.bytes)
    throw new DocumentError('Choose a nonempty file under 8 MB.')
  const data = new Uint8Array(await file.arrayBuffer())
  const pages: Page[] = []
  let remaining = limits.extracted
  function add(page: Page) {
    remaining -= page.text.length
    if (pages.length >= limits.sections || remaining < 0)
      throw new DocumentError('Split into files under 80 sections and 500,000 characters.')
    pages.push(page)
  }
  const decode = (bytes: Uint8Array) => new TextDecoder('utf8', { fatal: true }).decode(bytes)
  if (/\.txt$/i.test(file.name)) {
    const text = decode(data)
    if (text.includes('\0')) throw new DocumentError('Use a UTF-8 text file.')
    if (text.length > limits.extracted + limits.sections)
      throw new DocumentError('Choose up to 500,000 characters.')
    text
      .split(/\f|(?=^#{1,4} )/m, limits.sections + 1)
      .forEach((text, i) => add({ text, label: 'Section ' + (i + 1) }))
  } else if (/\.(docx|pptx)$/i.test(file.name)) {
    if (!data.subarray(0, 4).every((b, i) => b === [80, 75, 3, 4][i]) || data.length < 22)
      throw new DocumentError('Choose a valid Word or PowerPoint file.')
    const selected = new Map<string, number>()
    const { unzipSync } = await import('fflate')
    const ppt = /\.pptx$/i.test(file.name)
    let total = 0,
      count = 0
    const entries = unzipSync(data, {
      filter: (e) => {
        if (++count > 2000) throw new DocumentError('Too many archive files.')
        if (!(ppt ? /^ppt\/slides\/slide\d+\.xml$/ : /^word\/document\.xml$/).test(e.name))
          return false
        if (
          selected.has(e.name) ||
          selected.size >= limits.sections ||
          !e.originalSize ||
          (e.compression === 0 && e.originalSize !== e.size)
        )
          throw new DocumentError('Check the document format and limit presentations to 80 slides.')
        selected.set(e.name, e.originalSize)
        total += e.originalSize
        if (total > 12000000 || e.originalSize > 150 * e.size || e.originalSize > 5000000)
          throw new DocumentError('Document expansion limit reached.')
        return true
      },
    })
    if (!selected.size) throw new DocumentError('No readable document or slides found.')
    const { XMLParser, XMLValidator } = await import('fast-xml-parser')
    const parser = new XMLParser({
      preserveOrder: true,
      parseTagValue: false,
      trimValues: false,
      processEntities: false,
      maxNestedTags: 80,
    })
    for (const k of Object.keys(entries).sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    )) {
      if (entries[k].length !== selected.get(k)) throw new DocumentError('Incomplete document.')
      const xml = decode(entries[k])
      let tags = 0
      for (const c of xml)
        if (c === '<' && ++tags > 300000)
          throw new DocumentError('Document is too complex. Split it into smaller files.')
      if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
        throw new DocumentError('Unsupported document XML.')
      let text = ''
      function visit(nodes: Record<string, unknown>[], depth = 0) {
        if (depth > 80) throw new DocumentError('File too deeply nested.')
        for (const item of nodes) {
          if (text.length > remaining) throw new DocumentError('Choose up to 500,000 characters.')
          for (const [key, value] of Object.entries(item)) {
            if (key === '#text') {
              if (String(value).trim()) text += value
              continue
            }
            if (!Array.isArray(value)) continue
            visit(value, depth + 1)
            if (/:p$|:br$|:tr$/.test(key)) text += '\n'
            if (/:tab$|:tc$/.test(key)) text = text.trimEnd() + '\t'
          }
        }
      }
      const nodes: Record<string, unknown>[] = parser.parse(xml)
      const roots = nodes.flatMap((node) => Object.keys(node).filter((k) => !k.startsWith('?')))
      if (roots.length !== 1 || roots[0].split(':').at(-1) !== (ppt ? 'sld' : 'document'))
        throw new DocumentError('Choose a valid Word document or PowerPoint presentation.')
      visit(nodes)
      add({
        label: ppt ? 'Slide ' + k.match(/\d+/)![0] : 'Document',
        text: text
          .replace(/&amp;/g, '&')
          .replace(/&apos;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/\t\n/g, '\n'),
      })
    }
  } else if (/\.pdf$/i.test(file.name)) {
    if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-'))
      throw new DocumentError('Choose a valid PDF.')
    const pdf = await import('pdfjs-dist')
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdf.GlobalWorkerOptions.workerSrc = worker.default
    const loading = pdf.getDocument({
      data,
      stopAtErrors: true,
      useWorkerFetch: false,
      verbosity: 0,
      enableXfa: false,
      maxImageSize: 0,
      useSystemFonts: false,
      disableFontFace: true,
    })

    try {
      const doc = await loading.promise.catch((error) => {
        if (error?.name === 'PasswordException')
          throw new DocumentError('This PDF is password protected. Choose an unlocked copy.')
        throw error
      })
      if (doc.numPages > limits.sections) throw new DocumentError('Use a PDF of 80 pages or less.')
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p)
        const reader = page.streamTextContent().getReader()
        let count = 0
        try {
          let text = '',
            last = 0,
            end = 0
          while (true) {
            const chunk = await reader.read()
            if (chunk.done) break
            count += chunk.value.items.length
            if (count > 60000) throw new DocumentError('PDF page is too complex.')
            for (const item of chunk.value.items)
              if ('str' in item) {
                const x = item.transform[4],
                  y = item.transform[5]
                if (last && Math.abs(last - y) > 3) text += '\n'
                else if (x - end > 16) text += '\t'
                else if (x - end > 2) text += ' '
                text += item.str
                if (text.length > Math.min(100000, remaining))
                  throw new DocumentError('Split long PDF pages before uploading.')
                last = y
                end = x + item.width
              }
          }
          add({ label: 'Page ' + p, text: text.replace(/(\p{Ll}{3})-\n(?=\p{Ll})/gu, '$1') })
        } finally {
          await reader.cancel().catch(() => {})
          page.cleanup()
        }
      }
    } finally {
      await loading.destroy()
    }
  } else throw new DocumentError('Choose TXT, PDF, DOCX or PPTX.')
  if (!pages.some((p) => p.text.trim()))
    throw new DocumentError('No selectable text. Run OCR on scans or paste your notes.')
  if (pages.some((p) => p.text.includes('�')))
    throw new DocumentError('Unreadable characters detected. Check encoding or paste text.')
  return pages
}
