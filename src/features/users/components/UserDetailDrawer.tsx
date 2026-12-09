import { Badge, statusTone } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Drawer } from '@/components/ui/Drawer'
import type { ManagedUser } from '@/features/users/useManagedUsers'
import {
  CREATE_USER_ROLES,
  USER_ROLE_LABELS,
  USER_ROLE_ORDER,
} from '@/features/users/userRoles'
import type { UserRole } from '@/types'

interface UserDetailDrawerProps {
  user: ManagedUser | null
  currentUserId: string | null
  busy?: boolean
  onClose: () => void
  onRoleChange: (role: UserRole) => void
  onToggleActive: () => void
  onSendAccess: () => void
  onSaveName: (fullName: string) => void
  onIssueTempPassword?: () => void
  onSetSellerPasscode?: (passcode: string) => void
  /** Admin recovery only — clears PIN so the agent can set a new one. */
  onClearAgentPin?: () => void
  oneTimeSecret?: string | null
  oneTimeExpiresAt?: string | null
}

function formatWhen(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export function UserDetailDrawer({
  user,
  currentUserId,
  busy = false,
  onClose,
  onRoleChange,
  onToggleActive,
  onSendAccess,
  onSaveName,
  onIssueTempPassword,
  onSetSellerPasscode,
  onClearAgentPin,
  oneTimeSecret = null,
  oneTimeExpiresAt = null,
}: UserDetailDrawerProps) {
  if (!user) {
    return null
  }

  const isSelf = user.id === currentUserId
  const title = user.full_name?.trim() || user.email

  return (
    <Drawer
      open
      title={title}
      description={user.email}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || !user.is_active}
            onClick={onSendAccess}
          >
            {user.role === 'seller' ? 'Send magic link' : 'Send password reset'}
          </Button>
          {onIssueTempPassword ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy || !user.is_active}
              onClick={onIssueTempPassword}
            >
              One-time temp password
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={user.is_active ? 'danger' : 'primary'}
            disabled={busy || isSelf}
            onClick={onToggleActive}
          >
            {user.is_active ? 'Deactivate' : 'Reactivate'}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            Role
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {USER_ROLE_ORDER.map((role) => {
              const active = user.role === role
              return (
                <span
                  key={role}
                  className={
                    active
                      ? 'rounded-lg bg-ink px-2.5 py-1 text-xs font-medium text-ink-inverse'
                      : 'rounded-md border border-border bg-surface-elevated px-2.5 py-1 text-xs text-muted'
                  }
                >
                  {USER_ROLE_LABELS[role]}
                </span>
              )
            })}
          </div>
          <label className="mt-3 block">
            <span className="ui-label">Change role</span>
            <select
              className="ui-input mt-1"
              aria-label="Change user role"
              value={user.role}
              disabled={busy || isSelf}
              onChange={(event) => onRoleChange(event.target.value as UserRole)}
            >
              {(user.role === 'community'
                ? (['community', ...CREATE_USER_ROLES] as UserRole[])
                : CREATE_USER_ROLES
              ).map((role) => (
                <option key={role} value={role} disabled={role === 'community'}>
                  {USER_ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            {user.role === 'community' ? (
              <p className="mt-1 text-[12px] text-muted">
                Community accounts self-register. You can deactivate them or
                promote into a portal role.
              </p>
            ) : null}
          </label>
        </section>

        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            Profile
          </h3>
          <label className="mt-3 block">
            <span className="ui-label">Full name</span>
            <input
              className="ui-input mt-1"
              defaultValue={user.full_name ?? ''}
              key={user.id + (user.full_name ?? '')}
              disabled={busy}
              onBlur={(event) => {
                const next = event.target.value.trim()
                if (next !== (user.full_name ?? '')) {
                  onSaveName(next)
                }
              }}
            />
          </label>
          <div className="mt-3">
            <Badge tone={statusTone(user.is_active ? 'active' : 'archived')}>
              {user.is_active ? 'Active' : 'Deactivated'}
            </Badge>
            {isSelf ? (
              <span className="ml-2 text-xs text-muted">This is your account</span>
            ) : null}
          </div>
        </section>

        <section className="space-y-2 text-sm">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
            Details
          </h3>
          <p>
            <span className="text-muted">Created · </span>
            {formatWhen(user.created_at)}
          </p>
          {user.updated_at ? (
            <p>
              <span className="text-muted">Updated · </span>
              {formatWhen(user.updated_at)}
            </p>
          ) : null}
        </section>

        {oneTimeSecret ? (
          <section className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
            <p className="font-medium text-ink">Show once — copy now</p>
            <p className="mt-1 break-all font-mono text-[13px]">{oneTimeSecret}</p>
            <p className="mt-2 text-[12px] text-muted">
              Not stored in plain text. Closing this drawer clears it from the
              screen. The user must set a new password after signing in
              {oneTimeExpiresAt
                ? ` · expires ${formatWhen(oneTimeExpiresAt)}`
                : ' · expires in 24 hours'}
              .
            </p>
          </section>
        ) : null}

        {user.role === 'seller' && onSetSellerPasscode ? (
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Seller passcode
            </h3>
            <p className="mt-1 text-[12px] text-muted">
              Sellers set their own passcode from Account → Passcode. Use this
              only for recovery if they are locked out.
            </p>
            <form
              className="mt-3 flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget
                const input = form.elements.namedItem('passcode') as HTMLInputElement
                const value = input.value.trim()
                if (value) {
                  onSetSellerPasscode(value)
                  form.reset()
                }
              }}
            >
              <input
                name="passcode"
                className="ui-input min-w-[10rem] flex-1"
                type="text"
                minLength={4}
                required
                placeholder="New passcode"
                disabled={busy || !user.is_active}
              />
              <Button type="submit" size="sm" disabled={busy || !user.is_active}>
                Save passcode
              </Button>
            </form>
          </section>
        ) : null}

        {user.role === 'agent' && onClearAgentPin ? (
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Agent PIN
            </h3>
            <p className="mt-1 text-[12px] text-muted">
              Agents set their own quick PIN from Account → Quick PIN. You can
              only clear it here so they can create a new one.
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="mt-3"
              disabled={busy || !user.is_active}
              onClick={onClearAgentPin}
            >
              Clear PIN
            </Button>
          </section>
        ) : null}
      </div>
    </Drawer>
  )
}
