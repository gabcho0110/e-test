import { useEffect, useMemo, useState } from 'react'
import { BookOpen, Check, ClipboardList, Clock, Layers, Link2, Pencil, Play, Plus, Search, Trash2, Users } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { rolesOf } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { startAttempt } from '../lib/attempts'
import { fmtDate, p } from '../lib/utils'
import {
  Badge,
  Button,
  Card,
  CardHead,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Stat,
  Textarea,
  useToast,
} from '../components/ui'
import { GROUP_KIND_LABELS, type Exam, type Group, type GroupKind, type Notification, type UserProfile } from '../types'

const emptyGroup = (orgId: string): Group => ({
  id: '',
  orgId,
  name: '',
  kind: 'class',
  academicYear: '2026/2027',
  teacherIds: [],
  notes: '',
})

export default function Groups() {
  const { session } = useAuth()
  const { users, groups, exams, subjects, questions, attempts } = useOrgContext()
  const toast = useToast()
  const canManage = can(session?.roles, 'author')

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [studentQ, setStudentQ] = useState('')
  const [editing, setEditing] = useState<Group | null>(null)
  const [deleting, setDeleting] = useState<Group | null>(null)
  const [selection, setSelection] = useState<string[] | null>(null)
  const [assignOpen, setAssignOpen] = useState(false)
  const [assignExamId, setAssignExamId] = useState('')
  const [startExamId, setStartExamId] = useState('')
  const [busy, setBusy] = useState(false)

  const group = groups.data.find((g) => g.id === selectedId) ?? null
  const students = useMemo(() => users.data.filter((u) => rolesOf(u).includes('student')), [users.data])
  const currentMemberIds = group ? students.filter((u) => u.groupIds.includes(group.id)).map((u) => u.id) : []
  const memberIds = selection ?? currentMemberIds

  const groupExams = useMemo(
    () => exams.data.filter((e) => e.groupIds.includes(group?.id ?? '__none__')),
    [exams.data, group?.id],
  )
  const startExam = groupExams.find((e) => e.id === startExamId) ?? groupExams[0] ?? null

  useEffect(() => {
    setSelection(null)
    setStudentQ('')
  }, [group?.id])

  const visibleGroups = groups.data.filter((g) => g.name.toLowerCase().includes(q.toLowerCase()))
  const visibleStudents = students.filter(
    (u) =>
      u.displayName.toLowerCase().includes(studentQ.toLowerCase()) ||
      u.email.toLowerCase().includes(studentQ.toLowerCase()) ||
      (u.studentNumber ?? '').toLowerCase().includes(studentQ.toLowerCase()),
  )

  const saveGroup = async (g: Group) => {
    try {
      if (g.id) await db.update('groups', g.id, { ...g })
      else await db.create('groups', { ...g, id: newId('g') })
      setEditing(null)
      toast('Групата е запазена')
    } catch {
      toast('Грешка при запис', 'error')
    }
  }

  const removeGroup = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await Promise.all([
        ...users.data
          .filter((u) => u.groupIds.includes(deleting.id))
          .map((u) => db.update('users', u.id, { groupIds: u.groupIds.filter((x) => x !== deleting.id) })),
        ...exams.data
          .filter((e) => e.groupIds.includes(deleting.id))
          .map((e) => db.update('exams', e.id, { groupIds: e.groupIds.filter((x) => x !== deleting.id) })),
        db.remove('groups', deleting.id),
      ])
      if (selectedId === deleting.id) setSelectedId(null)
      toast('Групата е изтрита заедно с членството и зададените изпити')
    } catch {
      toast('Грешка при изтриване', 'error')
    } finally {
      setBusy(false)
      setDeleting(null)
    }
  }

  const saveMembers = async () => {
    if (!group) return
    setBusy(true)
    try {
      const before = new Set(users.data.filter((u) => u.groupIds.includes(group.id)).map((u) => u.id))
      const after = new Set(memberIds)
      const writes: Promise<void>[] = []
      for (const u of students) {
        const was = before.has(u.id)
        const is = after.has(u.id)
        if (was === is) continue
        const groupIds = is ? [...new Set([...u.groupIds, group.id])] : u.groupIds.filter((x) => x !== group.id)
        writes.push(db.update('users', u.id, { groupIds }))
      }
      await Promise.all(writes)
      toast(`Запазени са ${p(after.size, 'ученик', 'ученици')} в групата`)
    } catch {
      toast('Грешка при запис на участниците', 'error')
    } finally {
      setBusy(false)
    }
  }

  const assignExam = async () => {
    if (!group || !assignExamId) return
    const exam = exams.data.find((e) => e.id === assignExamId)
    if (!exam) return
    await db.update('exams', exam.id, { groupIds: [...new Set([...exam.groupIds, group.id])] })
    setAssignOpen(false)
    setAssignExamId('')
    setStartExamId(exam.id)
    toast(`Изпитът „${exam.title}“ е зададен на групата`)
  }

  const unassignExam = async (exam: Exam) => {
    if (!group) return
    await db.update('exams', exam.id, { groupIds: exam.groupIds.filter((x) => x !== group.id) })
    toast('Изпитът е премахнат от групата')
  }

  /** Creates (or resumes) an attempt for one member and notifies them. No admin navigation to /take. */
  const launchFor = async (exam: Exam, user: UserProfile): Promise<string | null> => {
    const now = new Date()
    let active = exam
    if (exam.status === 'draft' || (exam.status === 'scheduled' && new Date(exam.opensAt) > now)) {
      active = { ...exam, status: 'active', opensAt: now.toISOString() }
      await db.update('exams', exam.id, { status: 'active', opensAt: active.opensAt })
    }
    const res = await startAttempt({ exam: active, questions: questions.data, userId: user.id, orgId: session!.orgId })
    if (res.error) return res.error
    const notification: Notification = {
      id: newId('n'),
      orgId: session!.orgId,
      userId: user.id,
      title: `Стартиран изпит: ${exam.title}`,
      body: 'Изпитът е готов. Отворете „Изпити и тестове“ и натиснете „Стартирай / Продължи теста“.',
      kind: 'exam',
      read: false,
      createdAt: now.toISOString(),
      link: '/exams',
    }
    await db.create('notifications', notification)
    return null
  }

  const startOne = async (exam: Exam, user: UserProfile) => {
    setBusy(true)
    try {
      const error = await launchFor(exam, user)
      toast(error ?? `Изпитът е стартиран за ${user.displayName}`, error ? 'error' : 'success')
    } finally {
      setBusy(false)
    }
  }

  const startAll = async () => {
    if (!startExam) return
    setBusy(true)
    let ok = 0
    let failed = 0
    let firstError = ''
    try {
      for (const id of memberIds) {
        const user = students.find((u) => u.id === id)
        if (!user) continue
        const error = await launchFor(startExam, user)
        if (error) {
          failed++
          if (!firstError) firstError = `${user.displayName}: ${error}`
        } else ok++
      }
      toast(
        `Стартирано за ${ok} ${p(ok, 'ученик', 'ученици')}${failed ? ` · ${failed} с грешка (${firstError})` : ''}`,
        failed ? 'error' : 'success',
      )
    } catch {
      toast('Грешка при стартиране', 'error')
    } finally {
      setBusy(false)
    }
  }

  const attemptState = (exam: Exam | null, userId: string) => {
    if (!exam) return null
    const mine = attempts.data.filter((a) => a.examId === exam.id && a.userId === userId)
    const running = mine.find((a) => a.status === 'in_progress')
    if (running) return { label: 'В ход', tone: 'amber' as const }
    if (mine.length) return { label: `Приключил (${mine.length})`, tone: 'green' as const }
    return null
  }

  const totalMembers = users.data.filter((u) => rolesOf(u).includes('student') && u.groupIds.length).length

  return (
    <div>
      <PageHeader
        breadcrumb="Групи"
        title="Групи и класове"
        subtitle="Създавайте групи, избирайте учениците в тях и стартирайте изпит за цялата група или за отделен участник."
        actions={
          canManage && (
            <Button onClick={() => setEditing(emptyGroup(session!.orgId))}>
              <Plus className="h-4 w-4" /> Нова група
            </Button>
          )
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Групи" value={groups.data.length} icon={<Layers className="h-4 w-4" />} tone="violet" />
        <Stat label="Ученици в групи" value={totalMembers} icon={<Users className="h-4 w-4" />} tone="green" />
        <Stat label="Изпити за групи" value={exams.data.filter((e) => e.groupIds.length).length} icon={<ClipboardList className="h-4 w-4" />} tone="blue" />
        <Stat label="Предмети" value={subjects.data.length} icon={<BookOpen className="h-4 w-4" />} tone="amber" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Card>
          <CardHead title="Всички групи" subtitle={`${groups.data.length} групи`} />
          <div className="p-3">
            <SearchInput value={q} onChange={setQ} placeholder="Търси група…" />
            <div className="mt-3 space-y-1.5">
              {visibleGroups.map((g) => {
                const count = students.filter((u) => u.groupIds.includes(g.id)).length
                return (
                  <button
                    key={g.id}
                    onClick={() => setSelectedId(g.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition ${
                      g.id === selectedId ? 'bg-brand-50 text-brand-900 ring-1 ring-brand-200' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium">{g.name}</span>
                      <span className="block text-[11px] text-slate-500">
                        {GROUP_KIND_LABELS[g.kind]} · {p(count, 'ученик', 'ученици')}
                      </span>
                    </span>
                    <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  </button>
                )
              })}
              {visibleGroups.length === 0 && <EmptyState icon={<Layers className="h-5 w-5" />} title="Няма групи" description="Създайте първата група от бутона „Нова група“." />}
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          {!group ? (
            <Card>
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="Изберете група"
                description="От ляво изберете група, за да видите учениците и да стартирате изпит за тях."
              />
            </Card>
          ) : (
            <>
              <Card>
                <CardHead
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {group.name}
                      <Badge tone="brand">{GROUP_KIND_LABELS[group.kind]}</Badge>
                      {group.academicYear && <span className="text-[11px] font-normal text-slate-400">{group.academicYear}</span>}
                    </span>
                  }
                  subtitle={`${p(memberIds.length, 'ученик', 'ученици')} в групата · ${p(groupExams.length, 'изпит', 'изпити')}`}
                  action={
                    canManage && (
                      <div className="flex gap-1">
                        <IconButton label="Редакция" onClick={() => setEditing(group)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton label="Изтрий" className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setDeleting(group)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    )
                  }
                />
                {group.notes && <p className="px-5 py-3 text-[12px] text-slate-500">{group.notes}</p>}
              </Card>

              <Card>
                <CardHead
                  title="Ученици в групата"
                  subtitle="Отбележете потребителите, които ще правят теста, и запазете избора."
                  action={
                    canManage && (
                      <Button size="sm" loading={busy} onClick={saveMembers} disabled={selection === null}>
                        <Check className="h-3.5 w-3.5" /> Запази участниците
                      </Button>
                    )
                  }
                />
                <div className="p-4">
                  <SearchInput value={studentQ} onChange={setStudentQ} placeholder="Търси по име, имейл или номер…" />
                  <div className="mt-3 grid max-h-72 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
                    {visibleStudents.map((u) => {
                      const checked = memberIds.includes(u.id)
                      return (
                        <label
                          key={u.id}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[12.5px] transition ${
                            checked ? 'border-brand-200 bg-brand-50/60' : 'border-slate-100 hover:bg-slate-50'
                          } ${canManage ? '' : 'pointer-events-none opacity-70'}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = checked ? memberIds.filter((x) => x !== u.id) : [...memberIds, u.id]
                              setSelection(next)
                            }}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-slate-800">{u.displayName}</span>
                            <span className="block truncate text-[11px] text-slate-500">{u.email}</span>
                          </span>
                          {checked && <Badge tone="brand">Избран</Badge>}
                        </label>
                      )
                    })}
                    {visibleStudents.length === 0 && <p className="text-[12px] text-slate-400">Няма обучаеми с това търсене.</p>}
                  </div>
                  {selection !== null && (
                    <p className="mt-2 text-[11.5px] text-amber-700">Имате незапазени промени — натиснете „Запази участниците“.</p>
                  )}
                </div>
              </Card>

              <Card>
                <CardHead
                  title="Стартирай тест"
                  subtitle="Изберете изпит от групата и стартирайте за избраните ученици. Те получават изпита в своя списък с бутон за стартиране."
                  action={
                    canManage && (
                      <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
                        <Link2 className="h-3.5 w-3.5" /> Задай изпит
                      </Button>
                    )
                  }
                />
                <div className="p-4">
                  {groupExams.length === 0 ? (
                    <EmptyState
                      icon={<ClipboardList className="h-5 w-5" />}
                      title="Няма зададени изпити"
                      description="Задайте съществуващ изпит на групата от бутона „Задай изпит“."
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-end gap-2">
                        <Field label="Изпит" className="min-w-[240px] flex-1">
                          <Select value={startExam?.id ?? ''} onChange={(e) => setStartExamId(e.target.value)}>
                            {groupExams.map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.title}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        {startExam && (
                          <div className="flex flex-wrap items-center gap-2 pb-0.5 text-[11px] text-slate-500">
                            <Badge tone={startExam.status === 'active' ? 'green' : startExam.status === 'scheduled' ? 'blue' : 'slate'}>
                              {startExam.status === 'active' ? 'Активен' : startExam.status === 'scheduled' ? 'Планиран' : startExam.status}
                            </Badge>
                            <span className="flex items-center gap-1"><Clock className="h-3 w-3" /> {startExam.durationMin} мин.</span>
                            <span>{p(startExam.items.length || startExam.poolCount, 'въпрос', 'въпроса')}</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <p className="text-[12px] text-slate-600">
                          Избрани за стартиране: <strong>{memberIds.length}</strong> {p(memberIds.length, 'ученик', 'ученици')}
                        </p>
                        <Button size="sm" loading={busy} onClick={startAll} disabled={!memberIds.length}>
                          <Play className="h-3.5 w-3.5" /> Стартирай за всички
                        </Button>
                      </div>

                      <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">
                        {students
                          .filter((u) => memberIds.includes(u.id))
                          .map((u) => {
                            const state = attemptState(startExam, u.id)
                            return (
                              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                <div className="min-w-0">
                                  <p className="truncate text-[12.5px] font-medium text-slate-800">{u.displayName}</p>
                                  <p className="truncate text-[11px] text-slate-500">{u.email}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                  {state && <Badge tone={state.tone}>{state.label}</Badge>}
                                  <Button size="sm" variant="outline" loading={busy} onClick={() => startExam && startOne(startExam, u)}>
                                    <Play className="h-3 w-3" /> Стартирай теста
                                  </Button>
                                </div>
                              </div>
                            )
                          })}
                        {memberIds.length === 0 && (
                          <p className="px-3 py-4 text-center text-[12px] text-slate-400">Първо изберете ученици в групата.</p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </Card>

              <Card>
                <CardHead title="Зададени изпити" subtitle="Изпити, които са достъпни за тази група." />
                <div className="divide-y divide-slate-100 px-4">
                  {groupExams.map((e) => (
                    <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium text-slate-800">{e.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {subjects.data.find((s) => s.id === e.subjectId)?.name ?? '—'} · {fmtDate(e.opensAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={e.status === 'active' ? 'green' : e.status === 'scheduled' ? 'blue' : 'slate'}>{e.status}</Badge>
                        <IconButton label="Премахни от групата" onClick={() => unassignExam(e)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    </div>
                  ))}
                  {groupExams.length === 0 && <p className="py-4 text-center text-[12px] text-slate-400">Няма зададени изпити.</p>}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* group editor */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Редакция на група' : 'Нова група'}
        subtitle="Клас, курс, специалност или екип — групата свързва ученици с изпити."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>Отказ</Button>
            <Button loading={busy} disabled={!editing?.name} onClick={() => editing && saveGroup(editing)}>Запази</Button>
          </>
        }
      >
        {editing && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Име" required className="sm:col-span-2">
              <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="XI А · Профил „Чужди езици“" />
            </Field>
            <Field label="Тип">
              <Select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as GroupKind })}>
                {Object.entries(GROUP_KIND_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Select>
            </Field>
            <Field label="Учебна година">
              <Input value={editing.academicYear ?? ''} onChange={(e) => setEditing({ ...editing, academicYear: e.target.value })} />
            </Field>
            <Field label="Родителска група" hint="За йерархия: факултет → специалност.">
              <Select
                value={editing.parentId ?? ''}
                onChange={(e) => setEditing({ ...editing, parentId: e.target.value || undefined })}
              >
                <option value="">—</option>
                {groups.data.filter((g) => g.id !== editing.id).map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Забележки" className="sm:col-span-2">
              <Textarea value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>

      {/* assign exam */}
      <Modal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Задай изпит на групата"
        subtitle={group?.name}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>Отказ</Button>
            <Button disabled={!assignExamId} onClick={assignExam}>Задай</Button>
          </>
        }
      >
        <Field label="Изпит">
          <Select value={assignExamId} onChange={(e) => setAssignExamId(e.target.value)}>
            <option value="">— Изберете изпит —</option>
            {exams.data
              .filter((e) => !e.groupIds.includes(group?.id ?? '__none__'))
              .map((e) => (
                <option key={e.id} value={e.id}>{e.title}</option>
              ))}
          </Select>
        </Field>
        {exams.data.length === 0 && (
          <p className="mt-3 text-[12px] text-slate-500">
            Няма създадени изпити. Първо създайте тест от <button className="text-brand-700 underline" onClick={() => { setAssignOpen(false); window.location.assign('/tests/new') }}>„Създай тест“</button>.
          </p>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Изтрий групата?"
        message="Учениците ще бъдат премахнати от групата и изпитите ще изгубят връзката си с нея."
        confirmLabel="Изтрий"
        onCancel={() => setDeleting(null)}
        onConfirm={removeGroup}
        danger
      />
    </div>
  )
}
