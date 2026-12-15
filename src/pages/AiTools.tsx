import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bot,
  Brain,
  Check,
  FileText,
  FileUp,
  ListPlus,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Target,
  Trash2,
  Wand2,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { rolesOf } from '../lib/roles'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { extractTextFromFile, MATERIAL_ACCEPT } from '../lib/extract'
import { saveAiTestHandoff } from '../lib/aiTest'
import { analyzeKnowledge, assistantReply, generateQuestions, gradeOpenAnswer, type DraftQuestion } from '../lib/ai'
import { QUESTION_TYPE_LABELS, type Question, type QuestionType } from '../types'
import { Badge, Button, Card, CardHead, Checkbox, EmptyState, Field, Input, PageHeader, Progress, Select, Tabs, Textarea, useToast } from '../components/ui'
import { cn } from '../lib/utils'

export default function AiTools() {
  const [tab, setTab] = useState<'generate' | 'grade' | 'analyze' | 'assistant'>('generate')

  return (
    <div>
      <PageHeader
        breadcrumb="AI"
        title="AI инструменти"
        subtitle="Генератор на въпроси, предварително оценяване на свободен текст, анализ на знанията и асистент за преподаватели."
        actions={
          <Badge tone="violet" dot>
            локален AI двигател · без изпращане на данни
          </Badge>
        }
      />

      <Card className="mb-4">
        <Tabs
          tabs={[
            { id: 'generate', label: 'Генератор на въпроси' },
            { id: 'grade', label: 'AI оценяване' },
            { id: 'analyze', label: 'Анализ на знанията' },
            { id: 'assistant', label: 'Асистент' },
          ]}
          value={tab}
          onChange={setTab}
          className="px-4 pt-1"
        />
      </Card>

      {tab === 'generate' && <Generator />}
      {tab === 'grade' && <AiGrader />}
      {tab === 'analyze' && <Knowledge />}
      {tab === 'assistant' && <Assistant />}
    </div>
  )
}

// ── generator ───────────────────────────────────────────────────────────────

type EditableDraft = DraftQuestion & { key: string; points: number }

