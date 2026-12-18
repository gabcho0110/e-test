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
  if (exam.status === 'draft') return { error: 'Изпитът все още не е публикуван.' }
  if (exam.status === 'closed') return { error: 'Изпитът е приключил.' }
  // The exam is startable only inside its opensAt → closesAt window.
  if (new Date(exam.opensAt) > now)
    return { error: `Изпитът се отваря на ${new Date(exam.opensAt).toLocaleString('bg-BG')}.` }
  if (new Date(exam.closesAt) < now) return { error: 'Изпитът е приключил.' }

  // orgId is included so Firestore rules (sameOrg + own attempts) can verify the query.
  const mine = await db.list<Attempt>('attempts', {
    where: [['orgId', '==', orgId], ['examId', '==', exam.id], ['userId', '==', userId]],
  })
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
  studentName?: string
}) {
  const { attempt, exam, questions, scale, autoSubmit, studentName } = opts
  const { autoScore, maxScore } = autoScoreAttempt(
    attempt.snapshot,
    attempt.answers,
    questions,
    exam.settings.partialCredit,
  )
  const total = autoScore
  const percent = maxScore ? Math.round((total / maxScore) * 1000) / 10 : 0
  const grade = gradeFor(percent, scale as never)
  const now = new Date().toISOString()

  // Every submission waits for the teacher to review and publish the result.
  // The auto score is stored right away, but the student only sees it after grading.
  const patch: Partial<Attempt> = {
    status: 'submitted',
    submittedAt: now,
    answers: attempt.answers,
    autoScore,
    maxScore,
    totalScore: total,
    percent,
    grade,
    ...(autoSubmit ? { violations: [...attempt.violations, { kind: 'time_anomaly', at: now, detail: 'Автоматично предаване при изтичане на времето', severity: 'low' as const }] } : {}),
  }
  await db.update('attempts', attempt.id, patch as Record<string, unknown>)

  // 1) The student gets a confirmation that the work was submitted (no score yet).
  await db.create('notifications', {
    id: newId('nt'),
    orgId: attempt.orgId,
    userId: attempt.userId,
    title: 'Работата е предадена',
    body: `„${exam.title}“ е предадена и чака проверка от преподавател. Резултатът ще се появи в „Моите резултати“ след публикуване.`,
    kind: 'exam',
    read: false,
    createdAt: now,
    link: '/exams',
  })

  // 2) One staff-wide notification: every admin, teacher and proctor sees it.
  await db.create('notifications', {
    id: newId('nt'),
    orgId: attempt.orgId,
    userId: '*',
    audience: 'staff',
    title: `Предаден тест: ${exam.title}`,
    body: `${studentName || 'Участник'} предаде теста „${exam.title}“ и чака проверка.`,
    kind: 'exam',
    read: false,
    createdAt: now,
    link: '/grading',
  })

  return { ...attempt, ...patch } as Attempt
}
