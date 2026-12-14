import { useState } from 'react'
import { ArrowRight, Building2, Loader2, LogOut, Sparkles } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { bootstrapTenant } from '../lib/bootstrap'
import { Button, Checkbox, Field, Input, Select, useToast } from '../components/ui'
import { ORG_TYPE_LABELS, type OrgType } from '../types'

export default function Onboarding() {
  const { session, signOut, refreshProfile } = useAuth()
  const toast = useToast()
  const [name, setName] = useState('')
  const [type, setType] = useState<OrgType>('school')
  const [seed, setSeed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError('')
    try {
      await bootstrapTenant({ name: name.trim(), type, seed })
      await refreshProfile()
      toast('Организацията е създадена')
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(
        /permission|insufficient/i.test(msg)
          ? 'Firestore отказа запис. Публикувайте правилата от firestore.rules.'
          : /not-found|does not exist/i.test(msg)
            ? 'Firestore базата не е създадена в този проект.'
            : msg,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 17V7h9M6 12h7" />
              <circle cx="17.5" cy="17" r="2.6" fill="white" stroke="none" />
            </svg>
          </div>
          <div>
            <p className="text-[14px] font-semibold text-slate-900">EasyExam</p>
            <p className="text-[11px] text-slate-500">Първоначална настройка</p>
          </div>
        </div>

        <div className="card p-6">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Създайте своята организация</h1>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-500">
            Влизате като <span className="font-medium text-slate-700">{session?.email}</span>. Ще получите
            администраторски достъп до собствен изолиран панел — данните ви не се споделят с други организации.
          </p>

          <form onSubmit={submit} className="mt-5 space-y-3.5">
            <Field label="Име на организацията" required>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="ПИГ „Св. Климент Охридски“" autoFocus />
            </Field>
            <Field label="Тип">
              <Select value={type} onChange={(e) => setType(e.target.value as OrgType)}>
                {Object.entries(ORG_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <Checkbox
                checked={seed}
                onChange={setSeed}
                label={
                  <span className="text-[12.5px] leading-snug">
                    <span className="font-medium text-slate-800">Зареди примерно съдържание</span>
                    <span className="mt-0.5 block text-[11.5px] text-slate-500">
                      Класове, предмети, банка с въпроси и два примерни изпита — за да видите всички екрани с данни.
                      Може да изтриете всичко по всяко време.
                    </span>
                  </span>
                }
              />
            </div>

            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-700">{error}</p>}

            <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!name.trim()}>
              {busy ? 'Създаване…' : 'Създай организация'}
              {!busy && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11.5px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" /> Отделен tenant · изолирани данни
            </span>
            <button
              onClick={() => signOut()}
              className="flex items-center gap-1 font-medium text-slate-600 hover:text-rose-600"
            >
              <LogOut className="h-3 w-3" /> Изход
            </button>
          </div>
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <Sparkles className="h-3 w-3" /> 14 дни пробен период · без кредитна карта
        </p>
      </div>
    </div>
  )
}
