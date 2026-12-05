import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  applyBrandTheme,
  applyThemePreference,
  DEFAULT_ACCENT_HEX,
  DEFAULT_BRAND_HEX,
  readThemePreference,
  storeThemePreference,
  type BrandThemeColors,
  type ThemePreference,
} from '@/lib/theme'
import { supabase } from '@/lib/supabase'

interface ThemeContextValue {
  preference: ThemePreference
  setPreference: (preference: ThemePreference) => void
  brand: BrandThemeColors
  refreshBrand: () => Promise<void>
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    readThemePreference(),
  )
  const [brand, setBrand] = useState<BrandThemeColors>({
    brandHex: DEFAULT_BRAND_HEX,
    accentHex: DEFAULT_ACCENT_HEX,
  })

  useEffect(() => {
    applyThemePreference(preference)
    storeThemePreference(preference)

    if (preference !== 'system') {
      return
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyThemePreference('system')
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [preference])

  const refreshBrand = async () => {
    const { data } = await supabase
      .from('app_brand_theme')
      .select('brand_hex, accent_hex')
      .eq('id', 1)
      .maybeSingle()

    const next: BrandThemeColors = {
      brandHex: data?.brand_hex ?? DEFAULT_BRAND_HEX,
      accentHex: data?.accent_hex ?? DEFAULT_ACCENT_HEX,
    }
    setBrand(next)
    applyBrandTheme(next)
  }

  useEffect(() => {
    applyBrandTheme(brand)
    void refreshBrand()
  }, [])

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(next)
  }

  return (
    <ThemeContext.Provider
      value={{ preference, setPreference, brand, refreshBrand }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider')
  }
  return context
}
