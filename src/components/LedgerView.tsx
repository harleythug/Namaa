import { useMemo, useState } from 'react';
import { Check, FileSpreadsheet, Pencil, Plus, Trash2, X } from 'lucide-react';
import type {
  PortfolioSummary,
  PortfolioTransaction,
  StockAsset,
  TransactionType,
} from '../types/portfolio';
import { canonicalSymbolKey, formatShares } from '../utils/portfolioMath';
import {
  parseArabicNumber,
  PROFIT_WITHDRAWAL_SYMBOL,
  WALLET_DEPOSIT_SYMBOL,
} from '../utils/dividendAnnouncements';
import { Money } from './Formatters';

interface LedgerViewProps {
  transactions: PortfolioTransaction[];
  assets: StockAsset[];
  summary: PortfolioSummary;
  onDeleteTransaction: (id: string) => void;
  onUpdateTransactionTotal: (txId: string, newTotalSar: number) => void;
  onOpenModal: (opts?: { type?: TransactionType }) => void;
  onOpenStatementImport: () => void;
  onOpenDeleteData: () => void;
}

type LedgerFilter =
  | 'all'
  | 'deposit'
  | 'free_buy'
  | 'capital_buy'
  | 'dividend'
  | 'withdrawal'
  | 'corporate'
  | 'sell';

