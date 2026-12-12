import clsx, { type ClassValue } from 'clsx'

export const cn = (...args: ClassValue[]) => clsx(args)

export const uid = (prefix = '') =>
  prefix ? `${prefix}_${Math.random().toString(36).slice(2, 9)}` : Math.random().toString(36).slice(2, 11)

// ── dates ───────────────────────────────────────────────────────────────────

export const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'

export const fmtDateTime = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString('bg-BG', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—'

export const fmtTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' }) : '—'

export const relativeTime = (iso?: string) => {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.round(diff / 60000)
  if (Math.abs(min) < 1) return 'сега'
  if (Math.abs(min) < 60) return min > 0 ? `преди ${min} мин` : `след ${-min} мин`
  const h = Math.round(min / 60)
  if (Math.abs(h) < 24) return h > 0 ? `преди ${h} ч` : `след ${-h} ч`
  const d = Math.round(h / 24)
  if (Math.abs(d) < 30) return d > 0 ? `преди ${d} дни` : `след ${-d} дни`
  return fmtDate(iso)
}

export const toLocalInput = (iso?: string) => {
  const d = iso ? new Date(iso) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : '')

export const clock = (totalSec: number) => {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`
}

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** Bulgarian pluralisation: 1 въпрос / 2 въпроса. */
export const p = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Cyrillic → Latin, used for generating e-mail addresses and slugs. */
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya',
}

export const translit = (text: string) =>
  text
    .toLowerCase()
    .split('')
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')

export const pct = (n: number, d: number) => (d <= 0 ? 0 : Math.round((n / d) * 1000) / 10)

export const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

export const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0)

export const groupBy = <T, K extends string | number>(xs: T[], key: (x: T) => K) =>
  xs.reduce<Record<K, T[]>>((acc, x) => {
    const k = key(x)
    ;(acc[k] ||= []).push(x)
    return acc
  }, {} as Record<K, T[]>)

// ── CSV ─────────────────────────────────────────────────────────────────────

export function toCsv(rows: Record<string, unknown>[], headers?: string[]): string {
  if (!rows.length) return ''
  const cols = headers ?? Object.keys(rows[0])
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
}

export function parseCsv(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!clean) return []
  const lines: string[][] = []
  let field = ''
  let row: string[] = []
  let inQuotes = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') inQuotes = false
      else field += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ',' || ch === ';') {
      row.push(field.trim())
      field = ''
    } else if (ch === '\n') {
      row.push(field.trim())
      lines.push(row)
      row = []
      field = ''
    } else field += ch
  }
  row.push(field.trim())
  lines.push(row)
  const [head, ...body] = lines
  return body
    .filter((r) => r.some((c) => c !== ''))
    .map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])))
}

export function download(filename: string, content: string | Blob, mime = 'text/plain;charset=utf-8') {
  const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : content
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export const downloadCsv = (filename: string, rows: Record<string, unknown>[]) =>
  download(filename, '\uFEFF' + toCsv(rows), 'text/csv;charset=utf-8')

/** Opens a print-ready window — used for PDF export of results, protocols and certificates. */
export function printHtml(title: string, body: string) {
  const w = window.open('', '_blank', 'width=900,height=700')
  if (!w) return
  w.document.write(`<!doctype html><html lang="bg"><head><meta charset="utf-8"><title>${title}</title>
  <style>
    *{box-sizing:border-box}
    body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;margin:32px;color:#101828}
    h1{font-size:22px;margin:0 0 4px}
    h2{font-size:15px;margin:24px 0 8px;color:#344054;text-transform:uppercase;letter-spacing:.06em}
    .muted{color:#667085;font-size:12px}
    table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12px}
    th,td{border-bottom:1px solid #e4e7ec;padding:8px 6px;text-align:left}
    th{background:#f9fafb;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#475467}
    .badge{display:inline-block;padding:2px 8px;border-radius:999px;background:#f7edff;color:#6b00c2;font-size:11px}
    .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #7f00e5;padding-bottom:12px}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:16px}
    .box{border:1px solid #e4e7ec;border-radius:8px;padding:10px}
    @media print{body{margin:12mm}}
  </style></head><body>${body}</body></html>`)
  w.document.close()
  setTimeout(() => w.print(), 350)
}

export const roleBadgeTone = (role: string) =>
  role === 'superadmin'
    ? 'violet'
    : role === 'org_admin'
      ? 'blue'
      : role === 'teacher'
        ? 'green'
        : role === 'proctor'
          ? 'amber'
          : 'slate'
