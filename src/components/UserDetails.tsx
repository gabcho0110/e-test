import { useMemo, useState } from 'react'
import {
  Award,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Mail,
  Pencil,
  Phone,
  ShieldAlert,
  TrendingUp,
  UserRound,
} from 'lucide-react'
import { rolesOf } from '../lib/roles'
import { riskLabel, riskTone } from '../lib/grading'
import { fmtDate, fmtDateTime, p, relativeTime, roleBadgeTone } from '../lib/utils'
import {
  GROUP_KIND_LABELS,
  ROLE_HINTS,
  ROLE_LABELS,
  type Attempt,
  type Certificate,
  type Exam,
  type Group,
  type UserProfile,
} from '../types'
import { Avatar, Badge, Button, EmptyState, Modal, Progress, Tabs } from './ui'

interface Props {
  user: UserProfile | null
  groups: Group[]
  exams: Exam[]
  attempts: Attempt[]
  certificates: Certificate[]
  onClose: () => void
  onEdit?: (u: UserProfile) => void
}

const STATUS_LABEL: Record<string, string> = {
  active: 'Активен',
  invited: 'Поканен',
  suspended: 'Спрян',
  merged: 'Обединен',
}

function Field({ label, value, icon }: { label: string; value?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1 text-[10.5px] font-medium uppercase tracking-wide text-slate-400">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 truncate text-[12.5px] text-slate-800">{value ?? <span className="text-slate-300">—</span>}</p>
    </div>
  )
}

