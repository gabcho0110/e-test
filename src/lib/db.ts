/**
 * Data access layer with two interchangeable backends:
 *
 *  • firebase  — Cloud Firestore (production, real-time, tenant-isolated by rules)
 *  • demo      — localStorage document store with a pre-seeded dataset, so the
 *                whole product can be explored without any backend setup.
 *
 * Every screen talks only to this module, which keeps the UI backend-agnostic.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore'
import { fs } from '../firebase'

export type Mode = 'firebase' | 'demo'
export type WhereOp = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'array-contains' | 'array-contains-any' | 'in'

export interface DbQuery {
  where?: [string, WhereOp, unknown][]
  orderBy?: [string, 'asc' | 'desc']
  limit?: number
}

const MODE_KEY = 'examina.mode'

export function getMode(): Mode {
  return localStorage.getItem(MODE_KEY) === 'demo' ? 'demo' : 'firebase'
}

export function setMode(mode: Mode) {
  localStorage.setItem(MODE_KEY, mode)
}

export function newId(prefix = ''): string {
  const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
  return prefix ? `${prefix}_${id}` : id
}

// ── demo backend ────────────────────────────────────────────────────────────

const DEMO_PREFIX = 'examina.db.'
const listeners = new Map<string, Set<() => void>>()

function demoRead<T>(col: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(DEMO_PREFIX + col) || '[]') as T[]
  } catch {
    return []
  }
}

function demoWrite<T>(col: string, rows: T[]) {
  localStorage.setItem(DEMO_PREFIX + col, JSON.stringify(rows))
  listeners.get(col)?.forEach((fn) => fn())
}

function match(row: Record<string, unknown>, [field, op, value]: [string, WhereOp, unknown]) {
  const v = row[field]
  switch (op) {
    case '==':
      return v === value
    case '!=':
      return v !== value
    case '<':
      return (v as number) < (value as number)
    case '<=':
      return (v as number) <= (value as number)
    case '>':
      return (v as number) > (value as number)
    case '>=':
      return (v as number) >= (value as number)
    case 'array-contains':
      return Array.isArray(v) && v.includes(value)
    case 'array-contains-any':
      return Array.isArray(v) && Array.isArray(value) && value.some((x) => v.includes(x))
    case 'in':
      return Array.isArray(value) && (value as unknown[]).includes(v)
    default:
      return false
  }
}

function applyQuery<T extends Record<string, unknown>>(rows: T[], q?: DbQuery): T[] {
  let out = rows
  if (q?.where?.length) out = out.filter((r) => q.where!.every((w) => match(r, w)))
  if (q?.orderBy) {
    const [field, dir] = q.orderBy
    out = [...out].sort((a, b) => {
      const av = a[field] as never
      const bv = b[field] as never
      if (av === bv) return 0
      const res = av > bv ? 1 : -1
      return dir === 'desc' ? -res : res
    })
  }
  if (q?.limit) out = out.slice(0, q.limit)
  return out
}

// ── public API ──────────────────────────────────────────────────────────────

/**
 * Firestore rejects `undefined` values, and optional domain fields (parentId,
 * faculty, phone…) are frequently undefined. Strip them recursively before
 * writing so a missing optional field never breaks a save.
 */
function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean)
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue
      out[k] = clean(v)
    }
    return out
  }
  return value
}

