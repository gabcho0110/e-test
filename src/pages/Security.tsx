import { useMemo, useState } from 'react'
import { AlertTriangle, Download, FileWarning, Lock, Printer, ShieldCheck, Video } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useOrgContext } from '../lib/hooks'
import { fmtDateTime, printHtml, relativeTime } from '../lib/utils'
import { riskLabel, riskTone, VIOLATION_LABELS } from '../lib/grading'
import { Badge, Button, Card, CardHead, EmptyState, PageHeader, Progress, Select, Stat, Switch, useToast } from '../components/ui'
import type { Attempt } from '../types'
import { cn } from '../lib/utils'

export default function Security() {
  const { org } = useAuth()
  const toast = useToast()
  const { attempts, exams, users, maps } = useOrgContext()
  const [examFilter, setExamFilter] = useState('all')
  const [severity, setSeverity] = useState<'all' | 'high' | 'medium' | 'low'>('all')
  const [videoOn, setVideoOn] = useState(false)

  // Focus loss is not a risk factor — hide it from monitoring stats (legacy records included).
  const violationsOf = (a: Attempt) => a.violations.filter((v) => v.kind !== 'focus_loss')

  const monitored = useMemo(
    () =>
      attempts.data
        .filter((a) => violationsOf(a).length > 0)
        .filter((a) => examFilter === 'all' || a.examId === examFilter)
        .filter((a) => severity === 'all' || violationsOf(a).some((v) => v.severity === severity))
        .sort((a, b) => b.riskScore - a.riskScore),
    [attempts.data, examFilter, severity],
  )

  const allViolations = attempts.data.flatMap((a) => violationsOf(a))
  const byKind = useMemo(() => {
    const map = new Map<string, number>()
    allViolations.forEach((v) => map.set(v.kind, (map.get(v.kind) ?? 0) + 1))
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [allViolations])

  const highRisk = attempts.data.filter((a) => a.riskScore >= 60).length
  const clean = attempts.data.filter((a) => violationsOf(a).length === 0).length

  const printReport = (a: Attempt) => {
    const exam = maps.examById.get(a.examId)
    const student = maps.userById.get(a.userId)
    printHtml(
      `Доклад за нарушения · ${student?.displayName}`,
      `<div class="head">
        <div><h1>Доклад за нарушения по време на изпит</h1>
        <p class="muted">${org?.name} · генериран ${new Date().toLocaleString('bg-BG')}</p></div>
        <span class="badge">Риск ${a.riskScore}/100</span>
      </div>
      <div class="grid">
        <div class="box"><p class="muted">Участник</p><strong>${student?.displayName ?? '—'}</strong><p class="muted">${student?.email ?? ''}</p></div>
        <div class="box"><p class="muted">Изпит</p><strong>${exam?.title ?? '—'}</strong><p class="muted">вариант ${a.variant}</p></div>
        <div class="box"><p class="muted">Период</p><strong>${fmtDateTime(a.startedAt)}</strong><p class="muted">до ${fmtDateTime(a.submittedAt)}</p></div>
      </div>
      <h2>Регистрирани събития (${violationsOf(a).length})</h2>
      <table><thead><tr><th>Време</th><th>Събитие</th><th>Описание</th><th>Тежест</th></tr></thead><tbody>
      ${violationsOf(a)
        .map(
          (v) =>
            `<tr><td>${fmtDateTime(v.at)}</td><td>${VIOLATION_LABELS[v.kind]}</td><td>${v.detail}</td><td>${v.severity}</td></tr>`,
        )
        .join('')}
      </tbody></table>
      <h2>Заключение</h2>
      <p class="muted">Общ брой смени на таб: ${a.tabSwitches}. Индекс на риск: ${a.riskScore}/100 (${riskLabel(a.riskScore)}).
      Докладът е информативен и подлежи на човешка преценка от изпитна комисия съгласно чл. 22 от GDPR.</p>`,
    )
  }

  const exportAll = () => {
    const rows = monitored.map((a) => ({
      student: maps.userById.get(a.userId)?.displayName,
      email: maps.userById.get(a.userId)?.email,
      exam: maps.examById.get(a.examId)?.title,
      violations: a.violations.length,
      tabSwitches: a.tabSwitches,
      risk: a.riskScore,
      level: riskLabel(a.riskScore),
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
    }))
    const header = Object.keys(rows[0] ?? {})
    const csv = [
      header.join(','),
      ...rows.map((r) => header.map((h) => JSON.stringify((r as Record<string, unknown>)[h] ?? '')).join(',')),
    ].join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'integrity-report.csv'
    link.click()
    toast('Докладът е експортиран')
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Сигурност"
        title="Контрол и сигурност на изпитите"
        subtitle="Идентификация, засичане на смяна на табове, логове на действията, доклади за нарушения и проверка за плагиатство."
        actions={
          <>
            <Button variant="outline" onClick={exportAll} disabled={!monitored.length}>
              <Download className="h-4 w-4" /> Експорт
            </Button>
            <Badge tone="green" dot>
              GDPR-съобразен режим
            </Badge>
          </>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Наблюдавани опити" value={attempts.data.length} icon={<ShieldCheck className="h-4 w-4" />} />
        <Stat label="Регистрирани събития" value={allViolations.length} icon={<AlertTriangle className="h-4 w-4" />} tone="amber" />
        <Stat label="Висок риск" value={highRisk} icon={<FileWarning className="h-4 w-4" />} tone="red" />
        <Stat label="Чисти опити" value={clean} icon={<ShieldCheck className="h-4 w-4" />} tone="green" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <Card>
          <CardHead
            title="Доклади за нарушения"
            subtitle="Опити с регистрирана подозрителна активност"
            action={
              <div className="flex gap-2">
                <Select value={examFilter} onChange={(e) => setExamFilter(e.target.value)} className="w-auto">
                  <option value="all">Всички изпити</option>
                  {exams.data.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </Select>
                <Select value={severity} onChange={(e) => setSeverity(e.target.value as never)} className="w-auto">
                  <option value="all">Всяка тежест</option>
                  <option value="high">Висока</option>
                  <option value="medium">Средна</option>
                  <option value="low">Ниска</option>
                </Select>
              </div>
            }
          />
          {monitored.length === 0 ? (
            <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="Няма нарушения" description="Всички опити са с чист статус." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50/70">
                  <tr>
                    <th className="th">Участник</th>
                    <th className="th">Изпит</th>
                    <th className="th">Събития</th>
                    <th className="th">Смени на таб</th>
                    <th className="th">Риск</th>
                    <th className="th">Последно</th>
                    <th className="th text-right">Доклад</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monitored.slice(0, 60).map((a) => (
                    <tr key={a.id} className="row-hover">
                      <td className="td">
                        <p className="font-medium text-slate-900">{maps.userById.get(a.userId)?.displayName ?? '—'}</p>
                        <p className="text-[11px] text-slate-500">{maps.userById.get(a.userId)?.email}</p>
                      </td>
                      <td className="td max-w-[180px] truncate text-[12.5px]">{maps.examById.get(a.examId)?.title}</td>
                      <td className="td">
                        <div className="flex flex-wrap gap-1">
                          {[...new Set(violationsOf(a).map((v) => v.kind))].slice(0, 2).map((k) => (
                            <span key={k} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                              {VIOLATION_LABELS[k]}
                            </span>
                          ))}
                          {violationsOf(a).length > 2 && <span className="text-[10px] text-slate-400">+{violationsOf(a).length - 2}</span>}
                        </div>
                      </td>
                      <td className="td text-[12.5px]">{a.tabSwitches}</td>
                      <td className="td">
                        <div className="flex items-center gap-1.5">
                          <Progress value={a.riskScore} tone={a.riskScore >= 60 ? 'red' : a.riskScore >= 30 ? 'amber' : 'green'} className="w-14" />
                          <Badge tone={riskTone(a.riskScore) as never}>{a.riskScore}</Badge>
                        </div>
                      </td>
                      <td className="td whitespace-nowrap text-[11.5px] text-slate-500">
                        {relativeTime(a.violations[a.violations.length - 1]?.at)}
                      </td>
                      <td className="td text-right">
                        <Button size="sm" variant="outline" onClick={() => printReport(a)}>
                          <Printer className="h-3.5 w-3.5" /> PDF
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHead title="Видове събития" subtitle="Разпределение по тип" />
            <div className="space-y-2 p-4">
              {byKind.length === 0 && <p className="text-[12px] text-slate-500">Няма данни.</p>}
              {byKind.map(([kind, n]) => (
                <div key={kind}>
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-slate-600">{VIOLATION_LABELS[kind as keyof typeof VIOLATION_LABELS] ?? kind}</span>
                    <span className="font-medium text-slate-800">{n}</span>
                  </div>
                  <Progress value={(n / Math.max(1, allViolations.length)) * 100} className="mt-1" />
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHead title="Настройки за наблюдение" />
            <div className="space-y-1 p-4">
              <Switch
                checked={videoOn}
                onChange={(v) => {
                  setVideoOn(v)
                  toast(v ? 'Видео наблюдението е активирано за нови изпити' : 'Видео наблюдението е изключено', 'info')
                }}
                label="Видео наблюдение"
                description="Изисква изрично съгласие и се активира само при изпити с висока сигурност."
              />
              <div className="mt-2 flex items-start gap-2 rounded-lg bg-slate-50 p-2.5">
                <Video className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Видеото не се записва по подразбиране. При активиране се съхранява 30 дни и се достъпва само от
                  упълномощен квестор.
                </p>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="GDPR и пропорционалност" action={<Lock className="h-3.5 w-3.5 text-slate-400" />} />
            <div className="space-y-2 p-4 text-[11.5px] leading-relaxed text-slate-600">
              <p>
                <strong className="text-slate-800">Правно основание:</strong> легитимен интерес (чл. 6, ал. 1, б. „е“)
                за гарантиране на честността на изпита, с предварително уведомяване на участниците.
              </p>
              <p>
                <strong className="text-slate-800">Минимизация:</strong> записват се само технически събития — тип,
                време и тежест. Без съдържание на отговори и без биометрични данни.
              </p>
              <p>
                <strong className="text-slate-800">Съхранение:</strong> {org?.settings.gdprRetentionDays ?? 365} дни,
                след което се анонимизират автоматично.
              </p>
              <p>
                <strong className="text-slate-800">Права:</strong> достъп, коригиране, изтриване и възражение — чрез
                администратора на организацията.
              </p>
              <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                Автоматичните сигнали не заместват човешка оценка (чл. 22). Всеки доклад се преглежда от комисия.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
