import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw, Unplug, Wallet } from 'lucide-react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { WalletPortfolioPanel } from '@/features/wallet/components/WalletPortfolioPanel'
import { useWallet } from '@/features/wallet/WalletProvider'
import {
  ETHEREUM_MAINNET_CHAIN_ID,
  shortenAddress,
} from '@/features/wallet/constants'
import { getTreasuryAddress } from '@/features/wallet/sendTransfer'
import { useWalletDisplayRates } from '@/features/wallet/useWalletDisplayRates'
import {
  notifyInfo,
  notifySuccess,
} from '@/features/notifications/useNotifications'
import { supabase } from '@/lib/supabase'
import { formatUsd } from '@/lib/formatters'

export function AdminWalletPage() {
  const wallet = useWallet()
  const ratesQuery = useWalletDisplayRates(Boolean(wallet.address))

  const ledgerQuery = useQuery({
    queryKey: ['transactions-crypto', 'admin-ledger'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('transactions_crypto')
        .select(
          'id, tx_hash, crypto_type, crypto_amount, amount_usd, status, purpose, confirmations, verified_at, created_at, note',
        )
        .order('created_at', { ascending: false })
        .limit(25)
      if (error) throw error
      return data ?? []
    },
  })

  const onWrongChain =
    wallet.address != null &&
    wallet.chainId != null &&
    wallet.chainId !== ETHEREUM_MAINNET_CHAIN_ID

  const handleMetaMask = async () => {
    try {
      await wallet.connectMetaMask()
      notifySuccess(
        'MetaMask connected. Balances are read-only — keys stay on your device.',
      )
    } catch (err) {
      notifyInfo(
        err instanceof Error ? err.message : 'Could not connect MetaMask.',
      )
    }
  }

  const handleWalletConnect = async () => {
    try {
      await wallet.connectWalletConnect()
      notifySuccess(
        'Wallet connected via WalletConnect. Keys stay on your device.',
      )
    } catch (err) {
      notifyInfo(
        err instanceof Error ? err.message : 'Could not connect WalletConnect.',
      )
    }
  }

  const handleDisconnect = async () => {
    await wallet.disconnect()
    notifyInfo('Wallet disconnected. Session cleared.')
  }

  const handleRefresh = async () => {
    await Promise.all([wallet.refreshBalances(), ratesQuery.refetch()])
  }

  const ratesReady = Boolean(ratesQuery.data && !ratesQuery.data.stale)
  const treasuryAddress = getTreasuryAddress()
  const treasuryConfigured = Boolean(treasuryAddress)
  const canConvertAndPay = Boolean(
    wallet.address && ratesReady && !onWrongChain && treasuryConfigured,
  )

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/admin/finance"
        backLabel="Finance"
        eyebrow="Optional"
        title="Crypto capital"
        description="Connect MetaMask or WalletConnect to deposit crypto into company capital. Keys stay on your device — the server only verifies public tx hashes."
      />

      {!treasuryConfigured ? (
        <p className="ui-alert-warning" role="status">
          Crypto capital deposits are not available on this environment. Use{' '}
          <Link className="underline" to="/admin/payments">
            Seller payouts
          </Link>{' '}
          (mobile money or wire) instead.
        </p>
      ) : (
        <p className="text-sm text-muted" role="status">
          Treasury receive address{' '}
          <span className="font-mono text-ink">
            {shortenAddress(treasuryAddress!)}
          </span>
          . Deposits are verified on-chain before capital is credited. BTC in
          the UI means WBTC on Ethereum.
        </p>
      )}

      {wallet.error ? (
        <p className="ui-alert-danger" role="alert">
          {wallet.error}
        </p>
      ) : null}

      {!wallet.address ? (
        <Card>
          <CardHeader
            title="Connect wallet"
            description={
              treasuryConfigured
                ? 'Desktop: MetaMask. Mobile: WalletConnect. Connection is one click; balances are read-only via ethers.js.'
                : 'You can still connect to inspect balances. Convert to capital stays unavailable until the treasury wallet is configured.'
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={wallet.isConnecting || !wallet.hasMetaMask}
              onClick={() => void handleMetaMask()}
            >
              <Wallet className="h-4 w-4" aria-hidden />
              {wallet.isConnecting ? 'Connecting…' : 'Connect MetaMask'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={wallet.isConnecting || !wallet.walletConnectConfigured}
              onClick={() => void handleWalletConnect()}
            >
              Connect WalletConnect
            </Button>
          </div>
          {!wallet.hasMetaMask ? (
            <p className="mt-3 text-sm text-muted">
              MetaMask extension not detected in this browser.
            </p>
          ) : null}
          {!wallet.walletConnectConfigured ? (
            <p className="mt-3 text-sm text-muted">
              WalletConnect is not available on this environment.
            </p>
          ) : null}
        </Card>
      ) : (
        <>
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[13px] text-muted">Connected</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink">
                  {shortenAddress(wallet.address)}
                </p>
                <p className="mt-1 text-xs text-muted">
                  via{' '}
                  {wallet.connector === 'walletconnect'
                    ? 'WalletConnect'
                    : 'MetaMask'}
                  {wallet.chainId != null ? ` · chain ${wallet.chainId}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge tone={onWrongChain ? 'warning' : 'success'}>
                  {onWrongChain ? 'Switch to Ethereum mainnet' : 'Ethereum'}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={wallet.isReadingBalances || ratesQuery.isFetching}
                  onClick={() => void handleRefresh()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  Refresh
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleDisconnect()}
                >
                  <Unplug className="h-4 w-4" aria-hidden />
                  Disconnect
                </Button>
              </div>
            </div>
          </Card>

          <WalletPortfolioPanel
            holdings={wallet.holdings}
            rates={ratesQuery.data}
            ratesLoading={ratesQuery.isLoading}
            balancesLoading={wallet.isReadingBalances}
          />

          <Card>
            <CardHeader
              title="Convert to capital"
              description="Fresh rate lock → send to treasury → server verifies recipient, asset, amount, and confirmations. Credits company capital only."
            />
            {canConvertAndPay ? (
              <Link to="/admin/wallet/convert">
                <Button type="button">Convert to capital</Button>
              </Link>
            ) : (
              <Button type="button" disabled>
                Convert to capital
              </Button>
            )}
            {!canConvertAndPay ? (
              <p className="mt-3 text-sm text-muted">
                {!treasuryConfigured
                  ? 'Crypto capital is not available on this environment.'
                  : onWrongChain
                    ? 'Switch the wallet to Ethereum mainnet first.'
                    : ratesQuery.data?.stale
                      ? 'Live rates are stale — refresh before converting.'
                      : 'Waiting for live display rates…'}
              </p>
            ) : (
              <p className="mt-3 text-sm text-muted">
                After capital is credited, pay the seller under{' '}
                <Link className="underline" to="/admin/payments">
                  Seller payouts
                </Link>{' '}
                (MoMo / wire). Crypto hashes never appear on seller receipts.
              </p>
            )}
          </Card>
        </>
      )}

      <Card>
        <CardHeader
          title="Crypto ledger"
          description="Admin-only on-chain deposits and legacy rows. Tx hashes stay off seller PDFs."
        />
        {ledgerQuery.isLoading ? (
          <p className="text-sm text-muted">Loading ledger…</p>
        ) : ledgerQuery.error ? (
          <p className="text-sm text-danger" role="alert">
            {ledgerQuery.error instanceof Error
              ? ledgerQuery.error.message
              : 'Could not load crypto ledger.'}
          </p>
        ) : (ledgerQuery.data ?? []).length === 0 ? (
          <p className="text-sm text-muted">No crypto deposits yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[12px] text-muted">
                  <th className="py-2 pr-3 font-medium">When</th>
                  <th className="py-2 pr-3 font-medium">Asset</th>
                  <th className="py-2 pr-3 font-medium">USD</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium">Tx</th>
                </tr>
              </thead>
              <tbody>
                {(ledgerQuery.data ?? []).map((row) => (
                  <tr key={row.id} className="border-b border-border/70">
                    <td className="py-2.5 pr-3 text-muted whitespace-nowrap">
                      {new Date(row.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3">
                      {Number(row.crypto_amount).toLocaleString(undefined, {
                        maximumFractionDigits: 8,
                      })}{' '}
                      {row.crypto_type}
                    </td>
                    <td className="py-2.5 pr-3">
                      {row.amount_usd != null
                        ? formatUsd(Number(row.amount_usd))
                        : '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge
                        tone={
                          row.status === 'confirmed'
                            ? 'success'
                            : row.status === 'failed'
                              ? 'danger'
                              : 'warning'
                        }
                      >
                        {row.purpose === 'treasury_deposit'
                          ? row.status
                          : `${row.status} · payout`}
                      </Badge>
                    </td>
                    <td className="py-2.5 font-mono text-[12px]">
                      <a
                        className="underline hover:text-ink"
                        href={`https://etherscan.io/tx/${row.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortenAddress(row.tx_hash)}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
