import { mergeQuotes } from './data';
import type { Currency, Holding, PriceQuote } from './types';

const cryptoIds: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  USDT: 'tether',
  USDC: 'usd-coin',
  BNB: 'binancecoin',
  SOL: 'solana',
  XRP: 'ripple',
  ADA: 'cardano',
  DOGE: 'dogecoin',
};

const supportedFx: Currency[] = ['USD', 'HKD', 'EUR', 'GBP', 'JPY'];

function friendlyError(message: string) {
  if (/load failed|failed to fetch|network/i.test(message)) return '外部行情暂不可用，已沿用上次价格/汇率';
  return message;
}

async function fetchFxQuotes(fxSymbols: Currency[], updatedAt: string): Promise<PriceQuote[]> {
  try {
    const fxResponse = await fetch(`https://api.frankfurter.app/latest?from=CNY&to=${fxSymbols.join(',')}`);
    if (!fxResponse.ok) throw new Error(`Frankfurter 汇率接口返回 ${fxResponse.status}`);
    const fxData = (await fxResponse.json()) as { rates: Record<string, number> };
    return fxSymbols.flatMap((currency) => {
      const cnyToCurrency = fxData.rates[currency];
      return cnyToCurrency ? [{ symbol: currency, currency: 'CNY' as Currency, price: 1 / cnyToCurrency, updatedAt, source: 'frankfurter.app' }] : [];
    });
  } catch {
    const fallbackResponse = await fetch('https://open.er-api.com/v6/latest/CNY');
    if (!fallbackResponse.ok) throw new Error(`备用汇率接口返回 ${fallbackResponse.status}`);
    const fallbackData = (await fallbackResponse.json()) as { rates: Record<string, number>; result?: string };
    if (fallbackData.result && fallbackData.result !== 'success') throw new Error('备用汇率接口暂不可用');
    return fxSymbols.flatMap((currency) => {
      const cnyToCurrency = fallbackData.rates[currency];
      return cnyToCurrency ? [{ symbol: currency, currency: 'CNY' as Currency, price: 1 / cnyToCurrency, updatedAt, source: 'open.er-api.com' }] : [];
    });
  }
}

export async function refreshQuotes(holdings: Holding[], existingQuotes: PriceQuote[]) {
  const now = new Date().toISOString();
  const nextQuotes: PriceQuote[] = [{ symbol: 'CNY', currency: 'CNY', price: 1, updatedAt: now, source: 'fixed' }];
  const errors: string[] = [];

  try {
    const fxSymbols = Array.from(new Set(holdings.map((item) => item.currency).filter((currency) => supportedFx.includes(currency))));
    if (fxSymbols.length) {
      nextQuotes.push(...(await fetchFxQuotes(fxSymbols, now)));
    }
  } catch (error) {
    errors.push(error instanceof Error ? friendlyError(error.message) : '汇率刷新失败，已沿用上次汇率');
  }

  try {
    const ids = Array.from(
      new Set(
        holdings
          .filter((holding) => holding.assetType === 'crypto')
          .map((holding) => cryptoIds[holding.symbol.toUpperCase()])
          .filter(Boolean),
      ),
    );
    if (ids.length) {
      const cryptoResponse = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd`);
      if (!cryptoResponse.ok) throw new Error(`币价接口返回 ${cryptoResponse.status}`);
      const cryptoData = (await cryptoResponse.json()) as Record<string, { usd?: number }>;
      holdings
        .filter((holding) => holding.assetType === 'crypto')
        .forEach((holding) => {
          const id = cryptoIds[holding.symbol.toUpperCase()];
          const price = id ? cryptoData[id]?.usd : undefined;
          if (price) {
            nextQuotes.push({ symbol: holding.symbol.toUpperCase(), currency: 'USD', price, updatedAt: now, source: 'coingecko.com' });
          }
        });
    }
  } catch (error) {
    errors.push(error instanceof Error ? friendlyError(error.message) : '币价刷新失败，已沿用手工价格');
  }

  return {
    quotes: mergeQuotes(existingQuotes, nextQuotes),
    error: errors.length ? errors.join('；') : undefined,
    updatedAt: now,
  };
}
