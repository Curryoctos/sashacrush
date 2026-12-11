import { BrandGlyph } from '@/components/ui/BrandMark'
import { Button } from '@/components/ui/Button'
import { appErrorCopy, type AppErrorKind } from '@/lib/chunkLoadError'

interface ErrorRecoveryScreenProps {
  kind: AppErrorKind
  /** Optional non-technical detail for staff/dev builds only — never raw stack traces. */
  detail?: string | null
  onPrimary: () => void
  onSecondary?: () => void
  secondaryLabel?: string
  /** When true, use a plain anchor home link (outside Router). */
  useDocumentLinks?: boolean
}

export function ErrorRecoveryScreen({
  kind,
  detail,
  onPrimary,
  onSecondary,
  secondaryLabel = 'Return to workspace',
  useDocumentLinks = false,
}: ErrorRecoveryScreenProps) {
  const copy = appErrorCopy(kind)

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-5 py-3.5 sm:px-8">
          {useDocumentLinks ? (
            <a
              href="/"
              className="inline-flex items-center gap-2 outline-offset-4"
            >
              <BrandGlyph />
              <span className="text-[13px] font-semibold tracking-tight text-ink">
                SashaCrush
              </span>
            </a>
          ) : (
            <>
              <BrandGlyph />
              <span className="text-[13px] font-semibold tracking-tight text-ink">
                SashaCrush
              </span>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100vh-3.25rem)] max-w-5xl items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm text-center">
          <p className="text-[13px] text-muted">
            {kind === 'not-found' ? '404' : 'Workspace'}
          </p>
          <h1 className="mt-2 text-[28px] font-semibold tracking-tight text-ink">
            {copy.title}
          </h1>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            {copy.body}
          </p>
          {detail && import.meta.env.DEV ? (
            <p className="mt-4 rounded-lg border border-border bg-surface px-3 py-2 text-left text-[11px] leading-snug text-muted">
              {detail}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button type="button" onClick={onPrimary}>
              {copy.primary}
            </Button>
            {onSecondary ? (
              <Button type="button" variant="secondary" onClick={onSecondary}>
                {secondaryLabel}
              </Button>
            ) : null}
          </div>
        </div>
      </main>
    </div>
  )
}
