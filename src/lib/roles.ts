// ─────────────────────────────────────────────────────────────────────────────
// Roles — a user may hold more than one role at the same time
// (e.g. org_admin + teacher, teacher + proctor, student + proctor).
// `role` on the profile is kept as the *primary* role (most privileged one)
// so older code and exports keep working; `roles` is the source of truth.
// ─────────────────────────────────────────────────────────────────────────────

import type { Role } from '../types'

/** Ordered from most to least privileged — the first match becomes the primary role. */
export const ROLE_ORDER: Role[] = ['superadmin', 'org_admin', 'teacher', 'proctor', 'student']

export type RoleHolder = { role?: Role; roles?: Role[] } | null | undefined

/** Normalised, de-duplicated and privilege-sorted list of roles. */
export function rolesOf(u: RoleHolder): Role[] {
  if (!u) return []
  const list = (u.roles ?? []).filter((r): r is Role => !!r && ROLE_ORDER.includes(r))
  const unique = Array.from(new Set(list))
  if (unique.length) return unique.sort((a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b))
  return u.role && ROLE_ORDER.includes(u.role) ? [u.role] : []
}

/** Most privileged role — used for display, sorting and legacy `role` fields. */
export function primaryRole(roles: Role[]): Role {
  return rolesOf({ roles })[0] ?? 'student'
}

export function hasRole(u: RoleHolder, role: Role): boolean {
  return rolesOf(u).includes(role)
}

export function hasAnyRole(u: RoleHolder, roles: Role[]): boolean {
  const own = rolesOf(u)
  return roles.some((r) => own.includes(r))
}

export type Capability = 'platform' | 'manage' | 'author' | 'proctor' | 'take'

const GRANTS: Record<Capability, Role[]> = {
  platform: ['superadmin'],
  manage: ['superadmin', 'org_admin'],
  author: ['superadmin', 'org_admin', 'teacher'],
  proctor: ['superadmin', 'org_admin', 'teacher', 'proctor'],
  take: ['student'],
}

/**
 * Accepts a single role (legacy call sites) or the full role list.
 * Permission is granted when *any* of the user's roles carries it.
 */
export function can(roles: Role | Role[] | RoleHolder, action: Capability): boolean {
  const list: Role[] =
    typeof roles === 'string'
      ? [roles]
      : Array.isArray(roles)
        ? roles
        : rolesOf(roles)
  if (!list.length) return false
  const granted = GRANTS[action] ?? []
  return list.some((r) => granted.includes(r))
}

/** True when the person should see the *student* experience (exam room, own results). */
export function isStudentView(roles: Role[]): boolean {
  return roles.includes('student') && !can(roles, 'author')
}

/**
 * A teacher without admin rights works only with their own exams.
 * Admin/superadmin roles always keep the org-wide view, even if combined with teacher.
 */
export function isTeacherRestricted(roles: Role[]): boolean {
  return roles.includes('teacher') && !can(roles, 'manage')
}

/** May this user open or change this exam? Admins: all exams. Teachers: only their own. */
export function ownsExam(
  exam: { createdBy?: string } | null | undefined,
  session: { uid?: string; roles?: Role[]; role?: Role } | null | undefined,
): boolean {
  if (!exam || !session) return false
  if (can(session.roles ?? session.role ?? [], 'manage')) return true
  return isTeacherRestricted(rolesOf(session)) && exam.createdBy === session.uid
}

/** Human-readable summary, e.g. "Администратор · Преподавател". */
export function rolesLabel(roles: Role[], labels: Record<Role, string>): string {
  return roles.map((r) => labels[r]).join(' · ')
}
