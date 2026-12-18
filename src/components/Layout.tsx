import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  FileText,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { db } from '../lib/db'
import { cn, relativeTime } from '../lib/utils'
import { ROLE_LABELS, type Notification, type Role } from '../types'
import { Avatar, Badge, Button } from './ui'

interface NavItem {
  to: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  roles?: string[]
  badge?: 'live'
}

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: 'Основни',
    items: [
      { to: '/', label: 'Табло', icon: LayoutDashboard },
      { to: '/users', label: 'Потребители и роли', icon: Users, roles: ['superadmin', 'org_admin', 'teacher'] },
      { to: '/groups', label: 'Групи', icon: Layers, roles: ['superadmin', 'org_admin', 'teacher'] },
      { to: '/organizations', label: 'Организации', icon: Building2, roles: ['superadmin'] },
      { to: '/subjects', label: 'Предмети и дисциплини', icon: BookOpen, roles: ['superadmin', 'org_admin', 'teacher'] },
    ],
  },
  {
    section: 'Изпити',
    items: [
      { to: '/exams', label: 'Изпити и тестове', icon: FileText, roles: ['superadmin', 'org_admin', 'teacher', 'student'] },
      { to: '/schedule', label: 'График на изпитите', icon: CalendarDays, roles: ['superadmin', 'org_admin', 'teacher'] },
      { to: '/live', label: 'Изпитни сесии на живо', icon: Radio, roles: ['superadmin', 'org_admin', 'teacher', 'proctor'], badge: 'live' },
      { to: '/grading', label: 'Проверка и оценяване', icon: ClipboardCheck, roles: ['superadmin', 'org_admin', 'teacher'] },
      { to: '/results', label: 'Резултати и анализи', icon: BarChart3, roles: ['superadmin', 'org_admin', 'teacher', 'student'] },
    ],
  },
  {
    section: 'Операции',
    items: [
      { to: '/security', label: 'Контрол и сигурност', icon: ShieldCheck, roles: ['superadmin', 'org_admin', 'teacher', 'proctor'] },
      { to: '/certificates', label: 'Сертификати', icon: Award, roles: ['superadmin', 'org_admin', 'teacher', 'student'] },
      { to: '/billing', label: 'Абонаменти и плащания', icon: CreditCard, roles: ['superadmin', 'org_admin'] },
      { to: '/ai', label: 'AI инструменти', icon: Sparkles, roles: ['superadmin', 'org_admin', 'teacher'] },
      { to: '/settings', label: 'Настройки', icon: SettingsIcon, roles: ['superadmin', 'org_admin', 'teacher', 'proctor', 'student'] },
    ],
  },
]

