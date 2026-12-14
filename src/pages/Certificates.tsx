import { useMemo, useState } from 'react'
import { Award, BadgeCheck, Plus, Printer, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { isStudentView } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { fmtDate, printHtml } from '../lib/utils'
import { gradeFor, passed } from '../lib/grading'
import { Badge, Button, Card, CardHead, ConfirmDialog, EmptyState, IconButton, PageHeader, SearchInput, Stat, useToast } from '../components/ui'
import type { Certificate } from '../types'

export default function Certificates() {
  const { session, org } = useAuth()
  const toast = useToast()
  const { certificates, attempts, exams, users, maps } = useOrgContext()
  const [q, setQ] = useState('')
  const [deleting, setDeleting] = useState<Certificate | null>(null)
  const isStudent = isStudentView(session?.roles ?? [])

  const list = useMemo(() => {
    let rows = certificates.data
    if (isStudent) rows = rows.filter((c) => c.userId === session?.uid)
    if (q.trim()) {
      const s = q.toLowerCase()
      rows = rows.filter(
        (c) =>
          c.number.toLowerCase().includes(s) ||
          (maps.userById.get(c.userId)?.displayName ?? '').toLowerCase().includes(s) ||
          (maps.examById.get(c.examId)?.title ?? '').toLowerCase().includes(s),
      )
    }
    return [...rows].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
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
    printHtml(
      `Сертификат ${c.number}`,
      `<div style="border:8px double #7f00e5;padding:40px;text-align:center;border-radius:6px">
        <p style="letter-spacing:.28em;font-size:11px;color:#6b00c2;margin:0 0 6px">${org?.name}</p>
        <h1 style="font-size:30px;margin:6px 0 2px;letter-spacing:.02em">СЕРТИФИКАТ</h1>
        <p class="muted" style="margin-bottom:26px">за успешно положен изпит</p>
        <p class="muted" style="margin:0">Настоящият сертификат се издава на</p>
        <p style="font-size:23px;font-weight:600;margin:8px 0 20px">${student?.displayName ?? ''}</p>
        <p class="muted" style="margin:0">за успешно преминат изпит</p>
        <p style="font-size:16px;font-weight:600;margin:6px 0 18px">${exam?.title ?? ''}</p>
        <div style="display:flex;justify-content:center;gap:36px;margin:22px 0">
          <div><p class="muted" style="margin:0">Резултат</p><strong style="font-size:18px">${c.score}%</strong></div>
          <div><p class="muted" style="margin:0">Оценка</p><strong style="font-size:18px">${gradeFor(c.score, scale)}</strong></div>
          ${c.level ? `<div><p class="muted" style="margin:0">Ниво</p><strong style="font-size:18px">${c.level}</strong></div>` : ''}
        </div>
        <p class="muted" style="margin-top:26px">Сертификат № ${c.number} · издаден на ${fmtDate(c.issuedAt)}</p>
        <p class="muted" style="font-size:10px">Проверка на автентичността: ${org?.slug}.easyexam.app/verify/${c.number}</p>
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

  return (
    <div>
      <PageHeader
        breadcrumb="Сертификати"
        title="Сертификати"
        subtitle="Издаване и проверка на сертификати за успешно положени изпити, с уникален номер и PDF шаблон."
        actions={
          !isStudent &&
          eligible.length > 0 && (
            <Button onClick={issueAll}>
              <Plus className="h-4 w-4" /> Издай всички ({eligible.length})
            </Button>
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
            <EmptyState icon={<Award className="h-5 w-5" />} title="Няма сертификати" description="Издайте сертификат за успешно положен изпит." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">Номер</th>
                    <th className="th">Притежател</th>
                    <th className="th">Изпит</th>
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
                      <td className="td max-w-[200px] truncate text-[12.5px]">{maps.examById.get(c.examId)?.title}</td>
                      <td className="td">
                        <Badge tone="green">{c.score}%</Badge>
                        {c.level && <span className="ml-1.5 text-[11px] text-slate-500">{c.level}</span>}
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
