import { useMemo, useState } from 'react'
import { Building2, Globe, Plus, Settings2, Users } from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { db, newId } from '../lib/db'
import { fmtDate } from '../lib/utils'
import { ORG_TYPE_LABELS, PLANS, type Organization, type OrgType, type PlanId } from '../types'
import {
  Badge,
  Button,
  Card,
  CardHead,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Stat,
  useToast,
} from '../components/ui'
import { defaultScales } from '../lib/grading'

export default function Organizations() {
  const { session, org } = useAuth()
  const toast = useToast()
  const [orgs, setOrgs] = useState<Organization[]>([])
  const [loaded, setLoaded] = useState(false)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Organization | null>(null)

  // superadmin reads all tenants; org admins see only their own
  useMemo(() => {
    if (loaded) return
    db.list<Organization>('organizations', { orderBy: ['createdAt', 'desc'] }).then((rows) => {
      setOrgs(rows)
      setLoaded(true)
    })
  }, [loaded])

  const isSuper = can(session?.roles, 'platform')
  const visible = useMemo(() => {
    const base = isSuper ? orgs : orgs.filter((o) => o.id === org?.id)
    return base.filter((o) => o.name.toLowerCase().includes(q.toLowerCase()))
  }, [orgs, isSuper, org?.id, q])

  const save = async (o: Organization) => {
    if (o.id) {
      await db.update('organizations', o.id, { ...o })
      setOrgs((prev) => prev.map((x) => (x.id === o.id ? o : x)))
      toast('Организацията е обновена')
    } else {
      const id = newId('org')
      const created: Organization = { ...o, id }
      await db.create('organizations', created)
      await db.bulkCreate('scales', defaultScales(id))
      setOrgs((prev) => [created, ...prev])
      toast('Организацията е създадена')
    }
    setEditing(null)
  }

  const totalSeats = visible.reduce((s, o) => s + (PLANS.find((p) => p.id === o.plan)?.seats ?? 0), 0)

  return (
    <div>
      <PageHeader
        breadcrumb="Платформа"
        title="Организации"
        subtitle="Всеки tenant има изолирани данни, собствен административен панел, брандиране и абонаментен план."
        actions={
          isSuper && (
            <Button
              onClick={() =>
                setEditing({
                  id: '',
                  name: '',
                  type: 'school',
                  slug: '',
                  plan: 'starter',
                  brandColor: '#7f00e5',
                  logoText: '',
                  country: 'BG',
                  createdAt: new Date().toISOString(),
                  status: 'trial',
                  settings: {
                    defaultScaleId: '',
                    proctoringEnabled: true,
                    gdprRetentionDays: 365,
                    timezone: 'Europe/Sofia',
                    allowSelfRegistration: false,
                  },
                })
              }
            >
              <Plus className="h-4 w-4" /> Нова организация
            </Button>
          )
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Организации" value={visible.length} icon={<Building2 className="h-4 w-4" />} />
        <Stat label="Общ капацитет" value={totalSeats.toLocaleString('bg-BG')} icon={<Users className="h-4 w-4" />} tone="green" />
        <Stat label="Активни" value={visible.filter((o) => o.status === 'active').length} tone="teal" icon={<Globe className="h-4 w-4" />} />
        <Stat label="Пробни" value={visible.filter((o) => o.status === 'trial').length} tone="amber" icon={<Globe className="h-4 w-4" />} />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <SearchInput value={q} onChange={setQ} placeholder="Търсене на организация…" className="w-full sm:w-72" />
          <span className="ml-auto text-[12px] text-slate-500">
            {isSuper ? 'Всички tenant-и' : 'Вашата организация'}
          </span>
        </div>

        {visible.length === 0 ? (
          <EmptyState icon={<Building2 className="h-5 w-5" />} title="Няма организации" description="Създайте първата организация." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="th">Организация</th>
                  <th className="th">Тип</th>
                  <th className="th">План</th>
                  <th className="th">Създадена</th>
                  <th className="th">Статус</th>
                  <th className="th text-right">Действия</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((o) => {
                  const plan = PLANS.find((p) => p.id === o.plan)
                  return (
                    <tr key={o.id} className="row-hover">
                      <td className="td">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[12px] font-bold text-white"
                            style={{ background: o.brandColor }}
                          >
                            {o.logoText || o.name.slice(0, 2)}
                          </span>
                          <div>
                            <p className="font-medium text-slate-900">{o.name}</p>
                            <p className="text-[11.5px] text-slate-500">
                              {o.slug}.easyexam.app {o.customDomain ? `· ${o.customDomain}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="td">{ORG_TYPE_LABELS[o.type]}</td>
                      <td className="td">
                        <Badge tone="blue">{plan?.name}</Badge>
                        <span className="ml-1.5 text-[11px] text-slate-400">{plan?.seats.toLocaleString('bg-BG')} места</span>
                      </td>
                      <td className="td whitespace-nowrap text-[12px] text-slate-500">{fmtDate(o.createdAt)}</td>
                      <td className="td">
                        <Badge tone={o.status === 'active' ? 'green' : o.status === 'trial' ? 'amber' : 'red'} dot>
                          {o.status === 'active' ? 'Активна' : o.status === 'trial' ? 'Пробна' : 'Спряна'}
                        </Badge>
                      </td>
                      <td className="td text-right">
                        {isSuper && (
                          <IconButton label="Настройки" onClick={() => setEditing(o)}>
                            <Settings2 className="h-3.5 w-3.5" />
                          </IconButton>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-4">
        {PLANS.map((p) => (
          <Card key={p.id} className={p.id === 'university' ? 'ring-2 ring-brand-500' : ''}>
            <div className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold text-slate-900">{p.name}</p>
                {p.id === 'university' && <Badge tone="blue">популярен</Badge>}
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
                €{p.priceMonthly}
                <span className="text-[12px] font-normal text-slate-500"> / месец</span>
              </p>
              <p className="text-[11px] text-slate-400">или €{p.priceYearly} годишно</p>
              <ul className="mt-3 space-y-1.5">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-1.5 text-[11.5px] text-slate-600">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand-500" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Настройки на организация' : 'Нова организация'}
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Име" required className="sm:col-span-2">
              <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label="Тип">
              <Select value={editing.type} onChange={(e) => setEditing({ ...editing, type: e.target.value as OrgType })}>
                {Object.entries(ORG_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Абонаментен план">
              <Select value={editing.plan} onChange={(e) => setEditing({ ...editing, plan: e.target.value as PlanId })}>
                {PLANS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · €{p.priceMonthly}/мес
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Slug (поддомейн)">
              <Input value={editing.slug} onChange={(e) => setEditing({ ...editing, slug: e.target.value })} placeholder="pgi-kliment" />
            </Field>
            <Field label="Собствен домейн">
              <Input value={editing.customDomain ?? ''} onChange={(e) => setEditing({ ...editing, customDomain: e.target.value })} placeholder="izpiti.uchilishte.bg" />
            </Field>
            <Field label="Бранд цвят">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={editing.brandColor}
                  onChange={(e) => setEditing({ ...editing, brandColor: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
                />
                <Input value={editing.brandColor} onChange={(e) => setEditing({ ...editing, brandColor: e.target.value })} />
              </div>
            </Field>
            <Field label="Лого текст">
              <Input maxLength={3} value={editing.logoText} onChange={(e) => setEditing({ ...editing, logoText: e.target.value.toUpperCase() })} />
            </Field>
            <Field label="Статус">
              <Select value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as never })}>
                <option value="active">Активна</option>
                <option value="trial">Пробна</option>
                <option value="suspended">Спряна</option>
              </Select>
            </Field>
            <Field label="GDPR срок за съхранение (дни)">
              <Input
                type="number"
                value={editing.settings.gdprRetentionDays}
                onChange={(e) =>
                  setEditing({ ...editing, settings: { ...editing.settings, gdprRetentionDays: Number(e.target.value) } })
                }
              />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  )
}
