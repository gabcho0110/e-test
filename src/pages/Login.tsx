import { useState } from 'react'
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { Button, Field, Input } from '../components/ui'
import { cn } from '../lib/utils'

export default function Login() {
  const { signIn, signUp, error, mode } = useAuth()
  const [tab, setTab] = useState<'login' | 'register'>('login')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ email: '', password: '', displayName: '' })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      if (tab === 'login') await signIn(form.email, form.password)
      else await signUp(form)
    } catch {
      /* surfaced through context */
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-slate-900 p-10 lg:flex">
        <div
          className="pointer-events-none absolute -right-32 -top-32 h-[420px] w-[420px] rounded-full opacity-30 blur-3xl"
          style={{ background: 'radial-gradient(circle, #9826f2 0%, transparent 70%)' }}
        />
        <div
          className="pointer-events-none absolute -bottom-40 -left-24 h-[380px] w-[380px] rounded-full opacity-20 blur-3xl"
          style={{ background: 'radial-gradient(circle, #0f766e 0%, transparent 70%)' }}
        />
        <div className="relative flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 17V7h9M6 12h7" />
              <circle cx="17.5" cy="17" r="2.6" fill="white" stroke="none" />
            </svg>
          </div>
          <div>
            <p className="text-[15px] font-semibold text-white">EasyExam</p>
            <p className="text-[11px] text-slate-400">лесни изпити и тестове · multi-tenant SaaS</p>
          </div>
        </div>

        <div className="relative max-w-lg">
          <h1 className="text-[34px] font-semibold leading-[1.15] tracking-tight text-white">
            Изпити, тестове и оценяване
            <span className="block text-brand-300">в една модулна платформа.</span>
          </h1>
          <p className="mt-4 text-[14px] leading-relaxed text-slate-400">
            За университети, училища, езикови центрове и обучителни школи. Всяка организация получава собствен
            изолиран панел, брандиране и абонаментен план.
          </p>
          <ul className="mt-7 space-y-2.5">
            {[
              'Създаване на тестове с въпроси, време за въпрос, точки и пъзел',
              'Автоматично и ръчно оценяване с частично точкуване',
              'Прокторинг: смяна на табове, логове, доклади за нарушения',
              'AI генератор на въпроси и предварително оценяване на есета',
              'Сертификати, анализи и експорт в Excel / PDF',
            ].map((f) => (
              <li key={f} className="flex items-start gap-2.5 text-[13px] text-slate-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" />
                {f}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-4 text-[11px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> GDPR-съобразен прокторинг
          </span>
          <span>·</span>
          <span>Изолация на данните по tenant</span>
        </div>
      </div>

      {/* form panel */}
      <div className="flex flex-col justify-center bg-white px-5 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-[420px]">
          <div className="mb-6 flex items-center gap-2 lg:hidden">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">E</div>
            <p className="font-semibold text-slate-900">EasyExam</p>
          </div>

          <div className="mb-6 flex rounded-lg bg-slate-100 p-1">
            {(['login', 'register'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cn(
                  'flex-1 rounded-md py-2 text-[13px] font-medium transition',
                  tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                {t === 'login' ? 'Вход' : 'Регистрация'}
              </button>
            ))}
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            {tab === 'login' ? 'Добре дошли отново' : 'Създайте своя профил'}
          </h2>
          <p className="mt-1 text-[13px] text-slate-500">
            {tab === 'login'
              ? 'Влезте в административния панел на вашата организация.'
              : 'След регистрацията създавате организацията си в следващата стъпка.'}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-3.5">
            {tab === 'register' && (
              <Field label="Име и фамилия">
                <Input
                  required
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  placeholder="Име Фамилия"
                />
              </Field>
            )}
            <Field label="Имейл">
              <Input
                required
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="ime@uchilishte.bg"
              />
            </Field>
            <Field label="Парола" hint={tab === 'register' ? 'Минимум 6 символа.' : undefined}>
              <Input
                required
                type="password"
                autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="••••••••"
              />
            </Field>

            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] leading-relaxed text-rose-700">{error}</p>}

            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {tab === 'login' ? 'Вход в платформата' : 'Продължи'}
              {!busy && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <p className="mt-5 text-center text-[11px] text-slate-400">
            {mode === 'demo' ? 'Локален режим · данните се пазят в този браузър' : 'Свързано с Firebase проект e-test-c57c0'}
          </p>
        </div>
      </div>
    </div>
  )
}
