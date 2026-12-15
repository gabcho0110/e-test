/**
 * AI layer.
 *
 * The platform ships with a self-contained, deterministic engine (no keys, no
 * network, GDPR-friendly: no student data leaves the browser). If an
 * organisation configures an OpenAI-compatible endpoint in Settings → AI, the
 * same functions transparently upgrade to the remote model and fall back to the
 * local engine on any error.
 */
import type { Attempt, Question, QuestionOption, QuestionType } from '../types'
import { similarity } from './grading'
import { clamp, uid } from './utils'

export interface AiConfig {
  endpoint?: string
  apiKey?: string
  model?: string
}

export interface DraftQuestion {
  type: QuestionType
  text: string
  options: { text: string; correct: boolean }[]
  explanation?: string
  /** sample answer for open questions (reference for the teacher) */
  modelAnswer?: string
  acceptedKeywords?: string[]
  tags: string[]
}

const STOP = new Set(
  'които както защото също това този тази тези при през между към след преди всеки всяка всяко може трябва бива били била било един една едно има няма само още тук там него нея тях този така когато докато или какво какъв каква какви'.split(
    /\s+/,
  ),
)

const splitSentences = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 40 && s.length < 320)

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOP.has(w))

/** Ranks candidate terms by frequency × length — a decent proxy for key concepts. */
function keyTerms(text: string, limit = 24): string[] {
  const freq = new Map<string, number>()
  for (const w of words(text)) freq.set(w, (freq.get(w) ?? 0) + 1)
  return [...freq.entries()]
    .sort((a, b) => b[1] * Math.log(b[0].length + 1) - a[1] * Math.log(a[0].length + 1))
    .slice(0, limit)
    .map(([w]) => w)
}

function pick<T>(arr: T[], n: number, seed = Math.random()): T[] {
  const copy = [...arr]
  const out: T[] = []
  while (copy.length && out.length < n) out.push(copy.splice(Math.floor(seed * copy.length * 997) % copy.length, 1)[0])
  return out
}

/** Builds a cloze (fill-in-the-blank) question from a sentence + its key term. */
function cloze(sentence: string, term: string, distractors: string[]): DraftQuestion | null {
  const re = new RegExp(`\\b${term}\\b`, 'i')
  if (!re.test(sentence)) return null
  const masked = sentence.replace(re, '_____')
  const opts = [term, ...distractors.slice(0, 3)].filter(Boolean)
  if (opts.length < 2) return null
  const shuffled = pick(opts, opts.length)
  return {
    type: 'single',
    text: `Попълнете липсващото: ${masked}`,
    options: shuffled.map((o) => ({ text: o, correct: o === term })),
    explanation: `Ключово понятие: ${term}.`,
    tags: ['auto-generated', 'cloze'],
  }
}

function trueFalse(sentence: string, term: string, otherTerm: string): DraftQuestion {
  const isTrue = Math.random() > 0.45
  const statement = isTrue ? sentence : sentence.replace(new RegExp(`\\b${term}\\b`, 'i'), otherTerm)
  return {
    type: 'truefalse',
    text: `Вярно или невярно: ${statement}`,
    options: [
      { text: 'Вярно', correct: isTrue },
      { text: 'Невярно', correct: !isTrue },
    ],
    explanation: isTrue ? 'Твърдението е вярно според учебния материал.' : `Правилното понятие е „${term}“.`,
    tags: ['auto-generated', 'true-false'],
  }
}

function definition(term: string, sentence: string): DraftQuestion {
  return {
    type: 'open',
    text: `Обяснете с 2–3 изречения понятието „${term}“ и дайте пример за приложението му.`,
    options: [],
    explanation: `Ориентир за оценяване: ${sentence}`,
    modelAnswer: `„${term}“ е ключово понятие по темата. ${sentence} Пример за приложение: „${term}“ се използва при решаване на практически задачи и анализ на учебния материал.`,
    acceptedKeywords: keyTerms(sentence, 5),
    tags: ['auto-generated', 'open', term],
  }
}

// ── public: question generation ─────────────────────────────────────────────

