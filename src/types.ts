// ─────────────────────────────────────────────────────────────────────────────
// EasyExam — core domain model
// Multi-tenant SaaS: every tenant-scoped document carries an `orgId`.
// ─────────────────────────────────────────────────────────────────────────────

export type Role = 'superadmin' | 'org_admin' | 'teacher' | 'proctor' | 'student'
export type OrgType = 'university' | 'school' | 'language_center' | 'training_center'

export type PlanId = 'starter' | 'school' | 'university' | 'enterprise'

export interface Plan {
  id: PlanId
  name: string
  priceMonthly: number
  priceYearly: number
  seats: number
  examsPerMonth: number
  aiCredits: number
  features: string[]
}

export interface Organization {
  id: string
  name: string
  type: OrgType
  slug: string
  plan: PlanId
  brandColor: string
  logoText: string
  customDomain?: string
  country: string
  createdAt: string
  status: 'active' | 'trial' | 'suspended'
  settings: OrgSettings
}

export interface OrgSettings {
  defaultScaleId: string
  proctoringEnabled: boolean
  gdprRetentionDays: number
  timezone: string
  allowSelfRegistration: boolean
}

export interface UserProfile {
  id: string
  orgId: string
  email: string
  displayName: string
  /** Primary role (the most privileged one) — kept in sync with `roles`. */
  role: Role
  /** All roles the user holds: admin + teacher, teacher + proctor, student + proctor… */
  roles?: Role[]
  status: 'active' | 'invited' | 'suspended' | 'merged'
  groupIds: string[]
  faculty?: string
  studentNumber?: string
  phone?: string
  createdAt: string
  lastLoginAt?: string
  locale: 'bg' | 'en'
}

export type GroupKind = 'class' | 'course' | 'faculty' | 'department' | 'specialty' | 'semester'

export interface Group {
  id: string
  orgId: string
  name: string
  kind: GroupKind
  parentId?: string
  academicYear?: string
  teacherIds: string[]
  notes?: string
}

export interface Subject {
  id: string
  orgId: string
  name: string
  code: string
  kind: 'subject' | 'discipline' | 'course'
  description?: string
  color: string
}

export type QuestionType = 'single' | 'multiple' | 'truefalse' | 'open' | 'numeric' | 'puzzle'

export interface MediaRef {
  kind: 'image' | 'video' | 'audio'
  url: string
  caption?: string
}

export interface QuestionOption {
  id: string
  text: string
  correct: boolean
}

/** A definition → meaning pair used by the matching "puzzle" question type. */
export interface PuzzlePair {
  id: string
  left: string
  right: string
}

export interface Question {
  id: string
  orgId: string
  subjectId: string
  type: QuestionType
  text: string
  media: MediaRef[]
  options: QuestionOption[]
  /** matching pairs for puzzle questions */
  pairs?: PuzzlePair[]
  /** accepted keywords for open questions (used by the AI pre-grader) */
  acceptedKeywords: string[]
  /** sample / model answer for open questions — shown to the teacher while grading */
  modelAnswer?: string
  numericAnswer?: number
  tolerance?: number
  points: number
  difficulty: 1 | 2 | 3 | 4 | 5
  tags: string[]
  explanation?: string
  createdAt: string
  createdBy: string
  aiGenerated?: boolean
  usageCount: number
}

export interface ExamItem {
  questionId: string
  points: number
  order: number
}

export interface ExamSettings {
  fullscreen: boolean
  proctoring: boolean
  tabSwitchLimit: number
  requireCamera: boolean
  showResults: 'immediately' | 'after_close' | 'manual'
  reviewAllowed: boolean
  shuffleOptions: boolean
  autoSave: boolean
  resumeSession: boolean
  partialCredit: boolean
  plagiarismCheck: boolean
}

export interface Exam {
  id: string
  orgId: string
  title: string
  subjectId: string
  description: string
  instructions: string
  mode: 'fixed' | 'pool'
  items: ExamItem[]
  poolQuestionIds: string[]
  poolCount: number
  variants: number
  durationMin: number
  /** Optional per-question time (minutes); total duration is derived from it. */
  minutesPerQuestion?: number
  opensAt: string
  closesAt: string
  passScore: number
  maxAttempts: number
  scaleId: string
  groupIds: string[]
  /** Individual students who may take this exam (in addition to groupIds). */
  assignedUserIds?: string[]
  settings: ExamSettings
  status: 'draft' | 'scheduled' | 'active' | 'closed'
  createdAt: string
  createdBy: string
}

export interface Violation {
  kind: 'tab_switch' | 'focus_loss' | 'fullscreen_exit' | 'copy_paste' | 'devtools' | 'multiple_faces' | 'no_face' | 'time_anomaly' | 'plagiarism'
  at: string
  detail: string
  severity: 'low' | 'medium' | 'high'
}

export interface Answer {
  selected: string[]
  text: string
  flagged: boolean
  timeSpentSec: number
}

export interface Attempt {
  id: string
  orgId: string
  examId: string
  userId: string
  variant: number
  status: 'in_progress' | 'submitted' | 'graded'
  startedAt: string
  submittedAt?: string
  deadlineAt: string
  answers: Record<string, Answer>
  /** per-question manual points for open answers, keyed by questionId */
  manualScores?: Record<string, number>
  autoScore: number
  manualScore: number
  totalScore: number
  maxScore: number
  percent: number
  grade: string
  feedback?: string
  gradedBy?: string
  gradedAt?: string
  violations: Violation[]
  tabSwitches: number
  riskScore: number
  ip?: string
  device?: string
  /** snapshot of the rendered exam so variants stay stable */
  snapshot: ExamItem[]
}

