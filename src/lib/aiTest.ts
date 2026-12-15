import type { QuestionType } from '../types'

/** Draft handoff between AI Tools → „Създай тест с тези въпроси“ and the test builder. */
export interface AiTestHandoffQuestion {
  type: QuestionType
  text: string
  points: number
  options: { text: string; correct: boolean }[]
  explanation?: string
  modelAnswer?: string
  acceptedKeywords?: string[]
}

export interface AiTestHandoff {
  title: string
  subjectId: string
  questions: AiTestHandoffQuestion[]
}

const KEY = 'easyexam.aiTestHandoff'

export function saveAiTestHandoff(data: AiTestHandoff) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(data))
  } catch {
    /* storage unavailable — ignore */
  }
}

/** Reads the pending handoff without consuming it (safe for React strict-mode double renders). */
export function readAiTestHandoff(): AiTestHandoff | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AiTestHandoff
    if (!parsed || !Array.isArray(parsed.questions)) return null
    return parsed
  } catch {
    return null
  }
}

export function clearAiTestHandoff() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
