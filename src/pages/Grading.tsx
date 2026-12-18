import { useMemo, useState } from 'react'
import { Bot, CheckCircle2, ClipboardCheck, Filter, Sparkles, Users } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { rolesOf } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { db } from '../lib/db'
import { fmtDateTime, p, pct } from '../lib/utils'
import { autoScoreAttempt, gradeFor, passed, similarity } from '../lib/grading'
import { gradeOpenAnswer } from '../lib/ai'
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Progress, Select, Stat, Textarea, useToast } from '../components/ui'
import type { Attempt, Question } from '../types'
import { cn } from '../lib/utils'

export default function Grading() {
  const { session } = useAuth()
  const toast = useToast()
  const { attempts, exams, questions, users, maps } = useOrgContext()
  const [examFilter, setExamFilter] = useState('all')
  const [open, setOpen] = useState<Attempt | null>(null)

  const queue = useMemo(
    () =>
      attempts.data
        .filter((a) => a.status === 'submitted')
        .filter((a) => examFilter === 'all' || a.examId === examFilter)
        .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? '')),
    [attempts.data, examFilter],
  )

  const gradedCount = attempts.data.filter((a) => a.status === 'graded').length
  const autoRate = attempts.data.length
    ? (attempts.data.filter((a) => a.status === 'graded').length / attempts.data.length) * 100
    : 0

  // Recompute the automatic score from the stored answers so stale/zero scores are shown correctly.
  const autoOf = (a: Attempt) => {
    const exam = exams.data.find((e) => e.id === a.examId)
    const partial = exam?.settings.partialCredit ?? true
    const r = autoScoreAttempt(a.snapshot, a.answers, questions.data, partial)
    return { autoScore: r.autoScore, maxScore: r.maxScore || a.maxScore }
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Оценяване"
        title="Проверка и оценяване"
        subtitle="Автоматична проверка на затворените въпроси, ръчна проверка на отворените, частично точкуване и коментари."
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="За проверка" value={queue.length} icon={<ClipboardCheck className="h-4 w-4" />} tone="amber" />
        <Stat label="Проверени" value={gradedCount} icon={<CheckCircle2 className="h-4 w-4" />} tone="green" />
        <Stat label="Автоматично оценени" value={`${autoRate.toFixed(0)}%`} icon={<Bot className="h-4 w-4" />} tone="violet" />
        <Stat label="Участници" value={users.data.filter((u) => rolesOf(u).includes('student')).length} icon={<Users className="h-4 w-4" />} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Filter className="h-4 w-4 text-slate-400" />
          <Select value={examFilter} onChange={(e) => setExamFilter(e.target.value)} className="w-auto">
            <option value="all">Всички изпити</option>
            {exams.data.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title}
              </option>
            ))}
          </Select>
          <span className="ml-auto text-[12px] text-slate-500">{p(queue.length, 'работа чака', 'работи чакат')} проверка</span>
        </div>

        {queue.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="h-5 w-5" />}
            title="Няма работи за проверка"
            description="Всички предадени работи са оценени. Отворените въпроси се появяват тук автоматично."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Участник</th>
                  <th className="th">Изпит</th>
                  <th className="th">Предадена</th>
                  <th className="th">Авто точки</th>
                  <th className="th">Отворени</th>
                  <th className="th">Риск</th>
                  <th className="th text-right">Действие</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {queue.map((a) => {
                  const openCount = a.snapshot.filter((i) => questions.data.find((q) => q.id === i.questionId)?.type === 'open').length
                  return (
                    <tr key={a.id} className="row-hover">
                      <td className="td">
                        <p className="font-medium text-slate-900">{maps.userById.get(a.userId)?.displayName ?? '—'}</p>
                        <p className="text-[11.5px] text-slate-500">{maps.userById.get(a.userId)?.email}</p>
                      </td>
                      <td className="td text-[12.5px]">{maps.examById.get(a.examId)?.title}</td>
                      <td className="td whitespace-nowrap text-[12px] text-slate-500">{fmtDateTime(a.submittedAt)}</td>
                      <td className="td">
                        {(() => {
                          const auto = autoOf(a)
                          return `${auto.autoScore} / ${auto.maxScore}`
                        })()}
                      </td>
                      <td className="td">
                        <Badge tone="violet">{p(openCount, 'въпрос', 'въпроса')}</Badge>
                      </td>
                      <td className="td">
                        <Badge tone={a.riskScore >= 60 ? 'red' : a.riskScore >= 30 ? 'amber' : 'green'}>{a.riskScore}</Badge>
                      </td>
                      <td className="td text-right">
                        <Button size="sm" onClick={() => setOpen(a)}>
                          Провери
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <GradingPanel attempt={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function GradingPanel({ attempt, onClose }: { attempt: Attempt | null; onClose: () => void }) {
  const toast = useToast()
  const { session } = useAuth()
  const { questions, exams, users, attempts, maps } = useOrgContext()
  const [scores, setScores] = useState<Record<string, number>>({})
  const [feedback, setFeedback] = useState('')
  const [aiBusy, setAiBusy] = useState<string | null>(null)
  const [aiNotes, setAiNotes] = useState<Record<string, string>>({})
  const [initId, setInitId] = useState<string | null>(null)

  if (!attempt) return null

  const exam = exams.data.find((e) => e.id === attempt.examId)
  const scale = exam ? maps.scaleById.get(exam.scaleId) : undefined

  if (attempt.id !== initId) {
    setInitId(attempt.id)
    setScores(attempt.manualScores ?? {})
    setFeedback(attempt.feedback ?? '')
    setAiNotes({})
  }

  const openItems = attempt.snapshot.filter((i) => questions.data.find((q) => q.id === i.questionId)?.type === 'open')
  // Always recompute closed-question points from the stored answers (fixes any stale autoScore).
  const recomputed = autoScoreAttempt(
    attempt.snapshot,
    attempt.answers,
    questions.data,
    exam?.settings.partialCredit ?? true,
  )
  const autoScore = recomputed.autoScore
  const maxScore = recomputed.maxScore || attempt.maxScore
  const manualTotal = Object.values(scores).reduce((s, v) => s + v, 0)
  const total = Math.round((autoScore + manualTotal) * 100) / 100
  const percent = maxScore ? Math.round((total / maxScore) * 1000) / 10 : 0

  const askAi = async (q: Question, points: number) => {
    setAiBusy(q.id)
    const answer = attempt.answers[q.id]?.text ?? ''
    const others = attempts.data
      .filter((a) => a.examId === attempt.examId && a.id !== attempt.id)
      .map((a) => a.answers[q.id]?.text ?? '')
      .filter(Boolean)
    const maxSim = others.length ? Math.max(...others.map((o) => similarity(answer, o))) : 0
    const res = await gradeOpenAnswer({
      question: q.text,
      answer,
      rubric: q.modelAnswer || q.explanation,
      keywords: q.acceptedKeywords,
      maxPoints: points,
    })
    setScores((prev) => ({ ...prev, [q.id]: res.score }))
    setAiNotes((prev) => ({
      ...prev,
      [q.id]: `${res.rationale} · увереност ${Math.round(res.confidence * 100)}%${maxSim > 0.55 ? ` · ⚠ сходство ${Math.round(maxSim * 100)}% с друг отговор` : ''}`,
    }))
    setAiBusy(null)
    toast('AI предложи оценка — прегледайте и потвърдете', 'info')
  }

  const finalize = async () => {
    const patch = {
      autoScore,
      maxScore,
      manualScores: scores,
      manualScore: manualTotal,
      totalScore: total,
      percent,
      grade: gradeFor(percent, scale),
      feedback,
      status: 'graded',
      gradedBy: session?.uid ?? 'current',
      gradedAt: new Date().toISOString(),
    }
    await db.update('attempts', attempt.id, patch)
    await db.create('notifications', {
      id: `nt_${Date.now()}`,
      orgId: attempt.orgId,
      userId: attempt.userId,
      title: 'Оценката е публикувана',
      body: `${exam?.title}: ${percent}% (${patch.grade})`,
      kind: 'result',
      read: false,
      createdAt: new Date().toISOString(),
      link: '/results',
    })
    toast('Работата е оценена и оценката е публикувана')
    onClose()
  }

  return (
    <Modal
      open={!!attempt}
      onClose={onClose}
      title="Проверка на работа"
      subtitle={`${users.data.find((u) => u.id === attempt.userId)?.displayName} · ${exam?.title}`}
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Затвори
          </Button>
          <Button onClick={finalize}>
            <CheckCircle2 className="h-4 w-4" /> Публикувай оценката
          </Button>
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
        <div className="space-y-3">
          {openItems.length === 0 && (
            <p className="rounded-lg bg-slate-50 px-3 py-3 text-[12.5px] text-slate-600">
              Този опит няма отворени въпроси — оценката е изцяло автоматична. Можете да коригирате точките по-долу.
            </p>
          )}

          {attempt.snapshot.map((item, idx) => {
            const q = questions.data.find((x) => x.id === item.questionId)
            if (!q) return null
            const ans = attempt.answers[q.id]
            const isOpen = q.type === 'open'
            return (
              <div key={q.id} className={cn('rounded-lg border p-3.5', isOpen ? 'border-violet-200 bg-violet-50/30' : 'border-slate-200')}>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[13px] text-slate-800">
                    <span className="mr-1.5 font-semibold text-slate-400">{idx + 1}.</span>
                    {q.text}
                  </p>
                  <Badge tone={isOpen ? 'violet' : 'slate'}>{item.points} т.</Badge>
                </div>

                {isOpen ? (
                  <>
                    {(q.modelAnswer || q.explanation) && (
                      <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700">
                          {q.modelAnswer ? 'Примерен отговор' : 'Ориентир за оценяване'}
                        </p>
                        <p className="mt-1 whitespace-pre-line text-[12px] leading-relaxed text-emerald-900">
                          {q.modelAnswer || q.explanation}
                        </p>
                      </div>
                    )}
                    <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3">
                      <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Отговор на ученика</p>
                      <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-slate-700">
                        {ans?.text?.trim() || <span className="text-slate-400">Няма отговор</span>}
                      </p>
                    </div>
                    {aiNotes[q.id] && (
                      <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-violet-100/60 px-2.5 py-1.5 text-[11px] text-violet-800">
                        <Sparkles className="mt-0.5 h-3 w-3 shrink-0" /> {aiNotes[q.id]}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <Field label="Точки" className="w-24">
                        <Input
                          type="number"
                          min={0}
                          max={item.points}
                          step={0.5}
                          value={scores[q.id] ?? ''}
                          onChange={(e) => setScores({ ...scores, [q.id]: Number(e.target.value) })}
                        />
                      </Field>
                      <Button variant="subtle" size="sm" onClick={() => askAi(q, item.points)} loading={aiBusy === q.id}>
                        <Bot className="h-3.5 w-3.5" /> AI предложение
                      </Button>
                      <span className="text-[11px] text-slate-500">
                        Ключови думи: {q.acceptedKeywords.join(', ') || '—'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[10.5px] text-slate-400">
                      Въведете точките сами или използвайте AI предложението, след което натиснете „Публикувай оценката“.
                    </p>
                  </>
                ) : q.type === 'puzzle' ? (
                  <div className="mt-2 space-y-1.5">
                    {(q.pairs ?? []).map((pair, i) => {
                      const chosenId = ans?.selected[i]
                      const chosen = (q.pairs ?? []).find((x) => x.id === chosenId)
                      const ok = chosenId === pair.id
                      return (
                        <div key={pair.id} className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          <span className="rounded bg-slate-50 px-2 py-0.5 text-slate-700">{pair.left}</span>
                          <span className="text-slate-400">→</span>
                          <span
                            className={cn(
                              'rounded px-2 py-0.5',
                              ok
                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
                            )}
                          >
                            {ok ? '✓ ' : '✕ '}
                            {chosen?.right ?? '—'}
                          </span>
                          {!ok && (
                            <span className="text-[11px] text-emerald-700">вярно: {pair.right}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {q.options.map((o) => {
                      const picked = ans?.selected.includes(o.id)
                      return (
                        <span
                          key={o.id}
                          className={cn(
                            'rounded px-2 py-0.5 text-[11.5px]',
                            o.correct
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : picked
                                ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                                : 'bg-slate-50 text-slate-500',
                          )}
                        >
                          {o.correct ? '✓ ' : picked ? '✕ ' : ''}
                          {o.text}
                        </span>
                      )
                    })}
                    {q.type === 'numeric' && (
                      <span className="rounded bg-slate-50 px-2 py-0.5 text-[11.5px] text-slate-600">
                        Отговор: {ans?.text || '—'} (верен: {q.numericAnswer})
                      </span>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          <Field label="Коментар от преподавателя">
            <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Обратна връзка към участника…" />
          </Field>
        </div>

        <div className="space-y-3">
          <Card>
            <div className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Резултат</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">{percent}%</p>
              <p className="text-[12px] text-slate-500">
                {total} от {maxScore} точки
              </p>
              <div className="mt-3 space-y-1.5 text-[12px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Автоматични</span>
                  <span className="font-medium">{autoScore}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Ръчни</span>
                  <span className="font-medium">{manualTotal}</span>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-1.5">
                  <span className="text-slate-500">Оценка</span>
                  <span className="font-semibold">{gradeFor(percent, scale)}</span>
                </div>
              </div>
              <Progress value={percent} className="mt-3" tone={percent >= (exam?.passScore ?? 60) ? 'green' : 'red'} />
              <p className="mt-1.5 text-[11px] text-slate-500">
                {percent >= (exam?.passScore ?? 60) ? 'Успешно взет' : `Под минимума от ${exam?.passScore}%`}
              </p>
            </div>
          </Card>

          <Card>
            <div className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Цялост на изпита</p>
              <div className="mt-2 space-y-1.5 text-[12px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Нарушения</span>
                  <span className="font-medium">{attempt.violations.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Смени на таб</span>
                  <span className="font-medium">{attempt.tabSwitches}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Риск</span>
                  <Badge tone={attempt.riskScore >= 60 ? 'red' : attempt.riskScore >= 30 ? 'amber' : 'green'}>
                    {attempt.riskScore}
                  </Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Вариант</span>
                  <span className="font-medium">#{attempt.variant}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Устройство</span>
                  <span className="max-w-[120px] truncate text-right font-medium">{attempt.device ?? '—'}</span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </Modal>
  )
}
