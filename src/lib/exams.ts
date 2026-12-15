import { rolesOf } from './roles'
import type { Exam, UserProfile } from '../types'

export type ExamPhase = 'draft' | 'scheduled' | 'active' | 'closed'

/**
 * Effective availability of an exam, computed from its stored status and its
 * opensAt → closesAt window. An exam is startable only while the current time
 * is inside that window (and it was not closed manually / left as a draft).
 */
export function examPhase(
  exam: Pick<Exam, 'status' | 'opensAt' | 'closesAt'>,
  now: number | Date = Date.now(),
): ExamPhase {
  if (exam.status === 'draft') return 'draft'
  if (exam.status === 'closed') return 'closed'
  const t = now instanceof Date ? now.getTime() : now
  if (new Date(exam.opensAt).getTime() > t) return 'scheduled'
  if (new Date(exam.closesAt).getTime() < t) return 'closed'
  return 'active'
}

export function isExamActiveNow(exam: Pick<Exam, 'status' | 'opensAt' | 'closesAt'>, now: number | Date = Date.now()): boolean {
  return examPhase(exam, now) === 'active'
}

/** Stored status that matches the opensAt → closesAt window at the given moment. */
export function statusForWindow(opensAt: string, closesAt: string, now: number | Date = Date.now()): Exam['status'] {
  const t = now instanceof Date ? now.getTime() : now
  if (new Date(opensAt).getTime() > t) return 'scheduled'
  if (new Date(closesAt).getTime() < t) return 'closed'
  return 'active'
}

/** Student may see an exam when it is assigned to them directly or through one of their groups. */
export function isExamVisibleToStudent(exam: Exam, user: Pick<UserProfile, 'id' | 'groupIds'> | null | undefined): boolean {
  if (!user) return false
  if (exam.assignedUserIds?.includes(user.id)) return true
  return exam.groupIds.some((g) => user.groupIds.includes(g))
}

/** All students who are allowed to take this exam (direct assignees + group members, deduplicated). */
export function examRoster(exam: Exam, users: UserProfile[]): UserProfile[] {
  return users.filter((u) => rolesOf(u).includes('student') && isExamVisibleToStudent(exam, u))
}
