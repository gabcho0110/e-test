import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarClock, CheckCircle2, FileText, Plus, Save, Send, Users } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { rolesOf } from '../lib/roles'
import { examRoster, statusForWindow } from '../lib/exams'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { fmtDateTime, fromLocalInput, p, toLocalInput } from '../lib/utils'
import { Badge, Button, Card, CardHead, Checkbox, EmptyState, Field, Input, PageHeader, SearchInput, Select, Stat, useToast } from '../components/ui'
import type { Exam, Notification } from '../types'

const STATUS_LABEL: Record<Exam['status'], string> = {
  draft: 'Чернова',
  scheduled: 'Планиран',
  active: 'Активен',
  closed: 'Приключил',
}

export default function ExamAssign() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [searchParams] = useSearchParams()
  const { exams, users, groups, subjects } = useOrgContext()
  const canManage = can(session?.roles, 'author')

  const [testId, setTestId] = useState(() => searchParams.get('test') ?? '')
  const [studentQ, setStudentQ] = useState('')
  const [selectedUsers, setSelectedUsers] = useState<string[]>([])
  const [selectedGroups, setSelectedGroups] = useState<string[]>([])
  const [opensAt, setOpensAt] = useState(toLocalInput(new Date().toISOString()))
  const [closesAt, setClosesAt] = useState(toLocalInput(new Date(Date.now() + 7 * 86400000).toISOString()))
  const [durationMin, setDurationMin] = useState(30)
  const [maxAttempts, setMaxAttempts] = useState(1)
  const [passScore, setPassScore] = useState(60)
  const [saving, setSaving] = useState(false)

  const exam = exams.data.find((e) => e.id === testId) ?? exams.data[0] ?? null
  const students = useMemo(() => users.data.filter((u) => rolesOf(u).includes('student')), [users.data])
  const roster = exam ? examRoster(exam, users.data) : []
  const visibleStudents = students.filter(
    (u) =>
      u.displayName.toLowerCase().includes(studentQ.toLowerCase()) ||
      u.email.toLowerCase().includes(studentQ.toLowerCase()) ||
      (u.studentNumber ?? '').toLowerCase().includes(studentQ.toLowerCase()),
  )

  // Prefill the assignment form whenever a different test is selected.
  useEffect(() => {
    if (!exam) return
    setTestId(exam.id)
    setSelectedUsers(exam.assignedUserIds ?? [])
    setSelectedGroups(exam.groupIds ?? [])
    setOpensAt(toLocalInput(exam.opensAt))
    setClosesAt(toLocalInput(exam.closesAt))
    setDurationMin(exam.durationMin || 30)
    setMaxAttempts(exam.maxAttempts || 1)
    setPassScore(exam.passScore ?? 60)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam?.id])

  const recipientCount = useMemo(() => {
    if (!exam) return 0
    const temp: Exam = { ...exam, assignedUserIds: selectedUsers, groupIds: selectedGroups }
    return examRoster(temp, users.data).length
  }, [exam, selectedUsers, selectedGroups, users.data])

  const toggleUser = (id: string, checked: boolean) =>
    setSelectedUsers((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)))

  const toggleGroup = (id: string, checked: boolean) =>
    setSelectedGroups((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)))

  const save = async (publish: boolean) => {
    if (!exam) return
    if (publish && selectedUsers.length === 0 && selectedGroups.length === 0) {
      return toast('Изберете поне един човек или група, за да публикувате изпита.', 'error')
    }
    const openIso = opensAt ? fromLocalInput(opensAt) : new Date().toISOString()
    const closeIso = closesAt ? fromLocalInput(closesAt) : new Date(Date.now() + 7 * 86400000).toISOString()
    if (new Date(closeIso) <= new Date(openIso)) return toast('Крайната дата трябва да е след началната.', 'error')
    if (publish && new Date(closeIso) <= new Date())
      return toast('Крайната дата вече е изтекла — изберете бъдеща дата, за да публикувате изпита.', 'error')

    setSaving(true)
    try {
      // While published, the stored status always matches the active date window.
      const status: Exam['status'] = publish
        ? statusForWindow(openIso, closeIso)
        : exam.status === 'draft' || exam.status === 'closed'
          ? exam.status
          : statusForWindow(openIso, closeIso)
      const patch = {
        assignedUserIds: selectedUsers,
        groupIds: selectedGroups,
        opensAt: openIso,
        closesAt: closeIso,
        durationMin: Math.max(1, Number(durationMin) || 1),
        maxAttempts: Math.max(1, Number(maxAttempts) || 1),
        passScore: Math.min(100, Math.max(0, Number(passScore) || 0)),
        status,
      }
      await db.update('exams', exam.id, patch)

      if (publish) {
        const nextExam: Exam = { ...exam, ...patch }
        const recipients = examRoster(nextExam, users.data)
        const now = new Date().toISOString()
        await Promise.all(
          recipients.map((u) => {
            const n: Notification = {
              id: newId('nt'),
              orgId: exam.orgId,
              userId: u.id,
              title: `Нов изпит: ${exam.title}`,
              body: 'Изпитът е зададен за вас. Отворете „Изпити и тестове“ и го започнете, когато е активен.',
              kind: 'exam',
              read: false,
              createdAt: now,
              link: '/exams',
            }
            return db.create('notifications', n)
          }),
        )
        toast(
          status === 'scheduled'
            ? `Изпитът е планиран за ${p(recipients.length, 'участник', 'участници')}`
            : `Изпитът е публикуван за ${p(recipients.length, 'участник', 'участници')}`,
        )
      } else {
        toast('Изпитът е запазен')
      }
      navigate('/exams')
    } catch {
      toast('Грешка при запис на изпита', 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!canManage) {
    return (
      <Card>
        <EmptyState icon={<Users className="h-5 w-5" />} title="Няма достъп" description="Само преподаватели и администратори могат да възлагат изпити." />
      </Card>
    )
  }

  if (!exam) {
    return (
      <div>
        <PageHeader breadcrumb="Изпити" title="Нов изпит" subtitle="Изберете тест и хората, които могат да го решат." />
        <Card>
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="Няма създадени тестове"
            description="Първо създайте тест с въпросите, времето и точките, а след това го възложете на конкретни хора."
            action={
              <Link to="/tests/new">
                <Button>
                  <Plus className="h-4 w-4" /> Създай тест
                </Button>
              </Link>
            }
          />
        </Card>
      </div>
    )
  }

  const itemCount = exam.mode === 'fixed' ? exam.items.length : exam.poolCount

  return (
    <div>
      <button onClick={() => navigate('/exams')} className="mb-3 flex items-center gap-1.5 text-[12.5px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" /> Назад към изпитите
      </button>

      <PageHeader
        breadcrumb="Изпити"
        title="Нов изпит"
        subtitle="Изберете тест, хората, които могат да го решат, и кога да бъде активен."
        actions={
          <>
            <Button variant="outline" onClick={() => save(false)} loading={saving}>
              <Save className="h-4 w-4" /> Запази
            </Button>
            <Button onClick={() => save(true)} loading={saving}>
              <Send className="h-4 w-4" /> Публикувай
            </Button>
          </>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Избран тест" value={itemCount} hint={p(exam.items.length, 'въпрос', 'въпроса')} icon={<FileText className="h-4 w-4" />} />
        <Stat label="Продължителност" value={`${durationMin} мин`} icon={<CalendarClock className="h-4 w-4" />} tone="blue" />
        <Stat label="Могат да го решат" value={recipientCount} hint="избрани участници" icon={<Users className="h-4 w-4" />} tone="green" />
        <Stat label="Статус" value={STATUS_LABEL[exam.status]} icon={<CheckCircle2 className="h-4 w-4" />} tone={exam.status === 'active' ? 'green' : 'violet'} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHead
              title="Тест"
              subtitle="Изберете кой тест да бъде изпитът"
              action={
                <Link to="/tests/new" className="text-[12px] font-medium text-brand-600 hover:underline">
                  + Създай нов тест
                </Link>
              }
            />
            <div className="p-4">
              <Field label="Избери тест" required>
                <Select
                  value={exam.id}
                  onChange={(e) => {
                    setTestId(e.target.value)
                    setStudentQ('')
                  }}
                >
                  {exams.data.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title} · {e.mode === 'fixed' ? e.items.length : e.poolCount} въпроса
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="mt-3 rounded-lg bg-slate-50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-semibold text-slate-900">{exam.title}</p>
                  <Badge tone={exam.status === 'active' ? 'green' : exam.status === 'scheduled' ? 'blue' : 'slate'}>{STATUS_LABEL[exam.status]}</Badge>
                </div>
                <p className="mt-1 text-[12px] text-slate-500">
                  {subjects.data.find((s) => s.id === exam.subjectId)?.name} · {p(itemCount, 'въпрос', 'въпроса')} · {exam.durationMin} мин · макс. {exam.maxAttempts} {p(exam.maxAttempts, 'опит', 'опита')} · мин. {exam.passScore}%
                </p>
                {exam.description && <p className="mt-1 text-[12px] text-slate-500">{exam.description}</p>}
              </div>
            </div>
          </Card>

          <Card>
            <CardHead
              title="Кой може да го реши"
              subtitle="Отбележете конкретни хора и/или групи. Само те ще видят изпита."
              action={<Badge tone="violet">{recipientCount} участници</Badge>}
            />
            <div className="grid gap-4 p-4 lg:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-medium text-slate-700">Конкретни хора</p>
                  <button
                    type="button"
                    className="text-[11.5px] font-medium text-brand-600 hover:underline"
                    onClick={() => setSelectedUsers(selectedUsers.length === students.length ? [] : students.map((u) => u.id))}
                  >
                    {selectedUsers.length === students.length && students.length > 0 ? 'Изчисти' : 'Избери всички'}
                  </button>
                </div>
                <SearchInput value={studentQ} onChange={setStudentQ} placeholder="Търси по име или имейл…" />
                <div className="mt-2 max-h-[300px] space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {visibleStudents.length === 0 && <p className="px-1 py-4 text-center text-[12px] text-slate-400">Няма намерени ученици.</p>}
                  {visibleStudents.map((u) => (
                    <div key={u.id} className="rounded-lg px-2 py-1.5 hover:bg-slate-50">
                      <Checkbox
                        checked={selectedUsers.includes(u.id)}
                        onChange={(v) => toggleUser(u.id, v)}
                        label={
                          <span>
                            <span className="block text-[12.5px] font-medium text-slate-800">{u.displayName}</span>
                            <span className="block text-[11px] text-slate-500">{u.email}</span>
                          </span>
                        }
                      />
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">Избрани: {selectedUsers.length}</p>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[12.5px] font-medium text-slate-700">Групи</p>
                  <button
                    type="button"
                    className="text-[11.5px] font-medium text-brand-600 hover:underline"
                    onClick={() => setSelectedGroups(selectedGroups.length === groups.data.length ? [] : groups.data.map((g) => g.id))}
                  >
                    {selectedGroups.length === groups.data.length && groups.data.length > 0 ? 'Изчисти' : 'Избери всички'}
                  </button>
                </div>
                <div className="max-h-[344px] space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                  {groups.data.length === 0 && <p className="px-1 py-4 text-center text-[12px] text-slate-400">Няма групи.</p>}
                  {groups.data.map((g) => {
                    const count = students.filter((u) => u.groupIds.includes(g.id)).length
                    return (
                      <div key={g.id} className="rounded-lg px-2 py-1.5 hover:bg-slate-50">
                        <Checkbox
                          checked={selectedGroups.includes(g.id)}
                          onChange={(v) => toggleGroup(g.id, v)}
                          label={
                            <span>
                              <span className="block text-[12.5px] font-medium text-slate-800">{g.name}</span>
                              <span className="block text-[11px] text-slate-500">{p(count, 'ученик', 'ученици')}</span>
                            </span>
                          }
                        />
                      </div>
                    )
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">Избрани: {selectedGroups.length}</p>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="Кога и колко време" subtitle="Прозорец за решаване и правила" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Отваря се на">
                <Input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
              </Field>
              <Field label="Затваря се на">
                <Input type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
              </Field>
              <Field label="Продължителност (мин)">
                <Input type="number" min={1} value={durationMin} onChange={(e) => setDurationMin(Math.max(1, Number(e.target.value) || 1))} />
              </Field>
              <Field label="Максимум опити">
                <Input type="number" min={1} value={maxAttempts} onChange={(e) => setMaxAttempts(Math.max(1, Number(e.target.value) || 1))} />
              </Field>
              <Field label="Минимален резултат за успех (%)" className="sm:col-span-2">
                <Input type="number" min={0} max={100} value={passScore} onChange={(e) => setPassScore(Number(e.target.value) || 0)} />
              </Field>
            </div>
            <p className="px-4 pb-4 text-[11px] leading-relaxed text-slate-500">
              Изпитът може да бъде започнат само в този период — преди началната дата се показва като „Планиран“, а
              след крайната дата като „Приключил“. Самият тест не се изтрива.
            </p>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="sticky top-20">
            <CardHead title="Обобщение" />
            <div className="space-y-2.5 p-4 text-[12.5px]">
              {[
                ['Тест', exam.title],
                ['Въпроси', `${itemCount}`],
                ['Продължителност', `${durationMin} мин`],
                ['Участници', `${recipientCount}`],
                ['Отваря се', fmtDateTime(fromLocalInput(opensAt))],
                ['Затваря се', fmtDateTime(fromLocalInput(closesAt))],
              ].map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-3 border-b border-slate-50 pb-2 last:border-0">
                  <span className="shrink-0 text-slate-500">{k}</span>
                  <span className="text-right font-medium text-slate-800">{v}</span>
                </div>
              ))}
              {recipientCount === 0 && (
                <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                  Изберете поне един човек или група, за да публикувате изпита.
                </p>
              )}
              <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] leading-relaxed text-slate-500">
                След като ученик предаде, получавате известие. Резултатът се показва на ученика едва след като го проверите и публикувате от „Проверка и оценяване“.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
