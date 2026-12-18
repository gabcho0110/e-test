import type { Answer, Attempt, Exam, ExamItem, GradingScale, Question, Violation } from '../types'
import { clamp } from './utils'

// ── deterministic shuffling (stable exam variants) ──────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash(str: string) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function shuffleWithSeed<T>(items: T[], seed: string): T[] {
  const rand = mulberry32(hash(seed))
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** Builds the actual list of items a given attempt/variant will see. */
export function buildVariantItems(exam: Exam, questions: Question[], variant: number): ExamItem[] {
  if (exam.mode === 'fixed') return [...exam.items].sort((a, b) => a.order - b.order)
  const pool = questions.filter((q) => exam.poolQuestionIds.includes(q.id))
  const picked = shuffleWithSeed(pool, `${exam.id}:${variant}`).slice(0, exam.poolCount || pool.length)
  return picked.map((q, i) => ({ questionId: q.id, points: q.points, order: i }))
}

// ── scoring ─────────────────────────────────────────────────────────────────

/** Scores one answer. Closed questions support partial credit for multi-select. */
export function scoreAnswer(question: Question, answer: Answer | undefined, partialCredit = true): number {
  if (!answer) return 0
  const pts = question.points

  switch (question.type) {
    case 'single':
    case 'truefalse': {
      const correct = question.options.find((o) => o.correct)?.id
      return answer.selected[0] && answer.selected[0] === correct ? pts : 0
    }
    case 'multiple': {
      const correctIds = question.options.filter((o) => o.correct).map((o) => o.id)
      if (!correctIds.length) return 0
      const chosen = answer.selected
      const hits = chosen.filter((id) => correctIds.includes(id)).length
      const misses = chosen.filter((id) => !correctIds.includes(id)).length
      if (!partialCredit) return hits === correctIds.length && misses === 0 ? pts : 0
      const raw = (hits - misses) / correctIds.length
      return Math.round(clamp(raw, 0, 1) * pts * 100) / 100
    }
    case 'numeric': {
      const target = question.numericAnswer ?? 0
      const tol = question.tolerance ?? 0
      const given = Number.parseFloat(answer.text.replace(',', '.'))
      if (Number.isNaN(given)) return 0
      return Math.abs(given - target) <= tol ? pts : 0
    }
    case 'open':
      // Open answers are graded by a human; the AI pre-grader only proposes a value.
      return 0
    case 'puzzle': {
      const pairs = question.pairs ?? []
      if (!pairs.length) return 0
      // answer.selected[i] holds the id of the right-hand pair chosen for left item i
      const correct = pairs.filter((pair, i) => answer.selected[i] === pair.id).length
      if (!partialCredit) return correct === pairs.length ? pts : 0
      return Math.round((correct / pairs.length) * pts * 100) / 100
    }
    default:
      return 0
  }
}

/** True when an answer has any user-provided content (works for puzzle/select/text). */
export function answerHasContent(answer: Answer | undefined): boolean {
  if (!answer) return false
  return answer.selected.some((x) => !!x) || answer.text.trim().length > 0
}

export const isObjective = (q: Question) => q.type !== 'open'

export function autoScoreAttempt(
  items: ExamItem[],
  answers: Record<string, Answer>,
  questions: Question[],
  partialCredit: boolean,
) {
  let score = 0
  let max = 0
  for (const item of items) {
    const q = questions.find((x) => x.id === item.questionId)
    max += item.points
    if (!q) continue
    if (q.type === 'open') continue
    score += scoreAnswer({ ...q, points: item.points }, answers[item.questionId], partialCredit)
  }
  return { autoScore: Math.round(score * 100) / 100, maxScore: max }
}

// ── grading scales ──────────────────────────────────────────────────────────

