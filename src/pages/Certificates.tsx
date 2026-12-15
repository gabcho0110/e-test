import { useMemo, useState } from 'react'
import { Award, BadgeCheck, PenLine, Plus, Printer, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { isStudentView, rolesOf } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { fmtDate, printHtml } from '../lib/utils'
import { gradeFor, passed } from '../lib/grading'
import { SignaturePad } from '../components/SignaturePad'
import {
  Badge,
  Button,
  Card,
  CardHead,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Stat,
  Textarea,
  useToast,
} from '../components/ui'
import type { Certificate } from '../types'

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export default function Certificates() {
  const { session, org } = useAuth()
  const toast = useToast()
  const { certificates, attempts, users, maps } = useOrgContext()
  const [q, setQ] = useState('')
  const [deleting, setDeleting] = useState<Certificate | null>(null)
  const isStudent = isStudentView(session?.roles ?? [])

  const [issueOpen, setIssueOpen] = useState(false)
  const [userQ, setUserQ] = useState('')
  const [selectedUsers, setSelectedUsers] = useState<string[]>([])
  const [certTitle, setCertTitle] = useState('Сертификат за постижение')
  const [certDescription, setCertDescription] = useState('за успешно преминат курс / изпит')
  const [signerName, setSignerName] = useState('')
  const [signature, setSignature] = useState('')
  const [issuing, setIssuing] = useState(false)

  const students = useMemo(() => users.data.filter((u) => rolesOf(u).includes('student')), [users.data])
  const visibleStudents = useMemo(() => {
    const s = userQ.trim().toLowerCase()
    if (!s) return students
    return students.filter(
      (u) =>
        u.displayName.toLowerCase().includes(s) ||
        u.email.toLowerCase().includes(s) ||
        (u.studentNumber ?? '').toLowerCase().includes(s),
    )
  }, [students, userQ])

  const certTitleOf = (c: Certificate) =>
    c.manual ? c.title || 'Ръчно издаден сертификат' : maps.examById.get(c.examId)?.title ?? ''

  const list = useMemo(() => {
    let rows = certificates.data
    if (isStudent) rows = rows.filter((c) => c.userId === session?.uid)
    if (q.trim()) {
      const s = q.toLowerCase()
      rows = rows.filter(
        (c) =>
          c.number.toLowerCase().includes(s) ||
          (maps.userById.get(c.userId)?.displayName ?? '').toLowerCase().includes(s) ||
          certTitleOf(c).toLowerCase().includes(s) ||
          (c.description ?? '').toLowerCase().includes(s),
      )
    }
    return [...rows].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [certificates.data, q, isStudent, session?.uid, maps])

  const eligible = useMemo(() => {
    return attempts.data
      .filter((a) => a.status === 'graded')
      .filter((a) => {
        const exam = maps.examById.get(a.examId)
        return exam && passed(a, exam) && !certificates.data.some((c) => c.attemptId === a.id)
      })
  }, [attempts.data, certificates.data, maps.examById])

  const printCert = (c: Certificate) => {
    const student = maps.userById.get(c.userId)
    const exam = maps.examById.get(c.examId)
    const scale = exam ? maps.scaleById.get(exam.scaleId) : undefined
    const manual = !!c.manual || !c.examId
    const safeSignature = c.signatureDataUrl?.startsWith('data:image/') ? c.signatureDataUrl : ''
    const signatureBlock = `
      <div style="margin-top:26px;display:flex;flex-direction:column;align-items:center;gap:2px">
        ${safeSignature ? `<img src="${safeSignature}" alt="Подпис" style="max-height:74px;max-width:230px;object-fit:contain" />` : '<div style="height:20px"></div>'}
        <div style="width:230px;border-top:1px solid #94a3b8;padding-top:4px">
          <p style="margin:0;font-size:12px;font-weight:600">${esc(c.signerName || '')}</p>
          <p class="muted" style="margin:0;font-size:10px">електронен подпис</p>
        </div>
      </div>`
    const resultBlock = manual
      ? ''
      : `<div style="display:flex;justify-content:center;gap:36px;margin:22px 0">
          <div><p class="muted" style="margin:0">Резултат</p><strong style="font-size:18px">${c.score}%</strong></div>
          <div><p class="muted" style="margin:0">Оценка</p><strong style="font-size:18px">${gradeFor(c.score, scale)}</strong></div>
          ${c.level ? `<div><p class="muted" style="margin:0">Ниво</p><strong style="font-size:18px">${c.level}</strong></div>` : ''}
        </div>`
    printHtml(
      `Сертификат ${c.number}`,
      `<div style="border:8px double #7f00e5;padding:40px;text-align:center;border-radius:6px">
        <p style="letter-spacing:.28em;font-size:11px;color:#6b00c2;margin:0 0 6px">${esc(org?.name ?? '')}</p>
        <h1 style="font-size:30px;margin:6px 0 2px;letter-spacing:.02em">СЕРТИФИКАТ</h1>
        <p class="muted" style="margin-bottom:26px">${manual ? esc(c.title || 'за постижение') : 'за успешно положен изпит'}</p>
        <p class="muted" style="margin:0">Настоящият сертификат се издава на</p>
        <p style="font-size:23px;font-weight:600;margin:8px 0 20px">${esc(student?.displayName ?? '')}</p>
        ${
          manual
            ? `<p style="font-size:16px;font-weight:600;margin:6px 0 18px">${esc(c.description || 'за успешно преминат курс')}</p>`
            : `<p class="muted" style="margin:0">за успешно преминат изпит</p>
               <p style="font-size:16px;font-weight:600;margin:6px 0 18px">${esc(exam?.title ?? '')}</p>`
        }
        ${resultBlock}
        ${signatureBlock}
        <p class="muted" style="margin-top:26px">Сертификат № ${esc(c.number)} · издаден на ${fmtDate(c.issuedAt)}</p>
        <p class="muted" style="font-size:10px">Проверка на автентичността: ${esc(org?.slug ?? '')}.easyexam.app/verify/${esc(c.number)}</p>
      </div>`,
    )
  }

  const issue = async (attemptId: string) => {
    const a = attempts.data.find((x) => x.id === attemptId)
    if (!a) return
    const exam = maps.examById.get(a.examId)
    const c: Certificate = {
      id: newId('cert'),
      orgId: a.orgId,
      attemptId: a.id,
      userId: a.userId,
      examId: a.examId,
      number: `EX-${new Date().getFullYear()}-${String(certificates.data.length + 1041).padStart(5, '0')}`,
      issuedAt: new Date().toISOString(),
      score: a.percent,
      level: exam && exam.scaleId.includes('cefr') ? gradeFor(a.percent, maps.scaleById.get(exam.scaleId)) : undefined,
    }
    await db.create('certificates', c)
    toast('Сертификатът е издаден')
  }

  const issueAll = async () => {
    for (const a of eligible) await issue(a.id)
    toast(`Издадени ${eligible.length} сертификата`)
  }

  const openIssue = () => {
    setUserQ('')
    setSelectedUsers([])
    setCertTitle('Сертификат за постижение')
    setCertDescription('за успешно преминат курс / изпит')
    setSignerName(session?.displayName ?? '')
    setSignature('')
    setIssueOpen(true)
  }

  const toggleUser = (id: string, checked: boolean) =>
    setSelectedUsers((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)))

  const issueManual = async () => {
    if (!session) return
    if (selectedUsers.length === 0) return toast('Изберете поне един потребител.', 'error')
    if (!certTitle.trim()) return toast('Въведете заглавие на сертификата.', 'error')
    if (!signerName.trim()) return toast('Въведете име на подписващия.', 'error')
    if (!signature) return toast('Нарисувайте електронен подпис.', 'error')
    setIssuing(true)
    try {
      const now = new Date().toISOString()
      const base = certificates.data.length + 1041
      const year = new Date().getFullYear()
      await Promise.all(
        selectedUsers.map((userId, idx) =>
          db.create('certificates', {
            id: newId('cert'),
            orgId: session.orgId,
            attemptId: '',
            userId,
            examId: '',
            number: `EX-${year}-${String(base + idx).padStart(5, '0')}`,
            issuedAt: now,
            score: 0,
            manual: true,
            title: certTitle.trim(),
            description: certDescription.trim(),
            signerName: signerName.trim(),
            signatureDataUrl: signature,
            issuedBy: session.uid,
          } satisfies Certificate),
        ),
      )
      toast(`Издадени ${selectedUsers.length} ${selectedUsers.length === 1 ? 'сертификат' : 'сертификата'}`)
      setIssueOpen(false)
    } catch {
      toast('Грешка при издаване на сертификатите', 'error')
    } finally {
      setIssuing(false)
    }
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Сертификати"
        title="Сертификати"
        subtitle="Издаване и проверка на сертификати — за положен изпит или ръчно за един/няколко потребителя с електронен подпис."
        actions={
          !isStudent && (
            <>
              <Button variant="outline" onClick={openIssue}>
                <PenLine className="h-4 w-4" /> Сертификат
              </Button>
              {eligible.length > 0 && (
                <Button onClick={issueAll}>
                  <Plus className="h-4 w-4" /> Издай всички ({eligible.length})
                </Button>
              )}
            </>
          )
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Stat label="Издадени сертификати" value={certificates.data.length} icon={<Award className="h-4 w-4" />} tone="violet" />
        <Stat label="Готови за издаване" value={eligible.length} icon={<BadgeCheck className="h-4 w-4" />} tone="green" />
        <Stat
          label="Среден резултат"
          value={`${(certificates.data.length ? certificates.data.reduce((s, c) => s + c.score, 0) / certificates.data.length : 0).toFixed(1)}%`}
          icon={<Award className="h-4 w-4" />}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card>
          <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <SearchInput value={q} onChange={setQ} placeholder="Търсене по номер, име или изпит…" className="w-full sm:w-72" />
            <span className="ml-auto text-[12px] text-slate-500">{list.length} сертификата</span>
          </div>

          {list.length === 0 ? (
            <EmptyState icon={<Award className="h-5 w-5" />} title="Няма сертификати" description="Издайте сертификат за успешно положен изпит или ръчно с електронен подпис." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">Номер</th>
                    <th className="th">Притежател</th>
                    <th className="th">Изпит / повод</th>
                    <th className="th">Резултат</th>
                    <th className="th">Издаден</th>
                    <th className="th text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.map((c) => (
                    <tr key={c.id} className="row-hover">
                      <td className="td font-mono text-[12px] text-slate-600">{c.number}</td>
                      <td className="td font-medium text-slate-900">{maps.userById.get(c.userId)?.displayName ?? '—'}</td>
                      <td className="td max-w-[220px]">
                        <span className="block truncate text-[12.5px]">{certTitleOf(c)}</span>
                        {c.signatureDataUrl && (
                          <span className="mt-0.5 flex items-center gap-1 text-[10.5px] text-emerald-600">
                            <PenLine className="h-3 w-3" /> подписан електронно{c.signerName ? ` · ${c.signerName}` : ''}
                          </span>
                        )}
                      </td>
                      <td className="td">
                        {c.manual ? (
                          <Badge tone="violet">Ръчен</Badge>
                        ) : (
                          <>
                            <Badge tone="green">{c.score}%</Badge>
                            {c.level && <span className="ml-1.5 text-[11px] text-slate-500">{c.level}</span>}
                          </>
                        )}
                      </td>
                      <td className="td whitespace-nowrap text-[12px] text-slate-500">{fmtDate(c.issuedAt)}</td>
                      <td className="td text-right">
                        <div className="flex justify-end gap-1">
                          <IconButton label="Печат / PDF" onClick={() => printCert(c)}>
                            <Printer className="h-3.5 w-3.5" />
                          </IconButton>
                          {!isStudent && (
                            <IconButton label="Изтрий" className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setDeleting(c)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </IconButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHead title="Готови за издаване" subtitle="Издържали, но без сертификат" />
          {eligible.length === 0 ? (
            <EmptyState icon={<BadgeCheck className="h-5 w-5" />} title="Няма чакащи" />
          ) : (
            <div className="divide-y divide-slate-100">
              {eligible.slice(0, 10).map((a) => (
                <div key={a.id} className="flex items-center gap-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-slate-800">
                      {maps.userById.get(a.userId)?.displayName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">{maps.examById.get(a.examId)?.title}</p>
                  </div>
                  <Badge tone="green">{a.percent}%</Badge>
                  <Button size="sm" variant="outline" onClick={() => issue(a.id)}>
                    Издай
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={issueOpen}
        onClose={() => setIssueOpen(false)}
        title="Издай сертификат"
        subtitle="Изберете един или няколко потребителя, добавете текст и електронен подпис."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setIssueOpen(false)}>
              Отказ
            </Button>
            <Button onClick={issueManual} loading={issuing} disabled={selectedUsers.length === 0}>
              <PenLine className="h-4 w-4" /> Издай ({selectedUsers.length})
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="label mb-0">На кого да бъде издаден</span>
              <button
                type="button"
                className="text-[11.5px] font-medium text-brand-600 hover:underline"
                onClick={() => setSelectedUsers(selectedUsers.length === students.length ? [] : students.map((u) => u.id))}
              >
                {selectedUsers.length === students.length && students.length > 0 ? 'Изчисти' : 'Избери всички'}
              </button>
            </div>
            <SearchInput value={userQ} onChange={setUserQ} placeholder="Търси по име, имейл или номер…" />
            <div className="mt-2 max-h-[210px] space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {visibleStudents.length === 0 && <p className="px-1 py-4 text-center text-[12px] text-slate-400">Няма намерени ученици.</p>}
              {visibleStudents.map((u) => (
                <div key={u.id} className="rounded-lg px-2 py-1.5 hover:bg-slate-50">
                  <Checkbox
                    checked={selectedUsers.includes(u.id)}
                    onChange={(v) => toggleUser(u.id, v)}
                    label={
                      <span>
                        <span className="block text-[12.5px] font-medium text-slate-800">{u.displayName}</span>
                        <span className="block text-[11px] text-slate-500">
                          {u.email}
                          {u.studentNumber ? ` · № ${u.studentNumber}` : ''}
                        </span>
                      </span>
                    }
                  />
                </div>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Избрани: {selectedUsers.length}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Заглавие на сертификата" required>
              <Input value={certTitle} onChange={(e) => setCertTitle(e.target.value)} placeholder="Сертификат за постижение" />
            </Field>
            <Field label="Име на подписващия" required>
              <Input value={signerName} onChange={(e) => setSignerName(e.target.value)} placeholder="Име и длъжност" />
            </Field>
            <Field label="Описание / повод" className="sm:col-span-2">
              <Textarea
                value={certDescription}
                onChange={(e) => setCertDescription(e.target.value)}
                className="min-h-[70px]"
                placeholder="за успешно преминат курс / изпит"
              />
            </Field>
          </div>

          <Field label="Електронен подпис" required>
            <SignaturePad onChange={setSignature} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Анулиране на сертификат"
        danger
        message={<>Сертификат <strong>{deleting?.number}</strong> ще бъде анулиран. Проверката по номер ще връща „невалиден“.</>}
        confirmLabel="Анулирай"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await db.remove('certificates', deleting.id)
          setDeleting(null)
          toast('Сертификатът е анулиран')
        }}
      />
    </div>
  )
}
