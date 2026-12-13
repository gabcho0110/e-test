import { getApp, getApps, initializeApp } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import { auth, firebaseConfig } from '../firebase'
import { getMode } from './db'

/**
 * Admin-side account provisioning.
 *
 * A secondary Firebase app is used on purpose: `createUserWithEmailAndPassword`
 * signs the new account in, and the admin must stay signed in as themselves.
 * Auth state is isolated per named app, so signing out of the helper app never
 * touches the administrator's session.
 */

const HELPER_APP = 'examina-account-provision'

function helperAuth() {
  if (!getApps().some((a) => a.name === HELPER_APP)) initializeApp(firebaseConfig, HELPER_APP)
  return getAuth(getApp(HELPER_APP))
}

export interface ProvisionedAccount {
  uid: string
  email: string
  /** true when a brand-new Auth account was created, false when an existing one matched the password */
  created: boolean
}

export class AccountError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message)
  }
}

/** Strong, readable password — generated in the browser, never stored by the app. */
export function generatePassword(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*'
  const bytes = new Uint32Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

/**
 * Creates a Firebase Authentication account with a password chosen by the admin.
 * If the address already exists, the supplied password is verified; the admin
 * cannot silently overwrite somebody else's password from the client SDK.
 */
export async function provisionAccount(input: {
  email: string
  password: string
  displayName: string
}): Promise<ProvisionedAccount> {
  if (getMode() === 'demo') throw new AccountError('В демо режим не се създават реални профили за вход.', 'demo-mode')
  const email = input.email.trim().toLowerCase()
  const helper = helperAuth()
  try {
    try {
      const cred = await createUserWithEmailAndPassword(helper, email, input.password)
      if (input.displayName) await updateProfile(cred.user, { displayName: input.displayName })
      return { uid: cred.user.uid, email, created: true }
    } catch (e) {
      if ((e as { code?: string })?.code === 'auth/email-already-in-use') {
        try {
          const cred = await signInWithEmailAndPassword(helper, email, input.password)
          return { uid: cred.user.uid, email, created: false }
        } catch {
          throw new AccountError(
            'Вече има профил с този имейл и подадената парола не съвпада. Използвайте „Изпрати линк за нова парола“.',
            'email-taken',
          )
        }
      }
      throw e
    }
  } finally {
    // Only the helper app is signed out — the administrator's session stays intact.
    await signOut(helper).catch(() => undefined)
  }
}

/** Sends a Firebase password-reset e-mail to an account the admin cannot edit directly. */
export async function sendPasswordReset(email: string): Promise<void> {
  if (getMode() === 'demo') throw new AccountError('В демо режим не се изпращат имейли.', 'demo-mode')
  await sendPasswordResetEmail(auth, email.trim())
}

/** Turn a Firebase error into a short Bulgarian message for the admin UI. */
export function accountErrorMessage(e: unknown): string {
  if (e instanceof AccountError) return e.message
  const code = (e as { code?: string })?.code ?? ''
  const msg = e instanceof Error ? e.message : 'Грешка'
  if (/weak-password/i.test(code + msg)) return 'Паролата е твърде слаба — минимум 6 символа.'
  if (/invalid-email/i.test(code + msg)) return 'Невалиден имейл адрес.'
  if (/operation-not-allowed|PASSWORD_LOGIN_DISABLED/i.test(code + msg))
    return 'Входът с имейл и парола е изключен във Firebase (Authentication → Sign-in method).'
  if (/too-many-requests/i.test(code + msg)) return 'Твърде много опити. Изчакайте минута и опитайте отново.'
  if (/unauthorized-domain/i.test(code + msg)) return 'Доменът не е разрешен във Firebase → Authentication → Settings → Authorized domains.'
  if (/network-request-failed/i.test(code + msg)) return 'Няма връзка с Firebase. Проверете интернета и опитайте отново.'
  return msg
}
