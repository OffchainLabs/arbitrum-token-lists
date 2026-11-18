// Every address in the registry files is lowercase.

export type RegistryChain = {
  chainId: number;
  name: string;
  // Absent on Ethereum and Base.
  parentChainId?: number;
  // The gas token's address on the parent chain. Absent when the gas token is Ether.
  nativeToken?: string;
  // The lists that hold the chain's canonical tokens, with the parent token in bridgeInfo.
  tokenListUrls: string[];
};

export type ChainPair = {
  sourceChainId: number;
  destinationChainId: number;
};

export type TokenListEntry = {
  chainId: number;
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  logoURI?: string;
  extensions?: {
    bridgeInfo?: Record<string, { tokenAddress: string }>;
  };
};

export type LifiToken = {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
  coinKey?: string;
  volumeUSD24H?: number | null;
  // 'flagged' when LiFi's token screening denies the token. Otherwise 'verified' or 'unverified'.
  verificationStatus?: string;
};

export type LifiConnection = {
  fromTokens: string[];
  toTokens: string[];
};

export type CuratedToken = {
  chainId: number;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
};

export type RegistryToken = {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
  coinKey?: string;
  // The canonical parent token on the chain's parent chain, from bridgeInfo. On the native token
  // of a custom gas chain, the gas token's ERC-20 on the parent chain.
  parentAddress?: string;
  // Set on canonical parent tokens that answer oftVersion().
  isOft?: true;
  // On a canonical parent token, the child chains its canonical deposit may not reach, because
  // LayerZero bridges the token there. Absent when no chain blocks it.
  canonicalBlockedChainIds?: number[];
  // The same token on the other registry chains, keyed by chain id.
  counterparts?: Record<string, string>;
};

export const REGISTRY_VERSION = 1;

export type ChainFile = {
  version: typeof REGISTRY_VERSION;
  generatedAt: string;
  chainId: number;
  parentChainId?: number;
  tokens: RegistryToken[];
};

export type PairFile = {
  version: typeof REGISTRY_VERSION;
  generatedAt: string;
  sourceChainId: number;
  destinationChainId: number;
  // Absent when LiFi does not connect the two chains.
  lifi?: LifiConnection;
};

export type TopToken = {
  chainId: number;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  logoURI?: string;
};

// The tokens the all-chains picker shows before any search, up to 1,000 per chain. The order is the
// ranking across every chain: LiFi's 24-hour volume, then symbol. Readers rank a token by its
// position in the file.
export type TopFile = {
  version: typeof REGISTRY_VERSION;
  generatedAt: string;
  tokens: TopToken[];
};

export type IndexFile = {
  version: typeof REGISTRY_VERSION;
  generatedAt: string;
  chains: Omit<RegistryChain, 'tokenListUrls'>[];
  pairs: ChainPair[];
};

// Version 2 has no pair files. LiFi gives a chain the same tokens on each of its
// pairs, both ways, so a flag on the token replaces the pair files' lists.
export const REGISTRY_V2_VERSION = 2;

export type ChainFileV2 = Omit<ChainFile, 'version' | 'tokens'> & {
  version: typeof REGISTRY_V2_VERSION;
  // isLifi: LiFi routes the token on every LiFi pair of the chain.
  tokens: (RegistryToken & { isLifi?: true })[];
};

// isLifi: the same flag as in the chain files, so the bridge UI knows which listed
// tokens LiFi reaches without the chain files.
export type TopFileV2 = Omit<TopFile, 'version' | 'tokens'> & {
  version: typeof REGISTRY_V2_VERSION;
  tokens: (TopToken & { isLifi?: true })[];
};

export type IndexFileV2 = Omit<IndexFile, 'version' | 'chains' | 'pairs'> & {
  version: typeof REGISTRY_V2_VERSION;
  // files: the parts of a chain file that splitChainFiles split, in order. Without it, the
  // chain's tokens are in chains/<id>.json.
  chains: (IndexFile['chains'][number] & { files?: string[] })[];
  // hasLifi: the bridge UI offers LiFi on the pair, and LiFi connects it.
  pairs: (ChainPair & { hasLifi?: true })[];
};
