import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Clock, Eye, Radio, ShieldAlert, Trash2, UserCheck, Zap } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { useNow, useOrgContext } from '../lib/hooks'
import { db } from '../lib/db'
import { clock, fmtDateTime, fmtTime, relativeTime } from '../lib/utils'
import { answerHasContent, riskLabel, riskTone, VIOLATION_LABELS } from '../lib/grading'
import { submitAttempt } from '../lib/attempts'
import { examPhase, examRoster } from '../lib/exams'
import { Badge, Button, Card, CardHead, ConfirmDialog, EmptyState, IconButton, Modal, PageHeader, Progress, Stat, useToast } from '../components/ui'
import type { Attempt, Exam } from '../types'
import { cn } from '../lib/utils'

export default function Live() {
  const { session } = useAuth()
  const toast = useToast()
  const { exams, attempts, users, questions, maps } = useOrgContext()
  const [watching, setWatching] = useState<Attempt | null>(null)
  const [forcing, setForcing] = useState<Attempt | null>(null)
  const [deleting, setDeleting] = useState<Exam | null>(null)
  const canDelete = can(session?.roles, 'author')
  const now = useNow(15000)
  const phaseOf = (e: Exam) => examPhase(e, now)

  // Keep the opened live-session modal in sync with real-time attempt updates.
  useEffect(() => {
    if (!watching) return
    const fresh = attempts.data.find((a) => a.id === watching.id)
    if (fresh && fresh !== watching) setWatching(fresh)
  }, [attempts.data, watching])

  const active = exams.data.filter(
    (e) => phaseOf(e) === 'active' || attempts.data.some((a) => a.examId === e.id && a.status === 'in_progress'),
  )

  const rows = useMemo(
    () =>
      active.map((exam) => {
        const all = attempts.data.filter((a) => a.examId === exam.id)
        const live = all.filter((a) => a.status === 'in_progress')
        const roster = examRoster(exam, users.data)
        return { exam, live, done: all.length - live.length, roster: roster.length }
      }),
    [active, attempts.data, users.data],
  )

  const totalLive = rows.reduce((s, r) => s + r.live.length, 0)
  const flagged = attempts.data.filter((a) => a.status === 'in_progress' && a.riskScore >= 30)

  const forceSubmit = async (a: Attempt) => {
    const exam = maps.examById.get(a.examId)
    if (!exam) return
    const scale = maps.scaleById.get(exam.scaleId)
    await submitAttempt({
      attempt: a,
      exam,
      questions: questions.data,
      scale: scale ?? undefined,
      studentName: maps.userById.get(a.userId)?.displayName,
    })
    toast('Работата е принудително предадена')
    setForcing(null)
  }

  const removeLiveExam = async () => {
    if (!deleting) return
    try {
      const related = attempts.data.filter((a) => a.examId === deleting.id)
      await Promise.all(related.map((a) => db.remove('attempts', a.id)))
      await db.remove('exams', deleting.id)
      toast(`Изпитът „${deleting.title}“ и сесиите му са изтрити`)
    } catch {
      toast('Грешка при изтриване на изпита', 'error')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Изпити"
        title="Изпитни сесии на живо"
        subtitle="Наблюдение в реално време на активните изпити, напредък на участниците и сигнали за нарушения."
        actions={
          <Badge tone={totalLive > 0 ? 'green' : 'slate'} dot>
            {totalLive} активни участници
          </Badge>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Активни изпити" value={active.length} icon={<Radio className="h-4 w-4" />} tone="green" />
        <Stat label="В процес" value={totalLive} icon={<Clock className="h-4 w-4" />} tone="blue" />
        <Stat label="Завършили" value={rows.reduce((s, r) => s + r.done, 0)} icon={<UserCheck className="h-4 w-4" />} />
        <Stat label="Със сигнали" value={flagged.length} icon={<ShieldAlert className="h-4 w-4" />} tone={flagged.length ? 'red' : 'green'} />
      </div>

      {active.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Radio className="h-5 w-5" />}
            title="Няма активни сесии"
            description="Когато публикувате изпит, участниците и напредъкът им ще се показват тук в реално време."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {rows.map(({ exam, live, done, roster }) => (
            <Card key={exam.id}>
              <CardHead
                title={
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 live-dot" />
                    {exam.title}
                  </span>
                }
                subtitle={`${maps.subjectById.get(exam.subjectId)?.name} · ${exam.durationMin} мин · затваря се ${fmtDateTime(exam.closesAt)}`}
                action={
                  <div className="flex items-center gap-2">
                    <Badge tone="green">{live.length} в процес</Badge>
                    <Badge tone="slate">{done} предадени</Badge>
                    {canDelete && (
                      <IconButton
                        label="Изтрий изпита"
                        className="hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => setDeleting(exam)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    )}
                  </div>
                }
              />
              <div className="px-4 pt-3">
                <Progress value={((live.length + done) / (roster || 1)) * 100} />
                <p className="mt-1 text-[11px] text-slate-500">
                  {live.length + done} от {roster} участници са влезли в изпита
                </p>
              </div>

              {live.length === 0 ? (
                <p className="px-4 py-6 text-center text-[12.5px] text-slate-500">Няма участници в момента.</p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-slate-50/70">
                      <tr>
                        <th className="th">Участник</th>
                        <th className="th">Започнал</th>
                        <th className="th">Напредък</th>
                        <th className="th">Остава</th>
                        <th className="th">Нарушения</th>
                        <th className="th">Риск</th>
                        <th className="th text-right">Действия</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {live.map((a) => {
                        const answered = Object.values(a.answers).filter((x) => answerHasContent(x)).length
                        const left = Math.max(0, Math.floor((new Date(a.deadlineAt).getTime() - Date.now()) / 1000))
                        return (
                          <tr key={a.id} className="row-hover">
                            <td className="td">
                              <p className="font-medium text-slate-900">{maps.userById.get(a.userId)?.displayName ?? '—'}</p>
                              <p className="text-[11px] text-slate-500">
                                вариант {a.variant} · {a.device}
                              </p>
                            </td>
                            <td className="td whitespace-nowrap text-[12px] text-slate-500">{fmtTime(a.startedAt)}</td>
                            <td className="td w-40">
                              <div className="flex items-center gap-2">
                                <Progress value={(answered / a.snapshot.length) * 100} className="w-20" />
                                <span className="text-[11.5px] text-slate-600">
                                  {answered}/{a.snapshot.length}
                                </span>
                              </div>
                            </td>
                            <td className="td">
                              <span className={cn('font-mono text-[12.5px]', left < 300 ? 'text-rose-600' : 'text-slate-700')}>
                                {clock(left)}
                              </span>
                            </td>
                            <td className="td">
                              <Badge tone={a.violations.length ? 'amber' : 'slate'}>{a.violations.length}</Badge>
                            </td>
                            <td className="td">
                              <Badge tone={riskTone(a.riskScore) as never}>{riskLabel(a.riskScore)}</Badge>
                            </td>
                            <td className="td text-right">
                              <div className="flex justify-end gap-1">
                                <Button size="sm" variant="outline" onClick={() => setWatching(a)}>
                                  <Eye className="h-3.5 w-3.5" /> Наблюдавай
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setForcing(a)}>
                                  <Zap className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={!!watching}
        onClose={() => setWatching(null)}
        title="Наблюдение на участник"
        subtitle={watching ? `${maps.userById.get(watching.userId)?.displayName} · ${maps.examById.get(watching.examId)?.title}` : ''}
        size="lg"
      >
        {watching && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['Вариант', `#${watching.variant}`],
                ['Започнал', fmtTime(watching.startedAt)],
                ['Оставащо', clock(Math.max(0, Math.floor((new Date(watching.deadlineAt).getTime() - Date.now()) / 1000)))],
                ['Риск', `${watching.riskScore}/100`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 p-2.5">
                  <p className="text-[10.5px] uppercase tracking-wide text-slate-400">{k}</p>
                  <p className="mt-0.5 text-[13px] font-semibold text-slate-800">{v}</p>
                </div>
              ))}
            </div>

            <div>
              <p className="mb-2 text-[12px] font-semibold text-slate-700">Напредък по въпроси</p>
              <div className="flex flex-wrap gap-1.5">
                {watching.snapshot.map((item, i) => {
                  const ans = watching.answers[item.questionId]
                  const done = answerHasContent(ans)
                  return (
                    <span
                      key={item.questionId}
                      className={cn(
                        'grid h-7 w-7 place-items-center rounded-md text-[11px] font-medium',
                        done ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400',
                      )}
                    >
                      {i + 1}
                    </span>
                  )
                })}
              </div>
            </div>

            <div>
              <p className="mb-2 text-[12px] font-semibold text-slate-700">Дневник на събитията</p>
              {watching.violations.filter((v) => v.kind !== 'focus_loss').length === 0 ? (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">Няма регистрирани нарушения.</p>
              ) : (
                <div className="space-y-1.5">
                  {watching.violations.filter((v) => v.kind !== 'focus_loss').map((v, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5">
                      <AlertTriangle
                        className={cn(
                          'mt-0.5 h-3.5 w-3.5 shrink-0',
                          v.severity === 'high' ? 'text-rose-500' : v.severity === 'medium' ? 'text-amber-500' : 'text-slate-400',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-medium text-slate-800">{VIOLATION_LABELS[v.kind]}</p>
                        <p className="text-[11px] text-slate-500">{v.detail}</p>
                      </div>
                      <span className="shrink-0 text-[10.5px] text-slate-400">{relativeTime(v.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
              Наблюдението е пропорционална мярка по GDPR: записват се само технически събития, без съдържание на
              отговорите и без видео, освен ако не е изрично активирано.
            </p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!forcing}
        title="Принудително предаване"
        danger
        message="Работата ще бъде предадена веднага и оценена с отговорите до момента. Участникът няма да може да продължи."
        confirmLabel="Предай сега"
        onCancel={() => setForcing(null)}
        onConfirm={() => forcing && forceSubmit(forcing)}
      />

      <ConfirmDialog
        open={!!deleting}
        title="Изтриване на изпит на живо"
        danger
        message={
          <>
            Изпитът <strong>{deleting?.title}</strong> и всички негови сесии/резултати ще бъдат изтрити. Участниците ще бъдат изключени от сесията. Действието е необратимо.
          </>
        }
        confirmLabel="Изтрий изпита"
        onCancel={() => setDeleting(null)}
        onConfirm={removeLiveExam}
      />
    </div>
  )
}
