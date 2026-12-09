import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  ChevronRight,
  Contrast,
  KeyRound,
  Lock,
  LogOut,
  MoreHorizontal,
  Palette,
  Shield,
} from 'lucide-react'
import { useTheme } from '@/contexts/ThemeProvider'
import { AgentPinSettings } from '@/features/auth/AgentPinSettings'
import { ChangePasswordSettings } from '@/features/auth/ChangePasswordSettings'
import { SellerPasscodeSettings } from '@/features/auth/SellerPasscodeSettings'
import { cn } from '@/lib/cn'
import {
  THEME_LABELS,
  type ThemePreference,
} from '@/lib/theme'

type CredentialPanel = 'password' | 'pin' | 'passcode' | null

interface AccountMenuProps {
  portal: string
  email: string | null
  isAdmin?: boolean
  isAgent?: boolean
  isSeller?: boolean
  /** Staff MFA setup route (admin / executive / agent). */
  mfaSetupPath?: string | null
  /** Hide appearance (e.g. community header uses a simpler menu). */
  showAppearance?: boolean
  /** Sidebar uses up; header menus use down. */
  menuPlacement?: 'up' | 'down'
  onSignOut?: () => void
}

function initialsFromEmail(email: string | null): string {
  if (!email) {
    return '?'
  }
  const local = email.split('@')[0] ?? email
  return local.slice(0, 1).toUpperCase()
}

function displayNameFromEmail(email: string | null): string {
  if (!email) {
    return 'Account'
  }
  const local = email.split('@')[0] ?? email
  return local.replace(/[._-]+/g, ' ')
}

