import { useState } from 'react'
import {
  Building2,
  Copy,
  Database,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  ScrollText,
  Shield,
  Trash2,
  User,
  Wallet,
} from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { rolesOf } from '../lib/roles'
import { useCollection, useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { download, fmtDate, fmtDateTime } from '../lib/utils'
import { defaultScales, gradeFor } from '../lib/grading'
import { firebaseConfig } from '../firebase'
import type { ApiKey, AuditEntry, Organization, UserProfile } from '../types'
import { ORG_TYPE_LABELS, PLANS, ROLE_LABELS } from '../types'
import {
  Badge,
  Button,
  Card,
  CardHead,
  ConfirmDialog,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  Switch,
  Tabs,
  useToast,
} from '../components/ui'
import { cn } from '../lib/utils'

export default function Settings() {
  const { session, profile, org, mode, switchMode, refreshProfile, signOut } = useAuth()
  const toast = useToast()
  const { users, questions, exams, attempts, subjects, groups, maps } = useOrgContext()
  const { data: audit } = useCollection<AuditEntry>('audit')
  const { data: keys, reload: reloadKeys } = useCollection<ApiKey>('apikeys')
  const [tab, setTab] = useState<'profile' | 'org' | 'grading' | 'api' | 'audit' | 'gdpr'>('profile')
  const [profileDraft, setProfileDraft] = useState<UserProfile | null>(null)
  const [orgDraft, setOrgDraft] = useState<Organization | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (profileDraft === null && profile) setProfileDraft(profile)
  if (orgDraft === null && org) setOrgDraft(org)

  const canManage = can(session?.roles, 'manage')

  const saveProfile = async () => {
    if (!profileDraft) return
    await db.update('users', profileDraft.id, {
      displayName: profileDraft.displayName,
      phone: profileDraft.phone,
      locale: profileDraft.locale,
    })
    await refreshProfile()
    toast('Профилът е обновен')
  }

  const saveOrg = async () => {
    if (!orgDraft) return
    await db.update('organizations', orgDraft.id, { ...orgDraft })
    await refreshProfile()
    toast('Настройките на организацията са запазени')
  }

  const exportOrgData = async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      organization: org,
      users: users.data,
      groups: groups.data,
      subjects: subjects.data,
      questions: questions.data,
      exams: exams.data,
      attempts: attempts.data,
    }
    download(`examina-export-${Date.now()}.json`, JSON.stringify(payload, null, 2), 'application/json')
    toast('Данните са експортирани (GDPR чл. 20 — преносимост)')
  }

  const createKey = async () => {
    const raw = Math.random().toString(36).slice(2, 10)
    const key: ApiKey = {
      id: newId('key'),
      orgId: session!.orgId,
      label: 'Нов интеграционен ключ',
      prefix: `exm_live_${raw.slice(0, 4)}`,
      createdAt: new Date().toISOString(),
      scopes: ['results:read'],
    }
    await db.create('apikeys', key)
    await reloadKeys()
    toast(`Ключът е създаден: ${key.prefix}••••••••`)
  }

  const scales = maps.scaleById

  return (
    <div>
      <PageHeader breadcrumb="Настройки" title="Настройки" subtitle="Профил, организация, оценяване, API достъп, одит и GDPR." />

      <Card className="mb-4">
        <Tabs
          tabs={[
            { id: 'profile', label: 'Профил' },
            ...(canManage ? [{ id: 'org' as const, label: 'Организация' }] : []),
            { id: 'grading', label: 'Оценяване' },
            ...(canManage ? [{ id: 'api' as const, label: 'API и интеграции' }] : []),
            ...(canManage ? [{ id: 'audit' as const, label: 'Одит' }] : []),
            { id: 'gdpr', label: 'GDPR и данни' },
          ]}
          value={tab}
          onChange={setTab}
          className="px-4 pt-1"
        />
      </Card>

      {tab === 'profile' && profileDraft && (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card>
            <CardHead title="Личен профил" subtitle="Име, контакт и език на интерфейса" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Име и фамилия" className="sm:col-span-2">
                <Input value={profileDraft.displayName} onChange={(e) => setProfileDraft({ ...profileDraft, displayName: e.target.value })} />
              </Field>
              <Field label="Имейл" hint="Промяната на имейл изисква потвърждение.">
                <Input value={profileDraft.email} disabled />
              </Field>
              <Field label="Телефон">
                <Input value={profileDraft.phone ?? ''} onChange={(e) => setProfileDraft({ ...profileDraft, phone: e.target.value })} />
              </Field>
              <Field label="Роли">
                <Input value={rolesOf(profileDraft).map((r) => ROLE_LABELS[r]).join(' · ')} disabled />
              </Field>
              <Field label="Език">
                <Select value={profileDraft.locale} onChange={(e) => setProfileDraft({ ...profileDraft, locale: e.target.value as never })}>
                  <option value="bg">Български</option>
                  <option value="en">English</option>
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Button onClick={saveProfile}>Запази промените</Button>
              </div>
            </div>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHead title="Известия" subtitle="Автоматични съобщения" />
              <div className="space-y-1 p-4">
                <Switch checked label="Напомняния за предстоящи изпити" description="24 часа преди началото." onChange={() => {}} />
                <Switch checked label="Известия за публикувани оценки" onChange={() => {}} />
                <Switch checked={false} label="Седмичен отчет по имейл" onChange={() => {}} />
              </div>
            </Card>
            <Card>
              <CardHead title="Сигурност на профила" />
              <div className="space-y-2 p-4">
                <p className="text-[11.5px] text-slate-500">Последен вход: {fmtDateTime(profile?.lastLoginAt)}</p>
                <Button variant="outline" size="sm" onClick={() => toast('Изпратен е имейл за смяна на паролата', 'info')}>
                  <KeyRound className="h-3.5 w-3.5" /> Смени паролата
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'org' && orgDraft && (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card>
            <CardHead title="Организация" subtitle="Брандиране и идентичност на tenant-а" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Име" className="sm:col-span-2">
                <Input value={orgDraft.name} onChange={(e) => setOrgDraft({ ...orgDraft, name: e.target.value })} />
              </Field>
              <Field label="Тип">
                <Select value={orgDraft.type} onChange={(e) => setOrgDraft({ ...orgDraft, type: e.target.value as never })}>
                  {Object.entries(ORG_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Slug">
                <Input value={orgDraft.slug} onChange={(e) => setOrgDraft({ ...orgDraft, slug: e.target.value })} />
              </Field>
              <Field label="Бранд цвят">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={orgDraft.brandColor}
                    onChange={(e) => setOrgDraft({ ...orgDraft, brandColor: e.target.value })}
                    className="h-9 w-12 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                  />
                  <Input value={orgDraft.brandColor} onChange={(e) => setOrgDraft({ ...orgDraft, brandColor: e.target.value })} />
                </div>
              </Field>
              <Field label="Лого текст">
                <Input maxLength={3} value={orgDraft.logoText} onChange={(e) => setOrgDraft({ ...orgDraft, logoText: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Собствен домейн">
                <Input
                  value={orgDraft.customDomain ?? ''}
                  onChange={(e) => setOrgDraft({ ...orgDraft, customDomain: e.target.value })}
                  placeholder="izpiti.uchilishte.bg"
                />
              </Field>
              <Field label="Часова зона">
                <Input value={orgDraft.settings.timezone} onChange={(e) => setOrgDraft({ ...orgDraft, settings: { ...orgDraft.settings, timezone: e.target.value } })} />
              </Field>
              <div className="sm:col-span-2 space-y-1 border-t border-slate-100 pt-2">
                <Switch
                  checked={orgDraft.settings.proctoringEnabled}
                  onChange={(v) => setOrgDraft({ ...orgDraft, settings: { ...orgDraft.settings, proctoringEnabled: v } })}
                  label="Прокторинг по подразбиране"
                  description="Прилага се за нови изпити."
                />
                <Switch
                  checked={orgDraft.settings.allowSelfRegistration}
                  onChange={(v) => setOrgDraft({ ...orgDraft, settings: { ...orgDraft.settings, allowSelfRegistration: v } })}
                  label="Саморeгистрация на обучаеми"
                  description="С код на група или покана."
                />
              </div>
              <div className="sm:col-span-2">
                <Button onClick={saveOrg}>Запази настройките</Button>
              </div>
            </div>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHead title="Преглед на брандирането" />
              <div className="p-4">
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="grid h-9 w-9 place-items-center rounded-lg text-[12px] font-bold text-white"
                      style={{ background: orgDraft.brandColor }}
                    >
                      {orgDraft.logoText || orgDraft.name.slice(0, 2)}
                    </span>
                    <div>
                      <p className="text-[13px] font-semibold text-slate-900">{orgDraft.name}</p>
                      <p className="text-[10.5px] text-slate-500">
                        {orgDraft.slug}.easyexam.app
                      </p>
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <span className="rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-white" style={{ background: orgDraft.brandColor }}>
                    Основно действие
                  </span>
                  <span
                    className="rounded-lg px-3 py-1.5 text-[11.5px] font-medium"
                    style={{ background: `${orgDraft.brandColor}14`, color: orgDraft.brandColor }}
                  >
                    Второстепенно
                  </span>
                </div>
              </div>
            </Card>
            <Card>
              <CardHead title="План" />
              <div className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-semibold text-slate-900">{PLANS.find((p) => p.id === orgDraft.plan)?.name}</p>
                  <Badge tone="blue">{PLANS.find((p) => p.id === orgDraft.plan)?.seats.toLocaleString('bg-BG')} места</Badge>
                </div>
                <p className="mt-1 text-[11.5px] text-slate-500">Създадена {fmtDate(orgDraft.createdAt)}</p>
                <Button variant="outline" size="sm" className="mt-3 w-full" onClick={() => toast('Плановете се управляват в „Абонаменти и плащания“', 'info')}>
                  <Wallet className="h-3.5 w-3.5" /> Управление на плана
                </Button>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'grading' && (
        <div className="space-y-4">
          <Card>
            <CardHead title="Скали за оценяване" subtitle="Използват се при изчисляване на крайната оценка" />
            <div className="divide-y divide-slate-100">
              {[...scales.values()].map((s) => (
                <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-slate-900">{s.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {s.bands.map((b) => `${b.min}–${b.max}% → ${b.label}`).join('  ·  ')}
                    </p>
                  </div>
                  {org?.settings.defaultScaleId === s.id && <Badge tone="green">по подразбиране</Badge>}
                  {canManage && org?.settings.defaultScaleId !== s.id && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        if (!org) return
                        await db.update('organizations', org.id, {
                          settings: { ...org.settings, defaultScaleId: s.id },
                        })
                        await refreshProfile()
                        toast('Скалата е зададена по подразбиране')
                      }}
                    >
                      Задай
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHead title="Примерно изчисление" subtitle="Как изглежда оценката при различни резултати" />
            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-5">
              {[45, 55, 65, 80, 95].map((p) => (
                <div key={p} className="rounded-lg border border-slate-200 p-3 text-center">
                  <p className="text-[11px] text-slate-500">{p}%</p>
                  <p className="mt-1 text-[13px] font-semibold text-slate-900">
                    {gradeFor(p, maps.scaleById.get(org?.settings.defaultScaleId ?? ''))}
                  </p>
                </div>
              ))}
            </div>
            {canManage && (
              <div className="border-t border-slate-100 px-4 py-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    if (!org) return
                    await db.bulkCreate('scales', defaultScales(org.id).filter((s) => !scales.has(s.id)))
                    toast('Стандартните скали са добавени')
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Възстанови стандартните скали
                </Button>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'api' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <Card>
            <CardHead
              title="API ключове"
              subtitle="За интеграция със СИС, електронен дневник и LMS"
              action={
                <Button size="sm" onClick={createKey}>
                  <Plus className="h-3.5 w-3.5" /> Нов ключ
                </Button>
              }
            />
            {keys.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12.5px] text-slate-500">Няма създадени ключове.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {keys.map((k) => (
                  <div key={k.id} className="flex items-center gap-3 px-4 py-3">
                    <KeyRound className="h-4 w-4 shrink-0 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-medium text-slate-800">{k.label}</p>
                      <p className="font-mono text-[11px] text-slate-500">{k.prefix}••••••••••••</p>
                      <p className="text-[10.5px] text-slate-400">
                        {k.scopes.join(', ')} · създаден {fmtDate(k.createdAt)}
                      </p>
                    </div>
                    <IconButton
                      label="Копирай"
                      onClick={() => {
                        navigator.clipboard?.writeText(k.prefix)
                        toast('Префиксът е копиран', 'info')
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton
                      label="Изтрий"
                      className="hover:bg-rose-50 hover:text-rose-600"
                      onClick={async () => {
                        await db.remove('apikeys', k.id)
                        await reloadKeys()
                        toast('Ключът е изтрит')
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHead title="Примерна заявка" />
            <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[10.5px] leading-relaxed text-slate-200">
{`curl https://api.easyexam.app/v1/results \\
  -H "Authorization: Bearer exm_live_..." \\
  -H "X-Org: ${org?.slug ?? 'org'}" \\
  -G -d "examId=e_db"`}
            </pre>
            <div className="p-4 text-[11px] leading-relaxed text-slate-500">
              <p>Достъпни scopes: results:read, exams:read, questions:write, users:read.</p>
              <p className="mt-1.5">Заявките се одитират и са ограничени до 600/мин.</p>
            </div>
          </Card>
        </div>
      )}

      {tab === 'audit' && (
        <Card>
          <CardHead title="Одит на действията" subtitle="История на действията на потребителите" action={<ScrollText className="h-4 w-4 text-slate-400" />} />
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Дата</th>
                  <th className="th">Потребител</th>
                  <th className="th">Действие</th>
                  <th className="th">Обект</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...audit].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((a) => (
                  <tr key={a.id} className="row-hover">
                    <td className="td whitespace-nowrap text-[12px] text-slate-500">{fmtDateTime(a.createdAt)}</td>
                    <td className="td text-[12.5px] font-medium text-slate-800">{a.actorName}</td>
                    <td className="td text-[12.5px]">{a.action}</td>
                    <td className="td text-[12.5px] text-slate-600">{a.target}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {audit.length === 0 && <p className="px-4 py-8 text-center text-[12.5px] text-slate-500">Няма записи.</p>}
          </div>
        </Card>
      )}

      {tab === 'gdpr' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHead title="Данни и поверителност" action={<Shield className="h-4 w-4 text-slate-400" />} />
            <div className="space-y-3 p-4 text-[11.5px] leading-relaxed text-slate-600">
              <p>
                <strong className="text-slate-800">Роля:</strong> организацията е администратор на лични данни,
                платформата — обработващ (чл. 28 GDPR).
              </p>
              <p>
                <strong className="text-slate-800">Съхранение:</strong> {org?.settings.gdprRetentionDays ?? 365} дни
                за изпитни записи; логовете за сигурност — 90 дни.
              </p>
              <p>
                <strong className="text-slate-800">Права:</strong> достъп, коригиране, изтриване, ограничаване,
                преносимост и възражение.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={exportOrgData}>
                  <Download className="h-3.5 w-3.5" /> Експорт на данни (JSON)
                </Button>
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="h-3.5 w-3.5" /> Заявка за изтриване
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="Backend връзка" subtitle="Режим на работа на платформата" action={<Database className="h-4 w-4 text-slate-400" />} />
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                <div>
                  <p className="text-[12.5px] font-medium text-slate-800">
                    {mode === 'demo' ? 'Демо (localStorage)' : 'Firebase / Firestore'}
                  </p>
                  <p className="text-[10.5px] text-slate-500">
                    {mode === 'demo' ? 'Локални данни в браузъра' : `Проект ${firebaseConfig.projectId}`}
                  </p>
                </div>
                <Badge tone={mode === 'demo' ? 'violet' : 'green'} dot>
                  {mode === 'demo' ? 'демо' : 'свързан'}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(firebaseConfig.projectId)
                    toast('Project ID е копиран', 'info')
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Копирай Project ID
                </Button>
              </div>

              <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] leading-relaxed text-slate-500">
                Firestore правилата изолират данните по <code>orgId</code>. За продукционна среда задайте
                <code> VITE_FIREBASE_*</code> променливи и активирайте Auth + Storage.
              </p>

              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50"
                onClick={async () => {
                  await signOut()
                }}
              >
                Изход от профила
              </Button>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Заявка за изтриване на данни"
        danger
        message={
          <>
            Ще бъде създадена заявка по чл. 17 GDPR за изтриване на личните данни на{' '}
            <strong>{profile?.displayName}</strong>. Администраторът на организацията потвърждава в 30-дневен срок.
          </>
        }
        confirmLabel="Изпрати заявка"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await db.create('audit', {
            id: newId('au'),
            orgId: session!.orgId,
            actorId: session!.uid,
            actorName: profile?.displayName ?? '',
            action: 'Заявка за изтриване на данни (GDPR чл. 17)',
            target: profile?.email ?? '',
            createdAt: new Date().toISOString(),
          })
          setConfirmDelete(false)
          toast('Заявката е регистрирана')
        }}
      />
    </div>
  )
}