export function Layout({ children }: { children: React.ReactNode }) {
  const { session, org, mode, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [notifs, setNotifs] = useState<Notification[]>([])
  const location = useLocation()
  const navigate = useNavigate()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setOpen(false)
    setNotifOpen(false)
    setUserOpen(false)
  }, [location.pathname])

  const isStaffMember = (session?.roles ?? []).some(
    (r) => r === 'superadmin' || r === 'org_admin' || r === 'teacher' || r === 'proctor',
  )

  useEffect(() => {
    if (!session?.orgId) return
    if (isStaffMember) {
      return db.subscribe<Notification>(
        'notifications',
        { where: [['orgId', '==', session.orgId]], orderBy: ['createdAt', 'desc'], limit: 12 },
        setNotifs,
      )
    }
    // Students may read only notifications addressed to them or broadcast (*).
    let mine: Notification[] = []
    let broadcast: Notification[] = []
    const merge = () => {
      setNotifs(
        [...mine, ...broadcast].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12),
      )
    }
    const unsubMine = db.subscribe<Notification>(
      'notifications',
      { where: [['orgId', '==', session.orgId], ['userId', '==', session.uid]], orderBy: ['createdAt', 'desc'] },
      (rows) => {
        mine = rows
        merge()
      },
    )
    const unsubBroadcast = db.subscribe<Notification>(
      'notifications',
      { where: [['orgId', '==', session.orgId], ['userId', '==', '*']], orderBy: ['createdAt', 'desc'] },
      (rows) => {
        broadcast = rows
        merge()
      },
    )
    return () => {
      unsubMine()
      unsubBroadcast()
    }
  }, [session?.orgId, session?.uid, isStaffMember])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
        setUserOpen(false)
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const staffAudience = (session?.roles ?? []).some((r) => r === 'superadmin' || r === 'org_admin' || r === 'teacher' || r === 'proctor')
  const visibleNotifs = notifs.filter((n) =>
    n.audience === 'staff' ? staffAudience : n.userId === '*' || n.userId === session?.uid,
  )
  const unread = visibleNotifs.filter((n) => !n.read).length

  const sections = useMemo(
    () =>
      NAV.map((s) => ({
        ...s,
        // a person with several roles sees the union of their menus
        items: s.items.filter((i) => !i.roles || i.roles.some((r) => session?.roles?.includes(r as Role))),
      })).filter((s) => s.items.length),
    [session?.roles],
  )

  const brand = org?.brandColor ?? '#7f00e5'

  return (
    <div className="min-h-screen bg-slate-50">
      {/* sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-slate-900 transition-transform lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-14 items-center gap-2.5 px-4">
          <div className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: brand }}>
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 17V7h9M6 12h7" />
              <circle cx="17.5" cy="17" r="2.6" fill="white" stroke="none" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-tight text-white">EasyExam</p>
            <p className="truncate text-[11px] leading-tight text-slate-400">лесни изпити и тестове</p>
          </div>
          <button className="ml-auto text-slate-400 lg:hidden" onClick={() => setOpen(false)} aria-label="Затвори менюто">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mx-3 mb-3 rounded-lg bg-slate-800/60 px-2.5 py-2">
          <p className="truncate text-[12px] font-medium text-slate-200">{org?.name ?? 'Без организация'}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-500">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: brand }} />
            {org?.plan ?? '—'} план
          </p>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 pb-4">
          {sections.map((section) => (
            <div key={section.section} className="mb-4">
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-slate-500">
                {section.section}
              </p>
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    cn(
                      'group mb-0.5 flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] transition',
                      isActive
                        ? 'bg-slate-800 font-medium text-white'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-300')} />
                      <span className="truncate">{item.label}</span>
                      {item.badge === 'live' && (
                        <span className="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-400 live-dot" />
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-800 p-3">
          <div className="flex items-center gap-2.5">
            <Avatar name={session?.displayName ?? '?'} size={30} color={brand} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-medium text-slate-200">{session?.displayName}</p>
              <p className="truncate text-[10px] text-slate-500">
                {ROLE_LABELS[session?.role ?? 'student']}
                {(session?.roles?.length ?? 0) > 1 && (
                  <span className="ml-1 text-slate-600">+{session!.roles.length - 1}</span>
                )}
              </p>
            </div>
            <button
              onClick={async () => {
                await signOut()
                navigate('/login')
              }}
              className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
              title="Изход"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)} />}

      {/* main */}
      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur-md sm:px-6">
          <button className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Меню">
            <Menu className="h-5 w-5" />
          </button>

          <div className="hidden items-center gap-2 sm:flex">
            <Badge tone={org?.status === 'trial' ? 'amber' : 'green'} dot>
              {org?.status === 'trial' ? 'Пробен период' : 'Активен абонамент'}
            </Badge>
            {mode === 'demo' && <Badge tone="violet">Демо данни</Badge>}
          </div>

          <div className="ml-auto flex items-center gap-1" ref={panelRef}>
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((v) => !v)
                  setUserOpen(false)
                }}
                className="relative rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                aria-label="Известия"
              >
                <Bell className="h-4.5 w-4.5" />
                {unread > 0 && (
                  <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                    {unread}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 top-11 w-[340px] animate-fade-up overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <p className="text-[13px] font-semibold text-slate-900">Известия</p>
                    <span className="text-[11px] text-slate-500">{unread} нови</span>
                  </div>
                  <div className="max-h-[340px] overflow-y-auto">
                    {visibleNotifs.length === 0 && <p className="px-4 py-8 text-center text-xs text-slate-500">Няма известия</p>}
                    {visibleNotifs.map((n) => (
                      <button
                        key={n.id}
                        onClick={async () => {
                          await db.update('notifications', n.id, { read: true })
                          if (n.link) navigate(n.link)
                          setNotifOpen(false)
                        }}
                        className={cn(
                          'flex w-full gap-2.5 border-b border-slate-50 px-4 py-3 text-left transition hover:bg-slate-50',
                          !n.read && 'bg-brand-50/40',
                        )}
                      >
                        <span
                          className={cn(
                            'mt-1 h-1.5 w-1.5 shrink-0 rounded-full',
                            n.kind === 'result' ? 'bg-emerald-500' : n.kind === 'exam' ? 'bg-brand-500' : 'bg-slate-400',
                          )}
                        />
                        <span className="min-w-0">
                          <span className="block text-[12.5px] font-medium text-slate-800">{n.title}</span>
                          <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-500">{n.body}</span>
                          <span className="mt-1 block text-[10px] text-slate-400">{relativeTime(n.createdAt)}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                  <Link to="/settings" className="block px-4 py-2.5 text-center text-[11.5px] font-medium text-brand-600 hover:bg-slate-50">
                    Настройки на известията
                  </Link>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                onClick={() => {
                  setUserOpen((v) => !v)
                  setNotifOpen(false)
                }}
                className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 transition hover:bg-slate-100"
              >
                <Avatar name={session?.displayName ?? '?'} size={26} color={brand} />
                <span className="hidden text-[12.5px] font-medium text-slate-700 sm:block">
                  {session?.displayName?.split(' ').slice(0, 2).join(' ')}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>
              {userOpen && (
                <div className="absolute right-0 top-11 w-56 animate-fade-up overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="border-b border-slate-100 px-3.5 py-3">
                    <p className="text-[13px] font-medium text-slate-900">{session?.displayName}</p>
                    <p className="truncate text-[11px] text-slate-500">{session?.email}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {(session?.roles ?? []).map((r) => (
                        <span
                          key={r}
                          className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700"
                        >
                          {ROLE_LABELS[r]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <Link to="/settings" className="flex items-center gap-2 px-3.5 py-2.5 text-[12.5px] text-slate-700 hover:bg-slate-50">
                    <SettingsIcon className="h-3.5 w-3.5 text-slate-400" /> Настройки на профила
                  </Link>
                  <button
                    onClick={async () => {
                      await signOut()
                      navigate('/login')
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2.5 text-[12.5px] text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Изход
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
          {mode === 'demo' && (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-[12.5px] text-slate-700">
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                Работите с <strong>демо данни</strong> в браузъра. Промените се запазват локално, без реален backend.
              </span>
              <Link to="/settings" className="ml-auto font-medium underline underline-offset-2">
                Свържи Firebase →
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  )
}

export function StudentNavHint() {
  return (
    <div className="card p-4">
      <p className="text-sm font-medium text-slate-800">Изпитна сесия</p>
      <p className="mt-1 text-xs text-slate-500">Отворете изпит от „Изпити и тестове“, за да започнете.</p>
      <Button size="sm" className="mt-3" onClick={() => (window.location.href = '/exams')}>
        Към изпитите
      </Button>
    </div>
  )
}
