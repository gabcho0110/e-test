import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  CalendarClock,
  Clock,
  Copy,
  FileText,
  Layers,
  Pencil,
  Play,
  Plus,
  Radio,
  Trash2,
  Users,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { hasRole, isStudentView, isTeacherRestricted, ownsExam } from '../lib/roles'
import { examPhase, examRoster, isExamVisibleToStudent, statusForWindow } from '../lib/exams'
import { useNow, useOrgContext } from '../lib/hooks'
import { db } from '../lib/db'
import { fmtDateTime, p, pct } from '../lib/utils'
import { startAttempt } from '../lib/attempts'
import { Badge, Button, Card, ConfirmDialog, EmptyState, IconButton, PageHeader, SearchInput, Stat, Tabs, useToast } from '../components/ui'
import type { Exam } from '../types'
import { cn } from '../lib/utils'

const STATUS: Record<Exam['status'], { label: string; tone: 'green' | 'blue' | 'slate' | 'amber' }> = {
  active: { label: 'Активен', tone: 'green' },
  scheduled: { label: 'Планиран', tone: 'blue' },
  draft: { label: 'Чернова', tone: 'slate' },
  closed: { label: 'Приключил', tone: 'amber' },
}

export default function Exams() {
  const { session, org } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const { exams, questions, attempts, subjects, groups, users } = useOrgContext()
  const [tab, setTab] = useState<'all' | Exam['status']>('all')
  const [q, setQ] = useState('')
  const [deleting, setDeleting] = useState<Exam | null>(null)
  // Ticks periodically so scheduled/active/closed phases change live without a refresh.
  const now = useNow(15000)
  const phaseOf = (e: Exam) => examPhase(e, now)
  const isStudent = isStudentView(session?.roles ?? [])
  const teacherOnly = isTeacherRestricted(session?.roles ?? [])
  const canManage = can(session?.roles, 'author')
  // Staff members who also hold the student role may still be given exams to take.
  const studentAlso = hasRole(session, 'student')
  const me = users.data.find((u) => u.id === session?.uid)
  const assignedToMe = (exam: Exam) => studentAlso && exam.status !== 'draft' && isExamVisibleToStudent(exam, me)

  const mine = (exam: Exam) => attempts.data.filter((a) => a.examId === exam.id && a.userId === session?.uid)

  const visible = useMemo(() => {
    let list = exams.data
    if (isStudent) {
      const me = users.data.find((u) => u.id === session?.uid)
      list = list.filter((e) => phaseOf(e) !== 'draft' && isExamVisibleToStudent(e, me))
    }
    if (tab !== 'all') list = list.filter((e) => phaseOf(e) === tab)
    if (q.trim()) list = list.filter((e) => e.title.toLowerCase().includes(q.toLowerCase()))
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [exams.data, tab, q, isStudent, users.data, session?.uid, now])

  const start = async (exam: Exam) => {
    try {
      const res = await startAttempt({ exam, questions: questions.data, userId: session!.uid, orgId: session!.orgId })
      if (res.error) return toast(res.error, 'error')
      if (res.attempt) navigate(`/take/${res.attempt.id}`)
    } catch (err) {
      console.error('[start exam]', err)
      toast('Изпитът не можа да бъде започнат. Опитайте отново.', 'error')
    }
  }

  const setStatus = async (exam: Exam, status: Exam['status']) => {
    if (status === 'active') {
      const next = statusForWindow(exam.opensAt, exam.closesAt)
      if (next === 'closed') {
        return toast('Изпитът е с изтекла крайна дата. Редактирайте датите, за да го отворите.', 'error')
      }
      await db.update('exams', exam.id, { status: next })
      toast(`Изпитът е маркиран като „${STATUS[next].label}“`)
      return
    }
    await db.update('exams', exam.id, { status })
    toast(`Изпитът е маркиран като „${STATUS[status].label}“`)
  }

  const duplicate = async (exam: Exam) => {
    const { id, ...rest } = exam
    await db.create('exams', {
      ...rest,
      id: `e_${Date.now().toString(36)}`,
      title: `${exam.title} (копие)`,
      status: 'draft',
      createdBy: session!.uid,
    })
    toast('Изпитът е копиран като чернова')
  }

  const activeCount = exams.data.filter((e) => phaseOf(e) === 'active').length
  const upcomingCount = exams.data.filter((e) => phaseOf(e) === 'scheduled').length
  const submitted = attempts.data.filter((a) => a.status !== 'in_progress')
  const avg = submitted.length ? submitted.reduce((s, a) => s + a.percent, 0) / submitted.length : 0

  return (
    <div>
      <PageHeader
        breadcrumb="Изпити"
        title={isStudent ? 'Моите изпити' : teacherOnly ? 'Моите тестове' : 'Изпити и тестове'}
        subtitle={
          isStudent
            ? 'Изпити, зададени за вас или вашите групи. Можете да продължите започнат опит.'
            : teacherOnly
              ? studentAlso
                ? 'Управлявате изпитите, които сте създали, и виждате възложените ви като ученик.'
                : 'Виждате и управлявате само изпитите, които сте създали вие.'
              : 'Създайте тест с въпроси, време и точки, след което го възложете на конкретни хора.'
        }
        actions={
          canManage && (
            <>
              <Link to="/tests/new">
                <Button variant="outline">
                  <FileText className="h-4 w-4" /> Създай тест
                </Button>
              </Link>
              <Link to="/exams/new">
                <Button>
                  <Plus className="h-4 w-4" /> Нов изпит
                </Button>
              </Link>
            </>
          )
        }
      />

      {!isStudent && (
        <div className="mb-4 grid gap-4 sm:grid-cols-4">
          <Stat label="Активни" value={activeCount} icon={<Radio className="h-4 w-4" />} tone="green" />
          <Stat label="Планирани" value={upcomingCount} icon={<CalendarClock className="h-4 w-4" />} tone="blue" />
          <Stat label="Общо изпити" value={exams.data.length} icon={<FileText className="h-4 w-4" />} />
          <Stat label="Среден успех" value={`${avg.toFixed(1)}%`} icon={<CheckCircle2 className="h-4 w-4" />} tone="violet" />
        </div>
      )}

      <Card>
        <Tabs
          tabs={[
            { id: 'all', label: 'Всички', count: exams.data.length },
            { id: 'active', label: 'Активни', count: activeCount },
            { id: 'scheduled', label: 'Планирани', count: upcomingCount },
            { id: 'draft', label: 'Чернови', count: exams.data.filter((e) => phaseOf(e) === 'draft').length },
            { id: 'closed', label: 'Приключили', count: exams.data.filter((e) => phaseOf(e) === 'closed').length },
          ]}
          value={tab}
          onChange={setTab}
          className="px-4 pt-1"
        />

        <div className="border-b border-slate-100 px-4 py-3">
          <SearchInput value={q} onChange={setQ} placeholder="Търсене на изпит…" className="w-full sm:w-72" />
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="Няма изпити"
            description={isStudent ? 'Към момента няма зададени изпити за вас.' : 'Създайте тест и го възложете на конкретни хора.'}
            action={canManage && <Link to="/tests/new"><Button>Създай тест</Button></Link>}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {visible.map((exam) => {
              const my = mine(exam)
              const running = my.find((a) => a.status === 'in_progress')
              const pending = my.some((a) => a.status === 'submitted')
              const done = my.filter((a) => a.status === 'graded')
              const best = done.length ? Math.max(...done.map((a) => a.percent)) : null
              const roster = examRoster(exam, users.data)
              const itemCount = exam.mode === 'fixed' ? exam.items.length : exam.poolCount
              const phase = phaseOf(exam)
              const assigned = !isStudent && assignedToMe(exam)
              const editable = !isStudent && ownsExam(exam, session)
              return (
                <div key={exam.id} className="group flex flex-col gap-3 px-4 py-4 transition hover:bg-slate-50/50 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[14px] font-semibold text-slate-900">{exam.title}</h3>
                      <Badge tone={STATUS[phase].tone} dot>
                        {STATUS[phase].label}
                      </Badge>
                      {exam.variants > 1 && <Badge tone="slate">{p(exam.variants, 'вариант', 'варианта')}</Badge>}
                      {exam.mode === 'pool' && <Badge tone="violet">случаен избор</Badge>}
                    </div>
                    <p className="mt-1 line-clamp-1 text-[12px] text-slate-500">{exam.description || exam.instructions}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-500">
                      <span className="font-medium text-slate-600">{subjects.data.find((s) => s.id === exam.subjectId)?.name}</span>
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {exam.durationMin} мин
                      </span>
                      <span className="flex items-center gap-1">
                        <Layers className="h-3 w-3" /> {p(itemCount, 'въпрос', 'въпроса')}
                      </span>
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" /> {roster.length} души
                      </span>
                      <span>мин. {exam.passScore}%</span>
                      <span className="text-slate-400">{fmtDateTime(exam.opensAt)}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    {(isStudent || assigned) && (
                      <>
                        {running ? (
                          <Button size="sm" onClick={() => navigate(`/take/${running.id}`)}>
                            <Play className="h-3.5 w-3.5" /> Продължи
                          </Button>
                        ) : pending ? (
                          <Badge tone="amber">чака проверка</Badge>
                        ) : best !== null ? (
                          <div className="text-right">
                            <p className={cn('text-[15px] font-semibold', best >= exam.passScore ? 'text-emerald-600' : 'text-rose-600')}>
                              {best}%
                            </p>
                            <p className="text-[10.5px] text-slate-400">{done.length}/{exam.maxAttempts} опита</p>
                          </div>
                        ) : phase === 'active' ? (
                          <Button size="sm" onClick={() => start(exam)}>
                            <Play className="h-3.5 w-3.5" /> Започни
                          </Button>
                        ) : phase === 'scheduled' ? (
                          <Badge tone="blue">очаква {fmtDateTime(exam.opensAt)}</Badge>
                        ) : (
                          <Badge tone="slate">приключил</Badge>
                        )}
                        {done.length > 0 && (
                          <Link to="/results">
                            <Button size="sm" variant="outline">
                              Резултати
                            </Button>
                          </Link>
                        )}
                      </>
                    )}
                    {!isStudent && editable && (
                      <>
                        {phase === 'draft' && (
                          <Button size="sm" variant="outline" onClick={() => setStatus(exam, 'active')}>
                            Публикувай
                          </Button>
                        )}
                        {phase === 'active' && (
                          <Button size="sm" variant="outline" onClick={() => setStatus(exam, 'closed')}>
                            Приключи
                          </Button>
                        )}
                        {phase === 'closed' && (
                          <Button size="sm" variant="ghost" onClick={() => setStatus(exam, 'active')}>
                            <RotateCcw className="h-3.5 w-3.5" /> Отвори
                          </Button>
                        )}
                        <Link to={`/exams/${exam.id}`}>
                          <Button size="sm" variant="outline">
                            <Pencil className="h-3.5 w-3.5" /> Редакция
                          </Button>
                        </Link>
                        <IconButton label="Копирай" onClick={() => duplicate(exam)}>
                          <Copy className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton label="Изтрий" className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setDeleting(exam)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={!!deleting}
        title="Изтриване на изпит"
        danger
        message={<>Изпитът <strong>{deleting?.title}</strong> и неговите резултати ще бъдат премахнати. Действието е необратимо.</>}
        confirmLabel="Изтрий"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) {
            await db.remove('exams', deleting.id)
            toast('Изпитът е изтрит')
          }
          setDeleting(null)
        }}
      />
    </div>
  )
}
