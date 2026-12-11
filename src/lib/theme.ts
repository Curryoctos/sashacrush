export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_STORAGE_KEY = 'sashacrush:theme'

export const DEFAULT_BRAND_HEX = '#0f5c32'
export const DEFAULT_ACCENT_HEX = '#1c1917'

export interface BrandThemeColors {
  brandHex: string
  accentHex: string
}

export function readThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY)
    if (value === 'light' || value === 'dark' || value === 'system') {
      return value
    }
  } catch {
    // ignore
  }
  return 'system'
}

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') {
    return preference
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light'
  }
  return 'light'
}

export function applyResolvedTheme(resolved: 'light' | 'dark') {
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  root.classList.toggle('light', resolved === 'light')
  root.style.colorScheme = resolved
}

export function applyThemePreference(preference: ThemePreference) {
  applyResolvedTheme(resolveTheme(preference))
}

export function storeThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // ignore
  }
}

function normalizeHex(value: string, fallback: string): string {
  const trimmed = value.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase()
  }
  return fallback
}

/** Apply admin-controlled brand colors as CSS variables for the whole app. */
export function applyBrandTheme(colors: BrandThemeColors) {
  if (typeof document === 'undefined') return
  const brand = normalizeHex(colors.brandHex, DEFAULT_BRAND_HEX)
  const accent = normalizeHex(colors.accentHex, DEFAULT_ACCENT_HEX)
  const root = document.documentElement
  root.style.setProperty('--sc-brand', brand)
  root.style.setProperty('--sc-accent', accent)
  root.style.setProperty('--color-brand', brand)
  root.style.setProperty('--color-brand-700', brand)
  root.style.setProperty('--color-brand-600', brand)
  root.style.setProperty('--color-brand-500', brand)
}

export const THEME_LABELS: Record<ThemePreference, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System',
}
