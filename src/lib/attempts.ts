import { db, newId } from './db'
import { autoScoreAttempt, buildVariantItems, gradeFor } from './grading'
import type { Answer, Attempt, Exam, Question } from '../types'

export interface StartResult {
  attempt?: Attempt
  error?: string
}

/** Creates (or resumes) an attempt for the given exam, honouring attempt limits. */
export async function startAttempt(opts: {
  exam: Exam
  questions: Question[]
  userId: string
  orgId: string
  scaleLabel?: (percent: number) => string
}): Promise<StartResult> {
  const { exam, questions, userId, orgId } = opts
  const now = new Date()
  if (exam.status === 'scheduled' && new Date(exam.opensAt) > now)
    return { error: `Изпитът се отваря на ${new Date(exam.opensAt).toLocaleString('bg-BG')}.` }
  if (exam.status === 'draft') return { error: 'Изпитът все още не е публикуван.' }
  if (exam.status === 'closed' || new Date(exam.closesAt) < now) return { error: 'Изпитът е приключил.' }

  const mine = await db.list<Attempt>('attempts', { where: [['examId', '==', exam.id], ['userId', '==', userId]] })
  const running = mine.find((a) => a.status === 'in_progress')
  if (running) return { attempt: running }

  const finished = mine.filter((a) => a.status !== 'in_progress').length
  if (finished >= exam.maxAttempts)
    return { error: `Достигнат е максималният брой опити (${exam.maxAttempts}).` }

  const variant = finished + 1
  const items = buildVariantItems(exam, questions, variant)
  const attempt: Attempt = {
    id: newId('att'),
    orgId,
    examId: exam.id,
    userId,
    variant,
    status: 'in_progress',
    startedAt: now.toISOString(),
    deadlineAt: new Date(Math.min(now.getTime() + exam.durationMin * 60000, new Date(exam.closesAt).getTime())).toISOString(),
    answers: {},
    autoScore: 0,
    manualScore: 0,
    totalScore: 0,
    maxScore: items.reduce((s, i) => s + i.points, 0),
    percent: 0,
    grade: '—',
    violations: [],
    tabSwitches: 0,
    riskScore: 0,
    snapshot: items,
    device: `${navigator.platform || 'web'} · ${navigator.userAgent.includes('Chrome') ? 'Chrome' : navigator.userAgent.includes('Safari') ? 'Safari' : 'Browser'}`,
  }
  await db.create('attempts', attempt)
  return { attempt }
}

/** Persists answers (autosave) without grading. */
export async function saveProgress(attempt: Attempt, answers: Record<string, Answer>) {
  await db.update('attempts', attempt.id, { answers })
}

/** Finalises an attempt: auto-scoring, grade, notifications. */
export async function submitAttempt(opts: {
  attempt: Attempt
  exam: Exam
  questions: Question[]
  scale?: { bands: { min: number; max: number; label: string }[] }
  autoSubmit?: boolean
}) {
  const { attempt, exam, questions, scale, autoSubmit } = opts
  const { autoScore, maxScore } = autoScoreAttempt(
    attempt.snapshot,
    attempt.answers,
    questions,
    exam.settings.partialCredit,
  )
  const hasOpen = attempt.snapshot.some((i) => questions.find((q) => q.id === i.questionId)?.type === 'open')
  const total = autoScore
  const percent = maxScore ? Math.round((total / maxScore) * 1000) / 10 : 0
  const grade = gradeFor(percent, scale as never)
  const now = new Date().toISOString()

  const patch: Partial<Attempt> = {
    status: hasOpen ? 'submitted' : 'graded',
    submittedAt: now,
    autoScore,
    maxScore,
    totalScore: total,
    percent,
    grade,
    ...(autoSubmit ? { violations: [...attempt.violations, { kind: 'time_anomaly', at: now, detail: 'Автоматично предаване при изтичане на времето', severity: 'low' as const }] } : {}),
  }
  await db.update('attempts', attempt.id, patch as Record<string, unknown>)

  await db.create('notifications', {
    id: newId('nt'),
    orgId: attempt.orgId,
    userId: attempt.userId,
    title: hasOpen ? 'Работата е предадена' : 'Резултатът е готов',
    body: hasOpen
      ? `„${exam.title}“ чака ръчна проверка на отворените въпроси.`
      : `„${exam.title}“: ${percent}% (${grade}).`,
    kind: hasOpen ? 'exam' : 'result',
    read: false,
    createdAt: now,
    link: '/results',
  })

  return { ...attempt, ...patch } as Attempt
}