export const defaultScales = (orgId: string): GradingScale[] => [
  {
    id: `${orgId}_scale_bg6`,
    orgId,
    name: 'Българска 6-степенна (2–6)',
    kind: 'numeric',
    bands: [
      { min: 0, max: 49.99, label: '2 · Слаб' },
      { min: 50, max: 59.99, label: '3 · Среден' },
      { min: 60, max: 74.99, label: '4 · Добър' },
      { min: 75, max: 89.99, label: '5 · Много добър' },
      { min: 90, max: 100, label: '6 · Отличен', gpa: 6 },
    ],
  },
  {
    id: `${orgId}_scale_ects`,
    orgId,
    name: 'ECTS (A–F)',
    kind: 'ects',
    bands: [
      { min: 90, max: 100, label: 'A · Отличен', gpa: 4 },
      { min: 80, max: 89.99, label: 'B · Много добър', gpa: 3.5 },
      { min: 70, max: 79.99, label: 'C · Добър', gpa: 3 },
      { min: 60, max: 69.99, label: 'D · Задоволителен', gpa: 2.5 },
      { min: 50, max: 59.99, label: 'E · Достатъчен', gpa: 2 },
      { min: 0, max: 49.99, label: 'F · Незадоволителен' },
    ],
  },
  {
    id: `${orgId}_scale_cefr`,
    orgId,
    name: 'CEFR (A1–C2)',
    kind: 'cefr',
    bands: [
      { min: 90, max: 100, label: 'C2 · Mastery' },
      { min: 80, max: 89.99, label: 'C1 · Advanced' },
      { min: 68, max: 79.99, label: 'B2 · Upper-Intermediate' },
      { min: 55, max: 67.99, label: 'B1 · Intermediate' },
      { min: 40, max: 54.99, label: 'A2 · Elementary' },
      { min: 0, max: 39.99, label: 'A1 · Beginner' },
    ],
  },
  {
    id: `${orgId}_scale_pct`,
    orgId,
    name: 'Проценти (0–100%)',
    kind: 'percent',
    bands: [
      { min: 90, max: 100, label: '90–100%' },
      { min: 75, max: 89.99, label: '75–89%' },
      { min: 60, max: 74.99, label: '60–74%' },
      { min: 50, max: 59.99, label: '50–59%' },
      { min: 0, max: 49.99, label: '0–49%' },
    ],
  },
]

export function gradeFor(percent: number, scale?: GradingScale): string {
  if (!scale) return `${percent}%`
  const band = scale.bands.find((b) => percent >= b.min && percent <= b.max)
  return band?.label ?? '—'
}

export function gradeTone(label: string): 'green' | 'blue' | 'amber' | 'red' {
  if (/^6|^A\b|^C1|^C2|90/.test(label)) return 'green'
  if (/^5|^B\b|^B2|75|80/.test(label)) return 'blue'
  if (/^4|^C\b|^B1|60|70/.test(label)) return 'amber'
  return 'red'
}

export const passed = (attempt: Attempt, exam: Exam | null | undefined) => !!exam && attempt.percent >= exam.passScore

// ── proctoring ──────────────────────────────────────────────────────────────

export const VIOLATION_LABELS: Record<Violation['kind'], string> = {
  tab_switch: 'Смяна на таб',
  focus_loss: 'Загуба на фокус',
  fullscreen_exit: 'Изход от fullscreen',
  copy_paste: 'Копиране / поставяне',
  devtools: 'Отваряне на инструменти за разработчици',
  multiple_faces: 'Повече от едно лице в кадър',
  no_face: 'Лицето не е в кадър',
  time_anomaly: 'Аномалия във времето',
  plagiarism: 'Съмнение за плагиатство',
}

export function riskScoreOf(violations: Violation[]): number {
  const weight: Record<Violation['severity'], number> = { low: 4, medium: 12, high: 25 }
  // Focus loss is not treated as a risk factor (kept out of the score even for legacy records).
  return Math.min(
    100,
    violations.filter((v) => v.kind !== 'focus_loss').reduce((acc, v) => acc + weight[v.severity], 0),
  )
}

export const riskLabel = (score: number) =>
  score >= 60 ? 'Висок риск' : score >= 30 ? 'Среден риск' : score > 0 ? 'Нисък риск' : 'Чист'

export const riskTone = (score: number) => (score >= 60 ? 'red' : score >= 30 ? 'amber' : score > 0 ? 'blue' : 'green')

// ── essay / plagiarism heuristics ───────────────────────────────────────────

/** Jaccard similarity between two texts, used by the lightweight plagiarism check. */
export function similarity(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3)
  const setA = new Set(norm(a))
  const setB = new Set(norm(b))
  if (!setA.size || !setB.size) return 0
  let inter = 0
  setA.forEach((w) => setB.has(w) && inter++)
  return inter / (setA.size + setB.size - inter)
}
