/**
 * Seed data: three fully populated tenants (university, school, language centre)
 * with users, groups, subjects, a question bank, exams, graded attempts,
 * certificates, notifications, audit trail, subscription and API keys.
 *
 * Used both for the offline demo store and for bootstrapping a real Firestore
 * project (Settings → Начални данни).
 */
import { rolesOf } from './roles'
import type {
  ApiKey,
  Attempt,
  AuditEntry,
  Certificate,
  Exam,
  GradeBand,
  Group,
  GradingScale,
  Notification,
  Organization,
  Question,
  QuestionOption,
  QuestionType,
  Role,
  Subject,
  Subscription,
  UserProfile,
  Violation,
} from '../types'
import { db } from './db'
import { autoScoreAttempt, buildVariantItems, gradeFor, riskScoreOf } from './grading'
import { translit, uid } from './utils'

// deterministic RNG so the demo looks identical on every reset
let seedState = 20260412
const rnd = () => {
  seedState = (seedState * 1103515245 + 12345) % 2147483648
  return seedState / 2147483648
}
const pickOne = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]
const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1))
const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString()
const daysAhead = (d: number) => new Date(Date.now() + d * 86400000).toISOString()

const FIRST = [
  'Мария', 'Иван', 'Елена', 'Георги', 'Нина', 'Петър', 'Виктория', 'Александър', 'Радостина', 'Димитър',
  'Калина', 'Николай', 'Стела', 'Тодор', 'Ивелина', 'Борис', 'Гергана', 'Мартин', 'Десислава', 'Красимир',
  'Цветелина', 'Симеон', 'Анелия', 'Румен', 'Петя', 'Любомир', 'Яна', 'Емил', 'Магдалена', 'Христо',
]
const LAST = [
  'Петрова', 'Георгиев', 'Стоянова', 'Димитров', 'Иванова', 'Николов', 'Тодорова', 'Христов', 'Маринова',
  'Ангелов', 'Ковачева', 'Симеонов', 'Василева', 'Костов', 'Йорданова', 'Атанасов', 'Найденова', 'Павлов',
  'Илиева', 'Митев', 'Захариева', 'Бонев', 'Станчева', 'Лазов', 'Кирилова', 'Радев', 'Тонева', 'Спасов',
  'Михайлова', 'Ганчев',
]
const name = () => `${pickOne(FIRST)} ${pickOne(LAST)}`
const slug = (s: string) => translit(s)

const opt = (text: string, correct = false): QuestionOption => ({ id: uid('opt'), text, correct })

interface QSeed {
  subject: string
  type: QuestionType
  text: string
  options?: [string, boolean][]
  points?: number
  difficulty?: 1 | 2 | 3 | 4 | 5
  tags?: string[]
  keywords?: string[]
  numeric?: number
  tolerance?: number
  explanation?: string
}

