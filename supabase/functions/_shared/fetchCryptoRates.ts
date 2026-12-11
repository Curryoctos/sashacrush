/** Server-side crypto USD + USD→UGX rates for capital accounting. */

export interface ServerCryptoRates {
  ETH: number
  USDT: number
  WBTC: number
  usdToUgx: number
  fetchedAt: string
}

export async function fetchServerCryptoRates(): Promise<ServerCryptoRates> {
  const [cryptoRes, fxRes] = await Promise.all([
    fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,tether&vs_currencies=usd',
      { signal: AbortSignal.timeout(10_000) },
    ),
    fetch('https://open.er-api.com/v6/latest/USD', {
      signal: AbortSignal.timeout(10_000),
    }),
  ])

  if (!cryptoRes.ok) {
    throw new Error(`CoinGecko HTTP ${cryptoRes.status}`)
  }
  if (!fxRes.ok) {
    throw new Error(`FX API HTTP ${fxRes.status}`)
  }

  const cryptoJson = (await cryptoRes.json()) as {
    bitcoin?: { usd?: number }
    ethereum?: { usd?: number }
    tether?: { usd?: number }
  }
  const fxJson = (await fxRes.json()) as { rates?: { UGX?: number } }

  const WBTC = cryptoJson.bitcoin?.usd
  const ETH = cryptoJson.ethereum?.usd
  const USDT = cryptoJson.tether?.usd
  const usdToUgx = fxJson.rates?.UGX

  if (
    typeof WBTC !== 'number' ||
    typeof ETH !== 'number' ||
    typeof USDT !== 'number' ||
    typeof usdToUgx !== 'number' ||
    !Number.isFinite(WBTC) ||
    !Number.isFinite(ETH) ||
    !Number.isFinite(USDT) ||
    !Number.isFinite(usdToUgx) ||
    WBTC <= 0 ||
    ETH <= 0 ||
    USDT <= 0 ||
    usdToUgx <= 0
  ) {
    throw new Error('Server rate feed incomplete')
  }

  return {
    ETH,
    USDT,
    WBTC,
    usdToUgx,
    fetchedAt: new Date().toISOString(),
  }
}

export function usdFromCryptoAmount(
  asset: 'ETH' | 'USDT' | 'WBTC',
  cryptoAmount: number,
  rates: ServerCryptoRates,
): number {
  const unitUsd = rates[asset]
  return cryptoAmount * unitUsd
}
