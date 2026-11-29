import type { PortfolioState } from '../data/seedPortfolio';
import {
  DEFAULT_ZAKAT_SETTINGS,
  type WatchlistItem,
  type ZakatSettings,
} from '../types/portfolio';
import { canonicalSymbolKey } from './portfolioMath';

export type DeleteDataScope = 'portfolio' | 'watchlist' | 'all';

export interface AppDataSnapshot {
  portfolio: PortfolioState;
  watchlist: WatchlistItem[];
  zakatSettings: ZakatSettings;
  monthlyDividendGoalSar: number;
}

/**
 * Removes a single stock asset and all of its associated transactions
 * (matching both bare Tadawul codes like "2222" and legacy "2222.SR")
 * while leaving all other holdings intact.
 */
export function removeStockFromPortfolio(
  portfolio: PortfolioState,
  symbol: string
): PortfolioState {
  const target = canonicalSymbolKey(symbol);
  if (!target) return portfolio;

  return {
    assets: portfolio.assets.filter((a) => canonicalSymbolKey(a.symbol) !== target),
    transactions: portfolio.transactions.filter(
      (tx) => canonicalSymbolKey(tx.symbol) !== target
    ),
  };
}

/**
 * Applies a user-selected data deletion scope cleanly without mutating input state.
 */
export function applyDeleteScope(
  current: AppDataSnapshot,
  scope: DeleteDataScope
): AppDataSnapshot {
  if (scope === 'portfolio') {
    return {
      ...current,
      portfolio: { assets: [], transactions: [] },
    };
  }

  if (scope === 'watchlist') {
    return {
      ...current,
      watchlist: [],
    };
  }

  return {
    portfolio: { assets: [], transactions: [] },
    watchlist: [],
    zakatSettings: { ...DEFAULT_ZAKAT_SETTINGS },
    monthlyDividendGoalSar: 3000,
  };
}
