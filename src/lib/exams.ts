import { rolesOf } from './roles'
import type { Exam, UserProfile } from '../types'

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
