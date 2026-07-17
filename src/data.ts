import type { Account, AllocationTarget, DashboardState, Holding, PriceQuote } from './types';
import { buildAssetSnapshot } from './calculations';

export const STORAGE_KEY = 'asset-dashboard-state-v1';

export const defaultAccounts: Account[] = [
  { id: 'acc-bank', name: '日常银行卡', institution: '银行', type: 'bank', note: '生活现金与备用金' },
  { id: 'acc-exchange', name: '理财账户', institution: 'Finance Platform', type: 'exchange', note: '理财产品' },
  { id: 'acc-broker', name: '证券账户', institution: 'Broker', type: 'broker', note: '股票和基金' },
  { id: 'acc-loan', name: '负债账户', institution: '贷款/信用卡', type: 'loan', note: '统一记录负债' },
];

export const defaultHoldings: Holding[] = [
  { id: 'hold-cny', accountId: 'acc-bank', name: '人民币现金', symbol: 'CNY', assetType: 'cash', riskLevel: 'risk_free', currency: 'CNY', quantity: 120000, manualPrice: 1, isLiability: false },
  { id: 'hold-usd', accountId: 'acc-bank', name: '美元现金', symbol: 'USD', assetType: 'cash', riskLevel: 'risk_free', currency: 'USD', quantity: 8000, manualPrice: 1, isLiability: false },
  { id: 'hold-btc', accountId: 'acc-exchange', name: 'Bitcoin', symbol: 'BTC', assetType: 'crypto', riskLevel: 'high', currency: 'USD', quantity: 0.85, manualPrice: 65000, isLiability: false },
  { id: 'hold-eth', accountId: 'acc-exchange', name: 'Ethereum', symbol: 'ETH', assetType: 'crypto', riskLevel: 'high', currency: 'USD', quantity: 6.2, manualPrice: 3200, isLiability: false },
  { id: 'hold-fund', accountId: 'acc-broker', name: '指数基金', symbol: 'FUND001', assetType: 'fund', riskLevel: 'medium', currency: 'CNY', quantity: 50000, manualPrice: 1.08, isLiability: false },
  { id: 'hold-loan', accountId: 'acc-loan', name: '房贷余额', symbol: 'MORTGAGE', assetType: 'debt', riskLevel: 'risk_free', currency: 'CNY', quantity: 620000, manualPrice: 1, isLiability: true },
];

export const defaultTargets: AllocationTarget[] = [
  { id: 'target-cash', label: '现金', assetType: 'cash', targetPercent: 25, tolerancePercent: 5 },
  { id: 'target-demand', label: '活期', assetType: 'demand', targetPercent: 10, tolerancePercent: 5 },
  { id: 'target-crypto', label: '理财', assetType: 'crypto', targetPercent: 15, tolerancePercent: 8 },
  { id: 'target-fund', label: '基金', assetType: 'fund', targetPercent: 35, tolerancePercent: 8 },
  { id: 'target-stock', label: '股票', assetType: 'stock', targetPercent: 10, tolerancePercent: 5 },
  { id: 'target-other', label: '其他', assetType: 'other', targetPercent: 5, tolerancePercent: 5 },
];

export const defaultQuotes: PriceQuote[] = [
  { symbol: 'CNY', currency: 'CNY', price: 1, updatedAt: new Date().toISOString(), source: 'fixed' },
  { symbol: 'USD', currency: 'CNY', price: 6.7, updatedAt: new Date().toISOString(), source: 'manual' },
  { symbol: 'USDT', currency: 'CNY', price: 6.7, updatedAt: new Date().toISOString(), source: 'manual fallback' },
  { symbol: 'USDC', currency: 'CNY', price: 6.7, updatedAt: new Date().toISOString(), source: 'manual fallback' },
  { symbol: 'BTC', currency: 'USD', price: 65000, updatedAt: new Date().toISOString(), source: 'manual fallback' },
  { symbol: 'ETH', currency: 'USD', price: 3200, updatedAt: new Date().toISOString(), source: 'manual fallback' },
];

function datedHoldings(multiplier: number, debtMultiplier = 1): Holding[] {
  return defaultHoldings.map((holding) => {
    if (holding.isLiability) return { ...holding, quantity: Math.round(holding.quantity * debtMultiplier) };
    if (holding.assetType === 'cash') return { ...holding, quantity: Math.round(holding.quantity * multiplier) };
    return { ...holding, manualPrice: Number((holding.manualPrice * multiplier).toFixed(2)) };
  });
}

export const defaultSnapshots = [
  buildAssetSnapshot('2026-07-12', defaultAccounts, datedHoldings(0.94, 1.01), defaultQuotes),
  buildAssetSnapshot('2026-07-13', defaultAccounts, datedHoldings(0.98, 1.005), defaultQuotes),
  buildAssetSnapshot('2026-07-14', defaultAccounts, defaultHoldings, defaultQuotes),
];

export const defaultState: DashboardState = {
  accounts: defaultAccounts,
  holdings: defaultHoldings,
  targets: defaultTargets,
  quotes: defaultQuotes,
  snapshots: defaultSnapshots,
  showUsd: true,
};

function normalizeHolding(holding: Holding): Holding {
  return {
    ...holding,
    riskLevel: holding.riskLevel ?? (holding.isLiability || holding.assetType === 'cash' ? 'risk_free' : 'medium'),
  };
}

function normalizeTarget(target: AllocationTarget): AllocationTarget {
  if (target.assetType === 'crypto' && target.label === '加密资产') return { ...target, label: '理财' };
  return target;
}

export function loadState(): DashboardState {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return defaultState;

  try {
    const parsed = JSON.parse(raw) as Partial<DashboardState>;
    return {
      ...defaultState,
      ...parsed,
      accounts: parsed.accounts?.length ? parsed.accounts : defaultAccounts,
      holdings: (parsed.holdings ?? defaultHoldings).map(normalizeHolding),
      targets: (parsed.targets?.length ? parsed.targets : defaultTargets).map(normalizeTarget),
      quotes: mergeQuotes(defaultQuotes, parsed.quotes ?? []),
      snapshots: (parsed.snapshots ?? []).map((snapshot) => ({
        ...snapshot,
        holdings: snapshot.holdings.map(normalizeHolding),
      })),
    };
  } catch {
    return defaultState;
  }
}

export function saveState(state: DashboardState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function mergeQuotes(base: PriceQuote[], updates: PriceQuote[]) {
  const byKey = new Map<string, PriceQuote>();
  [...base, ...updates].forEach((quote) => byKey.set(`${quote.symbol}-${quote.currency}`, quote));
  return Array.from(byKey.values());
}