export interface GradeBand {
  min: number
  max: number
  label: string
  gpa?: number
}

export interface GradingScale {
  id: string
  orgId: string
  name: string
  kind: 'numeric' | 'ects' | 'percent' | 'cefr'
  bands: GradeBand[]
}

export interface CertificateSigner {
  name: string
  role?: string
  /** Data URL of the drawn electronic signature */
  signatureDataUrl: string
}

export interface Certificate {
  id: string
  orgId: string
  /** Empty for manually issued certificates (not tied to an attempt). */
  attemptId: string
  userId: string
  /** Empty for manually issued certificates. */
  examId: string
  number: string
  issuedAt: string
  level?: string
  score: number
  /** Manual certificate details */
  manual?: boolean
  title?: string
  description?: string
  signerName?: string
  /** Data URL of the drawn electronic signature */
  signatureDataUrl?: string
  /** One or more electronic signatures (each with its own name/role and drawn signature). */
  signers?: CertificateSigner[]
  issuedBy?: string
}

export interface Notification {
  id: string
  orgId: string
  userId: string | '*'
  title: string
  body: string
  kind: 'exam' | 'result' | 'system' | 'message'
  read: boolean
  createdAt: string
  link?: string
  /** When set to "staff", only admins/teachers/proctors see this notification. */
  audience?: 'staff'
}

export interface AuditEntry {
  id: string
  orgId: string
  actorId: string
  actorName: string
  action: string
  target: string
  meta?: string
  createdAt: string
}

export interface Invoice {
  id: string
  number: string
  amount: number
  currency: string
  status: 'paid' | 'open' | 'void'
  issuedAt: string
  period: string
}

export interface Subscription {
  id: string
  orgId: string
  plan: PlanId
  seats: number
  billing: 'monthly' | 'yearly'
  status: 'active' | 'past_due' | 'canceled' | 'trialing'
  renewsAt: string
  invoices: Invoice[]
}

export interface ApiKey {
  id: string
  orgId: string
  label: string
  prefix: string
  createdAt: string
  lastUsedAt?: string
  scopes: string[]
}

export interface Session {
  uid: string
  email: string
  displayName: string
  role: Role
  orgId: string
  demo?: boolean
}

export const PLANS: Plan[] = [
  {
    id: 'starter',
    name: 'Starter',
    priceMonthly: 49,
    priceYearly: 490,
    seats: 50,
    examsPerMonth: 20,
    aiCredits: 100,
    features: ['До 50 потребители', '20 изпита / месец', 'Създаване на тестове', 'Автоматично оценяване', 'Имейл известия'],
  },
  {
    id: 'school',
    name: 'School',
    priceMonthly: 149,
    priceYearly: 1490,
    seats: 500,
    examsPerMonth: 200,
    aiCredits: 600,
    features: ['До 500 потребители', 'Класове и паралелки', 'Родителски профили', 'Сертификати', 'Прокторинг (базов)'],
  },
  {
    id: 'university',
    name: 'University',
    priceMonthly: 399,
    priceYearly: 3990,
    seats: 5000,
    examsPerMonth: 2000,
    aiCredits: 3000,
    features: ['До 5 000 потребители', 'Факултети и сесии', 'Протоколи и комисии', 'API + SSO', 'Разширен прокторинг'],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    priceMonthly: 899,
    priceYearly: 8990,
    seats: 100000,
    examsPerMonth: 100000,
    aiCredits: 20000,
    features: ['Неограничени потребители', 'Собствен домейн', 'SLA 99.95%', 'Отделен tenant', 'Персонализирани интеграции'],
  },
]

export const ROLE_LABELS: Record<Role, string> = {
  superadmin: 'Суперадмин',
  org_admin: 'Администратор',
  teacher: 'Преподавател',
  proctor: 'Квестор',
  student: 'Ученик / Студент',
}

export const ROLE_HINTS: Record<Role, string> = {
  superadmin: 'Пълен достъп до всички организации в платформата',
  org_admin: 'Управлява потребители, изпити, оценки и настройки на организацията',
  teacher: 'Създава въпроси и изпити, проверява и оценява',
  proctor: 'Наблюдава изпитни сесии на живо и разглежда нарушения',
  student: 'Полага изпити и вижда собствените си резултати',
}

export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  university: 'Университет',
  school: 'Училище',
  language_center: 'Езиков център',
  training_center: 'Обучителна школа',
}

export const GROUP_KIND_LABELS: Record<GroupKind, string> = {
  class: 'Клас / паралелка',
  course: 'Курс',
  faculty: 'Факултет',
  department: 'Катедра',
  specialty: 'Специалност',
  semester: 'Семестър',
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: 'Един верен отговор',
  multiple: 'Няколко верни отговора',
  truefalse: 'Вярно / Невярно',
  open: 'Отворен отговор',
  numeric: 'Числов отговор',
  puzzle: 'Пъзел (свързване)',
}

export const DIFFICULTY_LABELS: Record<number, string> = {
  1: 'Много лесно',
  2: 'Лесно',
  3: 'Средно',
  4: 'Трудно',
  5: 'Много трудно',
}
