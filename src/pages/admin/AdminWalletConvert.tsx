import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { useWallet } from '@/features/wallet/WalletProvider'
import {
  CRYPTO_ASSET_LABELS,
  ETHEREUM_MAINNET_CHAIN_ID,
  type CryptoAsset,
} from '@/features/wallet/constants'
import {
  fetchFreshTransactionRates,
  formatRateTimestamp,
} from '@/features/wallet/displayRates'
import { getTreasuryAddress } from '@/features/wallet/sendTransfer'
import {
  recoverCryptoDeposit,
  settleCryptoConversion,
} from '@/features/wallet/settleCryptoConversion'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { formatUgx, formatUsd } from '@/lib/formatters'
import { cn } from '@/lib/cn'
import {
  notifyInfo,
  notifySuccess,
} from '@/features/notifications/useNotifications'
import { shortenAddress } from '@/features/wallet/constants'

const LOCK_SECONDS = 60
const ASSETS: CryptoAsset[] = ['BTC', 'ETH', 'USDT']

interface ProjectOption {
  id: string
  title: string
  funding_goal_usd: number | null
}

/**
 * C-09 crypto leg: fresh rate → wallet transfer to treasury → on-chain verify → capital credit.
 * Seller payouts stay on MoMo / wire after capital is available.
 */
