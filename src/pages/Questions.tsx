import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  Copy,
  Download,
  FileUp,
  Filter,
  HelpCircle,
  Image as ImageIcon,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useAuth, can } from '../lib/auth'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { DIFFICULTY_LABELS, QUESTION_TYPE_LABELS, type Question, type QuestionType } from '../types'
import { downloadCsv, download, parseCsv, fmtDate } from '../lib/utils'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Textarea,
  useToast,
} from '../components/ui'
import { cn } from '../lib/utils'

const emptyQuestion = (orgId: string, subjectId: string): Question => ({
  id: '',
  orgId,
  subjectId,
  type: 'single',
  text: '',
  media: [],
  options: [
    { id: newId('opt'), text: '', correct: true },
    { id: newId('opt'), text: '', correct: false },
    { id: newId('opt'), text: '', correct: false },
    { id: newId('opt'), text: '', correct: false },
  ],
  acceptedKeywords: [],
  points: 3,
  difficulty: 3,
  tags: [],
  createdAt: new Date().toISOString(),
  createdBy: '',
  usageCount: 0,
})

export default function Questions() {
  const { session } = useAuth()
  const { questions, subjects } = useOrgContext()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState<'all' | QuestionType>('all')
  const [diffFilter, setDiffFilter] = useState('all')
  const [editing, setEditing] = useState<Question | null>(null)
  const [deleting, setDeleting] = useState<Question | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const canManage = can(session?.roles, 'author')

  const filtered = useMemo(() => {
    let list = questions.data
    if (subjectFilter !== 'all') list = list.filter((x) => x.subjectId === subjectFilter)
    if (typeFilter !== 'all') list = list.filter((x) => x.type === typeFilter)
    if (diffFilter !== 'all') list = list.filter((x) => x.difficulty === Number(diffFilter))
    if (q.trim()) {
      const s = q.toLowerCase()
      list = list.filter((x) => x.text.toLowerCase().includes(s) || x.tags.some((t) => t.toLowerCase().includes(s)))
    }
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [questions.data, subjectFilter, typeFilter, diffFilter, q])

  const save = async (x: Question) => {
    const payload = { ...x, createdBy: x.createdBy || session!.uid }
    if (x.id) await db.update('questions', x.id, { ...payload })
    else await db.create('questions', { ...payload, id: newId('q') })
    toast('Въпросът е запазен')
    setEditing(null)
  }

  const duplicate = async (x: Question) => {
    const { id, ...rest } = x
    await db.create('questions', { ...rest, id: newId('q'), text: `${x.text} (копие)`, usageCount: 0 })
    toast('Въпросът е копиран')
  }

  const exportJson = () => {
    download(`questions-${Date.now()}.json`, JSON.stringify(filtered, null, 2), 'application/json')
    toast(`Експортирани ${filtered.length} въпроса (JSON)`)
  }

  const exportCsv = () => {
    downloadCsv(
      `questions-${Date.now()}.csv`,
      filtered.map((x) => ({
        subject_code: subjects.data.find((s) => s.id === x.subjectId)?.code ?? '',
        type: x.type,
        text: x.text,
        option1: x.options[0]?.text ?? '',
        option2: x.options[1]?.text ?? '',
        option3: x.options[2]?.text ?? '',
        option4: x.options[3]?.text ?? '',
        correct: x.options.map((o, i) => (o.correct ? i + 1 : null)).filter(Boolean).join('|'),
        points: x.points,
        difficulty: x.difficulty,
        tags: x.tags.join('|'),
        keywords: x.acceptedKeywords.join('|'),
      })),
    )
    toast(`Експортирани ${filtered.length} въпроса (CSV)`)
  }

  const runImport = async () => {
    const text = importText.trim()
    if (!text) return
    let rows: Question[] = []
    try {
      if (text.startsWith('[') || text.startsWith('{')) {
        const parsed = JSON.parse(text)
        rows = (Array.isArray(parsed) ? parsed : [parsed]).map((r: Partial<Question>) => ({
          ...emptyQuestion(session!.orgId, r.subjectId ?? subjects.data[0]?.id ?? ''),
          ...r,
          id: newId('q'),
          orgId: session!.orgId,
          options: (r.options ?? []).map((o) => ({ id: o.id || newId('opt'), text: o.text, correct: !!o.correct })),
        }))
      } else {
        rows = parseCsv(text).map((r) => {
          const subject = subjects.data.find((s) => s.code === r.subject_code) ?? subjects.data[0]
          const correctIdx = (r.correct ?? '').split('|').map((n) => Number(n) - 1).filter((n) => n >= 0)
          const opts = [r.option1, r.option2, r.option3, r.option4]
            .map((t, i) => ({ id: newId('opt'), text: t ?? '', correct: correctIdx.includes(i) }))
            .filter((o) => o.text)
          return {
            ...emptyQuestion(session!.orgId, subject?.id ?? ''),
            id: newId('q'),
            type: (r.type as QuestionType) || 'single',
            text: r.text,
            options: opts,
            points: Number(r.points) || 3,
            difficulty: (Number(r.difficulty) || 3) as Question['difficulty'],
            tags: (r.tags ?? '').split('|').filter(Boolean),
            acceptedKeywords: (r.keywords ?? '').split('|').filter(Boolean),
          }
        })
      }
    } catch {
      return toast('Невалиден формат на файла', 'error')
    }
    if (!rows.length) return toast('Няма открити въпроси', 'error')
    await db.bulkCreate('questions', rows)
    toast(`Импортирани ${rows.length} въпроса`)
    setImportOpen(false)
    setImportText('')
  }

  return (
    <div>
      <PageHeader
        breadcrumb="Учебно съдържание"
        title="Банка с въпроси"
        subtitle="Неограничен брой въпроси с медия, нива на трудност, тагове и импорт/експорт."
        actions={
          canManage && (
            <>
              <Link to="/ai">
                <Button variant="subtle">
                  <Sparkles className="h-4 w-4" /> AI генератор
                </Button>
              </Link>
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" /> Импорт
              </Button>
              <Button variant="outline" onClick={exportJson}>
                <Download className="h-4 w-4" /> Експорт
              </Button>
              <Button onClick={() => setEditing(emptyQuestion(session!.orgId, subjects.data[0]?.id ?? ''))}>
                <Plus className="h-4 w-4" /> Нов въпрос
              </Button>
            </>
          )
        }
      />

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Търсене в текста или таговете…" className="w-full sm:w-72" />
          <Select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} className="w-auto">
            <option value="all">Всички предмети</option>
            {subjects.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as never)} className="w-auto">
            <option value="all">Всички типове</option>
            {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
          <Select value={diffFilter} onChange={(e) => setDiffFilter(e.target.value)} className="w-auto">
            <option value="all">Всяка трудност</option>
            {[1, 2, 3, 4, 5].map((d) => (
              <option key={d} value={d}>
                {DIFFICULTY_LABELS[d]}
              </option>
            ))}
          </Select>
          <div className="ml-auto flex items-center gap-1.5 text-[12px] text-slate-500">
            <Filter className="h-3.5 w-3.5" /> {filtered.length} от {questions.data.length}
          </div>
        </div>
      </Card>

      <Card>
        {filtered.length === 0 ? (
          <EmptyState
            icon={<HelpCircle className="h-5 w-5" />}
            title="Няма въпроси"
            description="Добавете въпрос ръчно, импортирайте файл или генерирайте с AI."
            action={canManage && <Button onClick={() => setEditing(emptyQuestion(session!.orgId, subjects.data[0]?.id ?? ''))}>Нов въпрос</Button>}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((x) => (
              <div key={x.id} className="group flex gap-3 px-4 py-3.5 transition hover:bg-slate-50/60">
                <div className="mt-0.5 flex w-16 shrink-0 flex-col items-center gap-1">
                  <Badge tone={x.type === 'open' ? 'violet' : x.type === 'multiple' ? 'blue' : 'slate'}>
                    {x.type === 'open' ? 'Отворен' : x.type === 'multiple' ? 'Множ.' : x.type === 'truefalse' ? 'В/Н' : x.type === 'numeric' ? 'Число' : 'Един'}
                  </Badge>
                  <span className="text-[10.5px] font-medium text-slate-400">{x.points} т.</span>
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] leading-snug text-slate-800">{x.text}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-600">{subjects.data.find((s) => s.id === x.subjectId)?.name ?? '—'}</span>
                    <span className="flex items-center gap-0.5">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <span key={i} className={cn('h-1.5 w-1.5 rounded-full', i < x.difficulty ? 'bg-amber-400' : 'bg-slate-200')} />
                      ))}
                    </span>
                    {x.media.length > 0 && (
                      <span className="flex items-center gap-1 text-slate-400">
                        <ImageIcon className="h-3 w-3" /> {x.media.length}
                      </span>
                    )}
                    {x.tags.slice(0, 3).map((t) => (
                      <span key={t} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-600">
                        #{t}
                      </span>
                    ))}
                    {x.usageCount > 0 && <span className="text-slate-400">използван {x.usageCount}×</span>}
                    {x.aiGenerated && <Badge tone="violet">AI</Badge>}
                  </div>
                </div>

                {canManage && (
                  <div className="flex shrink-0 items-start gap-0.5 opacity-0 transition group-hover:opacity-100">
                    <IconButton label="Редакция" onClick={() => setEditing(x)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton label="Копирай" onClick={() => duplicate(x)}>
                      <Copy className="h-3.5 w-3.5" />
                    </IconButton>
                    <IconButton label="Изтрий" className="hover:bg-rose-50 hover:text-rose-600" onClick={() => setDeleting(x)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <QuestionEditor
        question={editing}
        subjects={subjects.data}
        onClose={() => setEditing(null)}
        onSave={save}
      />

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Импорт на въпроси"
        subtitle="JSON масив или CSV (subject_code, type, text, option1…4, correct, points, difficulty, tags, keywords)"
        footer={
          <>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Отказ
            </Button>
            <Button onClick={runImport} disabled={!importText.trim()}>
              Импортирай
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <FileUp className="h-3.5 w-3.5" /> Избери файл (.json / .csv)
            </Button>
            <Button variant="ghost" size="sm" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" /> Изтегли шаблон
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.csv,text/csv,application/json"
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
            className="field min-h-[240px] font-mono text-[11.5px]"
            placeholder='[{"type":"single","text":"…","options":[{"text":"A","correct":true}]}]'
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="Изтриване на въпрос"
        danger
        message="Въпросът ще бъде премахнат от банката. Съществуващите изпити запазват snapshot на въпросите си."
        confirmLabel="Изтрий"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (deleting) await db.remove('questions', deleting.id)
          setDeleting(null)
          toast('Въпросът е изтрит')
        }}
      />
    </div>
  )
}

// ── editor ──────────────────────────────────────────────────────────────────

function QuestionEditor({
  question,
  subjects,
  onClose,
  onSave,
}: {
  question: Question | null
  subjects: { id: string; name: string }[]
  onClose: () => void
  onSave: (q: Question) => void
}) {
  const [draft, setDraft] = useState<Question | null>(question)
  const [tagInput, setTagInput] = useState('')
  const [keywordInput, setKeywordInput] = useState('')
  const [mediaUrl, setMediaUrl] = useState('')

  // reset draft when a different question is opened
  const [lastId, setLastId] = useState<string | null>(question?.id ?? null)
  if (question && (question.id !== lastId || (!question.id && lastId !== 'new'))) {
    setDraft(question)
    setLastId(question.id || 'new')
  }
  if (!question && draft) setDraft(null)

  if (!question || !draft) return null

  const set = (patch: Partial<Question>) => setDraft({ ...draft, ...patch })

  const setType = (type: QuestionType) => {
    if (type === 'truefalse') {
      set({
        type,
        options: [
          { id: newId('opt'), text: 'Вярно', correct: true },
          { id: newId('opt'), text: 'Невярно', correct: false },
        ],
      })
    } else if (type === 'open' || type === 'numeric') {
      set({ type, options: [] })
    } else if (draft.options.length < 2) {
      set({
        type,
        options: [
          { id: newId('opt'), text: '', correct: true },
          { id: newId('opt'), text: '', correct: false },
        ],
      })
    } else set({ type })
  }

  const toggleCorrect = (id: string) => {
    if (draft.type === 'multiple') {
      set({ options: draft.options.map((o) => (o.id === id ? { ...o, correct: !o.correct } : o)) })
    } else {
      set({ options: draft.options.map((o) => ({ ...o, correct: o.id === id })) })
    }
  }

  const valid =
    draft.text.trim().length > 3 &&
    (draft.type === 'open' || draft.type === 'numeric' || (draft.options.length >= 2 && draft.options.some((o) => o.correct)))

  return (
    <Modal
      open
      onClose={onClose}
      title={question.id ? 'Редакция на въпрос' : 'Нов въпрос'}
      subtitle="Затворените въпроси се оценяват автоматично; отворените — от преподавател или AI."
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Отказ
          </Button>
          <Button onClick={() => onSave(draft)} disabled={!valid}>
            Запази въпроса
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
        <div className="space-y-4">
          <Field label="Текст на въпроса" required>
            <Textarea
              value={draft.text}
              onChange={(e) => set({ text: e.target.value })}
              placeholder="Коя SQL клауза се използва за филтриране на редове преди групиране?"
              className="min-h-[80px]"
            />
          </Field>

          {(draft.type === 'single' || draft.type === 'multiple' || draft.type === 'truefalse') && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="label mb-0">Отговори</label>
                <span className="text-[11px] text-slate-500">
                  {draft.type === 'multiple' ? 'Маркирайте всички верни' : 'Маркирайте един верен'}
                </span>
              </div>
              <div className="space-y-2">
                {draft.options.map((o, i) => (
                  <div key={o.id} className="flex items-center gap-2">
                    <button
                      onClick={() => toggleCorrect(o.id)}
                      className={cn(
                        'grid h-6 w-6 shrink-0 place-items-center border-2 transition',
                        draft.type === 'multiple' ? 'rounded' : 'rounded-full',
                        o.correct ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-white hover:border-slate-400',
                      )}
                      aria-label="Маркирай като верен"
                    >
                      {o.correct && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                    </button>
                    <span className="w-4 text-[11px] font-medium text-slate-400">{String.fromCharCode(65 + i)}</span>
                    <Input
                      value={o.text}
                      onChange={(e) => set({ options: draft.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })}
                      placeholder={`Отговор ${String.fromCharCode(65 + i)}`}
                      disabled={draft.type === 'truefalse'}
                    />
                    {draft.type !== 'truefalse' && draft.options.length > 2 && (
                      <IconButton label="Премахни" onClick={() => set({ options: draft.options.filter((x) => x.id !== o.id) })}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    )}
                  </div>
                ))}
              </div>
              {draft.type !== 'truefalse' && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  onClick={() => set({ options: [...draft.options, { id: newId('opt'), text: '', correct: false }] })}
                >
                  <Plus className="h-3.5 w-3.5" /> Добави отговор
                </Button>
              )}
            </div>
          )}

          {draft.type === 'numeric' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Верен отговор" required>
                <Input
                  type="number"
                  value={draft.numericAnswer ?? ''}
                  onChange={(e) => set({ numericAnswer: Number(e.target.value) })}
                />
              </Field>
              <Field label="Допустимо отклонение (±)">
                <Input type="number" value={draft.tolerance ?? 0} onChange={(e) => set({ tolerance: Number(e.target.value) })} />
              </Field>
            </div>
          )}

          {draft.type === 'open' && (
            <Field
              label="Ключови думи за AI предварително оценяване"
              hint="Използват се за рубрика при автоматично предложение за оценка."
            >
              <div className="flex gap-2">
                <Input
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && keywordInput.trim()) {
                      e.preventDefault()
                      set({ acceptedKeywords: [...draft.acceptedKeywords, keywordInput.trim()] })
                      setKeywordInput('')
                    }
                  }}
                  placeholder="напр. междинна таблица"
                />
                <Button
                  variant="outline"
                  onClick={() => {
                    if (keywordInput.trim()) {
                      set({ acceptedKeywords: [...draft.acceptedKeywords, keywordInput.trim()] })
                      setKeywordInput('')
                    }
                  }}
                >
                  Добави
                </Button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {draft.acceptedKeywords.map((k) => (
                  <span key={k} className="inline-flex items-center gap-1 rounded bg-brand-50 px-2 py-0.5 text-[11px] text-brand-700">
                    {k}
                    <button onClick={() => set({ acceptedKeywords: draft.acceptedKeywords.filter((x) => x !== k) })}>
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            </Field>
          )}

          <Field label="Медия" hint="URL към изображение, видео или аудио (Storage, YouTube, Vimeo).">
            <div className="flex gap-2">
              <Input value={mediaUrl} onChange={(e) => setMediaUrl(e.target.value)} placeholder="https://…" />
              <Button
                variant="outline"
                onClick={() => {
                  if (!mediaUrl.trim()) return
                  const kind = /\.(mp4|webm|mov)/i.test(mediaUrl) ? 'video' : /\.(mp3|wav|m4a)/i.test(mediaUrl) ? 'audio' : 'image'
                  set({ media: [...draft.media, { kind, url: mediaUrl.trim() }] })
                  setMediaUrl('')
                }}
              >
                Добави
              </Button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.media.map((m) => (
                <span key={m.url} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                  {m.kind}: {m.url.slice(0, 32)}…
                  <button onClick={() => set({ media: draft.media.filter((x) => x.url !== m.url) })}>
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          </Field>

          <Field label="Обяснение (показва се след проверка)">
            <Textarea value={draft.explanation ?? ''} onChange={(e) => set({ explanation: e.target.value })} className="min-h-[60px]" />
          </Field>
        </div>

        <div className="space-y-3.5">
          <Field label="Тип въпрос">
            <Select value={draft.type} onChange={(e) => setType(e.target.value as QuestionType)}>
              {Object.entries(QUESTION_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Предмет">
            <Select value={draft.subjectId} onChange={(e) => set({ subjectId: e.target.value })}>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Точки">
              <Input type="number" min={1} value={draft.points} onChange={(e) => set({ points: Number(e.target.value) })} />
            </Field>
            <Field label="Трудност">
              <Select value={draft.difficulty} onChange={(e) => set({ difficulty: Number(e.target.value) as never })}>
                {[1, 2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    {d} · {DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Тагове">
            <Input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && tagInput.trim()) {
                  e.preventDefault()
                  set({ tags: [...new Set([...draft.tags, tagInput.trim()])] })
                  setTagInput('')
                }
              }}
              placeholder="SQL, нормализация…"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                  #{t}
                  <button onClick={() => set({ tags: draft.tags.filter((x) => x !== t) })}>
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          </Field>
          <div className="rounded-lg bg-slate-50 p-3 text-[11px] text-slate-500">
            <p className="font-medium text-slate-600">Създаден</p>
            <p>{fmtDate(draft.createdAt)}</p>
            <p className="mt-2 font-medium text-slate-600">Използван в изпити</p>
            <p>{draft.usageCount} пъти</p>
          </div>
        </div>
      </div>
    </Modal>
  )
}