const QUESTIONS: QSeed[] = [
  // ── Бази данни (университет) ──
  {
    subject: 'subj_db', type: 'single', points: 4, difficulty: 2, tags: ['SQL', 'заявки'],
    text: 'Коя SQL клауза се използва за филтриране на редове преди групиране?',
    options: [['WHERE', true], ['HAVING', false], ['ORDER BY', false], ['LIMIT', false]],
    explanation: 'WHERE филтрира редове преди GROUP BY, а HAVING — след агрегиране.',
  },
  {
    subject: 'subj_db', type: 'multiple', points: 5, difficulty: 3, tags: ['нормализация', 'схема'],
    text: 'Кои от изброените са свойства на трета нормална форма (3НФ)?',
    options: [
      ['Таблицата е във 2НФ', true],
      ['Няма транзитивни зависимости', true],
      ['Всички атрибути са атомарни', true],
      ['Позволява повторение на групи от данни', false],
    ],
    explanation: '3НФ изисква 2НФ + липса на транзитивни зависимости между неключови атрибути.',
  },
  {
    subject: 'subj_db', type: 'single', points: 4, difficulty: 3, tags: ['индекси', 'производителност'],
    text: 'Какъв индекс се създава автоматично при дефиниране на PRIMARY KEY?',
    options: [['Уникален клъстериран индекс', true], ['Пълен текстов индекс', false], ['Хеш индекс', false], ['Не се създава индекс', false]],
  },
  {
    subject: 'subj_db', type: 'truefalse', points: 3, difficulty: 2, tags: ['ACID', 'транзакции'],
    text: 'Свойството „изолираност“ (Isolation) гарантира, че паралелни транзакции не виждат междинните си състояния.',
    options: [['Вярно', true], ['Невярно', false]],
  },
  {
    subject: 'subj_db', type: 'open', points: 8, difficulty: 4, tags: ['проектиране', 'ER'],
    text: 'Опишете разликата между 1:N и M:N връзка в релационен модел и обяснете как се реализира M:N връзка физически.',
    keywords: ['междинна таблица', 'външен ключ', 'връзка', 'many-to-many'],
    explanation: 'Очаква се: M:N се реализира чрез междинна (junction) таблица с два външни ключа и съставен първичен ключ.',
  },
  {
    subject: 'subj_db', type: 'single', points: 4, difficulty: 4, tags: ['SQL', 'агрегация'],
    text: 'Кой оператор връща редове, за които няма съвпадение в дясната таблица?',
    options: [['LEFT JOIN … WHERE right.id IS NULL', true], ['INNER JOIN', false], ['CROSS JOIN', false], ['UNION ALL', false]],
  },
  {
    subject: 'subj_db', type: 'numeric', points: 3, difficulty: 3, tags: ['SQL', 'изчисление'], numeric: 12, tolerance: 0,
    text: 'Колко реда ще върне CROSS JOIN между таблица с 3 реда и таблица с 4 реда?',
  },
  {
    subject: 'subj_db', type: 'single', points: 4, difficulty: 2, tags: ['ключове'],
    text: 'Кое твърдение за външния ключ (FOREIGN KEY) е вярно?',
    options: [
      ['Осигурява референтна цялост между таблици', true],
      ['Задължително е уникален в таблицата', false],
      ['Може да сочи към произволен текстов файл', false],
      ['Замества първичния ключ', false],
    ],
  },
  // ── Основи на програмирането ──
  {
    subject: 'subj_prog', type: 'single', points: 3, difficulty: 1, tags: ['алгоритми', 'сложност'],
    text: 'Каква е сложността на двоичното търсене в сортиран масив?',
    options: [['O(log n)', true], ['O(n)', false], ['O(n log n)', false], ['O(n²)', false]],
  },
  {
    subject: 'subj_prog', type: 'single', points: 3, difficulty: 2, tags: ['структури от данни'],
    text: 'Коя структура работи на принципа FIFO?',
    options: [['Опашка', true], ['Стек', false], ['Двоично дърво', false], ['Хеш таблица', false]],
  },
  {
    subject: 'subj_prog', type: 'multiple', points: 5, difficulty: 3, tags: ['ООП'],
    text: 'Кои са принципи на обектно-ориентираното програмиране?',
    options: [
      ['Капсулация', true],
      ['Наследяване', true],
      ['Полиморфизъм', true],
      ['Компилация', false],
    ],
  },
  {
    subject: 'subj_prog', type: 'truefalse', points: 2, difficulty: 2, tags: ['git'],
    text: 'Командата git merge създава нов комит при fast-forward сливане.',
    options: [['Вярно', false], ['Невярно', true]],
  },
  {
    subject: 'subj_prog', type: 'open', points: 7, difficulty: 4, tags: ['рекурсия'],
    text: 'Обяснете какво е рекурсия и посочете две условия, при които е по-подходяща от итерация.',
    keywords: ['база', 'стек', 'дърво', 'разделяй'],
  },
  {
    subject: 'subj_prog', type: 'numeric', points: 3, difficulty: 2, tags: ['изчисление'], numeric: 120, tolerance: 0,
    text: 'Колко пъти се изпълнява тялото на цикъл for i = 1 to 5, вложен в цикъл for j = 1 to 24?',
  },
  // ── Английски език ──
  {
    subject: 'subj_eng', type: 'single', points: 2, difficulty: 2, tags: ['grammar', 'B2'],
    text: 'Choose the correct form: "By the time we arrived, the film ___."',
    options: [['had already started', true], ['has already started', false], ['already starts', false], ['was already starting', false]],
    explanation: 'Past perfect за действие, приключило преди друго минало действие.',
  },
  {
    subject: 'subj_eng', type: 'single', points: 2, difficulty: 3, tags: ['grammar', 'conditionals'],
    text: 'If I ___ more time, I would take the advanced course.',
    options: [['had', true], ['have', false], ['will have', false], ['would have', false]],
  },
  {
    subject: 'subj_eng', type: 'single', points: 2, difficulty: 3, tags: ['vocabulary', 'collocations'],
    text: 'Choose the collocation: "to ___ a decision".',
    options: [['make', true], ['do', false], ['take', false], ['give', false]],
  },
  {
    subject: 'subj_eng', type: 'multiple', points: 3, difficulty: 4, tags: ['grammar', 'passive'],
    text: 'Which sentences are grammatically correct?',
    options: [
      ['The report was written by the team.', true],
      ['The report were written by the team.', false],
      ['The report has been written by the team.', true],
      ['The report was wrote by the team.', false],
    ],
  },
  {
    subject: 'subj_eng', type: 'open', points: 10, difficulty: 4, tags: ['writing', 'B2'],
    text: 'Write 100–140 words: "Some people believe online exams are less reliable than paper-based ones." Discuss both views and give your opinion.',
    keywords: ['however', 'therefore', 'in my opinion', 'reliable', 'advantage'],
  },
  {
    subject: 'subj_eng', type: 'truefalse', points: 2, difficulty: 2, tags: ['grammar', 'articles'],
    text: 'The sentence "She is studying at the university of Sofia" is correct.',
    options: [['Вярно', false], ['Невярно', true]],
    explanation: 'Правилно: "the University of Sofia" (с главна буква) или "Sofia University".',
  },
  // ── Математика ──
  {
    subject: 'subj_math', type: 'single', points: 3, difficulty: 2, tags: ['алгебра', 'уравнения'],
    text: 'Кое е решението на уравнението 2x − 5 = 11?',
    options: [['x = 8', true], ['x = 3', false], ['x = 6', false], ['x = 16', false]],
  },
  {
    subject: 'subj_math', type: 'single', points: 3, difficulty: 3, tags: ['геометрия'],
    text: 'Лицето на триъгълник със страни 6 cm и височина 4 cm към нея е:',
    options: [['12 cm²', true], ['24 cm²', false], ['10 cm²', false], ['48 cm²', false]],
  },
  {
    subject: 'subj_math', type: 'numeric', points: 3, difficulty: 3, tags: ['прогресии'], numeric: 45, tolerance: 0,
    text: 'Сборът на първите 9 члена на аритметична прогресия с a₁ = 1 и d = 1 е:',
  },
  {
    subject: 'subj_math', type: 'multiple', points: 4, difficulty: 3, tags: ['функции'],
    text: 'Кои от функциите са четни?',
    options: [['f(x) = x²', true], ['f(x) = x³', false], ['f(x) = cos x', true], ['f(x) = sin x', false]],
  },
  {
    subject: 'subj_math', type: 'open', points: 8, difficulty: 4, tags: ['доказателство'],
    text: 'Докажете, че сборът на два четни числа е четно число.',
    keywords: ['2k', '2m', 'сбор', 'четно'],
  },
  // ── Български език ──
  {
    subject: 'subj_bg', type: 'single', points: 3, difficulty: 2, tags: ['правопис'],
    text: 'В кой ред е допусната правописна грешка?',
    options: [['разбирасе, все пак', true], ['все пак, например', false], ['например, разбира се', false], ['безспорно, следователно', false]],
  },
  {
    subject: 'subj_bg', type: 'single', points: 3, difficulty: 3, tags: ['пунктуация'],
    text: 'Кое изречение е пунктуационно вярно?',
    options: [
      ['Когато пристигнахме, изпитът вече беше започнал.', true],
      ['Когато пристигнахме изпитът, вече беше започнал.', false],
      ['Когато, пристигнахме изпитът вече беше започнал.', false],
      ['Когато пристигнахме изпитът вече беше, започнал.', false],
    ],
  },
  {
    subject: 'subj_bg', type: 'open', points: 10, difficulty: 4, tags: ['есета'],
    text: 'Напишете есе (120–160 думи) на тема „Технологиите променят начина, по който учим“. Използвайте поне два аргумента.',
    keywords: ['аргумент', 'достъп', 'технологии', 'обучение'],
  },
  {
    subject: 'subj_bg', type: 'multiple', points: 4, difficulty: 3, tags: ['литература'],
    text: 'Кои произведения са от Иван Вазов?',
    options: [['Под игото', true], ['Епопея на забравените', true], ['Бай Ганьо', false], ['Железният светилник', false]],
  },
  // ── История ──
  {
    subject: 'subj_hist', type: 'single', points: 3, difficulty: 2, tags: ['средновековие'],
    text: 'През коя година е обявена независимостта на България?',
    options: [['1908', true], ['1878', false], ['1885', false], ['1912', false]],
  },
  {
    subject: 'subj_hist', type: 'single', points: 3, difficulty: 3, tags: ['възраждане'],
    text: 'Кой е автор на „История славянобългарска“?',
    options: [['Паисий Хилендарски', true], ['Софроний Врачански', false], ['Неофит Рилски', false], ['Петър Берон', false]],
  },
  {
    subject: 'subj_hist', type: 'truefalse', points: 2, difficulty: 2, tags: ['нова история'],
    text: 'Съединението на Княжество България с Източна Румелия е извършено през 1885 г.',
    options: [['Вярно', true], ['Невярно', false]],
  },
  {
    subject: 'subj_hist', type: 'open', points: 8, difficulty: 4, tags: ['анализ'],
    text: 'Обяснете с три аргумента защо Априлското въстание (1876) има ключово значение за Освобождението.',
    keywords: ['въстание', 'европа', 'освобождение', 'реакция'],
  },
  // ── Физика ──
  {
    subject: 'subj_phys', type: 'single', points: 3, difficulty: 2, tags: ['механика'],
    text: 'Единицата за сила в SI е:',
    options: [['нютон (N)', true], ['джаул (J)', false], ['паскал (Pa)', false], ['ват (W)', false]],
  },
  {
    subject: 'subj_phys', type: 'numeric', points: 4, difficulty: 3, tags: ['кинематика'], numeric: 20, tolerance: 0.1,
    text: 'Тяло се движи с 5 m/s в продължение на 4 s. Какъв път изминава (в метри)?',
  },
  {
    subject: 'subj_phys', type: 'open', points: 7, difficulty: 4, tags: ['енергия'],
    text: 'Формулирайте закона за запазване на механичната енергия и дайте пример.',
    keywords: ['кинетична', 'потенциална', 'запазва', 'триене'],
  },
]