export function AdminWalletConvertPage() {
  const { user } = useAuth()
  const wallet = useWallet()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const treasuryAddress = getTreasuryAddress()

  const [projectId, setProjectId] = useState('')
  const [depositNote, setDepositNote] = useState('')
  const [asset, setAsset] = useState<CryptoAsset>('ETH')
  const [ugxAmount, setUgxAmount] = useState('')
  const [locked, setLocked] = useState<{
    cryptoUsd: number
    usdToUgx: number
    cryptoNeeded: number
    usdNeeded: number
    lockedAt: number
    expiresAt: number
  } | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recoverHash, setRecoverHash] = useState('')

  const projectsQuery = useQuery({
    queryKey: ['projects', 'crypto-convert'],
    queryFn: async (): Promise<ProjectOption[]> => {
      const { data, error: queryError } = await supabase
        .from('projects')
        .select('id, title, funding_goal_usd')
        .neq('status', 'cancelled')
        .order('title', { ascending: true })
      if (queryError) {
        throw queryError
      }
      return (data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        funding_goal_usd:
          row.funding_goal_usd != null ? Number(row.funding_goal_usd) : null,
      }))
    },
  })

  const holding = wallet.holdings.find((row) => row.asset === asset)

  useEffect(() => {
    if (!locked) {
      setSecondsLeft(0)
      return
    }
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil((locked.expiresAt - Date.now()) / 1000),
      )
      setSecondsLeft(left)
      if (left === 0) {
        setLocked(null)
        notifyInfo('Rate window expired. Fetch a fresh rate to continue.')
      }
    }
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [locked])

  const countdownPct = locked
    ? Math.max(0, Math.min(100, (secondsLeft / LOCK_SECONDS) * 100))
    : 0

  const preview = useMemo(() => {
    if (!locked) return null
    return {
      cryptoNeeded: locked.cryptoNeeded,
      usdNeeded: locked.usdNeeded,
    }
  }, [locked])

  if (!wallet.address) {
    return <Navigate to="/admin/wallet" replace />
  }

  const onWrongChain =
    wallet.chainId != null && wallet.chainId !== ETHEREUM_MAINNET_CHAIN_ID

  const lockRate = async () => {
    setError(null)
    if (!projectId) {
      setError('Select the project this capital deposit is earmarked for.')
      return
    }
    if (depositNote.trim().length < 3) {
      setError('Enter a deposit note (at least 3 characters).')
      return
    }
    const ugx = Number(ugxAmount)
    if (!Number.isFinite(ugx) || ugx <= 0) {
      setError('Enter a positive UGX amount to deposit.')
      return
    }
    setBusy(true)
    try {
      const rates = await fetchFreshTransactionRates()
      const cryptoUsd = rates.cryptoUsd[asset]
      if (cryptoUsd <= 0 || rates.usdToUgx <= 0) {
        throw new Error(
          'Live rate unavailable — cannot initiate crypto deposit.',
        )
      }
      const usdNeeded = ugx / rates.usdToUgx
      const cryptoNeeded = usdNeeded / cryptoUsd
      if ((holding?.balance ?? 0) + 1e-12 < cryptoNeeded) {
        throw new Error(
          `Insufficient ${asset} in wallet (need ~${cryptoNeeded.toFixed(8)}, have ${holding?.balance ?? 0}).`,
        )
      }
      const lockedAt = rates.fetchedAt
      setLocked({
        cryptoUsd,
        usdToUgx: rates.usdToUgx,
        cryptoNeeded,
        usdNeeded,
        lockedAt,
        expiresAt: lockedAt + LOCK_SECONDS * 1000,
      })
    } catch (err) {
      setLocked(null)
      setError(err instanceof Error ? err.message : 'Could not lock rate.')
    } finally {
      setBusy(false)
    }
  }

  const confirmConversion = async () => {
    setError(null)
    if (!locked || secondsLeft === 0) {
      setError('Rate window expired. Fetch a fresh rate.')
      return
    }
    if (!treasuryAddress) {
      setError('Crypto capital deposits are not available on this environment.')
      return
    }
    if (!user?.id) {
      setError('You must be signed in.')
      return
    }
    const provider = wallet.getBrowserProvider()
    if (!provider) {
      setError('Wallet provider unavailable. Reconnect and try again.')
      return
    }

    setBusy(true)
    try {
      const result = await settleCryptoConversion({
        provider,
        userId: user.id,
        projectId,
        depositNote,
        asset,
        cryptoAmount: locked.cryptoNeeded,
        cryptoUsdRate: locked.cryptoUsd,
        usdToUgxRate: locked.usdToUgx,
        treasuryAddress,
        chainId: ETHEREUM_MAINNET_CHAIN_ID,
      })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['company-capital'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions-crypto'] }),
        wallet.refreshBalances(),
      ])

      notifySuccess(
        `Treasury deposit verified. ${formatUsd(result.amountUsd)} capital credited. Tx ${shortenAddress(result.txHash)}. Pay the seller via MoMo or wire.`,
      )
      navigate('/admin/wallet')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not complete conversion.',
      )
    } finally {
      setBusy(false)
    }
  }

  const runRecover = async () => {
    setError(null)
    const hash = recoverHash.trim()
    if (!/^0x[a-fA-F0-9]{64}$/.test(hash)) {
      setError('Enter a full 0x transaction hash to recover.')
      return
    }
    if (!projectId) {
      setError('Select the project for this recovery deposit.')
      return
    }
    const ugx = Number(ugxAmount)
    if (!Number.isFinite(ugx) || ugx <= 0 || !locked) {
      setError('Fetch a fresh rate first so recovery knows the expected crypto amount.')
      return
    }

    setBusy(true)
    try {
      const result = await recoverCryptoDeposit({
        txHash: hash,
        asset,
        expectedCryptoAmount: locked.cryptoNeeded,
        projectId,
        note: depositNote,
        walletAddress: wallet.address,
        cryptoUsdRate: locked.cryptoUsd,
        usdToUgxRate: locked.usdToUgx,
        chainId: ETHEREUM_MAINNET_CHAIN_ID,
      })

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['company-capital'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions-crypto'] }),
      ])

      notifySuccess(
        `Recovered deposit ${shortenAddress(result.txHash)} — ${formatUsd(result.amountUsd)} capital.`,
      )
      navigate('/admin/wallet')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/admin/wallet"
        backLabel="Crypto"
        eyebrow="Conversion kit · C-09"
        title="Convert to capital"
        description="Fresh rate → approve transfer to treasury → server verifies on-chain → company capital increases. Pay sellers separately with MoMo or wire."
      />

      {!treasuryAddress ? (
        <p className="ui-alert-warning" role="status">
          Crypto capital deposits are not available on this environment. Use{' '}
          <Link className="underline" to="/admin/payments">
            Seller payouts
          </Link>{' '}
          instead.
        </p>
      ) : (
        <p className="text-[13px] text-muted">
          Treasury{' '}
          <span className="font-mono text-ink">
            {shortenAddress(treasuryAddress)}
          </span>
          {' · '}
          connected{' '}
          <span className="font-mono text-ink">
            {shortenAddress(wallet.address)}
          </span>
        </p>
      )}

      {onWrongChain ? (
        <p className="ui-alert-danger" role="alert">
          Switch the connected wallet to Ethereum mainnet before converting.
        </p>
      ) : null}

      {error ? (
        <p className="ui-alert-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader
          title="Deposit amount"
          description="Project earmark, note, asset, and UGX target. Capital USD is recomputed from server rates after on-chain verify."
        />
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="ui-label">Project</span>
            <select
              className="ui-input"
              value={projectId}
              disabled={busy || Boolean(locked) || projectsQuery.isLoading}
              onChange={(event) => setProjectId(event.target.value)}
              required
            >
              <option value="">
                {projectsQuery.isLoading
                  ? 'Loading projects…'
                  : 'Select a project…'}
              </option>
              {(projectsQuery.data ?? []).map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                  {project.funding_goal_usd != null
                    ? ` · ${formatUsd(project.funding_goal_usd)}`
                    : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="ui-label">Deposit note</span>
            <textarea
              className="ui-input min-h-[4.5rem] resize-y"
              value={depositNote}
              disabled={busy || Boolean(locked)}
              minLength={3}
              maxLength={500}
              required
              onChange={(event) => setDepositNote(event.target.value)}
              placeholder="Why this crypto is deposited to company capital for this project"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="ui-label">Asset</span>
              <select
                className="ui-input"
                value={asset}
                disabled={busy || Boolean(locked)}
                onChange={(event) => setAsset(event.target.value as CryptoAsset)}
              >
                {ASSETS.map((value) => (
                  <option key={value} value={value}>
                    {CRYPTO_ASSET_LABELS[value]}
                  </option>
                ))}
              </select>
              <span className="text-[12px] text-muted">
                Wallet balance:{' '}
                {holding
                  ? holding.balance.toLocaleString(undefined, {
                      maximumFractionDigits: 8,
                    })
                  : '—'}{' '}
                {asset}
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="ui-label">Target amount (UGX)</span>
              <input
                className="ui-input"
                type="number"
                min="1"
                step="1"
                value={ugxAmount}
                disabled={busy || Boolean(locked)}
                onChange={(event) => setUgxAmount(event.target.value)}
                placeholder="0"
                required
              />
            </label>
          </div>

          {!locked ? (
            <Button
              type="button"
              disabled={busy || onWrongChain || !treasuryAddress}
              onClick={() => void lockRate()}
            >
              {busy ? 'Fetching live rate…' : 'Fetch fresh rate (60s window)'}
            </Button>
          ) : (
            <div className="space-y-4 rounded-xl border border-border bg-surface px-4 py-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium tracking-wide text-muted uppercase">
                    Rate locked
                  </p>
                  <p className="mt-1 text-[15px] font-semibold text-ink">
                    {formatUsd(locked.cryptoUsd)} / {asset}
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    1 USD ={' '}
                    {locked.usdToUgx.toLocaleString(undefined, {
                      maximumFractionDigits: 0,
                    })}{' '}
                    UGX · locked at {formatRateTimestamp(locked.lockedAt)}
                  </p>
                </div>
                <div
                  className={cn(
                    'rounded-lg px-3 py-2 text-center tabular-nums',
                    secondsLeft <= 10
                      ? 'bg-warning-soft text-warning'
                      : 'bg-canvas text-ink',
                  )}
                  aria-live="polite"
                >
                  <p className="text-[22px] font-semibold leading-none">
                    {secondsLeft}s
                  </p>
                  <p className="mt-1 text-[11px] text-muted">remaining</p>
                </div>
              </div>

              <div
                className="h-1.5 overflow-hidden rounded-full bg-border"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={LOCK_SECONDS}
                aria-valuenow={secondsLeft}
                aria-label="Rate lock countdown"
              >
                <div
                  className={cn(
                    'h-full rounded-full transition-[width] duration-200 ease-linear',
                    secondsLeft <= 10 ? 'bg-warning' : 'bg-ink',
                  )}
                  style={{ width: `${countdownPct}%` }}
                />
              </div>

              {preview ? (
                <p className="text-[13px] leading-relaxed text-ink">
                  Send{' '}
                  <span className="font-semibold">
                    ~{preview.cryptoNeeded.toFixed(8)} {asset}
                  </span>{' '}
                  (about {formatUsd(preview.usdNeeded)} /{' '}
                  {formatUgx(Number(ugxAmount))}) to treasury. Server re-prices
                  capital from live rates after confirmations.
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={secondsLeft === 0 || busy || !treasuryAddress}
                  onClick={() => void confirmConversion()}
                >
                  {busy ? 'Waiting for wallet + verify…' : 'Confirm in wallet'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setLocked(null)}
                >
                  Cancel lock
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Recover deposit"
          description="If the wallet transfer succeeded but the ledger/verify step failed, paste the tx hash (with a rate lock open) to re-verify."
        />
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            className="ui-input font-mono text-sm"
            placeholder="0x…"
            value={recoverHash}
            disabled={busy}
            onChange={(event) => setRecoverHash(event.target.value)}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !locked}
            onClick={() => void runRecover()}
          >
            Recover
          </Button>
        </div>
      </Card>

      <p className="text-[13px] text-muted">
        <Link className="underline hover:text-ink" to="/admin/wallet">
          Back to portfolio
        </Link>
        {' · '}
        <Link className="underline hover:text-ink" to="/admin/payments">
          Seller payouts (MoMo / wire)
        </Link>
      </p>
    </div>
  )
}
