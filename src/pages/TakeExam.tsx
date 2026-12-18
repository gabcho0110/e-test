import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Maximize,
  Send,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { db } from '../lib/db'
import { clock, cn } from '../lib/utils'
import { submitAttempt } from '../lib/attempts'
import { answerHasContent, riskScoreOf, shuffleWithSeed, VIOLATION_LABELS } from '../lib/grading'
import { Badge, Button, Modal, Progress, useToast } from '../components/ui'
import type { Answer, Attempt, Exam, GradingScale, Question, Violation } from '../types'
import { QUESTION_TYPE_LABELS } from '../types'

export default function TakeExam() {
  const { attemptId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { session } = useAuth()

  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [exam, setExam] = useState<Exam | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  const [index, setIndex] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [tabWarningOpen, setTabWarningOpen] = useState(false)
  const [result, setResult] = useState<Attempt | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const submittedRef = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── load (real-time) ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!attemptId) return
    let alive = true
    let unsubAttempt: (() => void) | undefined
    let unsubExam: (() => void) | undefined
    let unsubQuestions: (() => void) | undefined

    ;(async () => {
      const a = await db.get<Attempt>('attempts', attemptId)
      if (!alive) return
      if (!a) {
        setLoading(false)
        return
      }
      setAttempt(a)
      setAnswers(a.answers ?? {})
      if (a.status !== 'in_progress') setResult(a)

      unsubExam = db.subscribeDoc<Exam>('exams', a.examId, (e) => {
        if (alive && e) setExam(e)
      })
      unsubQuestions = db.subscribe<Question>(
        'questions',
        { where: [['orgId', '==', a.orgId]] },
        (qs) => {
          if (alive) setQuestions(qs)
        },
      )
      unsubAttempt = db.subscribeDoc<Attempt>('attempts', attemptId, (na) => {
        if (!alive || !na) return
        if (na.status !== 'in_progress') {
          // Submitted by a teacher (live session) or already graded → show the result screen.
          setAttempt((prev) => (prev ? { ...prev, ...na, answers: prev.answers } : na))
          setResult(na)
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
        } else {
          // Keep the student's local answers; sync server-side fields (deadline, violations…).
          setAttempt((prev) => (prev ? { ...na, answers: prev.answers } : na))
        }
      })
      setLoading(false)
    })()

    return () => {
      alive = false
      unsubAttempt?.()
      unsubExam?.()
      unsubQuestions?.()
    }
  }, [attemptId])

  // ── timer ─────────────────────────────────────────────────────────────────
  const remaining = useMemo(() => {
    if (!attempt) return 0
    return Math.max(0, Math.floor((new Date(attempt.deadlineAt).getTime() - now) / 1000))
  }, [attempt, now])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const items = useMemo(() => {
    if (!attempt || !exam) return []
    return [...attempt.snapshot].sort((a, b) => a.order - b.order)
  }, [attempt, exam])

  const current = items[index]
  const currentQuestion = current ? questions.find((q) => q.id === current.questionId) : undefined

  const answeredCount = items.filter((i) => answerHasContent(answers[i.questionId])).length

  // ── autosave ──────────────────────────────────────────────────────────────
  const persist = useCallback(
    (next: Record<string, Answer>) => {
      if (!attempt || attempt.status !== 'in_progress') return
      if (saveTimer.current) clearTimeout(saveTimer.current)
      saveTimer.current = setTimeout(() => {
        db.update('attempts', attempt.id, { answers: next }).catch(() => {})
      }, 600)
    },
    [attempt],
  )

  const updateAnswer = (questionId: string, patch: Partial<Answer>) => {
    setAnswers((prev) => {
      const base: Answer = prev[questionId] ?? { selected: [], text: '', flagged: false, timeSpentSec: 0 }
      const next = { ...prev, [questionId]: { ...base, ...patch } }
      persist(next)
      return next
    })
  }

  // ── proctoring ────────────────────────────────────────────────────────────
  const addViolation = useCallback(
    (kind: Violation['kind'], detail: string, severity: Violation['severity'] = 'medium'): Violation[] => {
      const base = attempt?.violations ?? []
      if (!attempt || !exam?.settings.proctoring || attempt.status !== 'in_progress') return base
      const v: Violation = { kind, at: new Date().toISOString(), detail, severity }
      const violations = [...base, v]
      const patch = {
        violations,
        riskScore: riskScoreOf(violations),
        tabSwitches: violations.filter((x) => x.kind === 'tab_switch').length,
      }
      setAttempt((prev) => (prev ? { ...prev, ...patch } : prev))
      db.update('attempts', attempt.id, patch).catch(() => {})
      if (kind !== 'tab_switch') {
        setWarning(`${VIOLATION_LABELS[kind]} — събитието е регистрирано.`)
        setTimeout(() => setWarning(null), 5000)
      }
      return violations
    },
    [attempt, exam],
  )

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (attempt?.status === 'in_progress') {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [attempt?.status])

  // ── submit ────────────────────────────────────────────────────────────────
  const doSubmit = useCallback(
    async (auto = false, reason: 'time' | 'tab' = 'time', override?: Attempt) => {
      if (!attempt || !exam || submittedRef.current) return
      // Always submit the latest local answers (state may be newer than the loaded attempt).
      const current: Attempt = { ...(override ?? attempt), answers }
      submittedRef.current = true
      setSubmitting(true)
      setTabWarningOpen(false)
      const scale = await db.get<GradingScale>('scales', exam.scaleId)
      const updated = await submitAttempt({
        attempt: current,
        exam,
        questions,
        scale: scale ?? undefined,
        autoSubmit: auto && reason === 'time',
        studentName: session?.displayName,
      })
      setResult(updated)
      setSubmitting(false)
      setConfirmOpen(false)
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      toast(
        reason === 'tab'
          ? 'Отворихте друг таб повторно — работата е предадена автоматично'
          : auto
            ? 'Времето изтече — работата е предадена автоматично'
            : 'Работата е предадена успешно',
      )
    },
    [attempt, answers, exam, questions, toast, session?.displayName],
  )

  useEffect(() => {
    if (!attempt || attempt.status !== 'in_progress') return
    if (remaining <= 0 && !submittedRef.current) doSubmit(true)
  }, [remaining, attempt, doSubmit])

  // Tab/window switching: first time → warning, second time → automatic submission.
  useEffect(() => {
    if (!exam?.settings.proctoring || !attempt || attempt.status !== 'in_progress') return
    const onVisibility = () => {
      if (!document.hidden || submittedRef.current) return
      const violations = addViolation('tab_switch', 'Превключване към друг таб или прозорец', 'medium')
      const count = violations.filter((x) => x.kind === 'tab_switch').length
      if (count >= 2) {
        const updatedAttempt: Attempt = {
          ...attempt,
          violations,
          riskScore: riskScoreOf(violations),
          tabSwitches: count,
        }
        void doSubmit(true, 'tab', updatedAttempt)
      } else {
        setTabWarningOpen(true)
      }
    }
    const onFsChange = () => {
      const fs = !!document.fullscreenElement
      setFullscreen(fs)
      if (!fs && exam.settings.fullscreen) addViolation('fullscreen_exit', 'Изход от пълноекранен режим', 'medium')
    }
    const onCopy = (e: ClipboardEvent) => {
      e.preventDefault()
      addViolation('copy_paste', 'Опит за копиране на съдържание', 'low')
    }
    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('fullscreenchange', onFsChange)
    document.addEventListener('copy', onCopy)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('fullscreenchange', onFsChange)
      document.removeEventListener('copy', onCopy)
    }
  }, [exam, attempt, addViolation, doSubmit])

  const enterFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen()
      setFullscreen(true)
    } catch {
      toast('Браузърът не позволява пълноекранен режим', 'error')
    }
  }

  // ── render ────────────────────────────────────────────────────────────────
  if (loading)
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
      </div>
    )

  if (!attempt || !exam)
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
        <div className="max-w-sm text-center">
          <XCircle className="mx-auto h-8 w-8 text-rose-500" />
          <h1 className="mt-3 text-lg font-semibold text-slate-900">Изпитът не е намерен</h1>
          <p className="mt-1 text-sm text-slate-500">Опитът е изтрит или няма достъп до него.</p>
          <Button className="mt-4" onClick={() => navigate('/exams')}>
            Към изпитите
          </Button>
        </div>
      </div>
    )

  // result view
  if (result && result.status !== 'in_progress') {
    const passed = result.percent >= exam.passScore
    const pending = result.status === 'submitted'
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-10">
        <div className="mx-auto max-w-xl">
          <div className="card overflow-hidden">
            <div className={cn('px-6 py-8 text-center', pending ? 'bg-amber-50' : passed ? 'bg-emerald-50' : 'bg-rose-50')}>
              {pending ? (
                <Clock className="mx-auto h-10 w-10 text-amber-500" />
              ) : passed ? (
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
              ) : (
                <XCircle className="mx-auto h-10 w-10 text-rose-500" />
              )}
              <h1 className="mt-3 text-xl font-semibold text-slate-900">
                {pending ? 'Работата е предадена' : passed ? 'Изпитът е успешно взет' : 'Изпитът не е взет'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">{exam.title}</p>
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100">
              <div className="px-4 py-4 text-center">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Резултат</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">{pending ? '—' : `${result.percent}%`}</p>
              </div>
              <div className="px-4 py-4 text-center">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Точки</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">
                  {pending ? '—' : `${result.totalScore}/${result.maxScore}`}
                </p>
              </div>
              <div className="px-4 py-4 text-center">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Оценка</p>
                <p className="mt-1 text-xl font-semibold text-slate-900">{pending ? '—' : result.grade}</p>
              </div>
            </div>
            <div className="space-y-3 p-5">
              {pending && (
                <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-800">
                  Работата е предадена и чака проверка от преподавател. Резултатът и оценката ще се покажат в „Моите резултати“ след като бъдат публикувани.
                </p>
              )}
              {result.violations.length > 0 && (
                <p className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-[12px] text-slate-600">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                  Регистрирани {result.violations.length} събития по време на изпита. Те се преглеждат от квестор.
                </p>
              )}
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => navigate('/exams')}>
                  Към изпитите
                </Button>
                <Button variant="outline" className="flex-1" onClick={() => navigate('/results')}>
                  Моите резултати
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const lowTime = remaining < 300
  const answered = currentQuestion ? answers[currentQuestion.id] : undefined

  return (
    <div className="min-h-screen bg-slate-100">
      {/* exam header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-slate-900">{exam.title}</p>
            <p className="text-[11px] text-slate-500">
              {session?.displayName} · вариант {attempt.variant} · {items.length} въпроса
            </p>
          </div>

          <div
            className={cn(
              'flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-[15px] font-semibold tabular-nums',
              lowTime ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-800',
            )}
          >
            <Clock className="h-4 w-4" />
            {clock(remaining)}
          </div>

          {!fullscreen && exam.settings.fullscreen && (
            <Button variant="outline" size="sm" onClick={enterFullscreen}>
              <Maximize className="h-3.5 w-3.5" /> Цял екран
            </Button>
          )}
          <Button size="sm" onClick={() => setConfirmOpen(true)} disabled={submitting}>
            <Send className="h-3.5 w-3.5" /> Предай
          </Button>
        </div>
        <Progress value={(answeredCount / items.length) * 100} className="h-1 rounded-none" />
      </header>

      {warning && (
        <div className="fixed left-1/2 top-16 z-40 flex w-[min(520px,92vw)] -translate-x-1/2 items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-900 shadow-lg">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {warning}
        </div>
      )}

      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-4 lg:grid-cols-[1fr_240px]">
        {/* question */}
        <div className="card p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-600 text-[12px] font-semibold text-white">
                {index + 1}
              </span>
              <span className="text-[11.5px] text-slate-500">
                {QUESTION_TYPE_LABELS[currentQuestion?.type ?? 'single']} · {current?.points} т.
              </span>
            </div>
            <button
              onClick={() => updateAnswer(currentQuestion!.id, { flagged: !answered?.flagged })}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition',
                answered?.flagged ? 'bg-amber-100 text-amber-800' : 'text-slate-500 hover:bg-slate-100',
              )}
            >
              <Flag className={cn('h-3.5 w-3.5', answered?.flagged && 'fill-amber-500 text-amber-500')} />
              {answered?.flagged ? 'Маркиран' : 'Маркирай за преглед'}
            </button>
          </div>

          {currentQuestion ? (
            <>
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-slate-900">{currentQuestion.text}</p>

              {currentQuestion.media.length > 0 && (
                <div className="mt-3 space-y-2">
                  {currentQuestion.media.map((m) =>
                    m.kind === 'image' ? (
                      <img key={m.url} src={m.url} alt="" className="max-h-64 rounded-lg border border-slate-200" />
                    ) : m.kind === 'video' ? (
                      <video key={m.url} src={m.url} controls className="max-h-64 rounded-lg border border-slate-200" />
                    ) : (
                      <audio key={m.url} src={m.url} controls className="w-full" />
                    ),
                  )}
                </div>
              )}

              <div className="mt-5">
                {(currentQuestion.type === 'single' || currentQuestion.type === 'truefalse' || currentQuestion.type === 'multiple') && (
                  <div className="space-y-2">
                    {currentQuestion.options.map((o, i) => {
                      const checked = answered?.selected.includes(o.id) ?? false
                      return (
                        <button
                          key={o.id}
                          onClick={() => {
                            if (currentQuestion.type === 'multiple') {
                              const next = checked
                                ? (answered?.selected ?? []).filter((x) => x !== o.id)
                                : [...(answered?.selected ?? []), o.id]
                              updateAnswer(currentQuestion.id, { selected: next })
                            } else {
                              updateAnswer(currentQuestion.id, { selected: [o.id] })
                            }
                          }}
                          className={cn(
                            'flex w-full items-start gap-3 rounded-lg border px-3.5 py-3 text-left transition',
                            checked
                              ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 grid h-5 w-5 shrink-0 place-items-center border-2 text-[10px] font-bold transition',
                              currentQuestion.type === 'multiple' ? 'rounded' : 'rounded-full',
                              checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 text-slate-400',
                            )}
                          >
                            {checked ? '✓' : String.fromCharCode(65 + i)}
                          </span>
                          <span className="text-[13.5px] leading-snug text-slate-800">{o.text}</span>
                        </button>
                      )
                    })}
                  </div>
                )}

                {currentQuestion.type === 'puzzle' && (() => {
                  const pairs = currentQuestion.pairs ?? []
                  const rights = shuffleWithSeed(pairs, `${attempt.id}:${currentQuestion.id}:rights`)
                  const selected = answered?.selected ?? []
                  const choose = (leftIndex: number, rightId: string) => {
                    const next = pairs.map((_, i) => selected[i] ?? '')
                    next[leftIndex] = rightId
                    updateAnswer(currentQuestion.id, { selected: next })
                  }
                  return (
                    <div>
                      <p className="mb-3 text-[12px] text-slate-500">
                        Свържете всяко определение отляво със съответното значение отдясно.
                      </p>
                      <div className="space-y-3">
                        {pairs.map((pair, leftIndex) => {
                          const chosen = selected[leftIndex] ?? ''
                          return (
                            <div key={pair.id} className="rounded-lg border border-slate-200 bg-slate-50/40 p-3">
                              <div className="flex items-start gap-2">
                                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                                  {leftIndex + 1}
                                </span>
                                <p className="text-[13.5px] font-medium leading-snug text-slate-800">{pair.left}</p>
                              </div>
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {rights.map((right, rightIndex) => {
                                  const active = chosen === right.id
                                  return (
                                    <button
                                      key={right.id}
                                      type="button"
                                      onClick={() => choose(leftIndex, right.id)}
                                      className={cn(
                                        'flex max-w-full items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[12px] transition',
                                        active
                                          ? 'border-brand-500 bg-brand-50 text-brand-800 ring-1 ring-brand-500'
                                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
                                      )}
                                    >
                                      <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-slate-100 text-[9px] font-bold text-slate-500">
                                        {String.fromCharCode(65 + rightIndex)}
                                      </span>
                                      <span className="leading-snug">{right.right}</span>
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      {pairs.length === 0 && <p className="text-[12.5px] text-slate-500">Няма зададени двойки за свързване.</p>}
                    </div>
                  )
                })()}

                {currentQuestion.type === 'numeric' && (
                  <div className="max-w-xs">
                    <label className="label">Вашият отговор</label>
                    <input
                      type="number"
                      value={answered?.text ?? ''}
                      onChange={(e) => updateAnswer(currentQuestion.id, { text: e.target.value })}
                      className="field text-lg"
                      placeholder="0"
                    />
                  </div>
                )}

                {currentQuestion.type === 'open' && (
                  <div>
                    <label className="label">Вашият отговор</label>
                    <textarea
                      value={answered?.text ?? ''}
                      onChange={(e) => updateAnswer(currentQuestion.id, { text: e.target.value })}
                      className="field min-h-[220px] resize-y text-[13.5px] leading-relaxed"
                      placeholder="Напишете отговора си тук…"
                    />
                    <p className="mt-1 text-[11px] text-slate-400">
                      {(answered?.text ?? '').trim().split(/\s+/).filter(Boolean).length} думи
                    </p>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">Въпросът не е наличен.</p>
          )}

          <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
            <Button variant="outline" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
              <ArrowLeft className="h-4 w-4" /> Назад
            </Button>
            <span className="text-[11.5px] text-slate-500">
              {index + 1} / {items.length}
            </span>
            {index === items.length - 1 ? (
              <Button onClick={() => setConfirmOpen(true)}>
                Предай <Send className="h-4 w-4" />
              </Button>
            ) : (
              <Button onClick={() => setIndex((i) => Math.min(items.length - 1, i + 1))}>
                Напред <ArrowRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        {/* navigator */}
        <aside className="space-y-3">
          <div className="card p-3.5">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Навигация</p>
            <div className="grid grid-cols-6 gap-1.5">
              {items.map((item, i) => {
                const a = answers[item.questionId]
                const isAnswered = answerHasContent(a)
                return (
                  <button
                    key={item.questionId}
                    onClick={() => setIndex(i)}
                    className={cn(
                      'relative grid h-8 place-items-center rounded-md text-[11.5px] font-medium transition',
                      i === index
                        ? 'bg-brand-600 text-white'
                        : isAnswered
                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                    )}
                  >
                    {i + 1}
                    {a?.flagged && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />}
                  </button>
                )
              })}
            </div>
            <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Отговорени</span>
                <span className="font-medium text-slate-800">
                  {answeredCount}/{items.length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Маркирани</span>
                <span className="font-medium text-amber-700">
                  {items.filter((i) => answers[i.questionId]?.flagged).length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Регистрирани събития</span>
                <span className="font-medium text-rose-600">{attempt.violations.length}</span>
              </div>
            </div>
          </div>

          <div className="card p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Сигурност</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
              {exam.settings.proctoring
                ? 'Изпитът се наблюдава: смяна на таб и изход от пълноекранен режим се регистрират. При втора смяна на таб работата се предава автоматично.'
                : 'Прокторингът е изключен за този изпит.'}
            </p>
            {attempt.violations.length > 0 && (
              <div className="mt-2 space-y-1">
                {attempt.violations.slice(-3).map((v, i) => (
                  <p key={i} className="flex items-center gap-1.5 text-[10.5px] text-rose-600">
                    <ShieldAlert className="h-3 w-3" /> {VIOLATION_LABELS[v.kind]}
                  </p>
                ))}
              </div>
            )}
          </div>

          <Button variant="outline" className="w-full" onClick={() => navigate('/exams')}>
            Запази и излез
          </Button>
          <p className="px-1 text-[10.5px] leading-relaxed text-slate-400">
            Отговорите се запазват автоматично. Можете да се върнете към изпита, докато не изтече времето.
          </p>
        </aside>
      </main>

      <Modal
        open={tabWarningOpen}
        onClose={() => setTabWarningOpen(false)}
        title="Внимание: отворихте друг таб"
        size="sm"
        footer={<Button onClick={() => setTabWarningOpen(false)}>Разбрах, продължи изпита</Button>}
      >
        <div className="space-y-3">
          <p className="flex items-start gap-2 text-sm text-slate-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            По време на изпита отворихте друг таб или прозорец.
          </p>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
            Това е <strong>първото предупреждение</strong>. При <strong>следващо</strong> отваряне на друг таб работата
            ви ще бъде предадена <strong>автоматично</strong>.
          </p>
        </div>
      </Modal>

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Предаване на работата"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Продължи изпита
            </Button>
            <Button onClick={() => doSubmit(false)} loading={submitting}>
              Предай окончателно
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Отговорени <strong>{answeredCount}</strong> от <strong>{items.length}</strong> въпроса. След предаване не
            можете да променяте отговорите.
          </p>
          {answeredCount < items.length && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
              Има {items.length - answeredCount} въпроса без отговор.
            </p>
          )}
          {items.filter((i) => answers[i.questionId]?.flagged).length > 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
              Маркирани за преглед: {items.filter((i) => answers[i.questionId]?.flagged).length}
            </p>
          )}
          <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
            <span className="text-[12px] text-slate-600">Оставащо време</span>
            <Badge tone={lowTime ? 'red' : 'slate'}>{clock(remaining)}</Badge>
          </div>
        </div>
      </Modal>
    </div>
  )
}
