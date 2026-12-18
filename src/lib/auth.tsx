import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile,
} from 'firebase/auth'
import { auth } from '../firebase'
import { db, getMode, newId, setMode, type Mode } from './db'
import { defaultScales } from './grading'
import { seedDemo } from './seed'
import { adoptInvitation } from './bootstrap'
import { primaryRole, rolesOf } from './roles'
import type { Organization, OrgType, Role, UserProfile } from '../types'

export interface Session {
  uid: string
  email: string
  displayName: string
  /** Primary (most privileged) role — kept for display and legacy checks. */
  role: Role
  /** Every role the person holds; permissions are the union of all of them. */
  roles: Role[]
  orgId: string
}

const sessionFromProfile = (p: UserProfile): Session => {
  const roles = rolesOf(p)
  return {
    uid: p.id,
    email: p.email,
    displayName: p.displayName,
    role: primaryRole(roles),
    roles,
    orgId: p.orgId,
  }
}

interface AuthState {
  ready: boolean
  session: Session | null
  profile: UserProfile | null
  org: Organization | null
  mode: Mode
  error: string | null
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: { email: string; password: string; displayName: string; orgName?: string; orgType?: OrgType }) => Promise<void>
  signInDemo: (userId?: string) => Promise<void>
  signOut: () => Promise<void>
  switchMode: (mode: Mode) => void
  refreshProfile: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)
const SESSION_KEY = 'examina.session'
const SEED_FLAG = 'examina.seeded'

const readSession = (): Session | null => {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [org, setOrg] = useState<Organization | null>(null)
  const [mode, setModeState] = useState<Mode>(getMode())
  const [error, setError] = useState<string | null>(null)

  const hydrate = useCallback(async (s: Session) => {
    const p = await db.get<UserProfile>('users', s.uid)
    if (p) {
      setProfile(p)
      const o = await db.get<Organization>('organizations', p.orgId)
      setOrg(o)
      setSession(sessionFromProfile(p))
    } else {
      setProfile(null)
      setSession(null)
    }
  }, [])

  // bootstrap
  useEffect(() => {
    let alive = true
    let unsub: (() => void) | undefined
    const unsubs: (() => void)[] = []

    if (getMode() === 'demo') {
      if (!localStorage.getItem(SEED_FLAG)) {
        seedDemo()
        localStorage.setItem(SEED_FLAG, '1')
      }
      const s = readSession()
      if (s) hydrate(s).finally(() => alive && setReady(true))
      else setReady(true)
    } else {
      unsub = onAuthStateChanged(auth, async (user) => {
        if (!alive) return
        unsubs.splice(0).forEach((fn) => fn())
        if (!user) {
          setSession(null)
          setProfile(null)
          setOrg(null)
          setReady(true)
          return
        }
        let p = await db.get<UserProfile>('users', user.uid)
        if (!alive) return
        if (!p && user.email) {
          // an admin may have invited this address beforehand
          p = await adoptInvitation(user.email, user.uid)
        }
        if (p) {
          const initial = p
          setProfile(initial)
          setSession(sessionFromProfile(initial))
          // Live updates: role/group changes and organisation/plan changes apply without reload.
          unsubs.push(
            db.subscribeDoc<UserProfile>('users', initial.id, (np) => {
              if (!alive || !np) return
              setProfile(np)
              setSession(sessionFromProfile(np))
            }),
          )
          if (initial.orgId) {
            unsubs.push(
              db.subscribeDoc<Organization>('organizations', initial.orgId, (o) => {
                if (alive) setOrg(o)
              }),
            )
          }
        } else {
          setSession({ uid: user.uid, email: user.email ?? '', displayName: user.displayName ?? '', role: 'student', roles: ['student'], orgId: '' })
        }
        setReady(true)
      })
    }

    return () => {
      alive = false
      unsub?.()
      unsubs.splice(0).forEach((fn) => fn())
    }
  }, [hydrate])

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null)
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Грешка при вход'
      setError(
        /invalid-credential|wrong-password|user-not-found/.test(msg)
          ? 'Грешен имейл или парола.'
          : /too-many-requests/.test(msg)
            ? 'Твърде много опити. Опитайте отново след минута.'
            : /operation-not-allowed|PASSWORD_LOGIN_DISABLED/.test(msg)
              ? 'Входът с имейл и парола не е активиран в Firebase. Включете го в Console → Authentication → Sign-in method.'
              : /api-key|unauthorized|403/.test(msg)
                ? 'API ключът на Firebase е ограничен. Проверете настройките на проекта.'
                : msg,
      )
      throw e
    }
  }, [])

  const signUp = useCallback<AuthState['signUp']>(async ({ email, password, displayName }) => {
    setError(null)
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
      await updateProfile(cred.user, { displayName })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Грешка при регистрация'
      setError(
        /email-already-in-use/.test(msg)
          ? 'Вече съществува профил с този имейл. Влезте вместо да регистрирате нов.'
          : /weak-password/.test(msg)
            ? 'Паролата е твърде слаба — минимум 6 символа.'
            : /operation-not-allowed|PASSWORD_LOGIN_DISABLED/.test(msg)
              ? 'Входът с имейл и парола не е активиран в Firebase (Authentication → Sign-in method).'
              : msg,
      )
      throw e
    }
  }, [])

  const signInDemo = useCallback(
    async (userId = 'u_uni_admin') => {
      if (getMode() !== 'demo') {
        setMode('demo')
        setModeState('demo')
      }
      if (!localStorage.getItem(SEED_FLAG)) {
        seedDemo()
        localStorage.setItem(SEED_FLAG, '1')
      }
      const p = await db.get<UserProfile>('users', userId)
      if (!p) return
      const s: Session = sessionFromProfile(p)
      localStorage.setItem(SESSION_KEY, JSON.stringify(s))
      await hydrate(s)
      setReady(true)
    },
    [hydrate],
  )

  const signOut = useCallback(async () => {
    localStorage.removeItem(SESSION_KEY)
    setSession(null)
    setProfile(null)
    setOrg(null)
    if (getMode() === 'firebase') await fbSignOut(auth)
  }, [])

  const switchMode = useCallback((next: Mode) => {
    setMode(next)
    setModeState(next)
    localStorage.removeItem(SESSION_KEY)
    window.location.reload()
  }, [])

  const refreshProfile = useCallback(async () => {
    if (session) await hydrate(session)
  }, [session, hydrate])

  const value = useMemo<AuthState>(
    () => ({ ready, session, profile, org, mode, error, signIn, signUp, signInDemo, signOut, switchMode, refreshProfile }),
    [ready, session, profile, org, mode, error, signIn, signUp, signInDemo, signOut, switchMode, refreshProfile],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAuth() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

export { can, hasRole, hasAnyRole, isStudentView, primaryRole, rolesOf } from './roles'