export const db = {
  mode: getMode,

  async list<T>(col: string, q?: DbQuery): Promise<T[]> {
    if (getMode() === 'demo') {
      return applyQuery(demoRead<Record<string, unknown>>(col), q) as T[]
    }
    // Only equality / array filters go to Firestore; sorting and limits are applied
    // client-side so the app never depends on composite index deployments.
    const ref = collection(fs, col)
    const constraints = (q?.where ?? []).map(([f, op, v]) => where(f, op as never, v as never))
    const snap = await getDocs(constraints.length ? query(ref, ...constraints) : query(ref))
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T)
    return applyQuery(rows as Record<string, unknown>[], { orderBy: q?.orderBy, limit: q?.limit }) as T[]
  },

  async get<T>(col: string, id: string): Promise<T | null> {
    if (getMode() === 'demo') {
      return (demoRead<Record<string, unknown>>(col).find((r) => r.id === id) as T) ?? null
    }
    const snap = await getDoc(doc(fs, col, id))
    return snap.exists() ? ({ id: snap.id, ...snap.data() } as T) : null
  },

  async create<T extends { id?: string }>(col: string, data: T): Promise<T & { id: string }> {
    const id = data.id || newId()
    const row = { ...data, id }
    if (getMode() === 'demo') {
      const rows = demoRead<Record<string, unknown>>(col)
      rows.unshift(row as Record<string, unknown>)
      demoWrite(col, rows)
      return row as T & { id: string }
    }
    await setDoc(doc(fs, col, id), clean(row) as DocumentData)
    return row as T & { id: string }
  },

  async update(col: string, id: string, patch: Record<string, unknown>): Promise<void> {
    if (getMode() === 'demo') {
      const rows = demoRead<Record<string, unknown>>(col).map((r) => (r.id === id ? { ...r, ...patch } : r))
      demoWrite(col, rows)
      return
    }
    // `undefined` is not a valid Firestore value — drop those keys instead of failing the write
    await updateDoc(doc(fs, col, id), clean(patch) as DocumentData)
  },

  async remove(col: string, id: string): Promise<void> {
    if (getMode() === 'demo') {
      demoWrite(col, demoRead<Record<string, unknown>>(col).filter((r) => r.id !== id))
      return
    }
    await deleteDoc(doc(fs, col, id))
  },

  async bulkCreate<T extends { id?: string }>(col: string, rows: T[]): Promise<void> {
    if (getMode() === 'demo') {
      const existing = demoRead<Record<string, unknown>>(col)
      const created = rows.map((r) => ({ ...r, id: r.id || newId() }))
      demoWrite(col, [...created, ...existing])
      return
    }
    await Promise.all(rows.map((r) => db.create(col, r)))
  },

  /** Real-time subscription to a single document. */
  subscribeDoc<T>(col: string, id: string, cb: (row: T | null) => void): Unsubscribe {
    if (getMode() === 'demo') {
      const emit = () => cb((demoRead<Record<string, unknown>>(col).find((r) => r.id === id) as T) ?? null)
      emit()
      const set = listeners.get(col) ?? new Set()
      set.add(emit)
      listeners.set(col, set)
      return () => set.delete(emit)
    }
    return onSnapshot(
      doc(fs, col, id),
      (snap) => {
        cb(snap.exists() ? ({ id: snap.id, ...snap.data() } as T) : null)
      },
      (error) => {
        console.error(`[db] document subscription failed for "${col}/${id}"`, error)
      },
    )
  },

  /** Real-time subscription. In demo mode this is a local change emitter. */
  subscribe<T>(col: string, q: DbQuery | undefined, cb: (rows: T[]) => void): Unsubscribe {
    if (getMode() === 'demo') {
      const emit = () => cb(applyQuery(demoRead<Record<string, unknown>>(col), q) as T[])
      emit()
      const set = listeners.get(col) ?? new Set()
      set.add(emit)
      listeners.set(col, set)
      return () => set.delete(emit)
    }
    const ref = collection(fs, col)
    const constraints = (q?.where ?? []).map(([f, op, v]) => where(f, op as never, v as never))
    return onSnapshot(
      constraints.length ? query(ref, ...constraints) : query(ref),
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T)
        cb(applyQuery(rows as Record<string, unknown>[], { orderBy: q?.orderBy, limit: q?.limit }) as T[])
      },
      (error) => {
        console.error(`[db] subscription failed for "${col}"`, error)
      },
    )
  },
}

/** Wipe the local demo database (used by Settings → reset demo data). */
export function resetDemoDb() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(DEMO_PREFIX))
    .forEach((k) => localStorage.removeItem(k))
}