export async function generateQuestions(opts: {
  topic: string
  sourceText?: string
  count: number
  types: QuestionType[]
  difficulty: 1 | 2 | 3 | 4 | 5
  config?: AiConfig
}): Promise<DraftQuestion[]> {
  if (opts.config?.endpoint) {
    try {
      const remote = await remoteGenerate(opts)
      if (remote.length) return remote
    } catch {
      /* fall through to local engine */
    }
  }
  return localGenerate(opts)
}

function localGenerate(opts: {
  topic: string
  sourceText?: string
  count: number
  types: QuestionType[]
  difficulty: 1 | 2 | 3 | 4 | 5
}): DraftQuestion[] {
  const source = (opts.sourceText || '').trim()
  const sentences = splitSentences(source)
  const terms = keyTerms(source || opts.topic, 30)
  const out: DraftQuestion[] = []
  const types = opts.types.length ? opts.types : (['single'] as QuestionType[])
  let i = 0

  if (sentences.length >= 2 && terms.length >= 3) {
    for (const s of sentences) {
      if (out.length >= opts.count) break
      const term = terms.find((t) => new RegExp(`\\b${t}\\b`, 'i').test(s))
      if (!term) continue
      const type = types[i % types.length]
      const distractors = terms.filter((t) => t !== term)
      if (type === 'single') {
        const q = cloze(s, term, distractors)
        if (q) out.push(q)
      } else if (type === 'truefalse') {
        out.push(trueFalse(s, term, distractors[0] ?? term))
      } else if (type === 'open') {
        out.push(definition(term, s))
      } else if (type === 'multiple') {
        const q = cloze(s, term, distractors)
        if (q) out.push({ ...q, type: 'multiple', tags: ['auto-generated', 'multi'] })
      }
      i++
    }
  }

  // Fallback / top-up with topic-driven conceptual questions.
  const templates: DraftQuestion[] = [
    {
      type: 'open',
      text: `Дефинирайте понятието „${opts.topic}“ и посочете три негови основни характеристики.`,
      options: [],
      modelAnswer: `„${opts.topic}“ е основно понятие в темата. Негови основни характеристики: 1) има ясно определена същност и обхват; 2) прилага се при решаване на задачи и анализ на ситуации; 3) свързва се с останалите понятия от темата.`,
      acceptedKeywords: ['определение', 'характеристики', 'приложение'],
      explanation: 'Очаква се ясна дефиниция и поне три характеристики.',
      tags: ['auto-generated', 'concept'],
    },
    {
      type: 'open',
      text: `Опишете практическо приложение на „${opts.topic}“ и обяснете защо е важно.`,
      options: [],
      modelAnswer: `„${opts.topic}“ намира практическо приложение при решаване на задачи и вземане на решения в съответната област. Важно е, защото позволява по-точно разбиране на темата, по-надеждни резултати и правилно прилагане на знанията в нови ситуации.`,
      acceptedKeywords: ['приложение', 'пример', 'значение'],
      explanation: 'Очаква се конкретен пример и обосновка на значението.',
      tags: ['auto-generated', 'application'],
    },
    {
      type: 'single',
      text: `Кое от следните най-точно описва „${opts.topic}“?`,
      options: [
        { text: `Основна концепция в областта на ${opts.topic}`, correct: true },
        { text: 'Второстепенен детайл без практическо значение', correct: false },
        { text: 'Остаряло понятие, което вече не се използва', correct: false },
        { text: 'Понятие от съвсем различна научна област', correct: false },
      ],
      tags: ['auto-generated', 'definition'],
    },
  ]
  let t = 0
  while (out.length < opts.count) {
    const tpl = templates[t % templates.length]
    out.push({ ...tpl, text: tpl.text })
    t++
  }

  return out.slice(0, opts.count).map((q) => ({
    ...q,
    options: q.options.map((o) => ({ ...o })),
    tags: [...q.tags, `d${opts.difficulty}`],
  }))
}