const SUBJECTS: { id: string; orgId: string; name: string; code: string; kind: Subject['kind']; color: string }[] = [
  { id: 'subj_db', orgId: 'org_uni', name: 'Бази данни', code: 'CS-301', kind: 'discipline', color: '#7f00e5' },
  { id: 'subj_prog', orgId: 'org_uni', name: 'Основи на програмирането', code: 'CS-101', kind: 'discipline', color: '#7c3aed' },
  { id: 'subj_hist', orgId: 'org_uni', name: 'История на България', code: 'HIS-201', kind: 'discipline', color: '#b45309' },
  { id: 'subj_math', orgId: 'org_school', name: 'Математика', code: 'MAT', kind: 'subject', color: '#0f766e' },
  { id: 'subj_bg', orgId: 'org_school', name: 'Български език и литература', code: 'BEL', kind: 'subject', color: '#be123c' },
  { id: 'subj_phys', orgId: 'org_school', name: 'Физика', code: 'PHY', kind: 'subject', color: '#0369a1' },
  { id: 'subj_eng', orgId: 'org_lang', name: 'Английски език', code: 'EN', kind: 'course', color: '#c2410c' },
]

function buildQuestions(): Question[] {
  return QUESTIONS.map((q, i) => ({
    id: `q_${i + 1}`,
    orgId: SUBJECTS.find((s) => s.id === q.subject)!.orgId,
    subjectId: q.subject,
    type: q.type,
    text: q.text,
    media: [],
    options: (q.options ?? []).map(([text, correct]) => ({ id: uid('opt'), text, correct })),
    acceptedKeywords: q.keywords ?? [],
    numericAnswer: q.numeric,
    tolerance: q.tolerance,
    points: q.points ?? 3,
    difficulty: q.difficulty ?? 3,
    tags: q.tags ?? [],
    explanation: q.explanation,
    createdAt: daysAgo(int(20, 200)),
    createdBy: 'u_uni_teacher1',
    usageCount: int(0, 9),
  }))
}