function Generator() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const { subjects, questions } = useOrgContext()
  const [topic, setTopic] = useState('')
  const [source, setSource] = useState('')
  const [count, setCount] = useState(5)
  const [types, setTypes] = useState<QuestionType[]>(['single', 'open'])
  const [difficulty, setDifficulty] = useState<1 | 2 | 3 | 4 | 5>(3)
  const [subjectId, setSubjectId] = useState('')
  const [drafts, setDrafts] = useState<EditableDraft[]>([])
  const [busy, setBusy] = useState(false)
  const [extracting, setExtracting] = useState(false)
  const [fileInfo, setFileInfo] = useState<{ name: string; chars: number; pages?: number; truncated?: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const updateDraft = (key: string, patch: Partial<EditableDraft>) =>
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)))

  const setOptionText = (d: EditableDraft, idx: number, text: string) =>
    updateDraft(d.key, { options: d.options.map((o, i) => (i === idx ? { ...o, text } : o)) })

  const toggleCorrect = (d: EditableDraft, idx: number) => {
    if (d.type === 'multiple') {
      updateDraft(d.key, { options: d.options.map((o, i) => (i === idx ? { ...o, correct: !o.correct } : o)) })
    } else {
      updateDraft(d.key, { options: d.options.map((o, i) => ({ ...o, correct: i === idx })) })
    }
  }

  const addOption = (d: EditableDraft) => updateDraft(d.key, { options: [...d.options, { text: '', correct: false }] })

  const removeOption = (d: EditableDraft, idx: number) =>
    updateDraft(d.key, { options: d.options.filter((_, i) => i !== idx) })

  const loadFile = async (f: File | null | undefined) => {
    if (!f) return
    setExtracting(true)
    try {
      const res = await extractTextFromFile(f)
      setSource(res.text)
      setFileInfo({ name: res.fileName, chars: res.text.length, pages: res.pages, truncated: res.truncated })
      toast(
        `Извлечен текст от ${res.fileName}${res.pages ? ` (${res.pages} стр.)` : ''} — ${res.text.length.toLocaleString('bg-BG')} знака`,
        'info',
      )
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Файлът не можа да бъде прочетен', 'error')
    } finally {
      setExtracting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const generate = async () => {
    if (!topic.trim() && !source.trim()) return toast('Въведете тема или учебен материал', 'error')
    setBusy(true)
    try {
      const res = await generateQuestions({ topic: topic || 'тема', sourceText: source, count, types, difficulty })
      setDrafts(res.map((d) => ({ ...d, key: newId('d'), points: d.type === 'open' ? 8 : 3 })))
      toast(`Генерирани ${res.length} чернови въпроса`, 'info')
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    const target = subjectId || subjects.data[0]?.id
    if (!target) return toast('Няма предмет', 'error')
    const valid = drafts.filter((d) => d.text.trim())
    if (!valid.length) return toast('Няма въпроси за запис', 'error')
    const rows: Question[] = valid.map((d) => ({
      id: newId('q'),
      orgId: session!.orgId,
      subjectId: target,
      type: d.type,
      text: d.text.trim(),
      media: [],
      options: d.options.filter((o) => o.text.trim()).map((o) => ({ id: newId('opt'), text: o.text.trim(), correct: o.correct })),
      acceptedKeywords: d.acceptedKeywords ?? [],
      modelAnswer: d.type === 'open' ? d.modelAnswer?.trim() || undefined : undefined,
      points: Number(d.points) || 1,
      difficulty,
      tags: d.tags,
      explanation: d.explanation,
      createdAt: new Date().toISOString(),
      createdBy: session!.uid,
      aiGenerated: true,
      usageCount: 0,
    }))
    await db.bulkCreate('questions', rows)
    toast(`Добавени ${rows.length} въпроса`)
    setDrafts([])
  }

  const createTest = () => {
    const valid = drafts.filter((d) => d.text.trim())
    if (!valid.length) return toast('Няма въпроси за тест', 'error')
    saveAiTestHandoff({
      title: topic.trim() ? topic.trim() : 'Тест от AI',
      subjectId: subjectId || subjects.data[0]?.id || '',
      questions: valid.map((d) => ({
        type: d.type,
        text: d.text.trim(),
        points: Number(d.points) || 1,
        options: d.options.filter((o) => o.text.trim()).map((o) => ({ text: o.text.trim(), correct: o.correct })),
        explanation: d.explanation,
        modelAnswer: d.type === 'open' ? d.modelAnswer?.trim() || undefined : undefined,
        acceptedKeywords: d.acceptedKeywords,
      })),
    })
    navigate('/tests/new?from=ai')
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
      <Card>
        <CardHead title="Генериране" subtitle="От тема, учебен материал или качен документ" />
        <div className="space-y-3.5 p-4">
          <Field label="Тема / предмет">
            <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Например: нормализация на бази данни" />
          </Field>
          <Field label="Учебен материал" hint="Поставете текст или качете документ — Word (.docx), PDF, .txt или .md.">
            <Textarea
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="min-h-[140px] text-[12px]"
              placeholder="Поставете текста тук или качете файл…"
            />
          </Field>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} loading={extracting}>
                {!extracting && <FileUp className="h-3.5 w-3.5" />} Качи документ
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept={MATERIAL_ACCEPT}
                className="hidden"
                onChange={(e) => loadFile(e.target.files?.[0])}
              />
              {extracting && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Loader2 className="h-3 w-3 animate-spin" /> Извличане на текста…
                </span>
              )}
              {!extracting && fileInfo && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-[11px] font-medium text-brand-700 ring-1 ring-brand-200">
                  <FileText className="h-3 w-3 shrink-0" />
                  <span className="truncate">{fileInfo.name}</span>
                  <span className="shrink-0 font-normal text-brand-600">
                    · {fileInfo.pages ? `${fileInfo.pages} стр. · ` : ''}
                    {fileInfo.chars.toLocaleString('bg-BG')} знака
                  </span>
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[10.5px] text-slate-400">
              Поддържат се Word (.docx), PDF (.pdf), .txt и .md — до 25 MB. Текстът се извлича локално в браузъра.
            </p>
            {fileInfo?.truncated && (
              <p className="mt-1 text-[10.5px] text-amber-600">
                Документът е много дълъг — използва се само първата част (до 120 000 знака).
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Брой въпроси">
              <Input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Number(e.target.value))} />
            </Field>
            <Field label="Трудност">
              <Select value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value) as never)}>
                {[1, 2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Типове въпроси">
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                <Checkbox
                  key={t}
                  checked={types.includes(t)}
                  onChange={(v) => setTypes(v ? [...types, t] : types.filter((x) => x !== t))}
                  label={<span className="text-[11.5px]">{QUESTION_TYPE_LABELS[t]}</span>}
                />
              ))}
            </div>
          </Field>
          <Field label="Запис в предмет">
            <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              {subjects.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button className="w-full" onClick={generate} loading={busy}>
            <Wand2 className="h-4 w-4" /> Генерирай въпроси
          </Button>
          <p className="text-[10.5px] leading-relaxed text-slate-400">
            Локалният двигател работи изцяло в браузъра — учебният материал не се изпраща към външна услуга. За
            по-добри резултати свържете OpenAI-съвместим endpoint в Настройки.
          </p>
        </div>
      </Card>

      <Card>
        <CardHead
          title="Чернови въпроси"
          subtitle={`${drafts.length} генерирани · редактирайте преди запис`}
          action={
            drafts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={save}>
                  <Check className="h-3.5 w-3.5" /> Запази въпросите
                </Button>
                <Button size="sm" onClick={createTest}>
                  <ListPlus className="h-3.5 w-3.5" /> Създай тест с тези въпроси
                </Button>
              </div>
            )
          }
        />
        {drafts.length === 0 ? (
          <EmptyState
            icon={<Sparkles className="h-5 w-5" />}
            title="Няма генерирани въпроси"
            description="Въведете тема или качете материал и натиснете „Генерирай въпроси“."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {drafts.map((d, i) => (
              <div key={d.key} className="group p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge tone={d.type === 'open' ? 'violet' : 'slate'}>{QUESTION_TYPE_LABELS[d.type]}</Badge>
                  <span className="text-[10.5px] text-slate-400">#{i + 1}</span>
                  <div className="ml-auto flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Точки</span>
                    <Input
                      type="number"
                      min={0.5}
                      step={0.5}
                      value={d.points}
                      onChange={(e) => updateDraft(d.key, { points: Number(e.target.value) })}
                      className="h-8 w-16 text-[12px]"
                    />
                    <button
                      onClick={() => setDrafts(drafts.filter((x) => x.key !== d.key))}
                      title="Изтрий въпроса"
                      className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <Textarea
                  value={d.text}
                  onChange={(e) => updateDraft(d.key, { text: e.target.value })}
                  className="min-h-[60px] text-[12.5px]"
                  placeholder="Текст на въпроса…"
                />
                {(d.type === 'single' || d.type === 'multiple' || d.type === 'truefalse') && (
                  <div className="mt-2 space-y-1.5">
                    {d.options.map((o, k) => (
                      <div key={k} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCorrect(d, k)}
                          title="Маркирай като верен"
                          className={cn(
                            'grid h-7 w-7 shrink-0 place-items-center border text-[10.5px] font-bold transition',
                            d.type === 'multiple' ? 'rounded-md' : 'rounded-full',
                            o.correct
                              ? 'border-emerald-500 bg-emerald-500 text-white'
                              : 'border-slate-300 bg-white text-slate-400 hover:border-slate-400',
                          )}
                        >
                          {o.correct ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : String.fromCharCode(65 + k)}
                        </button>
                        <Input
                          value={o.text}
                          disabled={d.type === 'truefalse'}
                          onChange={(e) => setOptionText(d, k, e.target.value)}
                          placeholder={`Отговор ${String.fromCharCode(65 + k)}`}
                          className="h-8 text-[12px]"
                        />
                        {d.type !== 'truefalse' && d.options.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeOption(d, k)}
                            title="Изтрий отговора"
                            className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {d.type !== 'truefalse' && (
                      <Button variant="outline" size="sm" onClick={() => addOption(d)}>
                        <Plus className="h-3.5 w-3.5" /> Добави отговор
                      </Button>
                    )}
                  </div>
                )}
                {d.type === 'open' && (
                  <div className="mt-2">
                    <label className="mb-1 block text-[11px] font-medium text-emerald-700">Примерен отговор (ориентир за проверка)</label>
                    <Textarea
                      value={d.modelAnswer ?? ''}
                      onChange={(e) => updateDraft(d.key, { modelAnswer: e.target.value })}
                      className="min-h-[70px] text-[12px]"
                      placeholder="Напишете примерен отговор, по който да проверявате ученическите отговори…"
                    />
                    {d.acceptedKeywords && d.acceptedKeywords.length > 0 && (
                      <p className="mt-1 text-[10.5px] text-slate-400">Ключови думи: {d.acceptedKeywords.join(', ')}</p>
                    )}
                  </div>
                )}
                {d.explanation && <p className="mt-2 text-[11px] text-slate-500">💡 {d.explanation}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

// ── AI grading ──────────────────────────────────────────────────────────────

function AiGrader() {
  const toast = useToast()
  const { attempts, exams, questions, maps } = useOrgContext()
  const [examId, setExamId] = useState('')
  const [results, setResults] = useState<Record<string, { score: number; rationale: string; confidence: number }>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const targets = useMemo(() => {
    const list = attempts.data.filter((a) => a.status === 'submitted' || a.status === 'graded')
    return list
      .filter((a) => (examId ? a.examId === examId : true))
      .flatMap((a) =>
        a.snapshot
          .map((item) => ({ attempt: a, q: questions.data.find((x) => x.id === item.questionId), points: item.points }))
          .filter((x) => x.q?.type === 'open'),
      )
      .slice(0, 12)
  }, [attempts.data, examId, questions.data])

  const run = async (attemptId: string, q: Question, points: number, answer: string) => {
    setBusy(`${attemptId}:${q.id}`)
    const res = await gradeOpenAnswer({
      question: q.text,
      answer,
      rubric: q.modelAnswer || q.explanation,
      keywords: q.acceptedKeywords,
      maxPoints: points,
    })
    setResults((prev) => ({ ...prev, [`${attemptId}:${q.id}`]: { score: res.score, rationale: res.rationale, confidence: res.confidence } }))
    setBusy(null)
    toast('Предложение за оценка е готово', 'info')
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
      <Card>
        <CardHead
          title="Предварително оценяване на свободен текст"
          subtitle="AI предлага точки по зададени критерии; преподавателят потвърждава."
          action={
            <Select value={examId} onChange={(e) => setExamId(e.target.value)} className="w-auto">
              <option value="">Всички изпити</option>
              {exams.data.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
            </Select>
          }
        />
        {targets.length === 0 ? (
          <EmptyState icon={<Bot className="h-5 w-5" />} title="Няма отворени отговори" description="Ще се появят след предадени работи с отворени въпроси." />
        ) : (
          <div className="divide-y divide-slate-100">
            {targets.map(({ attempt, q, points }) => {
              const key = `${attempt.id}:${q!.id}`
              const answer = attempt.answers[q!.id]?.text ?? ''
              const res = results[key]
              return (
                <div key={key} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-medium text-slate-800">{maps.userById.get(attempt.userId)?.displayName}</p>
                      <p className="text-[10.5px] text-slate-400">
                        {maps.examById.get(attempt.examId)?.title} · {points} т.
                      </p>
                    </div>
                    <Badge tone="slate">{answer.split(/\s+/).filter(Boolean).length} думи</Badge>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[12px] text-slate-600">{q!.text}</p>
                  <div className="mt-2 rounded-lg bg-slate-50 p-2.5">
                    <p className="line-clamp-4 text-[11.5px] leading-relaxed text-slate-700">
                      {answer || <span className="text-slate-400">Няма отговор</span>}
                    </p>
                  </div>
                  {res ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge tone="green">{res.score} / {points} т.</Badge>
                      <Badge tone="violet">увереност {Math.round(res.confidence * 100)}%</Badge>
                      <p className="w-full text-[11px] text-slate-500">{res.rationale}</p>
                    </div>
                  ) : (
                    <Button size="sm" variant="subtle" className="mt-2" loading={busy === key} onClick={() => run(attempt.id, q!, points, answer)}>
                      <Sparkles className="h-3.5 w-3.5" /> Предложи оценка
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardHead title="Как работи" />
        <div className="space-y-2.5 p-4 text-[11.5px] leading-relaxed text-slate-600">
          <p>
            <strong className="text-slate-800">1. Критерии.</strong> Използват се ключовите думи и обяснението на
            въпроса като рубрика.
          </p>
          <p>
            <strong className="text-slate-800">2. Покритие.</strong> Оценява се колко от критериите са засегнати,
            дължината и близостта до примерния отговор.
          </p>
          <p>
            <strong className="text-slate-800">3. Човешко потвърждение.</strong> AI не публикува оценка. Всички
            предложения минават през „Проверка и оценяване“.
          </p>
          <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
            Съгласно GDPR и AI Act, автоматичното оценяване е с „човек в цикъла“ — крайната оценка се взема от
            преподавател.
          </p>
          <Link to="/grading" className="inline-block text-[11.5px] font-medium text-brand-600 hover:underline">
            Към проверка и оценяване →
          </Link>
        </div>
      </Card>
    </div>
  )
}

// ── knowledge analysis ──────────────────────────────────────────────────────

function Knowledge() {
  const toast = useToast()
  const { attempts, questions, subjects, users, maps } = useOrgContext()
  const [studentId, setStudentId] = useState('all')

  const pool = useMemo(
    () => (studentId === 'all' ? attempts.data.filter((a) => a.status !== 'in_progress') : attempts.data.filter((a) => a.userId === studentId)),
    [attempts.data, studentId],
  )

  const insights = useMemo(
    () => analyzeKnowledge(pool, questions.data, (id) => subjects.data.find((s) => s.id === id)?.name ?? '—'),
    [pool, questions.data, subjects.data],
  )

  const createPersonalTest = async (subjectName: string, tags: string[]) => {
    const subject = subjects.data.find((s) => s.name === subjectName)
    if (!subject) return toast('Предметът не е намерен', 'error')
    const picked = questions.data.filter((q) => q.subjectId === subject.id && q.tags.some((t) => tags.includes(t))).slice(0, 10)
    const fallback = questions.data.filter((q) => q.subjectId === subject.id).slice(0, 10)
    const list = picked.length ? picked : fallback
    if (!list.length) return toast('Няма въпроси за този предмет', 'error')
    await db.create('exams', {
      id: newId('e'),
      orgId: subject.orgId,
      title: `Персонализиран тест · ${subjectName}`,
      subjectId: subject.id,
      description: 'Генериран от AI анализ на слабите области.',
      instructions: 'Фокусиран тест върху темите с най-ниска успеваемост.',
      mode: 'fixed',
      items: list.map((q, i) => ({ questionId: q.id, points: q.points, order: i })),
      poolQuestionIds: [],
      poolCount: 0,
      variants: 1,
      durationMin: 30,
      opensAt: new Date().toISOString(),
      closesAt: new Date(Date.now() + 30 * 86400000).toISOString(),
      passScore: 60,
      maxAttempts: 3,
      scaleId: maps.scaleById.keys().next().value ?? '',
      groupIds: [],
      settings: {
        fullscreen: false,
        proctoring: false,
        tabSwitchLimit: 5,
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
      createdAt: new Date().toISOString(),
      createdBy: 'ai',
    })
    toast('Персонализиран тест е създаден като чернова')
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={studentId} onChange={(e) => setStudentId(e.target.value)} className="w-auto">
          <option value="all">Всички обучаеми (обобщено)</option>
          {users.data
            .filter((u) => rolesOf(u).includes('student'))
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
        </Select>
        <Badge tone="slate">{pool.length} проверени работи</Badge>
      </div>

      {insights.length === 0 ? (
        <Card>
          <EmptyState icon={<Brain className="h-5 w-5" />} title="Няма достатъчно данни" description="Нужни са проверени работи за анализ." />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {insights.map((i) => (
            <Card key={i.subject}>
              <CardHead
                title={i.subject}
                subtitle={`${i.attempts} работи · средна успеваемост ${i.accuracy}%`}
                action={<Badge tone={i.accuracy >= 75 ? 'green' : i.accuracy >= 55 ? 'amber' : 'red'}>{i.accuracy}%</Badge>}
              />
              <div className="p-4">
                <Progress value={i.accuracy} tone={i.accuracy >= 75 ? 'green' : i.accuracy >= 55 ? 'amber' : 'red'} />
                <p className="mt-2.5 text-[12px] leading-relaxed text-slate-600">{i.recommendation}</p>
                {i.weakTags.length > 0 && (
                  <>
                    <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Слаби области</p>
                    <div className="mt-1.5 space-y-1.5">
                      {i.weakTags.map((t) => (
                        <div key={t.tag} className="flex items-center gap-2">
                          <span className="w-32 truncate text-[11.5px] text-slate-700">#{t.tag}</span>
                          <Progress value={t.accuracy} tone="red" className="flex-1" />
                          <span className="w-9 text-right text-[11px] text-slate-500">{t.accuracy}%</span>
                        </div>
                      ))}
                    </div>
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => createPersonalTest(i.subject, i.weakTags.map((t) => t.tag))}>
                      <Target className="h-3.5 w-3.5" /> Създай персонализиран тест
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// ── assistant ───────────────────────────────────────────────────────────────

function Assistant() {
  const { exams, questions, attempts } = useOrgContext()
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<{ role: 'user' | 'ai'; text: string }[]>([
    {
      role: 'ai',
      text: 'Здравейте! Мога да помогна със структура на изпит, формулиране на въпроси, рубрики за оценяване, анализ на резултати и политика за сигурност. Какво ви интересува?',
    },
  ])

  const avgScore = attempts.data.length
    ? attempts.data.filter((a) => a.status !== 'in_progress').reduce((s, a) => s + a.percent, 0) /
      Math.max(1, attempts.data.filter((a) => a.status !== 'in_progress').length)
    : 0

  const send = () => {
    if (!input.trim()) return
    const q = input
    setMessages((prev) => [...prev, { role: 'user', text: q }])
    setInput('')
    setTimeout(() => {
      const reply = assistantReply(q, {
        examCount: exams.data.length,
        questionCount: questions.data.length,
        avgScore,
      })
      setMessages((prev) => [...prev, { role: 'ai', text: reply }])
    }, 350)
  }

  const suggestions = [
    'Как да структурирам изпит от 25 въпроса?',
    'Какви рубрики да използвам за есе?',
    'Анализирай средния успех',
    'Каква политика за сигурност е пропорционална?',
  ]

  return (
    <Card className="mx-auto max-w-3xl">
      <CardHead title="AI асистент за преподаватели" subtitle="Помага при изпити, въпроси, анализ и материали" action={<Badge tone="violet">beta</Badge>} />
      <div className="max-h-[440px] space-y-3 overflow-y-auto p-4">
        {messages.map((m, i) => (
          <div key={i} className={cn('flex gap-2.5', m.role === 'user' && 'flex-row-reverse')}>
            <span
              className={cn(
                'grid h-7 w-7 shrink-0 place-items-center rounded-full',
                m.role === 'ai' ? 'bg-brand-100 text-brand-700' : 'bg-slate-200 text-slate-600',
              )}
            >
              {m.role === 'ai' ? <Bot className="h-3.5 w-3.5" /> : <MessageSquare className="h-3.5 w-3.5" />}
            </span>
            <div
              className={cn(
                'max-w-[80%] rounded-xl px-3.5 py-2.5 text-[12.5px] leading-relaxed',
                m.role === 'ai' ? 'bg-slate-50 text-slate-700' : 'bg-brand-600 text-white',
              )}
            >
              {m.text}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-100 p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s}
              onClick={() => setInput(s)}
              className="rounded-full border border-slate-200 px-2.5 py-1 text-[10.5px] text-slate-600 transition hover:border-brand-300 hover:text-brand-700"
            >
              {s}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder="Питайте за изпити, рубрики, анализи…"
          />
          <Button onClick={send} disabled={!input.trim()}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </Card>
  )
}
