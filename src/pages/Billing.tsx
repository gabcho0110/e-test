import { useEffect, useMemo, useState } from 'react'
import { Check, CreditCard, Download, FileText, Sparkles, Users, Zap } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useOrgContext, useCollection } from '../lib/hooks'
import { db } from '../lib/db'
import { fmtDate, printHtml } from '../lib/utils'
import { PLANS, type PlanId, type Subscription } from '../types'
import { Badge, Button, Card, CardHead, EmptyState, Modal, PageHeader, Progress, Stat, Switch, useToast } from '../components/ui'
import { cn } from '../lib/utils'

export default function Billing() {
  const { org, refreshProfile } = useAuth()
  const toast = useToast()
  const { users, exams, attempts } = useOrgContext()
  const { data: subs } = useCollection<Subscription>('subscriptions')
  const [yearly, setYearly] = useState(true)
  const [changing, setChanging] = useState<PlanId | null>(null)

  const sub = subs[0]
  const plan = PLANS.find((p) => p.id === (org?.plan ?? 'starter'))!
  const seatsUsed = users.data.length
  const examsThisMonth = exams.data.filter((e) => e.createdAt.slice(0, 7) === new Date().toISOString().slice(0, 7)).length

  const changePlan = async (planId: PlanId) => {
    if (!org) return
    await db.update('organizations', org.id, { plan: planId })
    if (sub) await db.update('subscriptions', sub.id, { plan: planId, billing: yearly ? 'yearly' : 'monthly' })
    await refreshProfile()
    toast('Абонаментният план е обновен')
    setChanging(null)
  }

  const printInvoice = (inv: NonNullable<Subscription['invoices']>[number]) => {
    printHtml(
      `Фактура ${inv.number}`,
      `<div class="head"><div><h1>Фактура ${inv.number}</h1>
      <p class="muted">${org?.name} · ${org?.country} · издадена ${fmtDate(inv.issuedAt)}</p></div>
      <span class="badge">${inv.status === 'paid' ? 'Платена' : 'Отворена'}</span></div>
      <div class="grid">
        <div class="box"><p class="muted">Период</p><strong>${inv.period}</strong></div>
        <div class="box"><p class="muted">План</p><strong>${plan.name}</strong></div>
        <div class="box"><p class="muted">Сума</p><strong>€${inv.amount}</strong></div>
      </div>
      <h2>Редове</h2>
      <table><thead><tr><th>Описание</th><th>Количество</th><th>Ед. цена</th><th>Сума</th></tr></thead><tbody>
      <tr><td>Абонамент ${plan.name} · ${plan.seats.toLocaleString('bg-BG')} потребители</td><td>1</td><td>€${inv.amount}</td><td>€${inv.amount}</td></tr>
      </tbody></table>
      <p class="muted" style="margin-top:20px">ДДС 0% (обратно начисляване) · Плащане по банков път или карта.</p>`,
    )
  }

  const usage = [
    { label: 'Потребители', used: seatsUsed, limit: plan.seats, icon: <Users className="h-3.5 w-3.5" /> },
    { label: 'Изпити този месец', used: examsThisMonth, limit: plan.examsPerMonth, icon: <FileText className="h-3.5 w-3.5" /> },
    { label: 'AI кредити', used: Math.round(attempts.data.length * 0.6), limit: plan.aiCredits, icon: <Sparkles className="h-3.5 w-3.5" /> },
  ]

  return (
    <div>
      <PageHeader
        breadcrumb="SaaS"
        title="Абонаменти и плащания"
        subtitle="Планове, лицензионни лимити, фактуриране и начин на плащане."
        actions={
          <Badge tone={org?.status === 'trial' ? 'amber' : 'green'} dot>
            {org?.status === 'trial' ? 'Пробен период' : 'Активен абонамент'}
          </Badge>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Текущ план" value={plan.name} icon={<CreditCard className="h-4 w-4" />} tone="violet" />
        <Stat label="Потребители" value={`${seatsUsed} / ${plan.seats.toLocaleString('bg-BG')}`} icon={<Users className="h-4 w-4" />} />
        <Stat label="Следващо плащане" value={sub ? fmtDate(sub.renewsAt) : '—'} icon={<CreditCard className="h-4 w-4" />} tone="blue" />
        <Stat
          label="Месечна стойност"
          value={`€${sub?.billing === 'yearly' ? Math.round(plan.priceYearly / 12) : plan.priceMonthly}`}
          icon={<Zap className="h-4 w-4" />}
          tone="green"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <CardHead title="Планове" subtitle="Превключете по всяко време — разликата се изчислява пропорционално." action={
              <div className="flex items-center gap-2">
                <span className={cn('text-[11.5px]', !yearly && 'font-medium text-slate-900')}>Месечно</span>
                <Switch checked={yearly} onChange={setYearly} />
                <span className={cn('text-[11.5px]', yearly && 'font-medium text-slate-900')}>Годишно</span>
                <Badge tone="green">−2 месеца</Badge>
              </div>
            } />
            <div className="grid gap-3 p-4 lg:grid-cols-2">
              {PLANS.map((p) => {
                const current = p.id === plan.id
                const price = yearly ? Math.round(p.priceYearly / 12) : p.priceMonthly
                return (
                  <div
                    key={p.id}
                    className={cn(
                      'rounded-xl border p-4 transition',
                      current ? 'border-brand-500 bg-brand-50/40 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-[13.5px] font-semibold text-slate-900">{p.name}</p>
                      {current && <Badge tone="blue">текущ</Badge>}
                    </div>
                    <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
                      €{price}
                      <span className="text-[11.5px] font-normal text-slate-500"> / месец</span>
                    </p>
                    <p className="text-[10.5px] text-slate-400">
                      {yearly ? `€${p.priceYearly} годишно, фактурирано веднъж` : 'без ангажимент'}
                    </p>
                    <ul className="mt-3 space-y-1.5">
                      {p.features.map((f) => (
                        <li key={f} className="flex gap-1.5 text-[11.5px] text-slate-600">
                          <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-500" />
                          {f}
                        </li>
                      ))}
                    </ul>
                    <Button
                      variant={current ? 'outline' : 'primary'}
                      size="sm"
                      className="mt-3 w-full"
                      disabled={current}
                      onClick={() => setChanging(p.id)}
                    >
                      {current ? 'Активен план' : 'Избери план'}
                    </Button>
                  </div>
                )
              })}
            </div>
          </Card>

          <Card>
            <CardHead title="Фактури" subtitle="История на плащанията" />
            {!sub?.invoices?.length ? (
              <EmptyState icon={<FileText className="h-5 w-5" />} title="Няма фактури" description="Ще се появят след първото плащане." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-50/70">
                    <tr>
                      <th className="th">Номер</th>
                      <th className="th">Период</th>
                      <th className="th">Издадена</th>
                      <th className="th">Сума</th>
                      <th className="th">Статус</th>
                      <th className="th text-right">Файл</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sub.invoices.map((inv) => (
                      <tr key={inv.id} className="row-hover">
                        <td className="td font-mono text-[12px]">{inv.number}</td>
                        <td className="td text-[12.5px]">{inv.period}</td>
                        <td className="td text-[12px] text-slate-500">{fmtDate(inv.issuedAt)}</td>
                        <td className="td font-medium">€{inv.amount}</td>
                        <td className="td">
                          <Badge tone={inv.status === 'paid' ? 'green' : inv.status === 'open' ? 'amber' : 'slate'}>
                            {inv.status === 'paid' ? 'Платена' : inv.status === 'open' ? 'Отворена' : 'Анулирана'}
                          </Badge>
                        </td>
                        <td className="td text-right">
                          <Button size="sm" variant="outline" onClick={() => printInvoice(inv)}>
                            <Download className="h-3.5 w-3.5" /> PDF
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHead title="Използване на лимитите" subtitle="Текущ отчетен период" />
            <div className="space-y-3.5 p-4">
              {usage.map((u) => {
                const pctUsed = Math.min(100, (u.used / u.limit) * 100)
                return (
                  <div key={u.label}>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="flex items-center gap-1.5 text-slate-600">
                        {u.icon}
                        {u.label}
                      </span>
                      <span className="font-medium text-slate-800">
                        {u.used.toLocaleString('bg-BG')} / {u.limit.toLocaleString('bg-BG')}
                      </span>
                    </div>
                    <Progress value={pctUsed} tone={pctUsed > 90 ? 'red' : pctUsed > 70 ? 'amber' : 'brand'} className="mt-1.5" />
                  </div>
                )
              })}
              <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] leading-relaxed text-slate-500">
                При достигане на лимита нови потребители и изпити се блокират до надграждане на плана.
              </p>
            </div>
          </Card>

          <Card>
            <CardHead title="Начин на плащане" />
            <div className="p-4">
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-3">
                <div className="grid h-8 w-12 place-items-center rounded bg-slate-900 text-[9px] font-bold text-white">VISA</div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-slate-800">•••• •••• •••• 4242</p>
                  <p className="text-[10.5px] text-slate-500">Изтича 09/28</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => toast('Формата за карта е демо', 'info')}>
                  Промени
                </Button>
              </div>
              <div className="mt-3 space-y-1.5 text-[11px] text-slate-500">
                <p>· Плащанията се обработват чрез PCI-DSS доставчик.</p>
                <p>· Фактурите се издават автоматично в EUR.</p>
                <p>· Пробният период може да бъде прекратен по всяко време.</p>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="Лиценз" />
            <div className="space-y-2 p-4 text-[11.5px]">
              {[
                ['Тип', 'Multi-tenant SaaS'],
                ['Места', plan.seats.toLocaleString('bg-BG')],
                ['Изпити / месец', plan.examsPerMonth.toLocaleString('bg-BG')],
                ['AI кредити', plan.aiCredits.toLocaleString('bg-BG')],
                ['Договор', sub?.billing === 'yearly' ? 'Годишен' : 'Месечен'],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-slate-50 pb-1.5 last:border-0">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-medium text-slate-800">{v}</span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={!!changing}
        onClose={() => setChanging(null)}
        title="Смяна на абонаментен план"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setChanging(null)}>
              Отказ
            </Button>
            <Button onClick={() => changing && changePlan(changing)}>Потвърди</Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Планът ще бъде променен на <strong>{PLANS.find((p) => p.id === changing)?.name}</strong> с{' '}
          {yearly ? 'годишно' : 'месечно'} фактуриране. Промяната влиза в сила веднага, а разликата се приспада от
          следващата фактура.
        </p>
      </Modal>
    </div>
  )
}
