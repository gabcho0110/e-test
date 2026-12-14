import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from './auth'
import { db, type DbQuery } from './db'
import { isTeacherRestricted, rolesOf } from './roles'
import type { Attempt, Certificate, Exam, Group, GradingScale, Question, Subject, UserProfile } from '../types'

/** Loads a collection filtered by the current tenant, with real-time updates. */
export function useCollection<T>(col: string, extraWhere: DbQuery['where'] = [], orderBy?: DbQuery['orderBy']) {
  const { session } = useAuth()
  const [data, setData] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  const orgId = session?.orgId

  const key = JSON.stringify([col, orgId, extraWhere, orderBy])

  useEffect(() => {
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
  }, [key])

  const reload = useCallback(async () => {
    const where: DbQuery['where'] = orgId && col !== 'organizations' ? [['orgId', '==', orgId], ...extraWhere] : extraWhere
    setData(await db.list<T>(col, { where, orderBy }))
  }, [col, orgId, JSON.stringify(extraWhere), JSON.stringify(orderBy)])

  return { data, loading, reload, setData }
}

/** Everything a page typically needs about the current tenant, loaded once. */
export function useOrgContext() {
  const { session } = useAuth()
  const teacherOnly = isTeacherRestricted(rolesOf(session))
  const users = useCollection<UserProfile>('users')
  const groups = useCollection<Group>('groups')
  const subjects = useCollection<Subject>('subjects')
  const questions = useCollection<Question>('questions')
  // A teacher without admin rights is scoped to exams they created.
  const exams = useCollection<Exam>(
    'exams',
    teacherOnly ? [['createdBy', '==', session!.uid]] : [],
  )
  const attemptsRaw = useCollection<Attempt>('attempts')
  const scales = useCollection<GradingScale>('scales')
  const certificatesRaw = useCollection<Certificate>('certificates')

  const examIds = useMemo(() => new Set(exams.data.map((e) => e.id)), [exams.data])
  const attempts = useMemo(
    () => (teacherOnly ? { ...attemptsRaw, data: attemptsRaw.data.filter((a) => examIds.has(a.examId)) } : attemptsRaw),
    [teacherOnly, attemptsRaw, examIds],
  )
  const certificates = useMemo(
    () => (teacherOnly ? { ...certificatesRaw, data: certificatesRaw.data.filter((c) => examIds.has(c.examId)) } : certificatesRaw),
    [teacherOnly, certificatesRaw, examIds],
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

export function useDebounced<T>(value: T, delay = 250) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}