// ── main builder ────────────────────────────────────────────────────────────

export interface SeedBundle {
  organizations: Organization[]
  users: UserProfile[]
  groups: Group[]
  subjects: Subject[]
  questions: Question[]
  exams: Exam[]
  scales: GradingScale[]
  attempts: Attempt[]
  certificates: Certificate[]
  notifications: Notification[]
  audit: AuditEntry[]
  subscriptions: Subscription[]
  apiKeys: ApiKey[]
}

export function buildSeed(): SeedBundle {
  seedState = 20260412

  const organizations: Organization[] = [
    {
      id: 'org_uni', name: 'Университет „Алма Матер“', type: 'university', slug: 'almamater', plan: 'university',
      brandColor: '#7f00e5', logoText: 'АМ', country: 'BG', createdAt: daysAgo(640), status: 'active',
      settings: { defaultScaleId: 'org_uni_scale_ects', proctoringEnabled: true, gdprRetentionDays: 730, timezone: 'Europe/Sofia', allowSelfRegistration: false },
    },
    {
      id: 'org_school', name: 'ПИГ „Св. Климент Охридски“', type: 'school', slug: 'pig-ohridski', plan: 'school',
      brandColor: '#0f766e', logoText: 'ПГ', country: 'BG', createdAt: daysAgo(410), status: 'active',
      settings: { defaultScaleId: 'org_school_scale_bg6', proctoringEnabled: true, gdprRetentionDays: 365, timezone: 'Europe/Sofia', allowSelfRegistration: false },
    },
    {
      id: 'org_lang', name: 'Лингва Център Варна', type: 'language_center', slug: 'lingua-varna', plan: 'starter',
      brandColor: '#c2410c', logoText: 'ЛЦ', country: 'BG', createdAt: daysAgo(95), status: 'trial',
      settings: { defaultScaleId: 'org_lang_scale_cefr', proctoringEnabled: false, gdprRetentionDays: 365, timezone: 'Europe/Sofia', allowSelfRegistration: true },
    },
  ]

  const users: UserProfile[] = []
  const pushUser = (u: Partial<UserProfile> & { id: string; orgId: string; displayName: string; email: string; role: Role }) =>
    users.push({
      status: 'active', groupIds: [], createdAt: daysAgo(int(30, 400)), locale: 'bg',
      lastLoginAt: daysAgo(int(0, 6)), ...u,
      roles: (u.roles?.length ? u.roles : [u.role]) as Role[],
    } as UserProfile)

  pushUser({ id: 'u_super', orgId: 'org_uni', displayName: 'Александър Димитров', email: 'admin@easyexam.app', role: 'superadmin' })
  pushUser({ id: 'u_uni_admin', orgId: 'org_uni', displayName: 'проф. Даниела Ковачева', email: 'd.kovacheva@almamater.bg', role: 'org_admin', faculty: 'ФМИ' })
  pushUser({ id: 'u_uni_teacher1', orgId: 'org_uni', displayName: 'доц. Иван Петров', email: 'i.petrov@almamater.bg', role: 'teacher', faculty: 'ФМИ' })
  pushUser({ id: 'u_uni_teacher2', orgId: 'org_uni', displayName: 'гл. ас. Елена Стоянова', email: 'e.stoyanova@almamater.bg', role: 'teacher', faculty: 'ФМИ' })
  pushUser({ id: 'u_uni_proctor', orgId: 'org_uni', displayName: 'Георги Николов', email: 'g.nikolov@almamater.bg', role: 'proctor' })

  pushUser({ id: 'u_sch_admin', orgId: 'org_school', displayName: 'Мария Тодорова', email: 'm.todorova@pig-ohridski.bg', role: 'org_admin', roles: ['org_admin', 'teacher'] })
  pushUser({ id: 'u_sch_teacher1', orgId: 'org_school', displayName: 'Радостина Ангелова', email: 'r.angelova@pig-ohridski.bg', role: 'teacher', roles: ['teacher', 'proctor'] })
  pushUser({ id: 'u_sch_teacher2', orgId: 'org_school', displayName: 'Красимир Илиев', email: 'k.iliev@pig-ohridski.bg', role: 'teacher' })

  pushUser({ id: 'u_lang_admin', orgId: 'org_lang', displayName: 'Виктория Маринова', email: 'v.marinova@lingua-varna.bg', role: 'org_admin' })
  pushUser({ id: 'u_lang_teacher', orgId: 'org_lang', displayName: 'Sarah Whitfield', email: 's.whitfield@lingua-varna.bg', role: 'teacher' })

  const groups: Group[] = [
    { id: 'g_uni_fmi', orgId: 'org_uni', name: 'Факултет по математика и информатика', kind: 'faculty', teacherIds: [], academicYear: '2026/2027' },
    { id: 'g_uni_se', orgId: 'org_uni', name: 'Софтуерно инженерство · 3 курс', kind: 'specialty', parentId: 'g_uni_fmi', teacherIds: ['u_uni_teacher1'], academicYear: '2026/2027' },
    { id: 'g_uni_is', orgId: 'org_uni', name: 'Информационни системи · 2 курс', kind: 'specialty', parentId: 'g_uni_fmi', teacherIds: ['u_uni_teacher2'], academicYear: '2026/2027' },
    { id: 'g_uni_sem', orgId: 'org_uni', name: 'Зимен семестър 2026', kind: 'semester', teacherIds: [], academicYear: '2026/2027' },
    { id: 'g_sch_11a', orgId: 'org_school', name: 'XI А · Профил „Чужди езици“', kind: 'class', teacherIds: ['u_sch_teacher1', 'u_sch_teacher2'], academicYear: '2026/2027' },
    { id: 'g_sch_12b', orgId: 'org_school', name: 'XII Б · Профил „Природни науки“', kind: 'class', teacherIds: ['u_sch_teacher2'], academicYear: '2026/2027' },
    { id: 'g_lang_b2', orgId: 'org_lang', name: 'English B2 · Вечерна група', kind: 'course', teacherIds: ['u_lang_teacher'], academicYear: '2026' },
    { id: 'g_lang_a2', orgId: 'org_lang', name: 'English A2 · Интензивен', kind: 'course', teacherIds: ['u_lang_teacher'], academicYear: '2026' },
  ]

  // students
  const makeStudents = (orgId: string, groupId: string, count: number, domain: string, prefix: string) => {
    for (let i = 0; i < count; i++) {
      const full = name()
      const parts = slug(full).split('.')
      const email = `${parts[0] ?? 'user'}.${parts[1] ?? `s${i + 1}`}@${domain}`
      pushUser({
        id: `u_${prefix}_${i + 1}`, orgId, displayName: full, email, role: 'student',
        groupIds: [groupId], studentNumber: `${prefix.toUpperCase()}-${2400 + i}`,
      })
    }
  }
  makeStudents('org_uni', 'g_uni_se', 18, 'student.almamater.bg', 'unis')
  makeStudents('org_uni', 'g_uni_is', 14, 'student.almamater.bg', 'unii')
  makeStudents('org_school', 'g_sch_11a', 22, 'pig-ohridski.bg', 'schs')
  makeStudents('org_lang', 'g_lang_b2', 12, 'lingua-varna.bg', 'lngs')

  const subjects: Subject[] = SUBJECTS.map((s) => ({ ...s, description: '' }))
  const questions = buildQuestions()

  const scales: GradingScale[] = [
    ...(['org_uni', 'org_school', 'org_lang'] as const).flatMap((orgId) =>
      [
        { id: `${orgId}_scale_bg6`, name: 'Българска 6-степенна (2–6)', kind: 'numeric' as const, bands: bg6 },
        { id: `${orgId}_scale_ects`, name: 'ECTS (A–F)', kind: 'ects' as const, bands: ects },
        { id: `${orgId}_scale_cefr`, name: 'CEFR (A1–C2)', kind: 'cefr' as const, bands: cefr },
      ].map((s) => ({ ...s, orgId })),
    ),
  ]

  const baseSettings = {
    fullscreen: true, proctoring: true, tabSwitchLimit: 3, requireCamera: false,
    showResults: 'immediately' as const, reviewAllowed: true, shuffleOptions: true,
    autoSave: true, resumeSession: true, partialCredit: true, plagiarismCheck: true,
  }

  const exams: Exam[] = [
    {
      id: 'e_db', orgId: 'org_uni', title: 'Бази данни · семестриален изпит', subjectId: 'subj_db',
      description: 'Семестриален изпит по Бази данни за специалност „Софтуерно инженерство“.',
      instructions: 'Изпитът съдържа 8 въпроса. Време: 60 минути. Затворените въпроси се оценяват автоматично, отвореният — от преподавател.',
      mode: 'fixed',
      items: ['q_1', 'q_2', 'q_3', 'q_4', 'q_5', 'q_6', 'q_7', 'q_8'].map((id, i) => ({ questionId: id, points: questions.find((q) => q.id === id)!.points, order: i })),
      poolQuestionIds: [], poolCount: 0, variants: 2, durationMin: 60,
      opensAt: daysAgo(3), closesAt: daysAhead(4), passScore: 60, maxAttempts: 2, scaleId: 'org_uni_scale_ects',
      groupIds: ['g_uni_se'], settings: { ...baseSettings, requireCamera: true },
      status: 'active', createdAt: daysAgo(20), createdBy: 'u_uni_teacher1',
    },
    {
      id: 'e_prog', orgId: 'org_uni', title: 'Основи на програмирането · текущ тест', subjectId: 'subj_prog',
      description: 'Текуща проверка на знанията — алгоритми, структури от данни и ООП.',
      instructions: 'Тестът е със случайно избрани въпроси от банката. Всеки вариант съдържа 4 въпроса.',
      mode: 'pool',
      items: [],
      poolQuestionIds: ['q_9', 'q_10', 'q_11', 'q_12', 'q_13', 'q_14'],
      poolCount: 4, variants: 3, durationMin: 30,
      opensAt: daysAgo(14), closesAt: daysAgo(7), passScore: 50, maxAttempts: 1, scaleId: 'org_uni_scale_ects',
      groupIds: ['g_uni_is'], settings: { ...baseSettings, proctoring: false },
      status: 'closed', createdAt: daysAgo(25), createdBy: 'u_uni_teacher2',
    },
    {
      id: 'e_hist', orgId: 'org_uni', title: 'История на България · семестриален изпит', subjectId: 'subj_hist',
      description: 'Семестриален изпит за специалност „Информационни системи“.',
      instructions: 'Отговорете на всички въпроси. Отвореният въпрос изисква аргументиран отговор.',
      mode: 'fixed',
      items: ['q_28', 'q_29', 'q_30', 'q_31'].map((id, i) => ({ questionId: id, points: questions.find((q) => q.id === id)!.points, order: i })),
      poolQuestionIds: [], poolCount: 0, variants: 1, durationMin: 45,
      opensAt: daysAhead(6), closesAt: daysAhead(6), passScore: 60, maxAttempts: 1, scaleId: 'org_uni_scale_ects',
      groupIds: ['g_uni_is'], settings: { ...baseSettings, showResults: 'after_close' },
      status: 'scheduled', createdAt: daysAgo(5), createdBy: 'u_uni_teacher2',
    },
    {
      id: 'e_math', orgId: 'org_school', title: 'Математика · входно ниво XI клас', subjectId: 'subj_math',
      description: 'Входно ниво по математика за XI клас.',
      instructions: '40 минути, калкулатор не се разрешава.',
      mode: 'fixed',
      items: ['q_20', 'q_21', 'q_22', 'q_23', 'q_24'].map((id, i) => ({ questionId: id, points: questions.find((q) => q.id === id)!.points, order: i })),
      poolQuestionIds: [], poolCount: 0, variants: 2, durationMin: 40,
      opensAt: daysAgo(9), closesAt: daysAgo(8), passScore: 50, maxAttempts: 1, scaleId: 'org_school_scale_bg6',
      groupIds: ['g_sch_11a'], settings: { ...baseSettings, proctoring: false },
      status: 'closed', createdAt: daysAgo(30), createdBy: 'u_sch_teacher1',
    },
    {
      id: 'e_bg', orgId: 'org_school', title: 'Български език · контролно №1', subjectId: 'subj_bg',
      description: 'Контролно по БЕЛ — правопис, пунктуация и есе.',
      instructions: 'Време 50 минути. Есето се оценява ръчно по рубрика.',
      mode: 'fixed',
      items: ['q_25', 'q_26', 'q_27'].map((id, i) => ({ questionId: id, points: questions.find((q) => q.id === id)!.points, order: i })),
      poolQuestionIds: [], poolCount: 0, variants: 1, durationMin: 50,
      opensAt: daysAgo(2), closesAt: daysAhead(5), passScore: 55, maxAttempts: 2, scaleId: 'org_school_scale_bg6',
      groupIds: ['g_sch_11a'], settings: { ...baseSettings, proctoring: true, tabSwitchLimit: 4 },
      status: 'active', createdAt: daysAgo(12), createdBy: 'u_sch_teacher1',
    },
    {
      id: 'e_phys', orgId: 'org_school', title: 'Физика · контролно (механика)', subjectId: 'subj_phys',
      description: 'Контролно върху механика и енергия.',
      instructions: 'Време 35 минути.',
      mode: 'fixed',
      items: ['q_32', 'q_33', 'q_34'].map((id, i) => ({ questionId: id, points: questions.find((q) => q.id === id)!.points, order: i })),
      poolQuestionIds: [], poolCount: 0, variants: 1, durationMin: 35,
      opensAt: daysAhead(3), closesAt: daysAhead(3), passScore: 50, maxAttempts: 1, scaleId: 'org_school_scale_bg6',
      groupIds: ['g_sch_12b'], settings: { ...baseSettings, proctoring: false },
      status: 'scheduled', createdAt: daysAgo(4), createdBy: 'u_sch_teacher2',
    },
    {
      id: 'e_eng', orgId: 'org_lang', title: 'English Placement Test · B2', subjectId: 'subj_eng',
      description: 'Тест за определяне на ниво по английски език.',
      instructions: '45 минути. Слушане и четене с разбиране. Отговорете на всички въпроси.',
      mode: 'fixed',
      items: ['q_15', 'q_16', 'q_17', 'q_18', 'q_19'].map((id, i) => ({ questionId: id, points: questions.find((q) => q.id === id)!.points, order: i })),
      poolQuestionIds: [], poolCount: 0, variants: 3, durationMin: 45,
      opensAt: daysAgo(20), closesAt: daysAhead(10), passScore: 55, maxAttempts: 3, scaleId: 'org_lang_scale_cefr',
      groupIds: ['g_lang_b2'], settings: { ...baseSettings, proctoring: false, showResults: 'immediately' },
      status: 'active', createdAt: daysAgo(40), createdBy: 'u_lang_teacher',
    },
  ]

  // ── attempts ──
  const attempts: Attempt[] = []
  const certificates: Certificate[] = []
  const closedExams = exams.filter((e) => e.status !== 'scheduled')

  closedExams.forEach((exam) => {
    const roster = users.filter((u) => u.orgId === exam.orgId && rolesOf(u).includes('student') && u.groupIds.some((g) => exam.groupIds.includes(g)))
    const scale = scales.find((s) => s.id === exam.scaleId)
    roster.forEach((student, idx) => {
      // ~85% of students submitted, the rest are still in progress for active exams
      if (exam.status === 'active' && idx % 7 === 0) {
        const items = buildVariantItems(exam, questions, 1)
        attempts.push({
          id: uid('att'), orgId: exam.orgId, examId: exam.id, userId: student.id, variant: 1,
          status: 'in_progress', startedAt: daysAgo(0), deadlineAt: daysAhead(0.1),
          answers: {}, autoScore: 0, manualScore: 0, totalScore: 0,
          maxScore: items.reduce((a, i) => a + i.points, 0), percent: 0, grade: '—',
          violations: [], tabSwitches: 0, riskScore: 0, snapshot: items,
          device: pickOne(['MacBook · Chrome', 'iPad · Safari', 'Windows · Edge', 'Android · Chrome']),
        })
        return
      }

      const variant = int(1, Math.max(1, exam.variants))
      const items = buildVariantItems(exam, questions, variant)
      const ability = 0.35 + rnd() * 0.6
      const answers: Record<string, { selected: string[]; text: string; flagged: boolean; timeSpentSec: number }> = {}

      items.forEach((item) => {
        const q = questions.find((x) => x.id === item.questionId)!
        const correct = q.options.filter((o) => o.correct).map((o) => o.id)
        if (q.type === 'open') {
          const words = q.acceptedKeywords
          const text =
            ability > 0.7
              ? `${q.text.slice(0, 40)} — отговорът включва ${words.join(', ')}. ${words.map((w) => `Това е важно, защото ${w} е ключово за темата.`).join(' ')}`
              : ability > 0.5
                ? `Според мен ${words[0] ?? 'понятието'} е основното. Има и други фактори, но не се сещам за точния термин.`
                : 'Не съм сигурен.'
          answers[q.id] = { selected: [], text, flagged: false, timeSpentSec: int(60, 400) }
        } else if (q.type === 'numeric') {
          const right = rnd() < ability
          const val = right ? String(q.numericAnswer) : String((q.numericAnswer ?? 0) + int(1, 6))
          answers[q.id] = { selected: [], text: val, flagged: false, timeSpentSec: int(20, 120) }
        } else if (q.type === 'multiple') {
          const chosen = correct.filter(() => rnd() < ability + 0.15)
          if (!chosen.length && q.options.length) chosen.push(pickOne(q.options).id)
          answers[q.id] = { selected: chosen, text: '', flagged: rnd() < 0.12, timeSpentSec: int(30, 180) }
        } else {
          const right = rnd() < ability
          const id = right ? correct[0] : pickOne(q.options).id
          answers[q.id] = { selected: id ? [id] : [], text: '', flagged: rnd() < 0.1, timeSpentSec: int(15, 90) }
        }
      })

      const { autoScore, maxScore } = autoScoreAttempt(items, answers, questions, exam.settings.partialCredit)
      const hasOpen = items.some((i) => questions.find((q) => q.id === i.questionId)?.type === 'open')
      const manualScore = hasOpen ? Math.round(maxScore * 0.18 * ability * 10) / 10 : 0
      const totalScore = Math.round((autoScore + manualScore) * 100) / 100
      const percent = maxScore ? Math.round((totalScore / maxScore) * 1000) / 10 : 0
      const violations: Violation[] = []
      if (rnd() < 0.35) {
        const n = int(1, 4)
        for (let k = 0; k < n; k++) {
          violations.push({
            kind: pickOne(['tab_switch', 'focus_loss', 'fullscreen_exit', 'copy_paste'] as const),
            at: daysAgo(int(1, 8)),
            detail: pickOne(['Превключване към друг таб', 'Прозорецът загуби фокус', 'Изход от пълноекранен режим', 'Опит за поставяне на текст']),
            severity: pickOne(['low', 'low', 'medium', 'high'] as const),
          })
        }
      }
      const submittedAt = daysAgo(int(1, 12))
      const attempt: Attempt = {
        id: uid('att'), orgId: exam.orgId, examId: exam.id, userId: student.id, variant,
        status: hasOpen && rnd() < 0.5 ? 'submitted' : 'graded',
        startedAt: submittedAt, submittedAt, deadlineAt: submittedAt,
        answers, autoScore, manualScore, totalScore, maxScore, percent,
        grade: gradeFor(percent, scale),
        violations, tabSwitches: violations.filter((v) => v.kind === 'tab_switch').length,
        riskScore: riskScoreOf(violations), snapshot: items,
        device: pickOne(['MacBook · Chrome', 'iPad · Safari', 'Windows · Edge', 'Android · Chrome']),
        ip: `84.238.${int(1, 250)}.${int(1, 250)}`,
      }
      attempts.push(attempt)

      if (percent >= exam.passScore && rnd() < 0.75) {
        certificates.push({
          id: uid('cert'), orgId: exam.orgId, attemptId: attempt.id, userId: student.id, examId: exam.id,
          number: `EX-${new Date(submittedAt).getFullYear()}-${String(certificates.length + 1041).padStart(5, '0')}`,
          issuedAt: submittedAt, score: percent,
          level: exam.id === 'e_eng' ? gradeFor(percent, scales.find((s) => s.id === 'org_lang_scale_cefr')) : undefined,
        })
      }
    })
  })

  const notifications: Notification[] = [
    { id: uid('nt'), orgId: 'org_uni', userId: '*', title: 'Нов изпит е публикуван', body: '„Бази данни · семестриален изпит“ е активен до края на седмицата.', kind: 'exam', read: false, createdAt: daysAgo(3), link: '/exams' },
    { id: uid('nt'), orgId: 'org_uni', userId: '*', title: 'Оценките са публикувани', body: 'Резултатите от „Основи на програмирането · текущ тест“ са налични.', kind: 'result', read: true, createdAt: daysAgo(7), link: '/results' },
    { id: uid('nt'), orgId: 'org_school', userId: '*', title: 'Напомняне: контролно по БЕЛ', body: 'Контролното е активно — 50 минути, 2 опита.', kind: 'exam', read: false, createdAt: daysAgo(2), link: '/exams' },
    { id: uid('nt'), orgId: 'org_lang', userId: '*', title: 'Placement тест отворен', body: 'English Placement Test · B2 очаква нови кандидати.', kind: 'exam', read: false, createdAt: daysAgo(1), link: '/exams' },
  ]

  const audit: AuditEntry[] = [
    { id: uid('au'), orgId: 'org_uni', actorId: 'u_uni_teacher1', actorName: 'доц. Иван Петров', action: 'Публикуван изпит', target: 'Бази данни · семестриален изпит', createdAt: daysAgo(3) },
    { id: uid('au'), orgId: 'org_uni', actorId: 'u_uni_admin', actorName: 'проф. Даниела Ковачева', action: 'Добавен потребител', target: 'гл. ас. Елена Стоянова', createdAt: daysAgo(9) },
    { id: uid('au'), orgId: 'org_school', actorId: 'u_sch_admin', actorName: 'Мария Тодорова', action: 'Променени права', target: 'Радостина Ангелова → Преподавател', createdAt: daysAgo(5) },
    { id: uid('au'), orgId: 'org_uni', actorId: 'u_uni_proctor', actorName: 'Георги Николов', action: 'Отбелязано нарушение', target: 'Опит #a41f · смяна на таб', createdAt: daysAgo(2) },
    { id: uid('au'), orgId: 'org_lang', actorId: 'u_lang_admin', actorName: 'Виктория Маринова', action: 'Променен план', target: 'Starter → School', createdAt: daysAgo(4) },
  ]

  const subscriptions: Subscription[] = [
    {
      id: 'sub_uni', orgId: 'org_uni', plan: 'university', seats: 5000, billing: 'yearly', status: 'active', renewsAt: daysAhead(210),
      invoices: [
        { id: uid('inv'), number: 'INV-2026-0142', amount: 3990, currency: 'EUR', status: 'paid', issuedAt: daysAgo(155), period: '2026' },
        { id: uid('inv'), number: 'INV-2025-0098', amount: 3990, currency: 'EUR', status: 'paid', issuedAt: daysAgo(520), period: '2025' },
      ],
    },
    {
      id: 'sub_sch', orgId: 'org_school', plan: 'school', seats: 500, billing: 'monthly', status: 'active', renewsAt: daysAhead(12),
      invoices: [
        { id: uid('inv'), number: 'INV-2026-0311', amount: 149, currency: 'EUR', status: 'paid', issuedAt: daysAgo(18), period: '11/2026' },
        { id: uid('inv'), number: 'INV-2026-0284', amount: 149, currency: 'EUR', status: 'paid', issuedAt: daysAgo(48), period: '10/2026' },
      ],
    },
    {
      id: 'sub_lang', orgId: 'org_lang', plan: 'starter', seats: 50, billing: 'monthly', status: 'trialing', renewsAt: daysAhead(21),
      invoices: [],
    },
  ]

  const apiKeys: ApiKey[] = [
    { id: 'key_1', orgId: 'org_uni', label: 'Student Information System', prefix: 'exm_live_8f2a', createdAt: daysAgo(120), lastUsedAt: daysAgo(1), scopes: ['results:read', 'exams:read'] },
    { id: 'key_2', orgId: 'org_uni', label: 'LMS синхронизация', prefix: 'exm_live_3c71', createdAt: daysAgo(60), scopes: ['questions:write', 'results:read'] },
  ]

  return { organizations, users, groups, subjects, questions, exams, scales, attempts, certificates, notifications, audit, subscriptions, apiKeys }
}

