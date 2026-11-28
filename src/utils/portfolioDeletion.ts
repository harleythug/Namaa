import type { PortfolioState } from '../data/seedPortfolio';
import {
  DEFAULT_ZAKAT_SETTINGS,
  type WatchlistItem,
  type ZakatSettings,
} from '../types/portfolio';

export type DeleteDataScope = 'portfolio' | 'watchlist' | 'all';

export interface AppDataSnapshot {
  portfolio: PortfolioState;
  watchlist: WatchlistItem[];
  zakatSettings: ZakatSettings;
  monthlyDividendGoalSar: number;
}

/**
 * Removes a single stock asset and all of its associated transactions
 * (case-insensitive by symbol) while leaving all other holdings intact.
 */
export function removeStockFromPortfolio(
  portfolio: PortfolioState,
  symbol: string
): PortfolioState {
  const target = symbol.trim().toUpperCase();
  if (!target) return portfolio;

  return {
    assets: portfolio.assets.filter((a) => a.symbol.trim().toUpperCase() !== target),
    transactions: portfolio.transactions.filter(
      (tx) => tx.symbol.trim().toUpperCase() !== target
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
