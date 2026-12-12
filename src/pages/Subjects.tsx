import { useMemo, useState } from 'react'
import { BookOpen, HelpCircle, Pencil, Plus, Trash2, FileText } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, IconButton, Input, Modal, PageHeader, SearchInput, Select, Textarea, useToast } from '../components/ui'
import type { Subject } from '../types'

const COLORS = ['#7f00e5', '#0f766e', '#c2410c', '#7c3aed', '#be123c', '#0369a1', '#b45309', '#15803d']

export default function SubjectsPage() {
  const { session } = useAuth()
  const { subjects, questions, exams } = useOrgContext()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Subject | null>(null)
  const [deleting, setDeleting] = useState<Subject | null>(null)
  const canManage = can(session?.roles, 'author')

  const list = useMemo(
    () => subjects.data.filter((s) => (s.name + s.code).toLowerCase().includes(q.toLowerCase())),
    [subjects.data, q],
  )

  const save = async (s: Subject) => {
    if (s.id) await db.update('subjects', s.id, { ...s })
    else await db.create('subjects', { ...s, id: newId('subj') })
    toast('Предметът е запазен')
    setEditing(null)
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Учебно съдържание"
        title="Предмети и дисциплини"
        subtitle="Структура на учебното съдържание: предмети, дисциплини и курсове, към които се привързват въпросите и изпитите."
        actions={
          canManage && (
            <Button
              onClick={() =>
                setEditing({
                  id: '',
                  orgId: session!.orgId,
                  name: '',
                  code: '',
                  kind: 'subject',
                  description: '',
                  color: COLORS[Math.floor(Math.random() * COLORS.length)],
                })
              }
            >
              <Plus className="h-4 w-4" /> Нов предмет
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Търсене по име или код…" className="w-full sm:w-72" />
        <Badge tone="slate">{subjects.data.length} предмета</Badge>
        <Badge tone="blue">{questions.data.length} въпроса</Badge>
      </div>

      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<BookOpen className="h-5 w-5" />} title="Няма предмети" description="Създайте първия предмет или дисциплина." />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => {
            const qCount = questions.data.filter((x) => x.subjectId === s.id).length
            const eCount = exams.data.filter((x) => x.subjectId === s.id).length
            return (
              <Card key={s.id} className="group overflow-hidden">
                <div className="h-1" style={{ background: s.color }} />
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-[14px] font-semibold text-slate-900">{s.name}</h3>
                        <Badge tone="slate">{s.code}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[12px] text-slate-500">
                        {s.description || 'Без описание'}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 gap-0.5 opacity-0 transition group-hover:opacity-100">
                        <IconButton label="Редакция" onClick={() => setEditing(s)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconButton>
                        <IconButton label="Изтрий" className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setDeleting(s)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    )}
                  </div>
                  <div className="mt-4 flex items-center gap-4 border-t border-slate-100 pt-3 text-[11.5px] text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <HelpCircle className="h-3.5 w-3.5 text-slate-400" /> {qCount} въпроса
                    </span>
                    <span className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-slate-400" /> {eCount} изпита
                    </span>
                    <span className="ml-auto capitalize text-slate-400">{s.kind}</span>
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Редакция на предмет' : 'Нов предмет'}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Отказ
            </Button>
            <Button onClick={() => editing && save(editing)} disabled={!editing?.name}>
              Запази
            </Button>
          </>
        }
      >
        {editing && (
          <div className="space-y-3.5">
            <Field label="Име" required>
              <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Бази данни" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Код">
                <Input value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} placeholder="CS-301" />
              </Field>
              <Field label="Тип">
                <Select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as never })}>
                  <option value="subject">Предмет</option>
                  <option value="discipline">Дисциплина</option>
                  <option value="course">Курс</option>
                </Select>
              </Field>
            </div>
            <Field label="Описание">
              <Textarea value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </Field>
            <Field label="Цвят">
              <div className="flex flex-wrap gap-1.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setEditing({ ...editing, color: c })}
                    className="h-7 w-7 rounded-md ring-offset-2 transition hover:scale-110"
                    style={{ background: c, boxShadow: editing.color === c ? `0 0 0 2px ${c}` : undefined }}
                    aria-label={c}
                  />
                ))}
              </div>
            </Field>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Изтриване на предмет"
        danger
        message={<>Изтриването на <strong>{deleting?.name}</strong> няма да изтрие въпросите, но те ще останат без предмет.</>}
        confirmLabel="Изтрий"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await db.remove('subjects', deleting.id)
          setDeleting(null)
          toast('Предметът е изтрит')
        }}
      />
    </div>
  )
}
