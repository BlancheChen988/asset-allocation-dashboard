export type Currency = 'CNY' | 'USD' | 'HKD' | 'EUR' | 'GBP' | 'JPY' | 'USDT' | 'USDC' | 'BTC' | 'ETH';

export type AccountType = 'bank' | 'broker' | 'exchange' | 'wallet' | 'loan' | 'other';

export type AssetType = 'cash' | 'demand' | 'crypto' | 'stock' | 'fund' | 'debt' | 'other';

export type RiskLevel = 'risk_free' | 'low' | 'medium_low' | 'medium' | 'medium_high' | 'high';

export interface Account {
  id: string;
  name: string;
  institution: string;
  type: AccountType;
  note: string;
}

export interface Holding {
  id: string;
  accountId: string;
  name: string;
  symbol: string;
  assetType: AssetType;
  customAssetType?: string;
  riskLevel: RiskLevel;
  currency: Currency;
  quantity: number;
  manualPrice: number;
  isLiability: boolean;
}

export interface PriceQuote {
  symbol: string;
  currency: Currency;
  price: number;
  updatedAt: string;
  source: string;
  error?: string;
}

export interface AllocationTarget {
  id: string;
  label: string;
  assetType: AssetType;
  targetPercent: number;
  tolerancePercent: number;
}

export interface SnapshotSummary {
  grossAssets: number;
  netAssets: number;
  liabilities: number;
  allocationBase: number;
}

export interface SnapshotBreakdowns {
  byAssetType: Array<{ label: string; value: number }>;
  byAccount: Array<{ label: string; value: number }>;
  byCurrency: Array<{ label: string; value: number }>;
}

export interface AssetSnapshot {
  id: string;
  date: string;
  createdAt: string;
  summary: SnapshotSummary;
  breakdowns: SnapshotBreakdowns;
  holdings: Holding[];
  quotes: PriceQuote[];
}

export interface DashboardState {
  accounts: Account[];
  holdings: Holding[];
  targets: AllocationTarget[];
  quotes: PriceQuote[];
  snapshots: AssetSnapshot[];
  showUsd: boolean;
  lastPriceRefresh?: string;
  priceRefreshError?: string;
}

export interface HoldingValue {
  holding: Holding;
  account?: Account;
  unitPriceCny: number;
  valueCny: number;
  valueUsd: number;
}

export interface AllocationGap {
  target: AllocationTarget;
  currentValueCny: number;
  currentPercent: number;
  targetValueCny: number;
  gapCny: number;
  status: 'low' | 'ok' | 'high';
}
