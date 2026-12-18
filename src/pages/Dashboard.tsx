import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  ClipboardCheck,
  FileText,
  Play,
  ShieldAlert,
  Users,
  Radio,
} from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { isStudentView, rolesOf } from '../lib/roles'
import { isExamVisibleToStudent, examRoster, examPhase } from '../lib/exams'
import { useNow, useOrgContext } from '../lib/hooks'
import { startAttempt } from '../lib/attempts'
import { fmtDate, fmtDateTime, p, pct, relativeTime } from '../lib/utils'
import { passed, riskLabel, riskTone, scoreAnswer } from '../lib/grading'
import { Badge, Button, Card, CardHead, EmptyState, Progress, Stat, useToast } from '../components/ui'
import { QUESTION_TYPE_LABELS } from '../types'

const CHART_COLORS = ['#7f00e5', '#0f766e', '#c2410c', '#7c3aed', '#be123c']

export default function Dashboard() {
  const { session, org } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const { users, exams, attempts, subjects, groups, maps, questions } = useOrgContext()
  const isStudent = isStudentView(session?.roles ?? [])
  const hasStudentRole = rolesOf(session).includes('student')
  const me = users.data.find((u) => u.id === session?.uid)
  const now = useNow(15000)
  const phaseOf = (e: typeof exams.data[number]) => examPhase(e, now)

  // Staff who also hold the student role still see the exams assigned to them.
  const assignedToMe = useMemo(() => {
    if (!hasStudentRole || isStudent) return []
    return exams.data
      .filter((e) => phaseOf(e) !== 'draft' && isExamVisibleToStudent(e, me))
      .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
  }, [hasStudentRole, isStudent, exams.data, me, now])

  const startExam = async (examId: string) => {
    const exam = exams.data.find((e) => e.id === examId)
    if (!exam) return
    try {
      const res = await startAttempt({ exam, questions: questions.data, userId: session!.uid, orgId: session!.orgId })
      if (res.error) return toast(res.error, 'error')
      if (res.attempt) navigate(`/take/${res.attempt.id}`)
    } catch (err) {
      console.error('[start exam]', err)
      toast('Изпитът не можа да бъде започнат. Опитайте отново.', 'error')
    }
  }

  const myAttempts = useMemo(
    () => attempts.data.filter((a) => a.userId === session?.uid),
    [attempts.data, session?.uid],
  )
  const pool = isStudent ? myAttempts : attempts.data
  const graded = pool.filter((a) => a.status === 'graded')
  const avgScore = graded.length ? graded.reduce((s, a) => s + a.percent, 0) / graded.length : 0

  const visibleExams = useMemo(() => {
    if (!isStudent) return exams.data
    const me = users.data.find((u) => u.id === session?.uid)
    return exams.data.filter((e) => phaseOf(e) !== 'draft' && isExamVisibleToStudent(e, me))
  }, [exams.data, isStudent, session?.uid, users.data, now])

  const activeExams = visibleExams.filter((e) => phaseOf(e) === 'active')
  const upcoming = visibleExams
    .filter((e) => phaseOf(e) === 'scheduled')
    .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
    .slice(0, 4)

  const live = activeExams.map((exam) => {
    const roster = examRoster(exam, users.data)
    const started = attempts.data.filter((a) => a.examId === exam.id && a.status === 'in_progress').length
    const done = attempts.data.filter((a) => a.examId === exam.id && a.status !== 'in_progress').length
    return { exam, roster: roster.length, started, done }
  })

  const series = useMemo(() => {
    const days = 13
    return Array.from({ length: days + 1 }, (_, i) => {
      const d = new Date(Date.now() - (days - i) * 86400000)
      const key = d.toISOString().slice(0, 10)
      const dayAttempts = graded.filter((a) => (a.submittedAt ?? '').slice(0, 10) === key)
      return {
        day: d.toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit' }),
        работи: dayAttempts.length,
        среден: dayAttempts.length
          ? Math.round(dayAttempts.reduce((s, a) => s + a.percent, 0) / dayAttempts.length)
          : 0,
      }
    })
  }, [graded])

  const distribution = useMemo(() => {
    const buckets = [
      { name: 'Отличен (90+)', n: 0 },
      { name: 'Мн. добър (75+)', n: 0 },
      { name: 'Добър (60+)', n: 0 },
      { name: 'Среден (50+)', n: 0 },
      { name: 'Слаб (<50)', n: 0 },
    ]
    graded.forEach((a) => {
      if (a.percent >= 90) buckets[0].n++
      else if (a.percent >= 75) buckets[1].n++
      else if (a.percent >= 60) buckets[2].n++
      else if (a.percent >= 50) buckets[3].n++
      else buckets[4].n++
    })
    return buckets.filter((b) => b.n > 0)
  }, [graded])

  const risky = attempts.data
    .filter((a) => a.riskScore >= 30)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 4)

  const hardQuestions = useMemo(() => {
    const stats = new Map<string, { n: number; ok: number }>()
    graded.forEach((a) =>
      a.snapshot.forEach((item) => {
        const q = maps.questionById.get(item.questionId)
        if (!q) return
        const ans = a.answers[q.id]
        const s = stats.get(q.id) ?? { n: 0, ok: 0 }
        s.n++
        if (ans) {
          if (q.type === 'open') {
            if ((a.manualScores?.[q.id] ?? 0) >= item.points * 0.6) s.ok++
          } else if (scoreAnswer({ ...q, points: item.points }, ans, false) >= item.points) {
            s.ok++
          }
        }
        stats.set(q.id, s)
      }),
    )
    return [...stats.entries()]
      .map(([id, s]) => ({ q: maps.questionById.get(id)!, rate: s.n ? (s.ok / s.n) * 100 : 0, n: s.n }))
      .filter((x) => x.n >= 2)
      .sort((a, b) => a.rate - b.rate)
      .slice(0, 5)
  }, [graded, maps.questionById])

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
            {new Date().toLocaleDateString('bg-BG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
          <h1 className="mt-1 text-[22px] font-semibold tracking-tight text-slate-900">
            Здравейте, {session?.displayName?.split(' ').slice(-1)[0]} 👋
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isStudent
              ? 'Тук виждате своите изпити, резултати и предстоящи задачи.'
              : `Обобщение на активността в ${org?.name ?? 'организацията'}.`}
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label={isStudent ? 'Моите опити' : 'Потребители'}
          value={isStudent ? myAttempts.length : users.data.length}
          icon={<Users className="h-4 w-4" />}
          hint={isStudent ? 'общо положени' : p(users.data.filter((u) => rolesOf(u).includes('teacher')).length, 'преподавател', 'преподаватели')}
        />
        <Stat
          label={isStudent ? 'Активни изпити' : 'Активни изпити'}
          value={activeExams.length}
          icon={<Radio className="h-4 w-4" />}
          tone="green"
          hint={p(visibleExams.filter((e) => phaseOf(e) === 'scheduled').length, 'предстоящ', 'предстоящи')}
        />
        <Stat
          label={isStudent ? 'Среден успех' : 'Подадени работи'}
          value={isStudent ? `${avgScore.toFixed(1)}%` : graded.length}
          icon={<ClipboardCheck className="h-4 w-4" />}
          tone="violet"
          hint={isStudent ? `${graded.filter((a) => passed(a, maps.examById.get(a.examId)!)).length} успешни` : `${pool.filter((a) => a.status === 'submitted').length} чакат проверка`}
        />
        <Stat
          label="Среден успех"
          value={`${avgScore.toFixed(1)}%`}
          icon={<Activity className="h-4 w-4" />}
          tone={avgScore >= 60 ? 'green' : 'amber'}
          hint={isStudent ? 'по всички положени' : `база: ${graded.length} работи`}
        />
      </div>

      {!isStudent && hasStudentRole && assignedToMe.length > 0 && (
        <Card>
          <CardHead
            title="Възложени ми изпити"
            subtitle="Изпити, зададени за вас в ролята ви на ученик"
            action={
              <Link to="/exams" className="text-[12px] font-medium text-brand-600 hover:underline">
                Всички изпити →
              </Link>
            }
          />
          <div className="divide-y divide-slate-100">
            {assignedToMe.map((exam) => {
              const my = myAttempts.filter((a) => a.examId === exam.id)
              const running = my.find((a) => a.status === 'in_progress')
              const pending = my.some((a) => a.status === 'submitted')
              const done = my.filter((a) => a.status === 'graded')
              const best = done.length ? Math.max(...done.map((a) => a.percent)) : null
              const phase = phaseOf(exam)
              return (
                <div key={exam.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-medium text-slate-900">{exam.title}</p>
                    <p className="mt-0.5 text-[11.5px] text-slate-500">
                      {maps.subjectById.get(exam.subjectId)?.name} · {exam.durationMin} мин · до {fmtDateTime(exam.closesAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {running ? (
                      <Button size="sm" onClick={() => navigate(`/take/${running.id}`)}>
                        <Play className="h-3.5 w-3.5" /> Продължи
                      </Button>
                    ) : pending ? (
                      <Badge tone="amber">чака проверка</Badge>
                    ) : best !== null ? (
                      <Badge tone={best >= exam.passScore ? 'green' : 'red'}>{best}%</Badge>
                    ) : phase === 'active' ? (
                      <Button size="sm" onClick={() => startExam(exam.id)}>
                        <Play className="h-3.5 w-3.5" /> Започни
                      </Button>
                    ) : phase === 'scheduled' ? (
                      <Badge tone="blue">очаква {fmtDateTime(exam.opensAt)}</Badge>
                    ) : (
                      <Badge tone="slate">приключил</Badge>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHead
            title="Активност през последните 14 дни"
            subtitle="Подадени работи и среден успех по дни"
            action={<Badge tone="blue">live</Badge>}
          />
          <div className="h-[248px] px-2 pb-3 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 4, right: 8, left: -22, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[0, 100]}
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}
                  labelStyle={{ color: '#475467', fontWeight: 600 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar yAxisId="left" dataKey="работи" fill="#c88aff" radius={[3, 3, 0, 0]} barSize={16} />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="среден"
                  stroke="#7f00e5"
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHead title="Разпределение на оценките" subtitle="По всички проверени работи" />
          <div className="px-3 pb-4">
            {distribution.length === 0 ? (
              <EmptyState title="Няма данни" description="Ще се появи след първите проверени работи." />
            ) : (
              <>
                <div className="h-[168px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={distribution} dataKey="n" nameKey="name" innerRadius={48} outerRadius={72} paddingAngle={2}>
                        {distribution.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-1 space-y-1.5">
                  {distribution.map((d, i) => (
                    <div key={d.name} className="flex items-center gap-2 text-[11.5px]">
                      <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                      <span className="flex-1 text-slate-600">{d.name}</span>
                      <span className="font-medium text-slate-800">{d.n}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHead
            title="Изпитни сесии на живо"
            subtitle="Активни изпити и напредък на участниците"
            action={
              <Link to="/live" className="text-[12px] font-medium text-brand-600 hover:underline">
                Всички сесии →
              </Link>
            }
          />
          {live.length === 0 ? (
            <EmptyState icon={<Radio className="h-5 w-5" />} title="Няма активни сесии" description="Публикувайте изпит, за да започне сесия." />
          ) : (
            <div className="divide-y divide-slate-100">
              {live.map(({ exam, roster, started, done }) => {
                const total = roster || 1
                return (
                  <div key={exam.id} className="px-5 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-slate-900">{exam.title}</p>
                        <p className="mt-0.5 text-[11.5px] text-slate-500">
                          {maps.subjectById.get(exam.subjectId)?.name} · {exam.durationMin} мин · до {fmtDateTime(exam.closesAt)}
                        </p>
                      </div>
                      <Badge tone="green" dot>
                        {started} в процес
                      </Badge>
                    </div>
                    <div className="mt-2.5 flex items-center gap-3">
                      <Progress value={((done + started) / total) * 100} className="flex-1" />
                      <span className="text-[11px] text-slate-500">
                        {done + started}/{roster} участници
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        <Card>
          <CardHead
            title="Предстоящи изпити"
            action={
              <Link to="/schedule" className="text-[12px] font-medium text-brand-600 hover:underline">
                График →
              </Link>
            }
          />
          {upcoming.length === 0 ? (
            <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Няма планирани изпити" />
          ) : (
            <div className="divide-y divide-slate-100">
              {upcoming.map((e) => (
                <div key={e.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="grid w-10 shrink-0 place-items-center rounded-lg bg-slate-50 py-1.5 ring-1 ring-slate-200">
                    <span className="text-[10px] font-medium uppercase text-slate-500">
                      {new Date(e.opensAt).toLocaleDateString('bg-BG', { month: 'short' })}
                    </span>
                    <span className="text-[15px] font-semibold leading-none text-slate-800">
                      {new Date(e.opensAt).getDate()}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-medium text-slate-800">{e.title}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {new Date(e.opensAt).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })} ·{' '}
                      {maps.subjectById.get(e.subjectId)?.name}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {can(session?.roles, 'proctor') && (
          <Card>
            <CardHead
              title="Сигнали за цялост"
              subtitle="Работи с повишен риск от нарушения"
              action={
                <Link to="/security" className="text-[12px] font-medium text-brand-600 hover:underline">
                  Доклади →
                </Link>
              }
            />
            {risky.length === 0 ? (
              <EmptyState icon={<ShieldAlert className="h-5 w-5" />} title="Няма сигнали" description="Всички сесии са с чист статус." />
            ) : (
              <div className="divide-y divide-slate-100">
                {risky.map((a) => (
                  <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-[11px] font-bold text-rose-600">
                      {a.riskScore}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-medium text-slate-800">
                        {maps.userById.get(a.userId)?.displayName ?? 'Неизвестен'}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {maps.examById.get(a.examId)?.title} · {a.violations.length} нарушения
                      </p>
                    </div>
                    <Badge tone={riskTone(a.riskScore) as never}>{riskLabel(a.riskScore)}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        <Card>
          <CardHead title="Най-трудни въпроси" subtitle="Най-нисък процент верни отговори" />
          {hardQuestions.length === 0 ? (
            <EmptyState title="Няма достатъчно данни" description="Нужни са поне 2 отговора на въпрос." />
          ) : (
            <div className="divide-y divide-slate-100">
              {hardQuestions.map(({ q, rate, n }) => (
                <div key={q.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="line-clamp-2 text-[12.5px] text-slate-700">{q.text}</p>
                    <span className="shrink-0 text-[12px] font-semibold text-rose-600">{Math.round(rate)}%</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Progress value={rate} tone={rate < 40 ? 'red' : rate < 65 ? 'amber' : 'green'} className="flex-1" />
                    <span className="text-[10.5px] text-slate-400">
                      {QUESTION_TYPE_LABELS[q.type].split(' ')[0]} · n={n}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Link to="/exams" className="card group p-4 transition hover:border-brand-300 hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600">
              <FileText className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-brand-500" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-slate-800">Изпити и тестове</p>
          <p className="mt-0.5 text-[11.5px] text-slate-500">
            {exams.data.length} изпита · {subjects.data.length} предмета
          </p>
        </Link>
        <Link to="/users" className="card group p-4 transition hover:border-brand-300 hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
              <Users className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-brand-500" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-slate-800">Групи и класове</p>
          <p className="mt-0.5 text-[11.5px] text-slate-500">
            {groups.data.length} групи · {users.data.filter((u) => rolesOf(u).includes('student')).length} обучаеми
          </p>
        </Link>
        <Link to="/grading" className="card group p-4 transition hover:border-brand-300 hover:shadow-md">
          <div className="flex items-center justify-between">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-amber-600">
              <ClipboardCheck className="h-4 w-4" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-brand-500" />
          </div>
          <p className="mt-3 text-[13px] font-medium text-slate-800">За проверка</p>
          <p className="mt-0.5 text-[11.5px] text-slate-500">
            {attempts.data.filter((a) => a.status === 'submitted').length} работи с отворени въпроси
          </p>
        </Link>
      </div>

      <p className="pb-2 text-center text-[11px] text-slate-400">
        Последно обновяване {relativeTime(new Date().toISOString())} · среден успех {pct(avgScore, 100)}%
      </p>
    </div>
  )
}
