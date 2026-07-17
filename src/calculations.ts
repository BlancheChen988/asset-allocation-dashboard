import type { Account, AllocationGap, AllocationTarget, AssetSnapshot, Currency, Holding, HoldingValue, PriceQuote, SnapshotBreakdowns, SnapshotSummary } from './types';

export const currencyLabels: Record<Currency, string> = {
  CNY: '人民币',
  USD: '美元',
  HKD: '港币',
  EUR: '欧元',
  GBP: '英镑',
  JPY: '日元',
  USDT: 'USDT',
  USDC: 'USDC',
  BTC: 'BTC',
  ETH: 'ETH',
};

export const assetTypeLabels = {
  cash: '现金',
  demand: '活期',
  crypto: '理财',
  stock: '股票',
  fund: '基金',
  debt: '负债',
  other: '其他',
};

export const riskLevelLabels = {
  risk_free: '无风险',
  low: '低风险',
  medium_low: '中低风险',
  medium: '中风险',
  medium_high: '中高风险',
  high: '高风险',
};

export function holdingAssetLabel(holding: Holding) {
  if (holding.assetType === 'other' && holding.customAssetType?.trim()) return holding.customAssetType.trim();
  return assetTypeLabels[holding.assetType];
}

export function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36)}`;
}

export function formatMoney(value: number, currency: 'CNY' | 'USD' = 'CNY') {
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency,
    maximumFractionDigits: Math.abs(value) > 1000 ? 0 : 2,
  }).format(value);
}

export function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

export function quoteFor(quotes: PriceQuote[], symbol: string, currency: Currency) {
  return quotes.find((quote) => quote.symbol.toUpperCase() === symbol.toUpperCase() && quote.currency === currency);
}

export function fxToCny(quotes: PriceQuote[], currency: Currency) {
  if (currency === 'CNY') return 1;
  const direct = quoteFor(quotes, currency, 'CNY');
  if (direct) return direct.price;
  if (currency === 'USDT' || currency === 'USDC') return quoteFor(quotes, 'USD', 'CNY')?.price ?? 7.2;
  return 1;
}

export function unitPriceCny(holding: Holding, quotes: PriceQuote[]) {
  if (holding.assetType === 'crypto') {
    const quote = quoteFor(quotes, holding.symbol, 'USD') ?? quoteFor(quotes, holding.symbol, holding.currency);
    const price = quote?.price ?? holding.manualPrice;
    const priceCurrency = quote?.currency ?? holding.currency;
    return price * fxToCny(quotes, priceCurrency);
  }

  return holding.manualPrice * fxToCny(quotes, holding.currency);
}

export function buildHoldingValues(accounts: Account[], holdings: Holding[], quotes: PriceQuote[]): HoldingValue[] {
  const usdCny = fxToCny(quotes, 'USD');
  return holdings.map((holding) => {
    const signedQuantity = Math.abs(holding.quantity) * (holding.isLiability ? -1 : 1);
    const valueCny = signedQuantity * unitPriceCny(holding, quotes);
    return {
      holding,
      account: accounts.find((account) => account.id === holding.accountId),
      unitPriceCny: unitPriceCny(holding, quotes),
      valueCny,
      valueUsd: usdCny ? valueCny / usdCny : 0,
    };
  });
}

export function buildSnapshotSummary(values: HoldingValue[]): SnapshotSummary {
  const grossAssets = sum(values.filter((item) => !item.holding.isLiability).map((item) => item.valueCny));
  const liabilities = Math.abs(sum(values.filter((item) => item.holding.isLiability).map((item) => item.valueCny)));
  return {
    grossAssets,
    netAssets: grossAssets - liabilities,
    liabilities,
    allocationBase: positiveInvestmentBase(values),
  };
}

export function buildSnapshotBreakdowns(values: HoldingValue[]): SnapshotBreakdowns {
  const summary = buildSnapshotSummary(values);
  return {
    byAssetType: groupBy(
      values.filter((item) => !item.holding.isLiability),
      (item) => holdingAssetLabel(item.holding),
      (item) => item.valueCny,
    ),
    byAccount: groupBy(
      values,
      (item) => item.account?.name ?? '未分配账号',
      (item) => item.valueCny,
    ),
    byCurrency: groupBy(
      values,
      (item) => item.holding.currency,
      (item) => item.valueCny,
    ).map((item) => ({ ...item, value: summary.netAssets === 0 ? item.value : item.value })),
  };
}

export function buildAssetSnapshot(date: string, accounts: Account[], holdings: Holding[], quotes: PriceQuote[]): AssetSnapshot {
  const values = buildHoldingValues(accounts, holdings, quotes);
  return {
    id: `snapshot-${date}`,
    date,
    createdAt: new Date().toISOString(),
    summary: buildSnapshotSummary(values),
    breakdowns: buildSnapshotBreakdowns(values),
    holdings: holdings.map((holding) => ({ ...holding })),
    quotes: quotes.map((quote) => ({ ...quote })),
  };
}

export function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

export function groupBy<T>(items: T[], getKey: (item: T) => string, getValue: (item: T) => number) {
  const grouped = new Map<string, number>();
  items.forEach((item) => grouped.set(getKey(item), (grouped.get(getKey(item)) ?? 0) + getValue(item)));
  return Array.from(grouped.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

export function positiveInvestmentBase(values: HoldingValue[]) {
  return sum(values.filter((item) => !item.holding.isLiability).map((item) => Math.max(0, item.valueCny)));
}

export function buildAllocationGaps(values: HoldingValue[], targets: AllocationTarget[]): AllocationGap[] {
  const base = positiveInvestmentBase(values);
  return targets.map((target) => {
    const currentValueCny = sum(
      values
        .filter((item) => !item.holding.isLiability && item.holding.assetType === target.assetType)
        .map((item) => item.valueCny),
    );
    const currentPercent = base ? (currentValueCny / base) * 100 : 0;
    const targetValueCny = base * (target.targetPercent / 100);
    const gapCny = targetValueCny - currentValueCny;
    const diff = currentPercent - target.targetPercent;
    const status = Math.abs(diff) <= target.tolerancePercent ? 'ok' : diff < 0 ? 'low' : 'high';
    return { target, currentValueCny, currentPercent, targetValueCny, gapCny, status };
  });
}

export function escapeCsv(value: string | number | boolean) {
  const raw = String(value);
  return /[",\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}