export function LedgerView({
  transactions,
  assets,
  summary,
  onDeleteTransaction,
  onUpdateTransactionTotal,
  onOpenModal,
  onOpenStatementImport,
  onOpenDeleteData,
}: LedgerViewProps) {
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editingAmountStr, setEditingAmountStr] = useState('');

  const assetBySymbol = useMemo(() => {
    const map = new Map<string, StockAsset>();
    for (const a of assets) {
      map.set(a.symbol.toUpperCase(), a);
      map.set(canonicalSymbolKey(a.symbol), a);
    }
    return map;
  }, [assets]);

  const sortedAndFiltered = useMemo(() => {
    return [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((tx) => {
        if (filter === 'all') return true;
        if (filter === 'deposit') return tx.type === 'deposit';
        if (filter === 'dividend') return tx.type === 'dividend';
        if (filter === 'withdrawal') return tx.type === 'withdrawal';
        if (filter === 'sell') return tx.type === 'sell';
        if (filter === 'corporate') return tx.type === 'bonus' || tx.type === 'split';
        if (filter === 'free_buy') {
          return (
            (tx.type === 'buy' && (tx.fundingSource === 'profits' || tx.fundingSource === 'mixed')) ||
            tx.type === 'bonus'
          );
        }
        if (filter === 'capital_buy') {
          return tx.type === 'buy' && tx.fundingSource !== 'profits';
        }
        return true;
      });
  }, [transactions, filter]);

  const describeType = (tx: PortfolioTransaction): { label: string; accent: string } => {
    if (tx.type === 'deposit') {
      return { label: 'إيداع رصيد في المحفظة (يدوي)', accent: 'text-[#0F5132]' };
    }
    if (tx.type === 'withdrawal') {
      return { label: 'سحب نقدي من المحفظة', accent: 'text-amber-800' };
    }
    if (tx.type === 'dividend') {
      return { label: 'توزيعات أرباح نقدية (تلقائي)', accent: 'text-emerald-800' };
    }
    if (tx.type === 'bonus') {
      return { label: 'أسهم منحة مجانية (0 ر.س)', accent: 'text-[#0F5132]' };
    }
    if (tx.type === 'split') {
      return {
        label: `تجزئة أسهم (${tx.splitFactor ?? 1}:1)`,
        accent: 'text-slate-800',
      };
    }
    if (tx.type === 'sell') {
      return { label: 'بيع أسهم (تلقائي للمحفظة)', accent: 'text-slate-700' };
    }
    if (tx.fundingSource === 'profits') {
      return { label: 'شراء من الأرباح (أسهم مجانية)', accent: 'text-[#0F5132]' };
    }
    if (tx.fundingSource === 'mixed') {
      return { label: 'شراء بتمويل مختلط', accent: 'text-emerald-900' };
    }
    return { label: 'شراء من رأس المال الشخصي', accent: 'text-slate-900' };
  };

  const commitEdit = (txId: string) => {
    const parsed = parseArabicNumber(editingAmountStr);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onUpdateTransactionTotal(txId, parsed);
    }
    setEditingTxId(null);
    setEditingAmountStr('');
  };

  return (
    <div className="space-y-6">
      {/* Ledger Financial Flow Summary */}
      <section className="grid grid-cols-1 gap-4 rounded-2xl border border-stone-200 bg-white p-5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-1 text-right">
          <p className="text-xs text-slate-500">إجمالي المال الشخصي المدفوع</p>
          <p className="text-xl font-semibold text-slate-950">
            <Money value={summary.totalOutOfPocketCostSar} />
          </p>
        </div>
        <div className="space-y-1 text-right sm:border-r sm:border-stone-200 sm:pr-4">
          <p className="text-xs text-slate-500">إجمالي التوزيعات المستلمة</p>
          <p className="text-xl font-semibold text-emerald-800">
            <Money value={summary.totalDividendsReceivedSar} />
          </p>
        </div>
        <div className="space-y-1 text-right xl:border-r xl:border-stone-200 xl:pr-4">
          <p className="text-xs text-slate-500">أرباح أعيد استثمارها في أسهم مجانية</p>
          <p className="text-xl font-semibold text-[#0F5132]">
            <Money value={summary.totalProfitsReinvestedSar} />
          </p>
        </div>
        <div className="space-y-1 text-right sm:border-r sm:border-stone-200 sm:pr-4">
          <p className="text-xs text-slate-500">رصيد المحفظة النقدي</p>
          <p className="text-xl font-semibold text-slate-950">
            <Money value={summary.walletBalanceSar} />
          </p>
        </div>
      </section>

      {/* Filter & Transactions Table */}
      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              سجل العمليات والتوزيعات ({sortedAndFiltered.length})
            </h2>
            <p className="text-xs text-slate-500">
              يمكنك تعديل إجمالي أي عملية بيع أو توزيع أرباح أو إيداع رصيد، مع تحديث المحفظة فوراً.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="تصفية سجل العمليات"
              className="flex flex-wrap items-center gap-1 rounded-xl bg-stone-100 p-1"
            >
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'deposit', label: 'إيداعات' },
                  { id: 'free_buy', label: 'أسهم مجانية' },
                  { id: 'capital_buy', label: 'من مالي' },
                  { id: 'dividend', label: 'توزيعات' },
                  { id: 'withdrawal', label: 'سحب' },
                  { id: 'corporate', label: 'منح وتجزئة' },
                  { id: 'sell', label: 'بيع' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === item.id
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenStatementImport}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50 px-3 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>استيراد كشف</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenModal({ type: 'buy' })}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0F5132] px-3.5 text-xs font-semibold text-white hover:bg-[#0B3D26] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>عملية جديدة</span>
            </button>
            <button
              type="button"
              onClick={onOpenDeleteData}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>حذف البيانات</span>
            </button>
          </div>
        </div>

        {sortedAndFiltered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            لا توجد عمليات مطابقة للفلتر المحدد حالياً.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {sortedAndFiltered.map((tx) => {
              const asset =
                assetBySymbol.get(tx.symbol.toUpperCase()) ??
                assetBySymbol.get(canonicalSymbolKey(tx.symbol));
              const meta = describeType(tx);
              const capitalHit =
                tx.type === 'buy'
                  ? tx.fundingSource === 'profits'
                    ? 0
                    : tx.capitalFundedAmountSar ?? tx.totalAmountSar
                  : null;

              return (
                <div
                  key={tx.id}
                  className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-stone-50/70 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className="font-bold text-slate-950">
                        {tx.type === 'deposit' || tx.symbol === WALLET_DEPOSIT_SYMBOL
                          ? 'إيداع رصيد في المحفظة'
                          : tx.type === 'withdrawal' || tx.symbol === PROFIT_WITHDRAWAL_SYMBOL
                          ? 'سحب نقدي من المحفظة'
                          : asset?.name ??
                            (tx.symbol === 'PORTFOLIO-DIV'
                              ? 'توزيعات أرباح المحفظة'
                              : tx.symbol)}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className={`font-semibold text-xs ${meta.accent}`}>{meta.label}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono num-ltr">{tx.date}</span>
                      {tx.symbol !== 'PORTFOLIO-DIV' &&
                        tx.symbol !== PROFIT_WITHDRAWAL_SYMBOL &&
                        tx.symbol !== WALLET_DEPOSIT_SYMBOL && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono num-ltr">{tx.symbol}</span>
                          </>
                        )}
                      {tx.shares !== undefined && tx.shares > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            الكمية:{' '}
                            <strong className="font-mono text-slate-700 num-ltr">
                              {formatShares(tx.shares)}
                            </strong>{' '}
                            سهم
                          </span>
                        </>
                      )}
                      {tx.note && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-md">{tx.note}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    {editingTxId === tx.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          data-testid="ledger-edit-tx-input"
                          aria-label="تعديل إجمالي العملية بالريال"
                          value={editingAmountStr}
                          onChange={(e) => setEditingAmountStr(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitEdit(tx.id);
                            } else if (e.key === 'Escape') {
                              setEditingTxId(null);
                            }
                          }}
                          autoFocus
                          className="min-h-[38px] w-28 rounded-xl border border-[#0F5132] bg-white px-2.5 text-sm font-mono font-bold text-slate-950 num-ltr focus:outline-none"
                        />
                        <button
                          type="button"
                          data-testid="ledger-save-tx-btn"
                          onClick={() => commitEdit(tx.id)}
                          aria-label="حفظ الإجمالي المعدل"
                          className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#0F5132] px-3 text-xs font-semibold text-white hover:bg-[#0B3D26]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>حفظ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTxId(null)}
                          aria-label="إلغاء تعديل الإجمالي"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-white text-slate-500 hover:bg-stone-100"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="text-right sm:text-left">
                        <div className="text-sm font-bold text-slate-950">
                          {tx.type === 'bonus' ? (
                            <span className="text-[#0F5132]">+{formatShares(tx.shares ?? 0)} سهم منحة</span>
                          ) : tx.type === 'split' ? (
                            <span className="font-mono num-ltr text-slate-900">
                              ×{tx.splitFactor ?? 1} تجزئة
                            </span>
                          ) : tx.type === 'withdrawal' ? (
                            <Money value={-Math.abs(tx.totalAmountSar)} className="text-amber-800" />
                          ) : (
                            <Money
                              value={tx.totalAmountSar}
                              showPlus={tx.type === 'dividend' || tx.type === 'deposit' || tx.type === 'sell'}
                            />
                          )}
                        </div>
                        {capitalHit !== null && (
                          <div
                            className={`text-xs ${
                              capitalHit === 0 ? 'font-semibold text-[#0F5132]' : 'text-slate-500'
                            }`}
                          >
                            {capitalHit === 0 ? (
                              <>
                                تكلفة من مالك الخاص: <Money value={0} />
                              </>
                            ) : (
                              <>
                                من مالك الخاص: <Money value={capitalHit} />
                              </>
                            )}
                          </div>
                        )}
                        {tx.type === 'bonus' && (
                          <div className="text-xs font-semibold text-[#0F5132]">
                            تكلفة من مالك الخاص: <Money value={0} />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      {(tx.type === 'sell' || tx.type === 'dividend' || tx.type === 'deposit') &&
                        editingTxId !== tx.id && (
                          <button
                            type="button"
                            data-testid="ledger-edit-tx-btn"
                            onClick={() => {
                              setEditingTxId(tx.id);
                              setEditingAmountStr(String(tx.totalAmountSar));
                            }}
                            aria-label={`تعديل إجمالي عملية ${asset?.name ?? tx.symbol} بتاريخ ${tx.date}`}
                            title="تعديل الإجمالي"
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-emerald-50 hover:text-[#0F5132]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => onDeleteTransaction(tx.id)}
                        aria-label={`حذف عملية ${asset?.name ?? tx.symbol} بتاريخ ${tx.date}`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
