import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { useTheme } from '@/contexts/ThemeProvider'
import { useAuth } from '@/hooks/useAuth'
import { applyBrandTheme, DEFAULT_ACCENT_HEX, DEFAULT_BRAND_HEX } from '@/lib/theme'
import { supabase } from '@/lib/supabase'

function isHex(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim())
}

export function AdminBrandThemePage() {
  const { user } = useAuth()
  const { brand, refreshBrand } = useTheme()
  const [brandHex, setBrandHex] = useState(brand.brandHex)
  const [accentHex, setAccentHex] = useState(brand.accentHex)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setBrandHex(brand.brandHex)
    setAccentHex(brand.accentHex)
  }, [brand.brandHex, brand.accentHex])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setSaved(false)

    if (!isHex(brandHex) || !isHex(accentHex)) {
      setError('Use 6-digit hex colors like #0f5c32.')
      return
    }

    setSaving(true)
    try {
      const { error: updateError } = await supabase
        .from('app_brand_theme')
        .update({
          brand_hex: brandHex.trim().toLowerCase(),
          accent_hex: accentHex.trim().toLowerCase(),
          updated_at: new Date().toISOString(),
          updated_by: user?.id ?? null,
        })
        .eq('id', 1)

      if (updateError) {
        throw updateError
      }

      applyBrandTheme({ brandHex, accentHex })
      await refreshBrand()
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save theme.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ui-page">
      <PageHeader
        title="Brand theme"
        description="Set the app-wide brand colors. Everyone else only chooses light or dark."
      />

      <Card className="max-w-lg">
        <CardHeader
          title="Global appearance"
          description="These colors apply to every portal after save."
        />
        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div className="ui-field">
            <label htmlFor="brand-hex" className="ui-label">
              Brand color
            </label>
            <div className="flex items-center gap-3">
              <input
                id="brand-hex"
                type="color"
                className="h-10 w-14 cursor-pointer rounded border border-border bg-transparent p-1"
                value={isHex(brandHex) ? brandHex : DEFAULT_BRAND_HEX}
                onChange={(e) => setBrandHex(e.target.value)}
              />
              <input
                className="ui-input font-mono"
                value={brandHex}
                onChange={(e) => setBrandHex(e.target.value)}
                placeholder={DEFAULT_BRAND_HEX}
                aria-label="Brand hex"
              />
            </div>
          </div>
          <div className="ui-field">
            <label htmlFor="accent-hex" className="ui-label">
              Accent color
            </label>
            <div className="flex items-center gap-3">
              <input
                id="accent-hex"
                type="color"
                className="h-10 w-14 cursor-pointer rounded border border-border bg-transparent p-1"
                value={isHex(accentHex) ? accentHex : DEFAULT_ACCENT_HEX}
                onChange={(e) => setAccentHex(e.target.value)}
              />
              <input
                className="ui-input font-mono"
                value={accentHex}
                onChange={(e) => setAccentHex(e.target.value)}
                placeholder={DEFAULT_ACCENT_HEX}
                aria-label="Accent hex"
              />
            </div>
          </div>

          <div
            className="rounded-lg border border-border p-4"
            style={{ borderColor: isHex(brandHex) ? brandHex : undefined }}
          >
            <p className="text-sm font-medium text-ink">Preview</p>
            <p className="mt-1 text-[13px]" style={{ color: isHex(brandHex) ? brandHex : undefined }}>
              Links and brand accents use this color.
            </p>
            <div
              className="mt-3 h-2 rounded-full"
              style={{ background: isHex(accentHex) ? accentHex : DEFAULT_ACCENT_HEX }}
            />
          </div>

          {error ? (
            <p className="ui-alert-danger" role="alert">
              {error}
            </p>
          ) : null}
          {saved ? (
            <p className="ui-alert-success">Theme saved for everyone.</p>
          ) : null}

          <Button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save brand theme'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
