import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, Clock, ListChecks, Plus, Puzzle, Save, Send, Sparkles, Trash2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useOrgContext } from '../lib/hooks'
import { db, newId } from '../lib/db'
import { clearAiTestHandoff, readAiTestHandoff, type AiTestHandoffQuestion } from '../lib/aiTest'
import { fmtDateTime, fromLocalInput, p, toLocalInput } from '../lib/utils'
import { QUESTION_TYPE_LABELS, type Exam, type PuzzlePair, type Question, type QuestionOption, type QuestionType } from '../types'
import {
  Badge,
  Button,
  Card,
  CardHead,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from '../components/ui'
import { cn } from '../lib/utils'

interface DraftQuestion {
  key: string
  type: QuestionType
  text: string
  points: number
  options: QuestionOption[]
  pairs: PuzzlePair[]
  numericAnswer: string
  tolerance: string
  acceptedKeywords: string
  modelAnswer: string
}

const option = (text = '', correct = false): QuestionOption => ({ id: newId('opt'), text, correct })

const defaultOptions = (): QuestionOption[] => [option('', true), option(''), option(''), option('')]

const defaultPairs = (): PuzzlePair[] => [
  { id: newId('pair'), left: '', right: '' },
  { id: newId('pair'), left: '', right: '' },
  { id: newId('pair'), left: '', right: '' },
]

const blankQuestion = (type: QuestionType = 'single'): DraftQuestion => ({
  key: newId('dq'),
  type,
  text: '',
  points: 3,
  options: defaultOptions(),
  pairs: defaultPairs(),
  numericAnswer: '',
  tolerance: '0',
  acceptedKeywords: '',
  modelAnswer: '',
})

function validateQuestion(q: DraftQuestion): string | null {
  if (!q.text.trim()) return 'Въпросът няма текст.'
  if (!(q.points > 0)) return 'Точките трябва да са положително число.'
  if (q.type === 'single' || q.type === 'multiple' || q.type === 'truefalse') {
    const opts = q.options.filter((o) => o.text.trim())
    if (opts.length < 2) return 'Нужни са поне 2 отговора.'
    const correct = opts.filter((o) => o.correct).length
    if (correct === 0) return 'Отбележете поне един верен отговор.'
    if ((q.type === 'single' || q.type === 'truefalse') && correct !== 1) return 'Отбележете точно един верен отговор.'
  }
  if (q.type === 'numeric') {
    const n = Number(q.numericAnswer.replace(',', '.'))
    if (q.numericAnswer.trim() === '' || !Number.isFinite(n)) return 'Въведете валиден числов отговор.'
  }
  if (q.type === 'puzzle') {
    if (q.pairs.length < 2) return 'Нужни са поне 2 двойки определение–значение.'
    if (q.pairs.some((pair) => !pair.left.trim() || !pair.right.trim())) return 'Попълнете и двете полета за всяка двойка.'
  }
  return null
}

/** Converts a question generated in AI Tools into an editable builder draft. */
function fromAiQuestion(q: AiTestHandoffQuestion): DraftQuestion {
  let options: QuestionOption[] = []
  if (q.type === 'truefalse') {
    const truthy = q.options.find((o) => o.text.trim().toLowerCase() === 'вярно')
    const isTrue = truthy ? truthy.correct : (q.options[0]?.correct ?? true)
    options = [option('Вярно', isTrue), option('Невярно', !isTrue)]
  } else if (q.type === 'single' || q.type === 'multiple') {
    options = q.options.filter((o) => o.text.trim()).map((o) => option(o.text, o.correct))
    if (options.length < 2) options = defaultOptions()
    if (q.type === 'single' && options.filter((o) => o.correct).length !== 1) {
      const first = Math.max(0, options.findIndex((o) => o.correct))
      options = options.map((o, i) => ({ ...o, correct: i === first }))
    }
    if (q.type === 'multiple' && !options.some((o) => o.correct)) options[0] = { ...options[0], correct: true }
  }
  return {
    key: newId('dq'),
    type: q.type,
    text: q.text,
    points: Number(q.points) > 0 ? Number(q.points) : q.type === 'open' ? 8 : 3,
    options,
    pairs: defaultPairs(),
    numericAnswer: '',
    tolerance: '0',
    acceptedKeywords: (q.acceptedKeywords ?? []).join(', '),
    modelAnswer: q.modelAnswer ?? '',
  }
}

export default function TestBuilder() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const toast = useToast()
  const { session, org } = useAuth()
  const { subjects, scales } = useOrgContext()

  const fromAi = searchParams.get('from') === 'ai'
  const handoff = useMemo(() => (fromAi ? readAiTestHandoff() : null), [fromAi])

  const [title, setTitle] = useState(handoff?.title ?? '')
  const [subjectId, setSubjectId] = useState(handoff?.subjectId ?? '')
  const [description, setDescription] = useState(handoff ? 'Въпроси, генерирани с AI инструмента.' : '')
  const [instructions, setInstructions] = useState('')
  const [scaleId, setScaleId] = useState('')
  const [minutesPerQuestion, setMinutesPerQuestion] = useState(0)
  const [durationMin, setDurationMin] = useState(30)
  const [passScore, setPassScore] = useState(60)
  const [maxAttempts, setMaxAttempts] = useState(1)
  const [opensAt, setOpensAt] = useState(toLocalInput(new Date().toISOString()))
  const [closesAt, setClosesAt] = useState(toLocalInput(new Date(Date.now() + 7 * 86400000).toISOString()))
  const [questions, setQuestions] = useState<DraftQuestion[]>(() =>
    handoff && handoff.questions.length ? handoff.questions.map(fromAiQuestion) : [blankQuestion()],
  )
  const [saving, setSaving] = useState(false)

  // The handoff is consumed once the builder has taken it.
  useEffect(() => {
    if (handoff) clearAiTestHandoff()
  }, [handoff])

  const effectiveSubjectId = subjectId || subjects.data[0]?.id || ''
  const effectiveScaleId = scaleId || org?.settings.defaultScaleId || scales.data[0]?.id || ''
  const effectiveDuration = minutesPerQuestion > 0 ? Math.max(1, Math.ceil(minutesPerQuestion * questions.length)) : durationMin
  const totalPoints = useMemo(() => questions.reduce((sum, q) => sum + (Number(q.points) || 0), 0), [questions])

  const updateQuestion = (key: string, patch: Partial<DraftQuestion>) =>
    setQuestions((prev) => prev.map((q) => (q.key === key ? { ...q, ...patch } : q)))

  const changeType = (key: string, type: QuestionType) =>
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.key !== key) return q
        const next: DraftQuestion = { ...q, type }
        if (type === 'truefalse') {
          next.options = [option('Вярно', true), option('Невярно', false)]
        } else if (type === 'single' || type === 'multiple') {
          if (q.options.length < 2) next.options = defaultOptions()
          if (type === 'single') {
            const firstCorrect = Math.max(0, next.options.findIndex((o) => o.correct))
            next.options = next.options.map((o, i) => ({ ...o, correct: i === firstCorrect }))
          }
        } else if (type === 'puzzle' && q.pairs.length < 2) {
          next.pairs = defaultPairs()
        }
        return next
      }),
    )

  const setOption = (key: string, optionId: string, patch: Partial<QuestionOption>) =>
    updateQuestion(key, {
      options: questions.find((q) => q.key === key)!.options.map((o) => (o.id === optionId ? { ...o, ...patch } : o)),
    })

  const markCorrect = (q: DraftQuestion, optionId: string) => {
    if (q.type === 'multiple') {
      setOption(q.key, optionId, { correct: !q.options.find((o) => o.id === optionId)?.correct })
    } else {
      updateQuestion(q.key, { options: q.options.map((o) => ({ ...o, correct: o.id === optionId })) })
    }
  }

  const addOption = (q: DraftQuestion) => updateQuestion(q.key, { options: [...q.options, option('')] })

  const removeOption = (q: DraftQuestion, optionId: string) =>
    updateQuestion(q.key, { options: q.options.filter((o) => o.id !== optionId) })

  const addPair = (q: DraftQuestion) => updateQuestion(q.key, { pairs: [...q.pairs, { id: newId('pair'), left: '', right: '' }] })

  const removePair = (q: DraftQuestion, pairId: string) =>
    updateQuestion(q.key, { pairs: q.pairs.filter((pair) => pair.id !== pairId) })

  const setPair = (q: DraftQuestion, pairId: string, patch: Partial<PuzzlePair>) =>
    updateQuestion(q.key, { pairs: q.pairs.map((pair) => (pair.id === pairId ? { ...pair, ...patch } : pair)) })

  const removeQuestion = (key: string) => setQuestions((prev) => (prev.length > 1 ? prev.filter((q) => q.key !== key) : prev))

  const save = async (assignAfter: boolean) => {
    if (!session) return
    if (title.trim().length < 2) return toast('Въведете заглавие на теста (поне 2 символа).', 'error')
    if (!effectiveSubjectId) return toast('Изберете предмет.', 'error')
    const errors = questions.map((q, i) => ({ i, error: validateQuestion(q) })).filter((x) => x.error)
    if (errors.length) {
      const first = errors[0]
      return toast(`Въпрос ${first.i + 1}: ${first.error}`, 'error')
    }
    setSaving(true)
    try {
      const now = new Date().toISOString()
      const createdQuestions: Question[] = questions.map((q) => {
        const cleanOptions = q.type === 'single' || q.type === 'multiple' || q.type === 'truefalse'
          ? q.options.filter((o) => o.text.trim()).map((o) => ({ ...o, text: o.text.trim() }))
          : []
        return {
          id: newId('q'),
          orgId: session.orgId,
          subjectId: effectiveSubjectId,
          type: q.type,
          text: q.text.trim(),
          media: [],
          options: cleanOptions,
          pairs: q.type === 'puzzle' ? q.pairs.map((pair) => ({ ...pair, left: pair.left.trim(), right: pair.right.trim() })) : undefined,
          acceptedKeywords: q.acceptedKeywords.split(',').map((x) => x.trim()).filter(Boolean),
          modelAnswer: q.type === 'open' ? q.modelAnswer.trim() || undefined : undefined,
          numericAnswer: q.type === 'numeric' ? Number(q.numericAnswer.replace(',', '.')) : undefined,
          tolerance: q.type === 'numeric' ? Math.max(0, Number(q.tolerance.replace(',', '.')) || 0) : undefined,
          points: Number(q.points) || 1,
          difficulty: 3,
          tags: [],
          createdAt: now,
          createdBy: session.uid,
          usageCount: 1,
        }
      })

      await db.bulkCreate('questions', createdQuestions)

      const examId = newId('e')
      const exam: Exam = {
        id: examId,
        orgId: session.orgId,
        title: title.trim(),
        subjectId: effectiveSubjectId,
        description: description.trim(),
        instructions: instructions.trim(),
        mode: 'fixed',
        items: createdQuestions.map((q, idx) => ({ questionId: q.id, points: q.points, order: idx })),
        poolQuestionIds: [],
        poolCount: createdQuestions.length,
        variants: 1,
        durationMin: effectiveDuration,
        minutesPerQuestion: minutesPerQuestion > 0 ? minutesPerQuestion : undefined,
        opensAt: opensAt ? fromLocalInput(opensAt) : now,
        closesAt: closesAt ? fromLocalInput(closesAt) : new Date(Date.now() + 7 * 86400000).toISOString(),
        passScore: Math.min(100, Math.max(0, Number(passScore) || 0)),
        maxAttempts: Math.max(1, Number(maxAttempts) || 1),
        scaleId: effectiveScaleId,
        groupIds: [],
        assignedUserIds: [],
        settings: {
          fullscreen: false,
          proctoring: true,
          tabSwitchLimit: 3,
          requireCamera: false,
          showResults: 'manual',
          reviewAllowed: true,
          shuffleOptions: true,
          autoSave: true,
          resumeSession: true,
          partialCredit: true,
          plagiarismCheck: false,
        },
        status: 'draft',
        createdAt: now,
        createdBy: session.uid,
      }
      await db.create('exams', exam)
      toast(`Тестът „${exam.title}“ е създаден с ${p(createdQuestions.length, 'въпрос', 'въпроса')}`)
      navigate(assignAfter ? `/exams/new?test=${examId}` : '/exams')
    } catch {
      toast('Грешка при запис на теста', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <button onClick={() => navigate('/exams')} className="mb-3 flex items-center gap-1.5 text-[12.5px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" /> Назад към изпитите
      </button>

      {handoff && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-[12px] text-brand-800">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Въпросите са попълнени от AI инструмента. Можете да ги редактирате, изтриете или добавите нови, преди да
            запазите теста.
          </span>
        </div>
      )}

      <PageHeader
        breadcrumb="Изпити"
        title="Създай тест"
        subtitle="Въведете въпросите директно за този тест — време за въпрос, точки, отговори и пъзел за свързване."
        actions={
          <>
            <Button variant="outline" onClick={() => save(false)} loading={saving}>
              <Save className="h-4 w-4" /> Запази теста
            </Button>
            <Button onClick={() => save(true)} loading={saving}>
              <Send className="h-4 w-4" /> Запази и възложи
            </Button>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Card>
            <CardHead title="Основни данни" subtitle="Заглавие, предмет и инструкции" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Заглавие на теста" required className="sm:col-span-2">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Изпит по история — Ренесанс" />
              </Field>
              <Field label="Предмет" required>
                <Select value={effectiveSubjectId} onChange={(e) => setSubjectId(e.target.value)}>
                  {subjects.data.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Скала за оценяване">
                <Select value={effectiveScaleId} onChange={(e) => setScaleId(e.target.value)}>
                  {scales.data.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Кратко описание" className="sm:col-span-2">
                <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="По избор" />
              </Field>
              <Field label="Инструкции към участниците" className="sm:col-span-2">
                <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Отговорете на всички въпроси…" />
              </Field>
            </div>
          </Card>

          <Card>
            <CardHead
              title="Въпроси"
              subtitle="Всеки въпрос може да е с различна точка и тип"
              action={
                <Button variant="outline" size="sm" onClick={() => setQuestions((prev) => [...prev, blankQuestion()])}>
                  <Plus className="h-3.5 w-3.5" /> Добави въпрос
                </Button>
              }
            />
            <div className="space-y-4 p-4">
              {questions.map((q, idx) => (
                <div key={q.key} className="rounded-xl border border-slate-200 p-4">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-600 text-[12px] font-semibold text-white">
                      {idx + 1}
                    </span>
                    <Select value={q.type} onChange={(e) => changeType(q.key, e.target.value as QuestionType)} className="w-auto min-w-[190px]">
                      {Object.entries(QUESTION_TYPE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11.5px] text-slate-500">Точки</span>
                      <Input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={q.points}
                        onChange={(e) => updateQuestion(q.key, { points: Number(e.target.value) })}
                        className="w-20"
                      />
                    </div>
                    <IconButton
                      label="Изтрий въпроса"
                      className="ml-auto hover:bg-rose-50 hover:text-rose-600"
                      disabled={questions.length <= 1}
                      onClick={() => removeQuestion(q.key)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>

                  <Field label={q.type === 'puzzle' ? 'Условие / заглавие на пъзела' : 'Въпрос'} required>
                    <Textarea
                      value={q.text}
                      onChange={(e) => updateQuestion(q.key, { text: e.target.value })}
                      className="min-h-[70px]"
                      placeholder={q.type === 'puzzle' ? 'Свържете понятията с техните определения' : 'Напишете въпроса…'}
                    />
                  </Field>

                  {(q.type === 'single' || q.type === 'multiple' || q.type === 'truefalse') && (
                    <div className="mt-3">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="label mb-0">Отговори</span>
                        <span className="text-[10.5px] text-slate-400">
                          {q.type === 'multiple' ? 'Може да има няколко верни' : 'Отбележете верния отговор'}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {q.options.map((o, oIdx) => (
                          <div key={o.id} className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => markCorrect(q, o.id)}
                              title="Маркирай като верен"
                              className={cn(
                                'grid h-8 w-8 shrink-0 place-items-center rounded-lg border text-[11px] font-bold transition',
                                q.type === 'multiple' ? 'rounded-md' : 'rounded-full',
                                o.correct
                                  ? 'border-emerald-500 bg-emerald-500 text-white'
                                  : 'border-slate-300 bg-white text-slate-400 hover:border-slate-400',
                              )}
                            >
                              {o.correct ? <Check className="h-4 w-4" strokeWidth={3} /> : String.fromCharCode(65 + oIdx)}
                            </button>
                            <Input
                              value={o.text}
                              disabled={q.type === 'truefalse'}
                              onChange={(e) => setOption(q.key, o.id, { text: e.target.value })}
                              placeholder={`Отговор ${String.fromCharCode(65 + oIdx)}`}
                            />
                            {q.type !== 'truefalse' && q.options.length > 2 && (
                              <IconButton
                                label="Изтрий отговора"
                                className="shrink-0 hover:bg-rose-50 hover:text-rose-600"
                                onClick={() => removeOption(q, o.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </IconButton>
                            )}
                          </div>
                        ))}
                      </div>
                      {q.type !== 'truefalse' && (
                        <Button variant="outline" size="sm" className="mt-2" onClick={() => addOption(q)}>
                          <Plus className="h-3.5 w-3.5" /> Добави отговор
                        </Button>
                      )}
                    </div>
                  )}

                  {q.type === 'numeric' && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Field label="Верен числов отговор" required>
                        <Input
                          value={q.numericAnswer}
                          onChange={(e) => updateQuestion(q.key, { numericAnswer: e.target.value })}
                          placeholder="Например: 42"
                        />
                      </Field>
                      <Field label="Допустима грешка (±)">
                        <Input
                          value={q.tolerance}
                          onChange={(e) => updateQuestion(q.key, { tolerance: e.target.value })}
                          placeholder="0"
                        />
                      </Field>
                    </div>
                  )}

                  {q.type === 'open' && (
                    <div className="mt-3 space-y-3">
                      <Field
                        label="Примерен отговор"
                        hint="Ориентир за преподавателя при проверка — показва се до отговора на ученика."
                      >
                        <Textarea
                          value={q.modelAnswer}
                          onChange={(e) => updateQuestion(q.key, { modelAnswer: e.target.value })}
                          className="min-h-[80px]"
                          placeholder="Напишете примерен (образцов) отговор…"
                        />
                      </Field>
                      <Field label="Ключови думи за проверка" hint="По избор, разделени със запетая. Помагат на AI предложението при оценяване.">
                        <Input
                          value={q.acceptedKeywords}
                          onChange={(e) => updateQuestion(q.key, { acceptedKeywords: e.target.value })}
                          placeholder="например: причина, следствие, дата"
                        />
                      </Field>
                    </div>
                  )}

                  {q.type === 'puzzle' && (
                    <div className="mt-3">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] text-slate-500">
                        <Puzzle className="h-3.5 w-3.5 text-brand-600" />
                        Всяка двойка е определение отляво и неговото значение отдясно. Ученикът ще ги свързва.
                      </div>
                      <div className="space-y-2">
                        {q.pairs.map((pair, pIdx) => (
                          <div key={pair.id} className="grid gap-2 rounded-lg bg-slate-50 p-2 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-center">
                            <Input
                              value={pair.left}
                              onChange={(e) => setPair(q, pair.id, { left: e.target.value })}
                              placeholder={`Определение ${pIdx + 1}`}
                            />
                            <span className="hidden text-center text-slate-400 sm:block">→</span>
                            <Input
                              value={pair.right}
                              onChange={(e) => setPair(q, pair.id, { right: e.target.value })}
                              placeholder={`Значение ${pIdx + 1}`}
                            />
                            <IconButton
                              label="Изтрий двойката"
                              disabled={q.pairs.length <= 2}
                              className="hover:bg-rose-50 hover:text-rose-600"
                              onClick={() => removePair(q, pair.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </IconButton>
                          </div>
                        ))}
                      </div>
                      <Button variant="outline" size="sm" className="mt-2" onClick={() => addPair(q)}>
                        <Plus className="h-3.5 w-3.5" /> Добави двойка
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHead title="Време и правила" subtitle="Колко време има за въпрос, обща продължителност и оценяване" />
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <Field label="Време на въпрос (мин)" hint="0 = използвай общата продължителност. При 2 мин и 10 въпроса → 20 мин общо.">
                <Input
                  type="number"
                  min={0}
                  step={0.5}
                  value={minutesPerQuestion}
                  onChange={(e) => setMinutesPerQuestion(Math.max(0, Number(e.target.value) || 0))}
                />
              </Field>
              <Field label="Обща продължителност (мин)" hint={minutesPerQuestion > 0 ? 'Изчислява се автоматично от времето на въпрос.' : undefined}>
                <Input
                  type="number"
                  min={1}
                  value={effectiveDuration}
                  disabled={minutesPerQuestion > 0}
                  onChange={(e) => setDurationMin(Math.max(1, Number(e.target.value) || 1))}
                />
              </Field>
              <Field label="Максимум опити">
                <Input type="number" min={1} value={maxAttempts} onChange={(e) => setMaxAttempts(Math.max(1, Number(e.target.value) || 1))} />
              </Field>
              <Field label="Минимален резултат за успех (%)">
                <Input type="number" min={0} max={100} value={passScore} onChange={(e) => setPassScore(Number(e.target.value) || 0)} />
              </Field>
              <Field label="Отваря се на">
                <Input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
              </Field>
              <Field label="Затваря се на">
                <Input type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
              </Field>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="sticky top-20">
            <CardHead title="Обобщение" subtitle="Актуализира се в реално време" />
            <div className="space-y-2.5 p-4 text-[12.5px]">
              {[
                ['Въпроси', `${questions.length}`],
                ['Общо точки', `${totalPoints}`],
                ['Време на въпрос', minutesPerQuestion > 0 ? `${minutesPerQuestion} мин` : '—'],
                ['Продължителност', `${effectiveDuration} мин`],
                ['Опити', `${maxAttempts}`],
                ['Минимален успех', `${passScore}%`],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between border-b border-slate-50 pb-2 last:border-0">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-medium text-slate-800">{v}</span>
                </div>
              ))}
              <div className="pt-1">
                <p className="mb-1 text-[11px] text-slate-500">Отваря се</p>
                <p className="font-medium text-slate-800">{opensAt ? fmtDateTime(fromLocalInput(opensAt)) : '—'}</p>
                <p className="mb-1 mt-2 text-[11px] text-slate-500">Затваря се</p>
                <p className="font-medium text-slate-800">{closesAt ? fmtDateTime(fromLocalInput(closesAt)) : '—'}</p>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Badge tone="violet">
                  <ListChecks className="h-3 w-3" /> {p(questions.length, 'въпрос', 'въпроса')}
                </Badge>
                <Badge tone="blue">
                  <Clock className="h-3 w-3" /> {effectiveDuration} мин
                </Badge>
              </div>
            </div>
          </Card>

          <Card>
            <CardHead title="Как работи" />
            <div className="space-y-2 p-4 text-[11.5px] leading-relaxed text-slate-500">
              <p>1. Въвеждате въпросите и точките им тук.</p>
              <p>2. Натискате „Запази и възложи“.</p>
              <p>3. Избирате теста, хората, които могат да го решат, и публикувате.</p>
              <p>4. След предаване проверявате и публикувате резултата — ученикът го вижда в „Моите резултати“.</p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
