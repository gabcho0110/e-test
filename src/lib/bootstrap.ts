/**
 * Tenant bootstrap.
 *
 * Runs once per account, right after the first sign-in, when the user has no
 * profile document yet. Creates the organisation, the admin profile, the
 * grading scales and (optionally) a starter dataset.
 *
 * No credentials live in this file — the account is created either through the
 * registration form or manually in the Firebase Console.
 */
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { auth, fs } from '../firebase'
import { db, newId } from './db'
import { defaultScales } from './grading'
import { buildSeed } from './seed'
import type {
  Attempt,
  Certificate,
  Exam,
  Group,
  GradingScale,
  Organization,
  OrgType,
  Question,
  Subject,
  UserProfile,
} from '../types'

export interface BootstrapInput {
  name: string
  type: OrgType
  seed: boolean
}

export async function hasProfile(uid: string) {
  const snap = await getDoc(doc(fs, 'users', uid))
  return snap.exists()
}

/**
 * If an administrator already invited this e-mail (Users → Нов потребител),
 * the invited profile is adopted instead of creating a new organisation.
 */
export async function adoptInvitation(email: string, uid: string): Promise<UserProfile | null> {
  if (!email) return null
  try {
    const rows = await db.list<UserProfile>('users', { where: [['email', '==', email]] })
    const invite = rows.find((r) => r.id !== uid && r.status !== 'merged')
    if (!invite) return null
    const profile: UserProfile = {
      ...invite,
      id: uid,
      status: 'active',
      displayName: invite.displayName || email.split('@')[0],
      lastLoginAt: new Date().toISOString(),
    }
    await db.create<UserProfile>('users', profile)
    // best effort — only an admin may update somebody else's document
    await db.update('users', invite.id, { status: 'merged' }).catch(() => {})
    return profile
  } catch {
    return null
  }
}

export async function bootstrapTenant({ name, type, seed }: BootstrapInput): Promise<string> {
  const user = auth.currentUser
  if (!user) throw new Error('Няма активна сесия.')

  if (await hasProfile(user.uid)) {
    const snap = await getDoc(doc(fs, 'users', user.uid))
    return (snap.data() as UserProfile).orgId
  }

  const orgId = newId('org')
  const now = new Date().toISOString()
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || orgId

  const org: Organization = {
    id: orgId,
    name,
    type,
    slug,
    plan: 'starter',
    brandColor: '#7f00e5',
    logoText: name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase(),
    country: 'BG',
    createdAt: now,
    status: 'trial',
    settings: {
      defaultScaleId: `${orgId}_scale_bg6`,
      proctoringEnabled: true,
      gdprRetentionDays: 365,
      timezone: 'Europe/Sofia',
      allowSelfRegistration: false,
    },
  }

  await setDoc(doc(fs, 'organizations', orgId), org as never)

  // The profile must exist before anything else is written: the security rules
  // derive the caller's org and role from it.
  await db.create<UserProfile>('users', {
    id: user.uid,
    orgId,
    email: user.email ?? '',
    displayName: user.displayName || (user.email ?? '').split('@')[0],
    // the first account owns the tenant and can teach as well
    role: 'org_admin',
    roles: ['org_admin', 'teacher'],
    status: 'active',
    groupIds: [],
    createdAt: now,
    lastLoginAt: now,
    locale: 'bg',
  })

  await db.bulkCreate<GradingScale>('scales', defaultScales(orgId))

  if (seed) await seedStarterContent(orgId, user.uid)

  return orgId
}

/**
 * Optional starter content: classes, subjects, a question bank, two exams and
 * example attempts, so every screen has data from day one.
 */
async function seedStarterContent(orgId: string, adminUid: string) {
  const bundle = buildSeed()
  const mid = (id?: string) => {
    if (!id) return id
    if (id === 'org_school') return orgId
    if (id.startsWith('org_school_scale_')) return id.replace('org_school', orgId)
    if (id === 'u_sch_admin') return adminUid
    return id
  }

  const groups: Group[] = bundle.groups
    .filter((g) => g.orgId === 'org_school')
    .map((g) => ({ ...g, orgId, parentId: mid(g.parentId), teacherIds: g.teacherIds.map((t) => mid(t)!) }))

  const subjects: Subject[] = bundle.subjects
    .filter((s) => s.orgId === 'org_school')
    .map((s) => ({ ...s, orgId }))

  const users: UserProfile[] = bundle.users
    .filter((u) => u.orgId === 'org_school' && u.id !== 'u_sch_admin')
    .map((u) => ({
      ...u,
      orgId,
      status: 'invited' as const,
      groupIds: u.groupIds.map((g) => mid(g)!),
    }))

  const questions: Question[] = bundle.questions
    .filter((q) => q.orgId === 'org_school')
    .map((q) => ({ ...q, orgId, createdBy: adminUid }))

  const exams: Exam[] = bundle.exams
    .filter((e) => e.orgId === 'org_school')
    .map((e) => ({
      ...e,
      orgId,
      createdBy: adminUid,
      scaleId: mid(e.scaleId)!,
      groupIds: e.groupIds.map((g) => mid(g)!),
      items: e.items.map((i) => ({ ...i, questionId: mid(i.questionId)! })),
      poolQuestionIds: e.poolQuestionIds.map((p) => mid(p)!),
    }))

  const attempts: Attempt[] = bundle.attempts
    .filter((a) => a.orgId === 'org_school')
    .map((a) => ({
      ...a,
      orgId,
      userId: mid(a.userId)!,
      examId: mid(a.examId)!,
      snapshot: a.snapshot.map((i) => ({ ...i, questionId: mid(i.questionId)! })),
    }))

  const certificates: Certificate[] = bundle.certificates
    .filter((c) => c.orgId === 'org_school')
    .map((c) => ({ ...c, orgId, userId: mid(c.userId)!, examId: mid(c.examId)! }))

  await db.bulkCreate('groups', groups)
  await db.bulkCreate('subjects', subjects)
  await db.bulkCreate('users', users)
  await db.bulkCreate('questions', questions)
  await db.bulkCreate('exams', exams)
  await db.bulkCreate('attempts', attempts)
  await db.bulkCreate('certificates', certificates)
}
