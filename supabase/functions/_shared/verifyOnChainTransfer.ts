import { formatUnits, getAddress, Interface } from 'npm:ethers@6'
import { getEnv, requireEnv } from './env.ts'

/** Ethereum mainnet defaults — keep in sync with src/features/wallet/constants.ts */
export const ETHEREUM_MAINNET_CHAIN_ID = 1
export const USDT_MAINNET_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
export const WBTC_MAINNET_ADDRESS = '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599'

const TRANSFER_IFACE = new Interface([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])

const TRANSFER_TOPIC = TRANSFER_IFACE.getEvent('Transfer')!.topicHash

export type OnChainAsset = 'ETH' | 'USDT' | 'WBTC'

export interface VerifyOnChainTransferInput {
  txHash: string
  asset: OnChainAsset
  /** Human units expected (e.g. 0.01 ETH). On-chain amount must be >= this within tolerance. */
  expectedAmount: number
  expectedChainId?: number
  /** Minimum confirmations before accept. Default 3. */
  minConfirmations?: number
}

export interface VerifyOnChainTransferResult {
  txHash: string
  fromAddress: string
  toAddress: string
  asset: OnChainAsset
  cryptoAmount: number
  cryptoAmountRaw: string
  chainId: number
  blockNumber: number
  confirmations: number
  treasuryAddress: string
}

export class OnChainVerifyError extends Error {
  status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'OnChainVerifyError'
    this.status = status
  }
}

export function getTreasuryAddressFromEnv(): string {
  const raw = requireEnv(
    'CRYPTO_TREASURY_ADDRESS',
    getEnv('CRYPTO_TREASURY_ADDRESS'),
  ).trim()
  try {
    return getAddress(raw)
  } catch {
    throw new OnChainVerifyError(
      'CRYPTO_TREASURY_ADDRESS is not a valid Ethereum address.',
      500,
    )
  }
}

export function normalizeTxHash(txHash: string): string {
  const value = txHash.trim().toLowerCase()
  if (!/^0x[a-f0-9]{64}$/.test(value)) {
    throw new OnChainVerifyError('Transaction hash must be a 0x-prefixed 64-hex string.')
  }
  return value
}

export function assetContract(asset: OnChainAsset): {
  address: string | null
  decimals: number
} {
  if (asset === 'ETH') {
    return { address: null, decimals: 18 }
  }
  if (asset === 'USDT') {
    return { address: getAddress(USDT_MAINNET_ADDRESS), decimals: 6 }
  }
  return { address: getAddress(WBTC_MAINNET_ADDRESS), decimals: 8 }
}

function rpcUrl(): string {
  return (
    getEnv('ETH_RPC_URL')?.trim() ||
    'https://ethereum.publicnode.com'
  )
}

async function ethRpc<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(rpcUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
    signal: AbortSignal.timeout(20_000),
  })

  if (!response.ok) {
    throw new OnChainVerifyError(`Ethereum RPC HTTP ${response.status}`, 502)
  }

  const json = (await response.json()) as {
    result?: T
    error?: { message?: string }
  }

  if (json.error?.message) {
    throw new OnChainVerifyError(`Ethereum RPC: ${json.error.message}`, 502)
  }

  if (json.result === undefined || json.result === null) {
    throw new OnChainVerifyError('Transaction not found on Ethereum mainnet yet.')
  }

  return json.result
}

function hexToNumber(hex: string | null | undefined): number {
  if (!hex) return 0
  return Number(BigInt(hex))
}

function addressesEqual(a: string, b: string): boolean {
  try {
    return getAddress(a) === getAddress(b)
  } catch {
    return a.toLowerCase() === b.toLowerCase()
  }
}

/**
 * Verify an Ethereum mainnet transfer landed in the company treasury
 * for the expected asset and at least the expected amount.
 */