export function AccountMenu({
  portal,
  email,
  isAdmin = false,
  isAgent = false,
  isSeller = false,
  mfaSetupPath = null,
  showAppearance = true,
  menuPlacement = 'up',
  onSignOut,
}: AccountMenuProps) {
  const { preference, setPreference } = useTheme()
  const [open, setOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [credentialPanel, setCredentialPanel] = useState<CredentialPanel>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const appearanceOptions: ThemePreference[] = isAdmin
    ? ['light', 'dark', 'system']
    : ['light', 'dark']

  const panelOpen = credentialPanel !== null

  useEffect(() => {
    if (!isAdmin && preference === 'system') {
      setPreference('light')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on role/preference gate
  }, [isAdmin])

  useEffect(() => {
    if (!open) {
      return
    }

    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
        setAppearanceOpen(false)
        setCredentialPanel(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        setAppearanceOpen(false)
        setCredentialPanel(null)
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const closeCredential = () => {
    setCredentialPanel(null)
    setOpen(false)
  }

  const name = displayNameFromEmail(email)
  const initial = initialsFromEmail(email)

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className={cn(
          'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition',
          'hover:bg-hover',
          open && 'bg-active',
        )}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current)
          setAppearanceOpen(false)
          setCredentialPanel(null)
        }}
      >
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-[12px] font-semibold text-ink-inverse"
          aria-hidden
        >
          {initial}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium capitalize text-ink">
            {name}
          </span>
          <span className="block truncate text-[11px] text-muted">{portal}</span>
        </span>
        <MoreHorizontal className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      </button>

      {open ? (
        <div
          role="menu"
          className={cn(
            'absolute left-0 z-50 overflow-visible rounded-xl border border-border bg-surface-elevated py-1 shadow-lg',
            menuPlacement === 'up' ? 'bottom-full mb-2' : 'top-full mt-2 right-0 left-auto',
            panelOpen ? 'w-72' : 'w-64',
          )}
        >
          <div className="border-b border-border px-3 py-2.5">
            <p className="truncate text-[13px] font-medium capitalize text-ink">
              {name}
            </p>
            <p className="truncate text-[12px] text-muted">{email ?? '—'}</p>
          </div>

          <div className="relative py-1">
            {showAppearance ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition',
                    'hover:bg-hover',
                    appearanceOpen && 'bg-hover',
                  )}
                  onClick={() => {
                    setAppearanceOpen((current) => !current)
                    setCredentialPanel(null)
                  }}
                  onMouseEnter={() => setAppearanceOpen(true)}
                >
                  <Contrast className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                  <span className="flex-1">Appearance</span>
                  <span className="text-[12px] text-muted">
                    {THEME_LABELS[preference === 'system' && !isAdmin ? 'light' : preference]}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-muted" />
                </button>

                {appearanceOpen ? (
                  <div
                    role="menu"
                    className="absolute bottom-0 left-full z-50 ml-1 w-44 overflow-hidden rounded-xl border border-border bg-surface-elevated py-1 shadow-lg"
                  >
                    {appearanceOptions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="menuitemradio"
                        aria-checked={preference === option}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-ink transition hover:bg-hover"
                        onClick={() => {
                          setPreference(option)
                          setAppearanceOpen(false)
                          setOpen(false)
                        }}
                      >
                        <span className="flex-1">{THEME_LABELS[option]}</span>
                        {preference === option ? (
                          <Check className="h-3.5 w-3.5 text-ink" strokeWidth={2.5} />
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : null}

            {!isSeller ? (
              <button
                type="button"
                role="menuitem"
                className={cn(
                  'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition',
                  'hover:bg-hover',
                  credentialPanel === 'password' && 'bg-hover',
                )}
                onClick={() => {
                  setCredentialPanel((current) =>
                    current === 'password' ? null : 'password',
                  )
                  setAppearanceOpen(false)
                }}
              >
                <Lock className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                <span className="flex-1">Change password</span>
                <ChevronRight className="h-3.5 w-3.5 text-muted" />
              </button>
            ) : null}

            {isSeller ? (
              <button
                type="button"
                role="menuitem"
                className={cn(
                  'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition',
                  'hover:bg-hover',
                  credentialPanel === 'passcode' && 'bg-hover',
                )}
                onClick={() => {
                  setCredentialPanel((current) =>
                    current === 'passcode' ? null : 'passcode',
                  )
                  setAppearanceOpen(false)
                }}
              >
                <KeyRound className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                <span className="flex-1">Passcode</span>
                <ChevronRight className="h-3.5 w-3.5 text-muted" />
              </button>
            ) : null}

            {isAgent ? (
              <button
                type="button"
                role="menuitem"
                className={cn(
                  'flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition',
                  'hover:bg-hover',
                  credentialPanel === 'pin' && 'bg-hover',
                )}
                onClick={() => {
                  setCredentialPanel((current) =>
                    current === 'pin' ? null : 'pin',
                  )
                  setAppearanceOpen(false)
                }}
              >
                <KeyRound className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                <span className="flex-1">Quick PIN</span>
                <ChevronRight className="h-3.5 w-3.5 text-muted" />
              </button>
            ) : null}

            {credentialPanel === 'password' ? (
              <div className="border-t border-border px-3 py-3">
                <ChangePasswordSettings compact onClose={closeCredential} />
              </div>
            ) : null}

            {credentialPanel === 'passcode' ? (
              <div className="border-t border-border px-3 py-3">
                <SellerPasscodeSettings compact onClose={closeCredential} />
              </div>
            ) : null}

            {credentialPanel === 'pin' ? (
              <div className="border-t border-border px-3 py-3">
                <AgentPinSettings compact onClose={closeCredential} />
              </div>
            ) : null}

            {mfaSetupPath ? (
              <Link
                to={mfaSetupPath}
                role="menuitem"
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition hover:bg-hover"
                onClick={() => setOpen(false)}
              >
                <Shield className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                Security (MFA)
              </Link>
            ) : null}

            {isAdmin ? (
              <Link
                to="/admin/brand-theme"
                role="menuitem"
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition hover:bg-hover"
                onClick={() => setOpen(false)}
              >
                <Palette className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                Brand theme
              </Link>
            ) : null}
          </div>

          {onSignOut ? (
            <div className="border-t border-border py-1">
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] text-ink transition hover:bg-hover"
                onClick={() => {
                  setOpen(false)
                  onSignOut()
                }}
              >
                <LogOut className="h-4 w-4 shrink-0 text-muted" strokeWidth={1.75} />
                Log out
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
