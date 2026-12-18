import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Plus, Users } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { isStudentView } from '../lib/roles'
import { examPhase, isExamVisibleToStudent } from '../lib/exams'
import { useNow, useOrgContext } from '../lib/hooks'
import { fmtDateTime } from '../lib/utils'
import { Badge, Button, Card, CardHead, EmptyState, PageHeader, Tabs } from '../components/ui'
import type { Exam } from '../types'
import { cn } from '../lib/utils'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']

export default function Schedule() {
  const { session } = useAuth()
  const { exams, subjects, groups, users } = useOrgContext()
  const [cursor, setCursor] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [view, setView] = useState<'month' | 'list'>('month')
  const now = useNow(15000)
  const phaseOf = (e: Exam) => examPhase(e, now)

  const visible = useMemo(() => {
    if (!isStudentView(session?.roles ?? [])) return exams.data
    const me = users.data.find((u) => u.id === session?.uid)
    return exams.data.filter((e) => phaseOf(e) !== 'draft' && isExamVisibleToStudent(e, me))
  }, [exams.data, session, users.data, now])

  const days = useMemo(() => {
    const first = new Date(cursor)
    const startOffset = (first.getDay() + 6) % 7
    const start = new Date(first)
    start.setDate(first.getDate() - startOffset)
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [cursor])

  const examsOn = (d: Date) =>
    visible.filter((e) => {
      const open = new Date(e.opensAt)
      return open.getFullYear() === d.getFullYear() && open.getMonth() === d.getMonth() && open.getDate() === d.getDate()
    })

  const upcoming = [...visible]
    .filter((e) => phaseOf(e) === 'scheduled')
    .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
    .slice(0, 8)

  const tone = (e: Exam) => {
    const phase = phaseOf(e)
    return phase === 'active' ? 'bg-emerald-100 text-emerald-800' : phase === 'scheduled' ? 'bg-brand-100 text-brand-800' : 'bg-slate-100 text-slate-600'
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Изпити"
        title="График на изпитите"
        subtitle="Календар на изпитните сесии по дата, час, групи и предмети."
        actions={
          can(session?.roles, 'author') && (
            <Link to="/exams/new">
              <Button>
                <Plus className="h-4 w-4" /> Нов изпит
              </Button>
            </Link>
          )
        }
      />

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Предишен месец"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <p className="min-w-[150px] text-center text-[13.5px] font-semibold text-slate-900">
                {cursor.toLocaleDateString('bg-BG', { month: 'long', year: 'numeric' })}
              </p>
              <button
                onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Следващ месец"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <Button
                variant="ghost"
                size="sm"
                className="ml-1"
                onClick={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}
              >
                Днес
              </Button>
            </div>
            <Tabs
              tabs={[
                { id: 'month', label: 'Месец' },
                { id: 'list', label: 'Списък' },
              ]}
              value={view}
              onChange={setView}
              className="border-0"
            />
          </div>

          {view === 'month' ? (
            <div className="p-2">
              <div className="grid grid-cols-7 gap-1 pb-1">
                {WEEKDAYS.map((d) => (
                  <div key={d} className="py-1 text-center text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {days.map((d, i) => {
                  const isCurrentMonth = d.getMonth() === cursor.getMonth()
                  const isToday = d.toDateString() === new Date().toDateString()
                  const dayExams = examsOn(d)
                  return (
                    <div
                      key={i}
                      className={cn(
                        'min-h-[86px] rounded-lg border p-1.5 transition',
                        isCurrentMonth ? 'border-slate-200 bg-white' : 'border-transparent bg-slate-50/60',
                        isToday && 'ring-1 ring-brand-400',
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={cn(
                            'text-[11px] font-medium',
                            isToday ? 'grid h-5 w-5 place-items-center rounded-full bg-brand-600 text-white' : isCurrentMonth ? 'text-slate-700' : 'text-slate-400',
                          )}
                        >
                          {d.getDate()}
                        </span>
                        {dayExams.length > 0 && <span className="text-[9.5px] text-slate-400">{dayExams.length}</span>}
                      </div>
                      <div className="mt-1 space-y-0.5">
                        {dayExams.slice(0, 2).map((e) => (
                          <Link
                            key={e.id}
                            to={`/exams/${e.id}`}
                            className={cn('block truncate rounded px-1 py-0.5 text-[9.5px] font-medium transition hover:opacity-80', tone(e))}
                            title={e.title}
                          >
                            {new Date(e.opensAt).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })} {e.title}
                          </Link>
                        ))}
                        {dayExams.length > 2 && <p className="px-1 text-[9px] text-slate-400">+{dayExams.length - 2} още</p>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {[...visible].sort((a, b) => a.opensAt.localeCompare(b.opensAt)).map((e) => (
                <div key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="w-12 shrink-0 text-center">
                    <p className="text-[10px] uppercase text-slate-400">
                      {new Date(e.opensAt).toLocaleDateString('bg-BG', { month: 'short' })}
                    </p>
                    <p className="text-[16px] font-semibold leading-none text-slate-800">{new Date(e.opensAt).getDate()}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-slate-900">{e.title}</p>
                    <p className="text-[11.5px] text-slate-500">
                      {subjects.data.find((s) => s.id === e.subjectId)?.name} · {e.durationMin} мин ·{' '}
                      {e.groupIds.map((g) => groups.data.find((x) => x.id === g)?.name).filter(Boolean).join(', ')}
                    </p>
                  </div>
                  <Badge tone={phaseOf(e) === 'active' ? 'green' : phaseOf(e) === 'scheduled' ? 'blue' : 'slate'} dot>
                    {fmtDateTime(e.opensAt)}
                  </Badge>
                </div>
              ))}
              {visible.length === 0 && <EmptyState icon={<CalendarDays className="h-5 w-5" />} title="Няма изпити в графика" />}
            </div>
          )}
        </Card>

        <Card>
          <CardHead title="Предстоящи" subtitle="Следващи изпитни сесии" />
          {upcoming.length === 0 ? (
            <EmptyState icon={<Clock className="h-5 w-5" />} title="Няма предстоящи" />
          ) : (
            <div className="divide-y divide-slate-100">
              {upcoming.map((e) => (
                <Link key={e.id} to={`/exams/${e.id}`} className="block px-4 py-3 transition hover:bg-slate-50">
                  <p className="truncate text-[12.5px] font-medium text-slate-800">{e.title}</p>
                  <p className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                    <Clock className="h-3 w-3" />
                    {new Date(e.opensAt).toLocaleDateString('bg-BG', { day: '2-digit', month: 'short' })} ·{' '}
                    {new Date(e.opensAt).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                    <Users className="h-3 w-3" /> {e.groupIds.length} групи · {e.durationMin} мин
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