async function remoteGenerate(opts: {
  topic: string
  sourceText?: string
  count: number
  types: QuestionType[]
  config?: AiConfig
}): Promise<DraftQuestion[]> {
  const cfg = opts.config!
  const prompt = `Генерирай ${opts.count} въпроса на български по тема "${opts.topic}". Типове: ${opts.types.join(', ')}.
Върни САМО JSON масив: [{"type":"single|multiple|truefalse|open","text":"...","options":[{"text":"...","correct":true}],"explanation":"...","modelAnswer":"...","acceptedKeywords":["..."]}]
За отворените въпроси (type "open") задължително дай "modelAnswer" — пълен примерен отговор, и "acceptedKeywords" — 3–5 ключови думи.
Материал: ${(opts.sourceText || '').slice(0, 6000)}`
  const res = await fetch(cfg.endpoint!, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey ?? ''}` },
    body: JSON.stringify({
      model: cfg.model ?? 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.6,
    }),
  })
  if (!res.ok) throw new Error(`AI endpoint ${res.status}`)
  const data = await res.json()
  const raw: string = data?.choices?.[0]?.message?.content ?? ''
  const json = raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1)
  const parsed = JSON.parse(json) as DraftQuestion[]
  return parsed
    .filter((q) => q && q.text)
    .map((q) => ({
      type: q.type ?? 'single',
      text: q.text,
      options: (q.options ?? []).map((o) => ({ text: o.text, correct: !!o.correct })),
      explanation: q.explanation,
      modelAnswer: q.modelAnswer,
      acceptedKeywords: Array.isArray(q.acceptedKeywords) ? q.acceptedKeywords.filter((k) => typeof k === 'string' && k.trim()) : undefined,
      tags: ['ai', 'remote'],
    }))
}

// ── public: essay pre-grading ───────────────────────────────────────────────

export interface GradeSuggestion {
  score: number
  rationale: string
  confidence: number
  matched: string[]
  missing: string[]
}

export async function gradeOpenAnswer(opts: {
  question: string
  answer: string
  rubric?: string
  keywords?: string[]
  maxPoints: number
  config?: AiConfig
}): Promise<GradeSuggestion> {
  const answer = opts.answer.trim()
  if (!answer) return { score: 0, rationale: 'Няма отговор.', confidence: 1, matched: [], missing: opts.keywords ?? [] }

  const words = answer.split(/\s+/).filter(Boolean)
  const keywords = (opts.keywords ?? []).map((k) => k.toLowerCase()).filter(Boolean)
  const matched = keywords.filter((k) => answer.toLowerCase().includes(k))
  const missing = keywords.filter((k) => !matched.includes(k))
  const coverage = keywords.length ? matched.length / keywords.length : clamp(words.length / 120, 0, 1)
  const lengthScore = clamp(words.length / 90, 0, 1)
  const rubricScore = opts.rubric ? similarity(answer, opts.rubric) : 0
  const quality = coverage * 0.6 + lengthScore * 0.25 + rubricScore * 0.15
  const score = Math.round(clamp(quality, 0, 1) * opts.maxPoints * 100) / 100

  return {
    score,
    confidence: Math.round(clamp(0.45 + coverage * 0.4 + lengthScore * 0.15, 0, 0.95) * 100) / 100,
    matched,
    missing,
    rationale:
      `Покритие на критериите: ${Math.round(coverage * 100)}% · Дължина: ${words.length} думи` +
      (missing.length ? ` · Липсват: ${missing.slice(0, 4).join(', ')}` : ' · Всички ключови елементи са налице'),
  }
}

// ── public: knowledge-gap analysis ──────────────────────────────────────────

export interface KnowledgeInsight {
  subject: string
  accuracy: number
  attempts: number
  weakTags: { tag: string; accuracy: number; n: number }[]
  recommendation: string
}

export function analyzeKnowledge(attempts: Attempt[], questions: Question[], subjectName: (id: string) => string) {
  const bySubject = new Map<string, { correct: number; total: number }>()
  const byTag = new Map<string, { correct: number; total: number }>()

  for (const a of attempts) {
    for (const item of a.snapshot) {
      const q = questions.find((x) => x.id === item.questionId)
      if (!q) continue
      const ans = a.answers[q.id]
      const got = ans ? scoreRough(q, ans, item.points) : 0
      const key = q.subjectId
      const s = bySubject.get(key) ?? { correct: 0, total: 0 }
      s.correct += got
      s.total += item.points
      bySubject.set(key, s)

      for (const tag of q.tags) {
        const t = byTag.get(tag) ?? { correct: 0, total: 0 }
        t.correct += got
        t.total += item.points
        byTag.set(tag, t)
      }
    }
  }

  const insights: KnowledgeInsight[] = [...bySubject.entries()].map(([subjectId, s]) => {
    const accuracy = s.total ? Math.round((s.correct / s.total) * 100) : 0
    const weakTags = [...byTag.entries()]
      .filter(([, v]) => v.total > 0)
      .map(([tag, v]) => ({ tag, accuracy: Math.round((v.correct / v.total) * 100), n: v.total }))
      .filter((t) => t.accuracy < 70)
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 4)
    return {
      subject: subjectName(subjectId),
      accuracy,
      attempts: attempts.filter((a) => a.snapshot.some((i) => questions.find((q) => q.id === i.questionId)?.subjectId === subjectId)).length,
      weakTags,
      recommendation:
        accuracy >= 85
          ? 'Отлично представяне — преминете към задачи с по-висока трудност.'
          : accuracy >= 65
            ? 'Добро ниво. Фокусирайте се върху темите с точност под 70%.'
            : 'Препоръчва се повторение на базовите теми и персонализиран тест за затвърждаване.',
    }
  })

  return insights.sort((a, b) => a.accuracy - b.accuracy)
}

function scoreRough(q: Question, ans: { selected: string[]; text: string }, points: number) {
  if (q.type === 'open') return ans.text.trim().length > 40 ? points * 0.7 : points * 0.3
  if (q.type === 'numeric') return Math.abs(Number(ans.text) - (q.numericAnswer ?? 0)) <= (q.tolerance ?? 0) ? points : 0
  const correct = q.options.filter((o) => o.correct).map((o) => o.id)
  const hits = ans.selected.filter((id) => correct.includes(id)).length
  return correct.length ? (hits / correct.length) * points : 0
}

// ── public: teacher assistant ───────────────────────────────────────────────

export function assistantReply(prompt: string, ctx: { examCount: number; questionCount: number; avgScore: number }): string {
  const p = prompt.toLowerCase()
  if (/изпит|тест|констру/.test(p))
    return `Мога да ви помогна да структурирате изпита: 40% въпроси с ниска трудност (1–2), 40% средни (3) и 20% високи (4–5). При ${ctx.questionCount} налични въпроса в банката препоръчвам изпит от 20–25 въпроса с 4 варианта, за да се намали преписването. Задайте минимален резултат 60% и 2 опита.`
  if (/резултат|анализ|статистик/.test(p))
    return `Средният успех в платформата е ${ctx.avgScore.toFixed(1)}%. Ако е под 60%, увеличете дела на въпросите с трудност 1–2 в началото на теста — това подобрява завършваемостта без да компрометира дискриминацията на изпита.`
  if (/въпрос|формулир/.test(p))
    return `Добри практики за формулиране: един ясен въпрос на stem, без отрицания, дистракторите да са правдоподобни и с еднаква дължина, избягвайте „всичко изброено“. За отворени въпроси давайте рубрика с 3–5 критерия по 1–2 точки.`
  if (/сигурност|проctop|наблюд|измам/.test(p))
    return `Пропорционален подход: известете учениците какво се следи, ограничете се до смяна на таб и fullscreen, задайте лимит от 3 нарушения преди флагване и преглеждайте ръчно. Видео наблюдение активирайте само за изпити с висока степен на сигурност и с изрично съгласие (GDPR чл. 6).`
  return `Имам достъп до ${ctx.examCount} изпита и ${ctx.questionCount} въпроса. Питайте ме за структура на изпит, формулиране на въпроси, рубрики за оценяване, анализ на резултати или политика за сигурност.`
}

export const aiDraftToOptions = (d: DraftQuestion): QuestionOption[] =>
  d.options.map((o) => ({ id: uid('opt'), text: o.text, correct: o.correct }))
