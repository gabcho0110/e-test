/**
 * Extracts plain text from study materials uploaded in the browser.
 * Supported: .txt, .md, .docx (Word) and .pdf. Nothing is uploaded to a server.
 */

export const MATERIAL_ACCEPT =
  '.txt,.md,.docx,.pdf,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** Upper bound for extracted text so the local generator stays responsive. */
export const MAX_MATERIAL_CHARS = 120_000

export interface ExtractedMaterial {
  fileName: string
  text: string
  pages?: number
  truncated?: boolean
}

function normalize(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function extOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i).toLowerCase() : ''
}

async function extractPdf(file: File): Promise<{ text: string; pages: number }> {
  const pdfjs = await import('pdfjs-dist')
  const workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc

  const data = new Uint8Array(await file.arrayBuffer())
  const task = pdfjs.getDocument({ data })
  const doc = await task.promise
  const pages = doc.numPages
  const parts: string[] = []
  try {
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      const lines: string[] = []
      let line = ''
      let lastY: number | null = null
      for (const item of content.items) {
        if (!('str' in item) || typeof item.str !== 'string') continue
        const y = Array.isArray(item.transform) ? item.transform[5] : null
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
          if (line.trim()) lines.push(line.trim())
          line = ''
        }
        line += item.str
        if (!/\s$/.test(item.str) && item.hasEOL) line += '\n'
        else if (!/\s$/.test(item.str)) line += ' '
        if (y !== null) lastY = y
      }
      if (line.trim()) lines.push(line.trim())
      parts.push(lines.join('\n'))
    }
  } finally {
    await doc.cleanup().catch(() => {})
    await task.destroy().catch(() => {})
  }
  return { text: parts.join('\n\n'), pages }
}

async function extractDocx(file: File): Promise<string> {
  const mammoth = (await import('mammoth/mammoth.browser.js')).default
  const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
  return res.value
}

export async function extractTextFromFile(file: File): Promise<ExtractedMaterial> {
  const ext = extOf(file.name)
  const type = (file.type || '').toLowerCase()
  const isTxt = ext === '.txt' || ext === '.md' || type === 'text/plain' || type === 'text/markdown'
  const isDocx =
    ext === '.docx' || type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  const isPdf = ext === '.pdf' || type === 'application/pdf'

  if (ext === '.doc') {
    throw new Error('Старият формат .doc не се поддържа. Запишете файла като .docx или .pdf и го качете отново.')
  }
  if (!isTxt && !isDocx && !isPdf) {
    throw new Error('Неподдържан файл. Качете Word (.docx), PDF (.pdf), .txt или .md.')
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Файлът е твърде голям (максимум 25 MB).')
  }

  let raw = ''
  let pages: number | undefined
  if (isTxt) {
    raw = await file.text()
  } else if (isDocx) {
    raw = await extractDocx(file)
  } else {
    const pdf = await extractPdf(file)
    raw = pdf.text
    pages = pdf.pages
  }

  const text = normalize(raw)
  if (!text) {
    throw new Error(
      isPdf
        ? 'PDF файлът не съдържа извлечим текст (вероятно е сканиран). Опитайте с .docx или въведете материала ръчно.'
        : 'Файлът не съдържа текст.',
    )
  }
  const truncated = text.length > MAX_MATERIAL_CHARS
  return {
    fileName: file.name,
    text: truncated ? text.slice(0, MAX_MATERIAL_CHARS) : text,
    pages,
    truncated,
  }
}
