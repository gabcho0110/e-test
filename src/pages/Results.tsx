import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { BarChart3, Download, FileText, Printer, Trophy } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { isStudentView } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { downloadCsv, fmtDateTime, printHtml } from '../lib/utils'
import { gradeFor, passed, scoreAnswer } from '../lib/grading'
import { Badge, Button, Card, CardHead, EmptyState, PageHeader, Progress, Select, Stat, Tabs, useToast } from '../components/ui'
import { QUESTION_TYPE_LABELS } from '../types'

export default function Results() {
  const { session, org } = useAuth()
  const toast = useToast()
  const { attempts, exams, questions, subjects, users, maps } = useOrgContext()
  const isStudent = isStudentView(session?.roles ?? [])
  const [examFilter, setExamFilter] = useState('all')
  const [tab, setTab] = useState<'summary' | 'ranking' | 'questions'>('summary')

  const pool = useMemo(() => {
    // Students only see results that a teacher has already reviewed and published.
    let list = attempts.data.filter((a) => (isStudent ? a.status === 'graded' : a.status !== 'in_progress'))
    // Skip attempts whose exam was deleted (they have no exam data to compare against).
    list = list.filter((a) => maps.examById.has(a.examId))
    if (isStudent) list = list.filter((a) => a.userId === session?.uid)
    if (examFilter !== 'all') list = list.filter((a) => a.examId === examFilter)
    return list
  }, [attempts.data, examFilter, isStudent, session?.uid, maps.examById])

  const ranking = useMemo(
    () =>
      [...pool]
        .sort((a, b) => b.percent - a.percent)
        .map((a, i) => ({ ...a, rank: i + 1 })),
    [pool],
  )

  const avg = pool.length ? pool.reduce((s, a) => s + a.percent, 0) / pool.length : 0
  const passRate = pool.length ? (pool.filter((a) => passed(a, maps.examById.get(a.examId)!)).length / pool.length) * 100 : 0

  const perExam = useMemo(
    () =>
      exams.data
        .map((e) => {
          const list = pool.filter((a) => a.examId === e.id)
          return {
            name: e.title.length > 18 ? e.title.slice(0, 18) + '…' : e.title,
            среден: list.length ? Math.round(list.reduce((s, a) => s + a.percent, 0) / list.length) : 0,
            участници: list.length,
          }
        })
        .filter((x) => x.участници > 0),
    [exams.data, pool],
  )

  const perQuestion = useMemo(() => {
    const stats = new Map<string, { total: number; score: number; n: number }>()
    pool.forEach((a) =>
      a.snapshot.forEach((item) => {
        const q = questions.data.find((x) => x.id === item.questionId)
        if (!q) return
        const ans = a.answers[q.id]
        const s = stats.get(q.id) ?? { total: 0, score: 0, n: 0 }
        s.n++
        s.total += item.points
        if (ans) {
          if (q.type === 'open') s.score += (a.manualScores?.[q.id] ?? 0)
          else s.score += scoreAnswer({ ...q, points: item.points }, ans, true)
        }
        stats.set(q.id, s)
      }),
    )
    return [...stats.entries()]
      .filter(([id]) => questions.data.some((x) => x.id === id))
      .map(([id, s]) => ({
        q: questions.data.find((x) => x.id === id)!,
        rate: s.total ? (s.score / s.total) * 100 : 0,
        n: s.n,
      }))
      .sort((a, b) => a.rate - b.rate)
  }, [pool, questions.data])

  const exportCsv = () => {
    downloadCsv(
      `results-${Date.now()}.csv`,
      ranking.map((a) => ({
        rank: a.rank,
        student: maps.userById.get(a.userId)?.displayName ?? '',
        email: maps.userById.get(a.userId)?.email ?? '',
        exam: maps.examById.get(a.examId)?.title ?? '',
        variant: a.variant,
        score: a.totalScore,
        max: a.maxScore,
        percent: a.percent,
        grade: a.grade,
        passed: passed(a, maps.examById.get(a.examId)!) ? 'да' : 'не',
        submittedAt: a.submittedAt ?? '',
        risk: a.riskScore,
      })),
    )
    toast('Резултатите са експортирани в CSV')
  }

  const exportPdf = () => {
    const rows = ranking
      .map(
        (a) => `<tr>
          <td>${a.rank}</td>
          <td>${maps.userById.get(a.userId)?.displayName ?? ''}</td>
          <td>${maps.examById.get(a.examId)?.title ?? ''}</td>
          <td>${a.totalScore} / ${a.maxScore}</td>
          <td>${a.percent}%</td>
          <td>${a.grade}</td>
          <td>${passed(a, maps.examById.get(a.examId)!) ? 'Да' : 'Не'}</td>
        </tr>`,
      )
      .join('')
    printHtml(
      'Протокол с резултати',
      `<div class="head"><div>
        <h1>Протокол с резултати</h1>
        <p class="muted">${org?.name} · ${new Date().toLocaleDateString('bg-BG')}</p>
      </div><span class="badge">${pool.length} работи</span></div>
      <div class="grid">
        <div class="box"><p class="muted">Среден успех</p><strong>${avg.toFixed(1)}%</strong></div>
        <div class="box"><p class="muted">Успеваемост</p><strong>${passRate.toFixed(0)}%</strong></div>
        <div class="box"><p class="muted">Изпити</p><strong>${new Set(pool.map((a) => a.examId)).size}</strong></div>
      </div>
      <h2>Класиране</h2>
      <table><thead><tr><th>#</th><th>Участник</th><th>Изпит</th><th>Точки</th><th>%</th><th>Оценка</th><th>Издържан</th></tr></thead><tbody>${rows}</tbody></table>`,
    )
  }

  const gradeBuckets = useMemo(() => {
    const b = [
      { name: '90–100', n: 0 },
      { name: '75–89', n: 0 },
      { name: '60–74', n: 0 },
      { name: '50–59', n: 0 },
      { name: '0–49', n: 0 },
    ]
    pool.forEach((a) => {
      if (a.percent >= 90) b[0].n++
      else if (a.percent >= 75) b[1].n++
      else if (a.percent >= 60) b[2].n++
      else if (a.percent >= 50) b[3].n++
      else b[4].n++
    })
    return b
  }, [pool])

  return (
    <div>
      <PageHeader
        breadcrumb="Резултати"
        title={isStudent ? 'Моите резултати' : 'Резултати и анализи'}
        subtitle="Индивидуални резултати, класиране, среден успех, успеваемост по въпроси и сравнение между изпити."
        actions={
          <>
            <Select value={examFilter} onChange={(e) => setExamFilter(e.target.value)} className="w-auto">
              <option value="all">Всички изпити</option>
              {exams.data.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </Select>
            <Button variant="outline" onClick={exportCsv}>
              <Download className="h-4 w-4" /> Excel
            </Button>
            <Button variant="outline" onClick={exportPdf}>
              <Printer className="h-4 w-4" /> PDF
            </Button>
          </>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Проверени работи" value={pool.length} icon={<FileText className="h-4 w-4" />} />
        <Stat label="Среден успех" value={`${avg.toFixed(1)}%`} tone={avg >= 60 ? 'green' : 'amber'} icon={<BarChart3 className="h-4 w-4" />} />
        <Stat label="Успеваемост" value={`${passRate.toFixed(0)}%`} tone="teal" icon={<Trophy className="h-4 w-4" />} />
        <Stat
          label="Издържали"
          value={pool.filter((a) => passed(a, maps.examById.get(a.examId)!)).length}
          tone="green"
          icon={<Trophy className="h-4 w-4" />}
        />
      </div>

      <Card className="mb-4">
        <Tabs
          tabs={[
            { id: 'summary', label: 'Обобщение' },
            { id: 'ranking', label: 'Класиране', count: pool.length },
            { id: 'questions', label: 'По въпроси', count: perQuestion.length },
          ]}
          value={tab}
          onChange={setTab}
          className="px-4 pt-1"
        />

        {tab === 'summary' && (
          <div className="grid gap-4 p-4 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-[12px] font-medium text-slate-700">Разпределение на резултатите</p>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={gradeBuckets} margin={{ top: 4, right: 8, left: -22, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    <Bar dataKey="n" radius={[4, 4, 0, 0]}>
                      {gradeBuckets.map((_, i) => (
                        <Cell key={i} fill={['#0f766e', '#7f00e5', '#7c3aed', '#f59e0b', '#e11d48'][i]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <p className="mb-2 text-[12px] font-medium text-slate-700">Сравнение между изпити</p>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perExam} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={128}
                      tick={{ fontSize: 9.5, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e2e8f0' }} />
                    <Bar dataKey="среден" fill="#7f00e5" radius={[0, 4, 4, 0]} barSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {tab === 'ranking' && (
          <div className="overflow-x-auto">
            {ranking.length === 0 ? (
              <EmptyState icon={<Trophy className="h-5 w-5" />} title="Няма резултати" />
            ) : (
              <table className="w-full">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">#</th>
                    <th className="th">Участник</th>
                    <th className="th">Изпит</th>
                    <th className="th">Точки</th>
                    <th className="th">Резултат</th>
                    <th className="th">Оценка</th>
                    <th className="th">Издържан</th>
                    <th className="th">Предадена</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ranking.slice(0, 80).map((a) => {
                    const exam = maps.examById.get(a.examId)
                    const ok = exam ? passed(a, exam) : false
                    return (
                      <tr key={a.id} className="row-hover">
                        <td className="td">
                          <span
                            className={
                              a.rank === 1
                                ? 'inline-grid h-6 w-6 place-items-center rounded-full bg-amber-100 text-[11px] font-bold text-amber-700'
                                : 'text-[12px] text-slate-500'
                            }
                          >
                            {a.rank}
                          </span>
                        </td>
                        <td className="td font-medium text-slate-900">{maps.userById.get(a.userId)?.displayName ?? '—'}</td>
                        <td className="td max-w-[220px] truncate text-[12.5px]">{exam?.title}</td>
                        <td className="td text-[12px]">
                          {a.totalScore}/{a.maxScore}
                        </td>
                        <td className="td w-40">
                          <div className="flex items-center gap-2">
                            <Progress value={a.percent} tone={ok ? 'green' : 'red'} className="w-20" />
                            <span className="text-[12px] font-medium">{a.percent}%</span>
                          </div>
                        </td>
                        <td className="td">
                          <Badge tone={ok ? 'green' : 'red'}>{a.grade}</Badge>
                        </td>
                        <td className="td">{ok ? <Badge tone="green">Да</Badge> : <Badge tone="red">Не</Badge>}</td>
                        <td className="td whitespace-nowrap text-[11.5px] text-slate-500">{fmtDateTime(a.submittedAt)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'questions' && (
          <div className="divide-y divide-slate-100">
            {perQuestion.length === 0 && <EmptyState title="Няма данни" />}
            {perQuestion.slice(0, 40).map(({ q, rate, n }) => (
              <div key={q.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-[12.5px] text-slate-800">{q.text}</p>
                    <p className="mt-0.5 text-[10.5px] text-slate-400">
                      {subjects.data.find((s) => s.id === q.subjectId)?.name} · {QUESTION_TYPE_LABELS[q.type]} · {n} отговора
                    </p>
                  </div>
                  <span className="shrink-0 text-[13px] font-semibold text-slate-800">{Math.round(rate)}%</span>
                </div>
                <Progress value={rate} tone={rate < 40 ? 'red' : rate < 65 ? 'amber' : 'green'} className="mt-2" />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
