import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from './auth'
import { db, type DbQuery } from './db'
import { isTeacherRestricted, rolesOf } from './roles'
import type { Attempt, Certificate, Exam, Group, GradingScale, Question, Subject, UserProfile } from '../types'

/** Loads a collection filtered by the current tenant, with real-time updates. */
export function useCollection<T>(
  col: string,
  extraWhere: DbQuery['where'] = [],
  orderBy?: DbQuery['orderBy'],
  enabled = true,
) {
  const { session } = useAuth()
  const [data, setData] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const orgId = session?.orgId

  const key = JSON.stringify([col, orgId, extraWhere, orderBy])

  useEffect(() => {
    if (!enabled) {
      setData([])
      setLoading(false)
      return
    }
    if (!orgId && col !== 'organizations') {
      setData([])
      setLoading(false)
      return
    }
    setLoading(true)
    const where: DbQuery['where'] = orgId && col !== 'organizations' ? [['orgId', '==', orgId], ...extraWhere] : extraWhere
    const unsub = db.subscribe<T>(col, { where, orderBy }, (rows) => {
      setData(rows)
      setLoading(false)
    })
    return unsub
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled])

  const reload = useCallback(async () => {
    const where: DbQuery['where'] = orgId && col !== 'organizations' ? [['orgId', '==', orgId], ...extraWhere] : extraWhere
    setData(await db.list<T>(col, { where, orderBy }))
  }, [col, orgId, JSON.stringify(extraWhere), JSON.stringify(orderBy)])

  return { data, loading, reload, setData }
}

/** Everything a page typically needs about the current tenant, loaded once. */
export function useOrgContext() {
  const { session } = useAuth()
  const roleList = rolesOf(session)
  const teacherOnly = isTeacherRestricted(roleList)
  // A person may be both staff and a student — they must still receive the exams assigned to them.
  const studentAlso = roleList.includes('student')
  const users = useCollection<UserProfile>('users')
  const groups = useCollection<Group>('groups')
  const subjects = useCollection<Subject>('subjects')
  const questions = useCollection<Question>('questions')
  const me = users.data.find((u) => u.id === session?.uid)
  const myGroupIds = me?.groupIds ?? []
  // A teacher without admin rights is scoped to exams they created, plus exams assigned to them as a student.
  const ownExams = useCollection<Exam>(
    'exams',
    teacherOnly ? [['createdBy', '==', session!.uid]] : [],
  )
  const assignedExams = useCollection<Exam>(
    'exams',
    teacherOnly && studentAlso ? [['assignedUserIds', 'array-contains', session!.uid]] : [],
    undefined,
    teacherOnly && studentAlso,
  )
  const groupExams = useCollection<Exam>(
    'exams',
    teacherOnly && studentAlso && myGroupIds.length ? [['groupIds', 'array-contains-any', myGroupIds]] : [],
    undefined,
    teacherOnly && studentAlso && myGroupIds.length > 0,
  )
  const exams = useMemo(() => {
    if (!teacherOnly) return ownExams
    const map = new Map<string, Exam>()
    for (const e of [...ownExams.data, ...assignedExams.data, ...groupExams.data]) map.set(e.id, e)
    return {
      ...ownExams,
      data: [...map.values()],
      loading: ownExams.loading || assignedExams.loading || groupExams.loading,
    }
  }, [teacherOnly, ownExams, assignedExams, groupExams])
  // A pure student may only list their own attempts/certificates (Firestore rules
  // require the userId filter); staff query the whole organisation.
  const isStaffMember = roleList.some((r) => r === 'superadmin' || r === 'org_admin' || r === 'teacher' || r === 'proctor')
  const studentOnly = roleList.includes('student') && !isStaffMember
  const ownOnly: DbQuery['where'] = studentOnly ? [['userId', '==', session?.uid ?? '']] : []
  const attemptsRaw = useCollection<Attempt>('attempts', ownOnly)
  const scales = useCollection<GradingScale>('scales')
  const certificatesRaw = useCollection<Certificate>('certificates', ownOnly)

  const examIds = useMemo(() => new Set(exams.data.map((e) => e.id)), [exams.data])
  const attempts = useMemo(
    () =>
      teacherOnly
        ? {
            ...attemptsRaw,
            data: attemptsRaw.data.filter((a) => examIds.has(a.examId) || a.userId === session?.uid),
          }
        : attemptsRaw,
    [teacherOnly, attemptsRaw, examIds, session?.uid],
  )
  const certificates = useMemo(
    () =>
      teacherOnly
        ? {
            ...certificatesRaw,
            data: certificatesRaw.data.filter((c) => examIds.has(c.examId) || c.userId === session?.uid),
          }
        : certificatesRaw,
    [teacherOnly, certificatesRaw, examIds, session?.uid],
  )

  const maps = useMemo(
    () => ({
      userById: new Map(users.data.map((u) => [u.id, u])),
      groupById: new Map(groups.data.map((g) => [g.id, g])),
      subjectById: new Map(subjects.data.map((s) => [s.id, s])),
      examById: new Map(exams.data.map((e) => [e.id, e])),
      questionById: new Map(questions.data.map((q) => [q.id, q])),
      scaleById: new Map(scales.data.map((s) => [s.id, s])),
    }),
    [users.data, groups.data, subjects.data, exams.data, questions.data, scales.data],
  )

  return { users, groups, subjects, questions, exams, attempts, scales, certificates, maps }
}

/** Re-renders periodically so time-based states (exam opens/closes) update live. */
export function useNow(intervalMs = 15000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export function useDebounced<T>(value: T, delay = 250) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}
