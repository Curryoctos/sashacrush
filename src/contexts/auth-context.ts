import { createContext } from 'react'
import type { AuthUser, UserRole } from '@/types'

export interface AuthContextValue {
  user: AuthUser | null
  role: UserRole | null
  isLoading: boolean
  /** True while completing an invite / password-reset recovery link. */
  needsPasswordSetup: boolean
  signIn: (email: string, password: string) => Promise<AuthUser>
  signInWithPin: (email: string, pin: string) => Promise<AuthUser>
  signOut: () => Promise<void>
  signInWithMagicLink: (email: string) => Promise<void>
  requestPasswordReset: (email: string) => Promise<void>
  updatePassword: (password: string) => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)