export async function verifyOnChainTransfer(
  input: VerifyOnChainTransferInput,
): Promise<VerifyOnChainTransferResult> {
  const txHash = normalizeTxHash(input.txHash)
  const chainId = input.expectedChainId ?? ETHEREUM_MAINNET_CHAIN_ID
  if (chainId !== ETHEREUM_MAINNET_CHAIN_ID) {
    throw new OnChainVerifyError('Only Ethereum mainnet is supported.')
  }
  if (!Number.isFinite(input.expectedAmount) || input.expectedAmount <= 0) {
    throw new OnChainVerifyError('Expected amount must be positive.')
  }

  const treasuryAddress = getTreasuryAddressFromEnv()
  const minConfirmations = input.minConfirmations ?? 3
  const { address: tokenAddress, decimals } = assetContract(input.asset)

  const [tx, receipt, blockHex] = await Promise.all([
    ethRpc<{
      hash: string
      from: string
      to: string | null
      value: string
      blockNumber: string | null
    }>('eth_getTransactionByHash', [txHash]),
    ethRpc<{
      status: string
      from: string
      to: string | null
      blockNumber: string
      logs: Array<{
        address: string
        topics: string[]
        data: string
      }>
    }>('eth_getTransactionReceipt', [txHash]),
    ethRpc<string>('eth_blockNumber', []),
  ])

  if (hexToNumber(receipt.status) !== 1) {
    throw new OnChainVerifyError('On-chain transaction failed (status != success).')
  }

  const blockNumber = hexToNumber(receipt.blockNumber)
  const head = hexToNumber(blockHex)
  const confirmations = Math.max(0, head - blockNumber + 1)
  if (confirmations < minConfirmations) {
    throw new OnChainVerifyError(
      `Waiting for confirmations (${confirmations}/${minConfirmations}). Try again shortly.`,
      409,
    )
  }

  const fromAddress = getAddress(tx.from || receipt.from)
  let toAddress: string
  let amountRaw: bigint

  if (input.asset === 'ETH') {
    if (!tx.to || !addressesEqual(tx.to, treasuryAddress)) {
      throw new OnChainVerifyError(
        'ETH transfer recipient is not the company treasury address.',
      )
    }
    toAddress = getAddress(tx.to)
    amountRaw = BigInt(tx.value || '0x0')
  } else {
    if (!tokenAddress) {
      throw new OnChainVerifyError('Token contract missing.', 500)
    }

    const matching = receipt.logs.filter(
      (log) =>
        addressesEqual(log.address, tokenAddress) &&
        log.topics[0]?.toLowerCase() === TRANSFER_TOPIC.toLowerCase() &&
        log.topics.length >= 3,
    )

    let matchedAmount: bigint | null = null
    let matchedTo: string | null = null

    for (const log of matching) {
      try {
        const parsed = TRANSFER_IFACE.parseLog({
          topics: log.topics,
          data: log.data,
        })
        if (!parsed) continue
        const to = getAddress(String(parsed.args.to))
        const value = BigInt(parsed.args.value)
        if (!addressesEqual(to, treasuryAddress)) continue
        matchedAmount = value
        matchedTo = to
        break
      } catch {
        // skip undecodable logs
      }
    }

    if (matchedAmount == null || !matchedTo) {
      throw new OnChainVerifyError(
        `${input.asset} Transfer to company treasury not found in this transaction.`,
      )
    }

    amountRaw = matchedAmount
    toAddress = matchedTo
  }

  if (amountRaw <= 0n) {
    throw new OnChainVerifyError('On-chain transfer amount is zero.')
  }

  // Require at least 99.5% of the expected amount (float → wei rounding slack).
  const expectedHuman = input.expectedAmount
  const receivedHuman = Number(formatUnits(amountRaw, decimals))
  if (!Number.isFinite(receivedHuman) || receivedHuman <= 0) {
    throw new OnChainVerifyError('Could not decode on-chain amount.')
  }
  if (receivedHuman + 1e-12 < expectedHuman * 0.995) {
    throw new OnChainVerifyError(
      `On-chain amount ${receivedHuman} is below expected ${expectedHuman} ${input.asset}.`,
    )
  }

  return {
    txHash,
    fromAddress,
    toAddress,
    asset: input.asset,
    cryptoAmount: receivedHuman,
    cryptoAmountRaw: amountRaw.toString(),
    chainId,
    blockNumber,
    confirmations,
    treasuryAddress,
  }
}

/** Map client asset labels (BTC = WBTC on Ethereum) to on-chain asset. */
export function onChainAssetFromClient(
  asset: string,
): OnChainAsset {
  const normalized = asset.trim().toUpperCase()
  if (normalized === 'ETH') return 'ETH'
  if (normalized === 'USDT') return 'USDT'
  if (normalized === 'BTC' || normalized === 'WBTC') return 'WBTC'
  throw new OnChainVerifyError(`Unsupported crypto asset: ${asset}`)
}
