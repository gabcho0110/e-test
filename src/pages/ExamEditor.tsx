import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  ClipboardList,
  Eye,
  Layers,
  Lock,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { ownsExam } from '../lib/roles'
import { statusForWindow } from '../lib/exams'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { buildVariantItems } from '../lib/grading'
import { fmtDateTime, toLocalInput, fromLocalInput } from '../lib/utils'
import {
  Badge,
  Button,
  Card,
  CardHead,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Switch,
  Textarea,
  useToast,
} from '../components/ui'
import { DIFFICULTY_LABELS, QUESTION_TYPE_LABELS, type Exam, type GradingScale } from '../types'
import { cn } from '../lib/utils'

const defaults = (orgId: string, subjectId: string, scaleId: string): Exam => {
  const now = new Date()
  return {
    id: '',
    orgId,
    title: '',
    subjectId,
    description: '',
    instructions: '',
    mode: 'fixed',
    items: [],
    poolQuestionIds: [],
    poolCount: 10,
    variants: 1,
    durationMin: 45,
    opensAt: now.toISOString(),
    closesAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
    passScore: 60,
    maxAttempts: 1,
    scaleId,
    groupIds: [],
    settings: {
      fullscreen: true,
      proctoring: true,
      tabSwitchLimit: 3,
      requireCamera: false,
      showResults: 'immediately',
      reviewAllowed: true,
      shuffleOptions: true,
      autoSave: true,
      resumeSession: true,
      partialCredit: true,
      plagiarismCheck: false,
    },
    status: 'draft',
    createdAt: now.toISOString(),
    createdBy: '',
  }
}