// shared band definitions (kept in sync with defaultScales)
const bg6: GradeBand[] = [
  { min: 0, max: 49.99, label: '2 · Слаб' },
  { min: 50, max: 59.99, label: '3 · Среден' },
  { min: 60, max: 74.99, label: '4 · Добър' },
  { min: 75, max: 89.99, label: '5 · Много добър' },
  { min: 90, max: 100, label: '6 · Отличен' },
]
const ects: GradeBand[] = [
  { min: 90, max: 100, label: 'A · Отличен' },
  { min: 80, max: 89.99, label: 'B · Много добър' },
  { min: 70, max: 79.99, label: 'C · Добър' },
  { min: 60, max: 69.99, label: 'D · Задоволителен' },
  { min: 50, max: 59.99, label: 'E · Достатъчен' },
  { min: 0, max: 49.99, label: 'F · Незадоволителен' },
]
const cefr: GradeBand[] = [
  { min: 90, max: 100, label: 'C2 · Mastery' },
  { min: 80, max: 89.99, label: 'C1 · Advanced' },
  { min: 68, max: 79.99, label: 'B2 · Upper-Intermediate' },
  { min: 55, max: 67.99, label: 'B1 · Intermediate' },
  { min: 40, max: 54.99, label: 'A2 · Elementary' },
  { min: 0, max: 39.99, label: 'A1 · Beginner' },
]

const COLLECTIONS: (keyof SeedBundle)[] = [
  'organizations', 'users', 'groups', 'subjects', 'questions', 'exams', 'scales',
  'attempts', 'certificates', 'notifications', 'audit', 'subscriptions', 'apiKeys',
]

/** Writes the seed into the local demo store. */
export function seedDemo() {
  const bundle = buildSeed()
  for (const key of COLLECTIONS) {
    localStorage.setItem(`examina.db.${key}`, JSON.stringify(bundle[key]))
  }
  return bundle
}

/** Writes the seed into the live Firestore project (idempotent per collection). */
export async function seedFirestore() {
  const bundle = buildSeed()
  for (const key of COLLECTIONS) {
    const rows = bundle[key] as unknown as { id: string }[]
    await db.bulkCreate(key as string, rows as never)
  }
  return bundle
}
