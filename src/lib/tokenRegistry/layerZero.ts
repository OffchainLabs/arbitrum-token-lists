import { NATIVE_TOKEN_ADDRESS } from './build';
import { fetchJson } from './fetch';
import { RegistryChain, RegistryToken } from './types';

const LAYERZERO_METADATA_URL = 'https://metadata.layerzero-api.com/v1/metadata';

// LayerZero's chain keys for the registry chains it covers. A copy of LZ_CHAIN_KEY_BY_CHAIN_ID in
// arbitrum-portal's packages/arb-token-bridge-ui/src/app/api/layerzero-metadata.ts.
const LAYERZERO_CHAIN_KEYS: Record<number, string> = {
  1: 'ethereum',
  42161: 'arbitrum',
  42170: 'nova',
  8453: 'base',
  33139: 'ape',
  4663: 'robinhood',
  98866: 'plumephoenix',
  41923: 'edu',
  660279: 'xai',
};

// The LayerZero types of a real OFT deployment, as opposed to a plain token that LayerZero tracks.
const OFT_TOKEN_TYPES = new Set(['OFT', 'NativeOFT', 'ProxyOFT']);

type TokenRoot = { address: string; chainName: string };

type LayerZeroToken = { isOft: boolean; peggedTo?: TokenRoot };

// The tokens LayerZero lists, by registry chain id, then by lowercase address.
export type LayerZeroMetadata = Map<
  number,
  { chainKey: string; tokens: Map<string, LayerZeroToken> }
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toRoot(value: unknown): TokenRoot | undefined {
  return isRecord(value) &&
    typeof value.address === 'string' &&
    typeof value.chainName === 'string'
    ? { address: value.address.toLowerCase(), chainName: value.chainName }
    : undefined;
}

export function parseLayerZeroMetadata(metadata: unknown): LayerZeroMetadata {
  const parsed: LayerZeroMetadata = new Map();
  for (const [chainId, chainKey] of Object.entries(LAYERZERO_CHAIN_KEYS)) {
    const chain = isRecord(metadata) ? metadata[chainKey] : undefined;
    if (!isRecord(chain) || !isRecord(chain.tokens)) {
      continue;
    }
    const tokens = new Map<string, LayerZeroToken>();
    for (const [address, token] of Object.entries(chain.tokens)) {
      if (!isRecord(token)) {
        continue;
      }
      const peggedTo = toRoot(token.peggedTo);
      tokens.set(address.toLowerCase(), {
        isOft:
          typeof token.type === 'string' && OFT_TOKEN_TYPES.has(token.type),
        ...(peggedTo ? { peggedTo } : {}),
      });
    }
    parsed.set(Number(chainId), { chainKey, tokens });
  }
  return parsed;
}

// An empty result means LayerZero answered something unexpected. The job then fails, rather than
// publish files that block no deposit.
export async function fetchLayerZeroMetadata(): Promise<LayerZeroMetadata> {
  const metadata = parseLayerZeroMetadata(
    await fetchJson<unknown>(LAYERZERO_METADATA_URL),
  );
  if (metadata.size === 0) {
    throw new Error('LayerZero metadata was empty or malformed');
  }
  return metadata;
}

// The bridge's OFT deposit rule (isBlockedOftDeposit in arbitrum-portal), for the canonical deposit
// of parentAddress, which mints childAddress on the child chain:
// - A token LayerZero does not list is blocked when it answers oftVersion().
// - A listed token is allowed when LayerZero knows the canonical child token, and otherwise blocked
//   only when LayerZero has a real OFT deployment of the same asset on the child chain.
export function isOftDepositBlocked({
  metadata,
  parentChainId,
  parentAddress,
  childChainId,
  childAddress,
  answersOftVersion,
}: {
  metadata: LayerZeroMetadata;
  parentChainId: number;
  parentAddress: string;
  childChainId: number;
  childAddress: string;
  answersOftVersion: boolean;
}): boolean {
  const parentChain = metadata.get(parentChainId);
  const parentToken = parentChain?.tokens.get(parentAddress);
  if (!parentChain || !parentToken) {
    return answersOftVersion;
  }

  const childChain = metadata.get(childChainId);
  if (!childChain || childChain.tokens.has(childAddress)) {
    return false;
  }

  const root = parentToken.peggedTo ?? {
    address: parentAddress,
    chainName: parentChain.chainKey,
  };
  for (const [address, token] of childChain.tokens) {
    const isSameAsset = token.peggedTo
      ? token.peggedTo.chainName === root.chainName &&
        token.peggedTo.address === root.address
      : childChain.chainKey === root.chainName && address === root.address;
    if (isSameAsset && token.isOft) {
      return true;
    }
  }
  return false;
}

// Records on each parent token the child chains that its canonical deposit may not reach. Like
// the bridge, a custom gas token deposits as the native token without the check. When two child
// tokens share a parent, the first one in the file is the canonical one.
export function addCanonicalBlockedChainIds({
  chains,
  tokensByChainId,
  metadata,
}: {
  chains: RegistryChain[];
  tokensByChainId: Map<number, RegistryToken[]>;
  metadata: LayerZeroMetadata;
}): Map<number, RegistryToken[]> {
  const blockedChainIds = new Map<string, number[]>();
  for (const { chainId, parentChainId } of chains) {
    if (parentChainId === undefined) {
      continue;
    }
    const parentTokens = new Map(
      (tokensByChainId.get(parentChainId) ?? []).map((token) => [
        token.address,
        token,
      ]),
    );
    const seenParentAddresses = new Set<string>();
    for (const token of tokensByChainId.get(chainId) ?? []) {
      const { parentAddress } = token;
      if (
        !parentAddress ||
        token.address === NATIVE_TOKEN_ADDRESS ||
        seenParentAddresses.has(parentAddress)
      ) {
        continue;
      }
      seenParentAddresses.add(parentAddress);
      const isBlocked = isOftDepositBlocked({
        metadata,
        parentChainId,
        parentAddress,
        childChainId: chainId,
        childAddress: token.address,
        answersOftVersion: parentTokens.get(parentAddress)?.isOft === true,
      });
      if (isBlocked) {
        const key = `${parentChainId}:${parentAddress}`;
        blockedChainIds.set(key, [
          ...(blockedChainIds.get(key) ?? []),
          chainId,
        ]);
      }
    }
  }

  return new Map(
    [...tokensByChainId].map(([chainId, tokens]) => [
      chainId,
      tokens.map((token) => {
        const chainIds = blockedChainIds.get(`${chainId}:${token.address}`);
        return chainIds
          ? {
              ...token,
              canonicalBlockedChainIds: [...chainIds].sort((a, b) => a - b),
            }
          : token;
      }),
    ]),
  );
}
