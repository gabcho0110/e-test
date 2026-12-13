import { useMemo, useRef, useState } from 'react'
import { Download, Eye, KeyRound, Plus, Search, Trash2, Upload, UserPlus, Users as UsersIcon, Layers, Pencil, Copy } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { rolesOf, primaryRole } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { db, getMode, newId } from '../lib/db'
import { accountErrorMessage, generatePassword, provisionAccount, sendPasswordReset } from '../lib/accounts'
import { UserDetails } from '../components/UserDetails'
import { cn, downloadCsv, fmtDate, parseCsv, relativeTime, roleBadgeTone } from '../lib/utils'
import { ROLE_LABELS, ROLE_HINTS, GROUP_KIND_LABELS, type Group, type GroupKind, type Role, type UserProfile } from '../types'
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
  Tabs,
  useToast,
} from '../components/ui'

const emptyUser = (orgId: string): UserProfile => ({
  id: '',
  orgId,
  email: '',
  displayName: '',
  role: 'student',
  roles: ['student'],
  status: 'invited',
  groupIds: [],
  createdAt: new Date().toISOString(),
  locale: 'bg',
})

export default function UsersPage() {
  const { session, org } = useAuth()
  const { users, groups, exams, attempts, certificates } = useOrgContext()
  const toast = useToast()
  const [tab, setTab] = useState<'all' | 'staff' | 'students' | 'groups'>('all')
  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all')
  const [editing, setEditing] = useState<UserProfile | null>(null)
  const [draftPassword, setDraftPassword] = useState('')
  const [viewing, setViewing] = useState<UserProfile | null>(null)
  const [accessUser, setAccessUser] = useState<UserProfile | null>(null)
  const [accessPassword, setAccessPassword] = useState('')
  const [createdCredentials, setCreatedCredentials] = useState<{ email: string; password: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<UserProfile | null>(null)
  const [groupModal, setGroupModal] = useState<Group | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const canManage = can(session?.roles, 'manage')

  const filtered = useMemo(() => {
    const claimed = new Set(users.data.filter((u) => u.status !== 'invited').map((u) => u.email))
    let list = users.data.filter(
      (u) => u.status !== 'merged' && !(u.status === 'invited' && claimed.has(u.email)),
    )
    if (tab === 'staff') list = list.filter((u) => !rolesOf(u).includes('student'))
    if (tab === 'students') list = list.filter((u) => rolesOf(u).includes('student'))
    if (roleFilter !== 'all') list = list.filter((u) => rolesOf(u).includes(roleFilter))
    if (q.trim()) {
      const s = q.toLowerCase()
      list = list.filter(
        (u) =>
          u.displayName.toLowerCase().includes(s) ||
          u.email.toLowerCase().includes(s) ||
          (u.studentNumber ?? '').toLowerCase().includes(s),
      )
    }
    return [...list].sort((a, b) => a.displayName.localeCompare(b.displayName))
  }, [users.data, tab, roleFilter, q])

  /** Creates the Firebase login first, then the tenant profile under the Auth uid. */
  const activateWithPassword = async (u: UserProfile, password: string) => {
    const roles = rolesOf(u)
    const payload: UserProfile = { ...u, roles, role: primaryRole(roles), status: 'active' }
    const account = await provisionAccount({ email: u.email, password, displayName: u.displayName })
    // Invited rows are placeholders with a random id; replace them with the real Auth uid.
    const placeholders = users.data.filter(
      (x) => x.status === 'invited' && x.id !== account.uid && x.email.toLowerCase() === u.email.toLowerCase(),
    )
    await db.create('users', { ...payload, id: account.uid, lastLoginAt: undefined })
    await Promise.all(placeholders.map((x) => db.remove('users', x.id)))
    setCreatedCredentials({ email: u.email, password })
  }

  const saveUser = async (u: UserProfile) => {
    // `role` is always kept in sync with the (possibly multiple) `roles`
    const roles = rolesOf(u)
    const payload: UserProfile = { ...u, roles, role: primaryRole(roles) }
    setBusy(true)
    try {
      if (u.id) {
        await db.update('users', u.id, { ...payload })
        toast('Потребителят е обновен')
        setEditing(null)
      } else {
        if (getMode() === 'demo') {
          await db.create('users', { ...payload, id: newId('u'), status: 'active' })
          toast('Потребителят е добавен (демо режим — без реален вход)')
          setEditing(null)
        } else {
          if (draftPassword.length < 6) {
            toast('Задайте парола с поне 6 символа', 'error')
            return
          }
          await activateWithPassword(u, draftPassword)
          setEditing(null)
          setDraftPassword('')
        }
      }
    } catch (e) {
      toast(accountErrorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const activateExisting = async () => {
    if (!accessUser || accessPassword.length < 6) return toast('Задайте парола с поне 6 символа', 'error')
    setBusy(true)
    try {
      if (getMode() === 'demo') {
        await db.update('users', accessUser.id, { status: 'active' })
        toast('Профилът е активиран (демо режим — без реален вход)')
      } else {
        await activateWithPassword(accessUser, accessPassword)
      }
      setAccessUser(null)
      setAccessPassword('')
    } catch (e) {
      toast(accountErrorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const resetPassword = async () => {
    if (!accessUser) return
    setBusy(true)
    try {
      await sendPasswordReset(accessUser.email)
      toast(`Изпратен е линк за нова парола до ${accessUser.email}`)
      setAccessUser(null)
    } catch (e) {
      toast(accountErrorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const importCsv = async () => {
    const rows = parseCsv(importText)
    if (!rows.length) return toast('Не са открити редове', 'error')
    const created: UserProfile[] = rows.map((r) => ({
      ...emptyUser(session!.orgId),
      id: newId('u'),
      displayName: r.name || r.име || r.displayName || r.email,
      email: r.email || r.имейл || '',
      role: (r.role || r.роля || 'student') as Role,
      roles: (r.roles || r.роли || r.role || r.роля || 'student')
        .split(/[|,;/]+/)
        .map((x) => x.trim())
        .filter((x): x is Role => x in ROLE_LABELS),
      status: 'invited',
      studentNumber: r.number || r.номер || '',
      groupIds: [],
    }))
    await db.bulkCreate('users', created)
    toast(`Импортирани ${created.length} потребителя`)
    setImportOpen(false)
    setImportText('')
  }

  const exportUsers = () => {
    downloadCsv(
      'users.csv',
      filtered.map((u) => ({
        name: u.displayName,
        email: u.email,
        role: u.role,
        roles: rolesOf(u).join('|'),
        status: u.status,
        groups: u.groupIds.map((g) => groups.data.find((x) => x.id === g)?.name ?? g).join(' | '),
        studentNumber: u.studentNumber ?? '',
      })),
    )
    toast('Експортирани ' + filtered.length + ' потребителя')
  }

  const saveGroup = async (g: Group) => {
    if (g.id) await db.update('groups', g.id, { ...g })
    else await db.create('groups', { ...g, id: newId('g') })
    toast('Групата е запазена')
    setGroupModal(null)
  }

  const counts = {
    all: users.data.length,
    staff: users.data.filter((u) => !rolesOf(u).includes('student')).length,
    students: users.data.filter((u) => rolesOf(u).includes('student')).length,
    groups: groups.data.length,
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Потребители"
        title="Потребители и роли"
        subtitle="Профили, роли и права за достъп, групи, класове, курсове и специалности."
        actions={
          canManage && (
            <>
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> Импорт
              </Button>
              <Button variant="outline" onClick={exportUsers}>
                <Download className="h-4 w-4" /> Експорт
              </Button>
              <Button
                onClick={() => {
                  setDraftPassword(getMode() === 'demo' ? '' : generatePassword())
                  setEditing(emptyUser(session!.orgId))
                }}
              >
                <UserPlus className="h-4 w-4" /> Нов потребител
              </Button>
            </>
          )
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Общо потребители" value={counts.all} icon={<UsersIcon className="h-4 w-4" />} />
        <Stat label="Персонал" value={counts.staff} icon={<UsersIcon className="h-4 w-4" />} tone="violet" />
        <Stat label="Обучаеми" value={counts.students} icon={<UsersIcon className="h-4 w-4" />} tone="green" />
        <Stat label="Групи" value={counts.groups} icon={<Layers className="h-4 w-4" />} tone="amber" />
      </div>

      <Card>
        <Tabs
          tabs={[
            { id: 'all', label: 'Всички', count: counts.all },
            { id: 'staff', label: 'Персонал', count: counts.staff },
            { id: 'students', label: 'Обучаеми', count: counts.students },
            { id: 'groups', label: 'Групи и класове', count: counts.groups },
          ]}
          value={tab}
          onChange={(v) => setTab(v)}
          className="px-4 pt-1"
        />

        {tab === 'groups' ? (
          <>
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <p className="text-[12.5px] text-slate-500">
                Групите свързват потребители с изпити — задаването на изпит за група автоматично го активира за всички членове.
              </p>
              {canManage && (
                <Button
                  size="sm"
                  onClick={() =>
                    setGroupModal({
                      id: '',
                      orgId: session!.orgId,
                      name: '',
                      kind: 'class',
                      teacherIds: [],
                      academicYear: '2026/2027',
                    })
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Нова група
                </Button>
              )}
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {groups.data.map((g) => {
                const members = users.data.filter((u) => u.groupIds.includes(g.id))
                return (
                  <div key={g.id} className="rounded-lg border border-slate-200 p-3.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-[13px] font-medium text-slate-900">{g.name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {GROUP_KIND_LABELS[g.kind]} · {g.academicYear}
                        </p>
                      </div>
                      {canManage && (
                        <IconButton label="Редакция" onClick={() => setGroupModal(g)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </IconButton>
                      )}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <Badge tone="blue">{members.length} членове</Badge>
                      <span className="text-[11px] text-slate-400">
                        {g.teacherIds.length} преподаватели
                      </span>
                    </div>
                  </div>
                )
              })}
              {groups.data.length === 0 && (
                <div className="col-span-full">
                  <EmptyState icon={<Layers className="h-5 w-5" />} title="Няма групи" description="Създайте клас, курс или специалност." />
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
              <SearchInput value={q} onChange={setQ} placeholder="Търсене по име, имейл или номер…" className="w-full sm:w-72" />
              <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as never)} className="w-auto">
                <option value="all">Всички роли</option>
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              <span className="ml-auto text-[12px] text-slate-500">{filtered.length} резултата</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">Потребител</th>
                    <th className="th">Роля</th>
                    <th className="th">Групи</th>
                    <th className="th">Статус</th>
                    <th className="th">Последен вход</th>
                    <th className="th text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.slice(0, 100).map((u) => (
                    <tr
                      key={u.id}
                      className="row-hover cursor-pointer"
                      onClick={() => setViewing(u)}
                      title="Виж подробни данни"
                    >
                      <td className="td">
                        <div className="flex items-center gap-2.5">
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
                            {u.displayName.split(' ').slice(0, 2).map((p) => p[0]).join('')}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">{u.displayName}</p>
                            <p className="truncate text-[11.5px] text-slate-500">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1">
                          {rolesOf(u).map((r) => (
                            <Badge key={r} tone={roleBadgeTone(r) as never}>
                              {ROLE_LABELS[r]}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1">
                          {u.groupIds.slice(0, 2).map((g) => (
                            <span key={g} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-600">
                              {groups.data.find((x) => x.id === g)?.name ?? '—'}
                            </span>
                          ))}
                          {u.groupIds.length > 2 && <span className="text-[10.5px] text-slate-400">+{u.groupIds.length - 2}</span>}
                          {u.groupIds.length === 0 && <span className="text-[11px] text-slate-400">—</span>}
                        </div>
                      </td>
                      <td className="td">
                        <Badge tone={u.status === 'active' ? 'green' : u.status === 'invited' ? 'amber' : 'red'} dot>
                          {u.status === 'active' ? 'Активен' : u.status === 'invited' ? 'Поканен' : 'Спрян'}
                        </Badge>
                      </td>
                      <td className="td whitespace-nowrap text-[12px] text-slate-500">{relativeTime(u.lastLoginAt)}</td>
                      <td className="td text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          <IconButton label="Виж профила" onClick={() => setViewing(u)}>
                            <Eye className="h-3.5 w-3.5" />
                          </IconButton>
                          {canManage && (
                            <>
                              <IconButton
                                label={u.status === 'invited' ? 'Задай парола' : 'Парола'}
                                onClick={() => {
                                  setAccessUser(u)
                                  setAccessPassword(u.status === 'invited' && getMode() !== 'demo' ? generatePassword() : '')
                                }}
                                className="hover:bg-brand-50 hover:text-brand-700"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton
                                label="Редакция"
                                onClick={() => {
                                  setDraftPassword('')
                                  setEditing(u)
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </IconButton>
                              <IconButton
                                label="Изтрий"
                                className="hover:bg-rose-50 hover:text-rose-600"
                                onClick={() => setDeleting(u)}
                                disabled={u.id === session?.uid}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </IconButton>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length === 0 && <EmptyState icon={<Search className="h-5 w-5" />} title="Няма намерени потребители" />}
            </div>
            {filtered.length > 100 && (
              <p className="border-t border-slate-100 px-4 py-2 text-[11.5px] text-slate-500">
                Показани първите 100 от {filtered.length}. Използвайте търсене за прецизиране.
              </p>
            )}
          </>
        )}
      </Card>

      {/* user modal */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Редакция на потребител' : 'Нов потребител'}
        subtitle="Един потребител може да има няколко роли — достъпът е сборът от правата им."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Отказ
            </Button>
            <Button
              loading={busy}
              onClick={() => editing && saveUser(editing)}
              disabled={!editing?.displayName || !editing?.email || (!editing?.id && getMode() !== 'demo' && draftPassword.length < 6)}
            >
              Запази
            </Button>
          </>
        }
      >
        {editing && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Име и фамилия" required className="sm:col-span-2">
              <Input value={editing.displayName} onChange={(e) => setEditing({ ...editing, displayName: e.target.value })} />
            </Field>
            <Field label="Имейл" required>
              <Input type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
            </Field>
            {!editing.id && (
              <Field
                label="Парола за вход"
                required={getMode() !== 'demo'}
                hint="Минимум 6 символа. Паролата се пази само във Firebase Authentication."
                className="sm:col-span-2"
              >
                <div className="flex gap-2">
                  <Input
                    value={draftPassword}
                    onChange={(e) => setDraftPassword(e.target.value)}
                    placeholder="Парола за първи вход"
                    autoComplete="new-password"
                  />
                  {getMode() !== 'demo' && (
                    <Button variant="outline" size="sm" onClick={() => setDraftPassword(generatePassword())} className="shrink-0">
                      Генерирай
                    </Button>
                  )}
                </div>
              </Field>
            )}
            <Field label="Роли" hint="Може да изберете повече от една — правата се обединяват." className="sm:col-span-2">
              <div className="grid gap-1.5 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-2">
                {(Object.keys(ROLE_LABELS) as Role[])
                  .filter((r) => r !== 'superadmin' || can(session?.roles, 'platform'))
                  .map((r) => {
                    const checked = rolesOf(editing).includes(r)
                    return (
                      <label
                        key={r}
                        className={cn(
                          'flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-[12.5px] transition',
                          checked ? 'bg-brand-50/70 text-brand-900' : 'text-slate-700 hover:bg-slate-50',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const current = rolesOf(editing)
                            const next = e.target.checked
                              ? [...current, r]
                              : current.filter((x) => x !== r)
                            setEditing({ ...editing, roles: next, role: primaryRole(next) })
                          }}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                        />
                        <span className="min-w-0">
                          <span className="block font-medium">{ROLE_LABELS[r]}</span>
                          <span className="block text-[11px] leading-snug text-slate-500">{ROLE_HINTS[r]}</span>
                        </span>
                      </label>
                    )
                  })}
              </div>
            </Field>
            <Field label="Статус">
              <Select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as never })}>
                <option value="active">Активен</option>
                <option value="invited">Поканен</option>
                <option value="suspended">Спрян</option>
              </Select>
            </Field>
            <Field label="Номер / фак. номер">
              <Input value={editing.studentNumber ?? ''} onChange={(e) => setEditing({ ...editing, studentNumber: e.target.value })} />
            </Field>
            <Field label="Групи" hint="Задайте клас, курс или специалност." className="sm:col-span-2">
              <div className="grid gap-1.5 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-2">
                {groups.data.map((g) => (
                  <label key={g.id} className="flex cursor-pointer items-center gap-2 text-[12.5px] text-slate-700">
                    <input
                      type="checkbox"
                      checked={editing.groupIds.includes(g.id)}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          groupIds: e.target.checked
                            ? [...editing.groupIds, g.id]
                            : editing.groupIds.filter((x) => x !== g.id),
                        })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                    />
                    {g.name}
                  </label>
                ))}
                {groups.data.length === 0 && <p className="text-[12px] text-slate-400">Няма създадени групи.</p>}
              </div>
            </Field>
            {!editing.id ? (
              <p className="rounded-lg bg-brand-50 px-3 py-2 text-[11.5px] text-brand-900 sm:col-span-2">
                Профилът и паролата ще бъдат създадени веднага във Firebase Authentication. Запазете паролата от полето по-горе и я
                предайте на потребителя — приложението не я съхранява и не може да я покаже повторно.
              </p>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11.5px] text-slate-600 sm:col-span-2">
                Паролите се управляват от Firebase Authentication. С бутона <KeyRound className="mx-0.5 inline h-3 w-3" /> на реда
                можете да изпратите линк за смяна на парола до имейла на потребителя.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* password / access modal */}
      <Modal
        open={!!accessUser}
        onClose={() => setAccessUser(null)}
        title={accessUser?.status === 'invited' ? 'Задай парола и активирай достъп' : 'Достъп и парола'}
        subtitle={accessUser?.email}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setAccessUser(null)}>
              Отказ
            </Button>
            {accessUser?.status === 'invited' ? (
              <Button
                loading={busy}
                disabled={getMode() !== 'demo' && accessPassword.length < 6}
                onClick={activateExisting}
              >
                {getMode() === 'demo' ? 'Активирай' : 'Създай достъп'}
              </Button>
            ) : (
              <Button loading={busy} onClick={resetPassword} disabled={getMode() === 'demo'}>
                Изпрати линк за нова парола
              </Button>
            )}
          </>
        }
      >
        {accessUser && (
          <div className="space-y-3.5">
            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
              <p className="text-[13px] font-medium text-slate-900">{accessUser.displayName}</p>
              <p className="text-[11.5px] text-slate-500">{rolesOf(accessUser).map((r) => ROLE_LABELS[r]).join(' · ')}</p>
            </div>
            {accessUser.status === 'invited' ? (
              getMode() === 'demo' ? (
                <p className="text-[12px] text-slate-600">
                  В демо режим профилите се активират локално — реални пароли за вход не се създават.
                </p>
              ) : (
                <Field
                  label="Парола за вход"
                  required
                  hint="Ще бъде създаден Firebase профил с този имейл и парола. Запишете паролата преди да затворите прозореца."
                >
                  <div className="flex gap-2">
                    <Input
                      value={accessPassword}
                      onChange={(e) => setAccessPassword(e.target.value)}
                      placeholder="Парола за първи вход"
                      autoComplete="new-password"
                    />
                    <Button variant="outline" size="sm" onClick={() => setAccessPassword(generatePassword())} className="shrink-0">
                      Генерирай
                    </Button>
                  </div>
                </Field>
              )
            ) : (
              <>
                <p className="text-[12.5px] leading-relaxed text-slate-600">
                  Този профил вече има Firebase акаунт. Паролата му е криптирана и не може да бъде прочетена или презаписана от
                  администраторския интерфейс. Изпратете официален линк за смяна — потребителят ще получи имейл и ще избере нова
                  парола сам.
                </p>
                {getMode() === 'demo' && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">
                    В демо режим не се изпращат реални имейли.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </Modal>

      {/* credentials are shown once, immediately after creation */}
      <Modal
        open={!!createdCredentials}
        onClose={() => setCreatedCredentials(null)}
        title="Достъпът е създаден"
        subtitle="Запазете паролата сега — няма да бъде показана отново."
        size="sm"
        footer={
          <Button onClick={() => setCreatedCredentials(null)}>Готово</Button>
        }
      >
        {createdCredentials && (
          <div className="space-y-3">
            <div>
              <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-400">Имейл за вход</p>
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-800">{createdCredentials.email}</p>
            </div>
            <div>
              <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-400">Парола</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-brand-50 px-3 py-2 font-mono text-[13px] text-brand-900">
                  {createdCredentials.password}
                </code>
                <IconButton
                  label="Копирай паролата"
                  onClick={() => {
                    navigator.clipboard?.writeText(createdCredentials.password)
                    toast('Паролата е копирана')
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            </div>
            <p className="text-[11.5px] text-slate-500">
              Предайте данните на потребителя по безопасен канал. Паролата не се пази в базата данни на платформата.
            </p>
          </div>
        )}
      </Modal>

      {/* detailed profile */}
      <UserDetails
        user={viewing}
        groups={groups.data}
        exams={exams.data}
        attempts={attempts.data}
        certificates={certificates.data}
        onClose={() => setViewing(null)}
        onEdit={
          canManage
            ? (u) => {
                setViewing(null)
                setEditing(u)
              }
            : undefined
        }
      />

      {/* group modal */}
      <Modal
        open={!!groupModal}
        onClose={() => setGroupModal(null)}
        title={groupModal?.id ? 'Редакция на група' : 'Нова група'}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setGroupModal(null)}>
              Отказ
            </Button>
            <Button onClick={() => groupModal && saveGroup(groupModal)} disabled={!groupModal?.name}>
              Запази
            </Button>
          </>
        }
      >
        {groupModal && (
          <div className="space-y-3.5">
            <Field label="Име" required>
              <Input value={groupModal.name} onChange={(e) => setGroupModal({ ...groupModal, name: e.target.value })} placeholder="XI А · Профил „Чужди езици“" />
            </Field>
            <Field label="Тип">
              <Select value={groupModal.kind} onChange={(e) => setGroupModal({ ...groupModal, kind: e.target.value as GroupKind })}>
                {Object.entries(GROUP_KIND_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Учебна година">
              <Input value={groupModal.academicYear ?? ''} onChange={(e) => setGroupModal({ ...groupModal, academicYear: e.target.value })} />
            </Field>
            <Field label="Родителска група" hint="За йерархия: факултет → специалност.">
              <Select value={groupModal.parentId ?? ''} onChange={(e) => setGroupModal({ ...groupModal, parentId: e.target.value || undefined })}>
                <option value="">—</option>
                {groups.data.filter((g) => g.id !== groupModal.id).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
      </Modal>

      {/* CSV import */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Импорт на потребители"
        subtitle="CSV с колони: name, email, role, number (разделител , или ;)"
        footer={
          <>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Отказ
            </Button>
            <Button onClick={importCsv} disabled={!importText.trim()}>
              Импортирай
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Избери файл
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setImportText('name,email,role,number\nМария Петрова,m.petrova@school.bg,student,24001\nИван Георгиев,i.georgiev@school.bg,teacher,')
              }
            >
              Примерни данни
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (f) setImportText(await f.text())
              }}
            />
          </div>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="name,email,role,number"
            className="field min-h-[220px] font-mono text-[12px]"
          />
          <p className="text-[11.5px] text-slate-500">
            Допустими роли: <code>student</code>, <code>teacher</code>, <code>org_admin</code>, <code>proctor</code>.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Изтриване на потребител"
        danger
        message={
          <>
            Сигурни ли сте, че искате да изтриете <strong>{deleting?.displayName}</strong>? Историята на опитите остава
            запазена за одит.
          </>
        }
        confirmLabel="Изтрий"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await db.remove('users', deleting.id)
          setDeleting(null)
          toast('Потребителят е изтрит')
        }}
      />
    </div>
  )
}