export default function ExamEditor() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { session, org } = useAuth()
  const { questions, subjects, groups, scales } = useOrgContext()
  const [draft, setDraft] = useState<Exam | null>(null)
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'content' | 'settings' | 'security'>('content')
  const [preview, setPreview] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!examId) {
      const scaleId = org?.settings.defaultScaleId ?? scales.data[0]?.id ?? ''
      setDraft(defaults(session!.orgId, subjects.data[0]?.id ?? '', scaleId))
      return
    }
    db.get<Exam>('exams', examId).then((e) => {
      if (!e) {
        toast('Изпитът не е намерен или нямате достъп до него', 'error')
        navigate('/exams')
        return
      }
      if (!ownsExam(e, session)) {
        toast('Можете да редактирате само своите изпити', 'error')
        navigate('/exams')
        return
      }
      setDraft(e)
    })
  }, [examId, session, org?.settings.defaultScaleId, subjects.data, scales.data])

  const filteredQuestions = useMemo(() => {
    if (!draft) return []
    return questions.data
      .filter((x) => x.subjectId === draft.subjectId)
      .filter((x) => !q.trim() || x.text.toLowerCase().includes(q.toLowerCase()) || x.tags.some((t) => t.includes(q.toLowerCase())))
  }, [questions.data, draft?.subjectId, q])

  if (!draft) {
    return (
      <div className="py-20 text-center text-sm text-slate-500">Зареждане…</div>
    )
  }

  const set = (patch: Partial<Exam>) => setDraft({ ...draft, ...patch })
  const setSettings = (patch: Partial<Exam['settings']>) => setDraft({ ...draft, settings: { ...draft.settings, ...patch } })

  const selectedIds = draft.mode === 'fixed' ? draft.items.map((i) => i.questionId) : draft.poolQuestionIds
  const toggleQuestion = (id: string) => {
    const q = questions.data.find((x) => x.id === id)
    if (!q) return
    if (draft.mode === 'fixed') {
      const exists = draft.items.find((i) => i.questionId === id)
      set({
        items: exists
          ? draft.items.filter((i) => i.questionId !== id)
          : [...draft.items, { questionId: id, points: q.points, order: draft.items.length }],
      })
    } else {
      set({
        poolQuestionIds: draft.poolQuestionIds.includes(id)
          ? draft.poolQuestionIds.filter((x) => x !== id)
          : [...draft.poolQuestionIds, id],
      })
    }
  }

  const totalPoints =
    draft.mode === 'fixed'
      ? draft.items.reduce((s, i) => s + i.points, 0)
      : draft.poolQuestionIds
          .map((id) => questions.data.find((x) => x.id === id)?.points ?? 0)
          .sort((a, b) => b - a)
          .slice(0, draft.poolCount)
          .reduce((s, p) => s + p, 0)

  const itemCount = draft.mode === 'fixed' ? draft.items.length : draft.poolCount

  const save = async (status?: Exam['status']) => {
    setSaving(true)
    try {
      const payload: Exam = {
        ...draft,
        status:
          status === 'active'
            ? statusForWindow(draft.opensAt, draft.closesAt)
            : status ?? draft.status,
        createdBy: draft.createdBy || session!.uid,
        items: draft.items.map((i, idx) => ({ ...i, order: idx })),
      }
      if (payload.id) {
        await db.update('exams', payload.id, { ...payload })
      } else {
        const id = newId('e')
        payload.id = id
        await db.create('exams', { ...payload })
      }
      // bump usage counters
      for (const id of selectedIds) {
        const qq = questions.data.find((x) => x.id === id)
        if (qq) await db.update('questions', id, { usageCount: (qq.usageCount ?? 0) + 1 })
      }
      toast(status === 'active' ? 'Изпитът е публикуван' : 'Изпитът е записан')
      navigate('/exams')
    } catch {
      toast('Грешка при запис', 'error')
    } finally {
      setSaving(false)
    }
  }

  const scale: GradingScale | undefined = scales.data.find((s) => s.id === draft.scaleId)
  const valid = draft.title.trim().length > 2 && itemCount > 0 && draft.groupIds.length > 0

  return (
    <div>
      <div className="mb-4">
        <button onClick={() => navigate('/exams')} className="mb-3 flex items-center gap-1.5 text-[12.5px] text-slate-500 hover:text-slate-800">
          <ArrowLeft className="h-3.5 w-3.5" /> Назад към изпитите
        </button>
        <PageHeader
          title={draft.id ? 'Редакция на изпит' : 'Нов изпит'}
          subtitle="Изберете въпроси, задайте време, правила за оценяване и групи."
          actions={
            <>
              <Button variant="outline" onClick={() => setPreview(true)}>
                <Eye className="h-4 w-4" /> Преглед
              </Button>
              <Button variant="outline" onClick={() => save()} loading={saving}>
                <Save className="h-4 w-4" /> Запази
              </Button>
              <Button onClick={() => save('active')} disabled={!valid}>
                <Sparkles className="h-4 w-4" /> Публикувай
              </Button>
            </>
          }
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHead title="Основни данни" subtitle="Заглавие, предмет и инструкции за участниците" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Заглавие" required className="sm:col-span-2">
                <Input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="Бази данни · семестриален изпит" />
              </Field>
              <Field label="Предмет">
                <Select value={draft.subjectId} onChange={(e) => set({ subjectId: e.target.value, items: [], poolQuestionIds: [] })}>
                  {subjects.data.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Скала за оценяване">
                <Select value={draft.scaleId} onChange={(e) => set({ scaleId: e.target.value })}>
                  {scales.data.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Кратко описание" className="sm:col-span-2">
                <Input value={draft.description} onChange={(e) => set({ description: e.target.value })} />
              </Field>
              <Field label="Инструкции към участниците" className="sm:col-span-2">
                <Textarea
                  value={draft.instructions}
                  onChange={(e) => set({ instructions: e.target.value })}
                  placeholder="Време 60 минути. Отговорете на всички въпроси…"
                />
              </Field>
            </div>
          </Card>

          <Card>
            <div className="flex gap-1 border-b border-slate-100 px-4 pt-1">
              {(
                [
                  { id: 'content', label: 'Въпроси', icon: Layers },
                  { id: 'settings', label: 'Време и правила', icon: Settings2 },
                  { id: 'security', label: 'Сигурност', icon: ShieldCheck },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium transition',
                    tab === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
                  )}
                >
                  <t.icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'content' && (
              <div className="p-4">
                <div className="mb-3 flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'fixed', label: 'Ръчно избрани въпроси', desc: 'Еднакъв набор за всички' },
                      { id: 'pool', label: 'Случаен избор от банката', desc: 'Различни варианти' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => set({ mode: m.id })}
                      className={cn(
                        'flex-1 rounded-lg border p-3 text-left transition',
                        draft.mode === m.id ? 'border-brand-500 bg-brand-50/50 ring-1 ring-brand-500' : 'border-slate-200 hover:border-slate-300',
                      )}
                    >
                      <p className="text-[12.5px] font-medium text-slate-900">{m.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{m.desc}</p>
                    </button>
                  ))}
                </div>

                {draft.mode === 'pool' && (
                  <div className="mb-3 grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3">
                    <Field label="Въпроси във всеки вариант">
                      <Input
                        type="number"
                        min={1}
                        max={draft.poolQuestionIds.length || 1}
                        value={draft.poolCount}
                        onChange={(e) => set({ poolCount: Number(e.target.value) })}
                      />
                    </Field>
                    <Field label="Брой варианти">
                      <Input type="number" min={1} max={10} value={draft.variants} onChange={(e) => set({ variants: Number(e.target.value) })} />
                    </Field>
                  </div>
                )}

                <div className="mb-2 flex items-center justify-between gap-2">
                  <SearchInput value={q} onChange={setQ} placeholder="Търсене във въпросите…" className="w-full sm:w-64" />
                  <span className="shrink-0 text-[11.5px] text-slate-500">{selectedIds.length} избрани</span>
                </div>

                <div className="max-h-[420px] overflow-y-auto rounded-lg border border-slate-200">
                  {filteredQuestions.length === 0 ? (
                    <EmptyState title="Няма въпроси за този предмет" description="Добавете въпроси в банката или сменете предмета." />
                  ) : (
                    filteredQuestions.map((item) => {
                      const checked = selectedIds.includes(item.id)
                      return (
                        <button
                          key={item.id}
                          onClick={() => toggleQuestion(item.id)}
                          className={cn(
                            'flex w-full items-start gap-2.5 border-b border-slate-100 px-3 py-2.5 text-left transition last:border-0',
                            checked ? 'bg-brand-50/50' : 'hover:bg-slate-50',
                          )}
                        >
                          <span
                            className={cn(
                              'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border',
                              checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white',
                            )}
                          >
                            {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 text-[12.5px] text-slate-800">{item.text}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] text-slate-500">
                              <span>{QUESTION_TYPE_LABELS[item.type]}</span>
                              <span>· {DIFFICULTY_LABELS[item.difficulty]}</span>
                              <span>· {item.points} т.</span>
                              {item.tags.slice(0, 2).map((t) => (
                                <span key={t} className="rounded bg-slate-100 px-1 py-0.5">
                                  #{t}
                                </span>
                              ))}
                            </span>
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )}

            {tab === 'settings' && (
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                <Field label="Продължителност (мин)">
                  <Input type="number" min={5} value={draft.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })} />
                </Field>
                <Field label="Максимум опити">
                  <Input type="number" min={1} value={draft.maxAttempts} onChange={(e) => set({ maxAttempts: Number(e.target.value) })} />
                </Field>
                <Field label="Отваря се на">
                  <Input type="datetime-local" value={toLocalInput(draft.opensAt)} onChange={(e) => set({ opensAt: fromLocalInput(e.target.value) })} />
                </Field>
                <Field label="Затваря се на">
                  <Input type="datetime-local" value={toLocalInput(draft.closesAt)} onChange={(e) => set({ closesAt: fromLocalInput(e.target.value) })} />
                </Field>
                <Field label="Минимален резултат за успех (%)">
                  <Input type="number" min={0} max={100} value={draft.passScore} onChange={(e) => set({ passScore: Number(e.target.value) })} />
                </Field>
                <Field label="Брой варианти">
                  <Input type="number" min={1} max={10} value={draft.variants} onChange={(e) => set({ variants: Number(e.target.value) })} />
                </Field>
                <Field label="Зададен за групи" required className="sm:col-span-2">
                  <div className="grid gap-1.5 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
                    {groups.data.map((g) => (
                      <Checkbox
                        key={g.id}
                        checked={draft.groupIds.includes(g.id)}
                        onChange={(v) => set({ groupIds: v ? [...draft.groupIds, g.id] : draft.groupIds.filter((x) => x !== g.id) })}
                        label={
                          <span className="text-[12.5px]">
                            {g.name}
                            <span className="ml-1 text-[10.5px] text-slate-400">
                              {g.teacherIds.length ? '' : ''}
                            </span>
                          </span>
                        }
                      />
                    ))}
                    {groups.data.length === 0 && <p className="text-[12px] text-slate-400">Няма групи — създайте в „Потребители и роли“.</p>}
                  </div>
                </Field>
                <div className="sm:col-span-2 space-y-1 border-t border-slate-100 pt-2">
                  <Switch checked={draft.settings.shuffleOptions} onChange={(v) => setSettings({ shuffleOptions: v })} label="Разбъркване на отговорите" description="Различна подредба при всеки вариант." />
                  <Switch checked={draft.settings.partialCredit} onChange={(v) => setSettings({ partialCredit: v })} label="Частично точкуване" description="При въпроси с няколко верни отговора." />
                  <Switch checked={draft.settings.autoSave} onChange={(v) => setSettings({ autoSave: v })} label="Автоматично запазване" />
                  <Switch checked={draft.settings.resumeSession} onChange={(v) => setSettings({ resumeSession: v })} label="Възстановяване на сесия" description="При прекъсване на интернет." />
                  <Switch checked={draft.settings.reviewAllowed} onChange={(v) => setSettings({ reviewAllowed: v })} label="Преглед на отговорите след предаване" />
                </div>
                <Field label="Кога се показват резултатите" className="sm:col-span-2">
                  <Select value={draft.settings.showResults} onChange={(e) => setSettings({ showResults: e.target.value as never })}>
                    <option value="immediately">Веднага след предаване</option>
                    <option value="after_close">След затваряне на изпита</option>
                    <option value="manual">Ръчно от преподавател</option>
                  </Select>
                </Field>
              </div>
            )}

            {tab === 'security' && (
              <div className="p-4">
                <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11.5px] text-amber-800">
                  Пропорционални мерки по GDPR: уведомете участниците какво се наблюдава преди началото на изпита.
                </div>
                <div className="space-y-1">
                  <Switch checked={draft.settings.fullscreen} onChange={(v) => setSettings({ fullscreen: v })} label="Пълноекранен режим" description="Изходът се регистрира като нарушение." />
                  <Switch checked={draft.settings.proctoring} onChange={(v) => setSettings({ proctoring: v })} label="Прокторинг (смяна на таб / фокус)" description="Засичане и логване на събития." />
                  <Switch checked={draft.settings.requireCamera} onChange={(v) => setSettings({ requireCamera: v })} label="Изискване на камера" description="Само за изпити с висока сигурност." />
                  <Switch checked={draft.settings.plagiarismCheck} onChange={(v) => setSettings({ plagiarismCheck: v })} label="Проверка за плагиатство" description="Сравнява отворените отговори." />
                </div>
                <Field label="Допустим брой смени на таб преди флагване" className="mt-3 max-w-xs">
                  <Input
                    type="number"
                    min={0}
                    max={20}
                    value={draft.settings.tabSwitchLimit}
                    onChange={(e) => setSettings({ tabSwitchLimit: Number(e.target.value) })}
                  />
                </Field>
                <div className="mt-4 rounded-lg bg-slate-50 p-3 text-[11.5px] text-slate-600">
                  <p className="font-medium text-slate-700">Какво се записва</p>
                  <ul className="mt-1 list-inside list-disc space-y-0.5">
                    <li>време на всяко събитие и вид на нарушението</li>
                    <li>рисков индекс на опита (0–100)</li>
                    <li>устройство и IP (за одит)</li>
                  </ul>
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* summary */}
        <div className="space-y-4">
          <Card className="sticky top-20">
            <CardHead title="Обобщение" subtitle="Актуализира се в реално време" />
            <div className="space-y-2.5 p-4 text-[12.5px]">
              {[
                ['Въпроси', `${itemCount}`],
                ['Общо точки', `${totalPoints}`],
                ['Продължителност', `${draft.durationMin} мин`],
                ['Опити', `${draft.maxAttempts}`],
                ['Минимален успех', `${draft.passScore}%`],
                ['Варианти', `${draft.variants}`],
                ['Скала', scale?.name ?? '—'],
                ['Групи', `${draft.groupIds.length}`],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between border-b border-slate-50 pb-2 last:border-0">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-medium text-slate-800">{v}</span>
                </div>
              ))}
              <div className="pt-1">
                <p className="mb-1 text-[11px] text-slate-500">Отваря се</p>
                <p className="font-medium text-slate-800">{fmtDateTime(draft.opensAt)}</p>
                <p className="mb-1 mt-2 text-[11px] text-slate-500">Затваря се</p>
                <p className="font-medium text-slate-800">{fmtDateTime(draft.closesAt)}</p>
              </div>
              {!valid && (
                <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
                  За публикуване са нужни заглавие, поне един въпрос и поне една група.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHead title="Правила за оценяване" />
            <div className="p-4">
              <div className="space-y-1.5">
                {(scale?.bands ?? []).map((b) => (
                  <div key={b.label} className="flex items-center justify-between text-[11.5px]">
                    <span className="text-slate-500">
                      {b.min}–{b.max}%
                    </span>
                    <span className="font-medium text-slate-800">{b.label}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500">
                <Lock className="h-3 w-3" /> Скалата се задава в Настройки → Оценяване
              </p>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={preview}
        onClose={() => setPreview(false)}
        title="Преглед на изпита"
        subtitle="Така ще изглежда изпитът за участниците."
        size="lg"
      >
        <div className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-4">
            <h3 className="text-base font-semibold text-slate-900">{draft.title || 'Без заглавие'}</h3>
            <p className="mt-1 text-[12.5px] text-slate-600">{draft.description}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
              <Badge tone="blue">{draft.durationMin} минути</Badge>
              <Badge tone="slate">{itemCount} въпроса</Badge>
              <Badge tone="slate">{totalPoints} точки</Badge>
              <Badge tone="amber">мин. {draft.passScore}%</Badge>
              <Badge tone="violet">{draft.maxAttempts} опита</Badge>
            </div>
            {draft.instructions && <p className="mt-2 whitespace-pre-line text-[12px] text-slate-600">{draft.instructions}</p>}
          </div>
          <div className="space-y-2">
            {(draft.mode === 'fixed'
              ? draft.items.map((i) => questions.data.find((x) => x.id === i.questionId))
              : buildVariantItems(draft, questions.data, 1).map((i) => questions.data.find((x) => x.id === i.questionId))
            )
              .filter(Boolean)
              .slice(0, 8)
              .map((item, idx) => (
                <div key={item!.id} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-[12.5px] text-slate-800">
                    <span className="mr-1.5 font-semibold text-slate-400">{idx + 1}.</span>
                    {item!.text}
                  </p>
                  {item!.options.length > 0 && (
                    <div className="mt-1.5 grid gap-1 sm:grid-cols-2">
                      {item!.options.map((o) => (
                        <span key={o.id} className="flex items-center gap-1.5 text-[11.5px] text-slate-600">
                          <span className="grid h-3.5 w-3.5 place-items-center rounded-full border border-slate-300" />
                          {o.text}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
          <p className="flex items-center gap-1.5 text-[11.5px] text-slate-500">
            <ClipboardList className="h-3.5 w-3.5" /> Пълният списък се вижда в изпитната зала.
          </p>
        </div>
      </Modal>
    </div>
  )
}
