import { limits } from './contracts.ts'
import type { Page } from './contracts.ts'
export async function readFile(file: File): Promise<Page[]> {
  if (!file.size || file.size > limits.bytes) throw Error('Choose a nonempty file under 8 MB.')
  const data = new Uint8Array(await file.arrayBuffer())
  let pages: Page[] = []
  if (/\.txt$/i.test(file.name)) {
    const text = new TextDecoder('utf8', { fatal: true }).decode(data)
    if (text.includes('\0')) throw Error('Use a UTF-8 text file.')
    pages = text.split(/\f|(?=^#{1,4} )/m).map((text, i) => ({ text, label: 'Section ' + (i + 1) }))
  } else if (/\.(docx|pptx)$/i.test(file.name)) {
    const { unzipSync, strFromU8 } = await import('fflate')
    const ppt = /\.pptx$/i.test(file.name)
    let total = 0,
      count = 0
    const entries = unzipSync(data, {
      filter: (e) => {
        if (++count > 2000) throw Error('Too many archive files.')
        if (!(ppt ? /^ppt\/slides\/slide\d+\.xml$/ : /^word\/document\.xml$/).test(e.name))
          return false
        total += e.originalSize
        if (total > 12000000 || e.originalSize > 150 * e.size || e.originalSize > 5000000)
          throw Error('Document expansion limit reached.')
        return true
      },
    })
    const { XMLParser, XMLValidator } = await import('fast-xml-parser')
    const parser = new XMLParser({
      preserveOrder: true,
      parseTagValue: false,
      trimValues: false,
      processEntities: false,
    })
    for (const k of Object.keys(entries).sort((a, b) =>
      a.localeCompare(b, 'en', { numeric: true }),
    )) {
      const xml = strFromU8(entries[k])
      if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
        throw Error('Unsupported document XML.')
      let text = ''
      function visit(nodes: Record<string, unknown>[], depth = 0) {
        if (depth > 80) throw Error('File too deeply nested.')
        for (const item of nodes)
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
      visit(parser.parse(xml))
      pages.push({
        label: ppt ? 'Slide ' + k.match(/\d+/)![0] : 'Document',
        text: text
          .replace(/&amp;/g, '&')
          .replace(/&apos;/g, "'")
          .replace(/&quot;/g, '"')
          .replace(/\t\n/g, '\n'),
      })
    }
  } else if (/\.pdf$/i.test(file.name)) {
    const pdf = await import('pdfjs-dist')
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdf.GlobalWorkerOptions.workerSrc = worker.default
    const loading = pdf.getDocument({
      data,
      stopAtErrors: true,
      maxImageSize: 0,
      useSystemFonts: false,
      disableFontFace: true,
    })

    try {
      const doc = await loading.promise.catch((error) => {
        if (error?.name === 'PasswordException')
          throw Error('This PDF is password protected. Choose an unlocked copy.')
        throw error
      })
      if (doc.numPages > limits.sections) throw Error('Use a PDF of 80 pages or less.')
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p),
          items = (await page.getTextContent()).items
        if (items.length > 60000) throw Error('PDF page is too complex.')
        let text = '',
          last = 0,
          end = 0
        for (const item of items)
          if ('str' in item) {
            const x = item.transform[4],
              y = item.transform[5]
            if (last && Math.abs(last - y) > 3) text += '\n'
            else if (x - end > 16) text += '\t'
            else if (x - end > 2) text += ' '
            text += item.str
            last = y
            end = x + item.width
          }
        if (text.length > 100000) throw Error('Split long PDF pages before uploading.')
        pages.push({ label: 'Page ' + p, text: text.replace(/(\p{Ll}{3})-\n(?=\p{Ll})/gu, '$1') })
        page.cleanup()
      }
    } finally {
      await loading.destroy()
    }
  } else throw Error('Choose TXT, PDF, DOCX or PPTX.')
  if (
    pages.length > limits.sections ||
    pages.reduce((a, p) => a + p.text.length, 0) > limits.extracted
  )
    throw Error('Split into files under 80 sections and 500,000 characters.')
  if (!pages.some((p) => p.text.trim()))
    throw Error('No selectable text. Run OCR on scans or paste your notes.')
  if (pages.some((p) => p.text.includes('�')))
    throw Error('Unreadable characters detected. Check encoding or paste text.')
  return pages
}