export function UserDetails({ user, groups, exams, attempts, certificates, onClose, onEdit }: Props) {
  const [tab, setTab] = useState<'profile' | 'results' | 'certs'>('profile')

  const mine = useMemo(() => (user ? attempts.filter((a) => a.userId === user.id) : []), [attempts, user])
  const myCerts = useMemo(() => (user ? certificates.filter((c) => c.userId === user.id) : []), [certificates, user])
  const graded = mine.filter((a) => a.status === 'graded')
  const avg = graded.length ? Math.round(graded.reduce((s, a) => s + a.percent, 0) / graded.length) : 0
  const passedCount = graded.filter((a) => a.grade && !/^2|слаб/i.test(a.grade)).length
  const risk = mine.length ? Math.max(...mine.map((a) => a.riskScore ?? 0)) : 0
  const inProgress = mine.filter((a) => a.status === 'in_progress').length

  const myGroups = user ? groups.filter((g) => user.groupIds.includes(g.id)) : []
  const examTitle = (id: string) => exams.find((e) => e.id === id)?.title ?? 'Изпит'

  const sortedAttempts = [...mine].sort((a, b) =>
    (b.submittedAt ?? b.startedAt).localeCompare(a.submittedAt ?? a.startedAt),
  )

  return (
    <Modal
      open={!!user}
      onClose={onClose}
      size="lg"
      title="Профил на потребител"
      subtitle="Пълни данни, резултати и активност на избрания потребител."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Затвори
          </Button>
          {onEdit && user && (
            <Button onClick={() => onEdit(user)}>
              <Pencil className="h-3.5 w-3.5" /> Редакция
            </Button>
          )}
        </>
      }
    >
      {user && (
        <div className="space-y-5">
          {/* identity */}
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <Avatar name={user.displayName} size={52} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[16px] font-semibold text-slate-900">{user.displayName}</h3>
                <Badge tone={user.status === 'active' ? 'green' : user.status === 'invited' ? 'amber' : 'red'} dot>
                  {STATUS_LABEL[user.status] ?? user.status}
                </Badge>
              </div>
              <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-slate-500">
                <Mail className="h-3.5 w-3.5" /> {user.email}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {rolesOf(user).map((r) => (
                  <Badge key={r} tone={roleBadgeTone(r) as never}>
                    {ROLE_LABELS[r]}
                  </Badge>
                ))}
              </div>
            </div>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              {
                label: 'Опити',
                value: mine.length,
                icon: <ClipboardList className="h-3.5 w-3.5" />,
                hint: inProgress ? p(inProgress, 'в ход', 'в ход') : 'няма активни',
              },
              { label: 'Среден успех', value: `${avg}%`, icon: <TrendingUp className="h-3.5 w-3.5" />, hint: `${graded.length} оценени` },
              { label: 'Издържани', value: passedCount, icon: <CheckCircle2 className="h-3.5 w-3.5" />, hint: `от ${graded.length}` },
              { label: 'Сертификати', value: myCerts.length, icon: <Award className="h-3.5 w-3.5" />, hint: risk > 0 ? `риск ${risk}/100` : 'без сигнали' },
            ].map((k) => (
              <div key={k.label} className="rounded-lg border border-slate-200 bg-white p-3">
                <p className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-wide text-slate-400">
                  {k.icon}
                  {k.label}
                </p>
                <p className="mt-1 text-[19px] font-semibold leading-none text-slate-900">{k.value}</p>
                <p className="mt-1 truncate text-[10.5px] text-slate-400">{k.hint}</p>
              </div>
            ))}
          </div>

          <Tabs
            tabs={[
              { id: 'profile', label: 'Данни' },
              { id: 'results', label: 'Резултати', count: mine.length },
              { id: 'certs', label: 'Сертификати', count: myCerts.length },
            ]}
            value={tab}
            onChange={setTab}
          />

          {tab === 'profile' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <Field label="Имейл" value={user.email} icon={<Mail className="h-3 w-3" />} />
                <Field label="Телефон" value={user.phone} icon={<Phone className="h-3 w-3" />} />
                <Field label="Номер / фак. номер" value={user.studentNumber} />
                <Field label="Специалност / профил" value={user.faculty} />
                <Field label="Език" value={user.locale === 'bg' ? 'Български' : 'English'} />
                <Field label="Създаден" value={fmtDate(user.createdAt)} icon={<CalendarClock className="h-3 w-3" />} />
                <Field label="Последен вход" value={user.lastLoginAt ? relativeTime(user.lastLoginAt) : 'още не е влизал'} />
                <Field label="Идентификатор" value={<span className="font-mono text-[11px]">{user.id}</span>} />
                <Field
                  label="Организация"
                  value={<span className="font-mono text-[11px]">{user.orgId}</span>}
                />
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">Роли и права</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {rolesOf(user).map((r) => (
                    <div key={r} className="rounded-lg border border-slate-200 px-3 py-2">
                      <p className="text-[12.5px] font-medium text-slate-800">{ROLE_LABELS[r]}</p>
                      <p className="text-[11px] leading-snug text-slate-500">{ROLE_HINTS[r]}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                  Групи, класове и курсове
                </p>
                {myGroups.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {myGroups.map((g) => (
                      <span
                        key={g.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11.5px] text-slate-700"
                      >
                        {g.name}
                        <span className="text-[10px] text-slate-400">{GROUP_KIND_LABELS[g.kind]}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[12px] text-slate-400">Не е добавен в група.</p>
                )}
              </div>
            </div>
          )}

          {tab === 'results' && (
            <div>
              {sortedAttempts.length === 0 ? (
                <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="Няма положени изпити" />
              ) : (
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <table className="w-full">
                    <thead className="bg-slate-50/70">
                      <tr>
                        <th className="th">Изпит</th>
                        <th className="th">Дата</th>
                        <th className="th text-right">Точки</th>
                        <th className="th text-right">Успех</th>
                        <th className="th">Оценка</th>
                        <th className="th">Риск</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedAttempts.map((a) => (
                        <tr key={a.id} className="row-hover">
                          <td className="td">
                            <p className="truncate font-medium text-slate-800">{examTitle(a.examId)}</p>
                            <p className="text-[11px] text-slate-400">
                              {a.status === 'in_progress' ? 'в ход' : a.status === 'submitted' ? 'чака проверка' : 'оценен'}
                              {a.variant ? ` · вариант ${a.variant}` : ''}
                            </p>
                          </td>
                          <td className="td whitespace-nowrap text-[12px] text-slate-500">
                            {fmtDateTime(a.submittedAt ?? a.startedAt)}
                          </td>
                          <td className="td whitespace-nowrap text-right text-[12.5px] text-slate-700">
                            {Math.round(a.totalScore)} / {Math.round(a.maxScore)}
                          </td>
                          <td className="td text-right">
                            <div className="ml-auto flex w-24 items-center gap-2">
                              <Progress value={a.percent} />
                              <span className="w-9 shrink-0 text-right text-[11.5px] text-slate-600">
                                {Math.round(a.percent)}%
                              </span>
                            </div>
                          </td>
                          <td className="td">
                            <span className="text-[12.5px] font-medium text-slate-800">{a.grade || '—'}</span>
                          </td>
                          <td className="td">
                            {a.riskScore > 0 ? (
                              <Badge tone={riskTone(a.riskScore) as never}>{riskLabel(a.riskScore)}</Badge>
                            ) : (
                              <span className="text-[11.5px] text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {risk > 0 && (
                <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Отчетени са сигнали за интегритет с максимален риск {risk}/100. Прегледайте ги в
                    „Контрол и сигурност“ преди да публикувате оценката.
                  </span>
                </div>
              )}
            </div>
          )}

          {tab === 'certs' && (
            <div>
              {myCerts.length === 0 ? (
                <EmptyState icon={<Award className="h-5 w-5" />} title="Няма издадени сертификати" />
              ) : (
                <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                  {myCerts.map((c) => (
                    <div key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">
                        <Award className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-slate-800">{examTitle(c.examId)}</p>
                        <p className="text-[11px] text-slate-400">
                          № {c.number} · {fmtDate(c.issuedAt)}
                          {c.level ? ` · ниво ${c.level}` : ''}
                        </p>
                      </div>
                      <span className="text-[12.5px] font-semibold text-slate-700">{Math.round(c.score)}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <UserRound className="h-3 w-3" /> Профилът е част от tenant{' '}
            <span className="font-mono">{user.orgId}</span> — данните не се споделят с други организации.
          </p>
        </div>
      )}
    </Modal>
  )
}
