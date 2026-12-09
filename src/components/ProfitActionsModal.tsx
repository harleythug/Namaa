import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DividendAnnouncement,
  FetchedDividendAnnouncement,
  HoldingPosition,
  PortfolioTransaction,
  StockAsset,
} from '../types/portfolio';
import {
  calculateAnnouncementPayoutSar,
  getLocalTodayIso,
  parseArabicNumber,
} from '../utils/dividendAnnouncements';
import {
  canonicalSymbolKey,
  formatShares,
  round2,
  stripTadawulSuffix,
} from '../utils/portfolioMath';
import { fetchAnnouncedDividends } from '../services/api';
import { Money } from './Formatters';

export type ProfitModalMode = 'deposit' | 'announce' | 'withdraw';

interface ProfitActionsModalProps {
  isOpen: boolean;
  initialMode: ProfitModalMode;
  initialSymbol?: string;
  holdings: HoldingPosition[];
  assets: StockAsset[];
  transactions: PortfolioTransaction[];
  walletBalanceSar: number;
  pendingAnnouncements: DividendAnnouncement[];
  onClose: () => void;
  onDepositCash: (payload: { amountSar: number; date: string; note: string }) => void;
  onAddAnnouncement: (announcement: Omit<DividendAnnouncement, 'id' | 'createdAt'>) => void;
  onDeleteAnnouncement: (id: string) => void;
  onWithdrawProfits: (payload: { amountSar: number; date: string; note: string }) => void;
}

export function ProfitActionsModal({
  isOpen,
  initialMode,
  initialSymbol,
  holdings,
  assets,
  transactions,
  walletBalanceSar,
  pendingAnnouncements,
  onClose,
  onDepositCash,
  onAddAnnouncement,
  onDeleteAnnouncement,
  onWithdrawProfits,
}: ProfitActionsModalProps) {
  const [mode, setMode] = useState<ProfitModalMode>(initialMode);

  // Announce Dividend state
  const [selectedSymbol, setSelectedSymbol] = useState<string>('');
  const [dividendPerShareStr, setDividendPerShareStr] = useState('');
  const [eligibilityDate, setEligibilityDate] = useState(() => getLocalTodayIso());
  const [announcementNote, setAnnouncementNote] = useState('');

  // Tadawul live announcement check state
  const [isCheckingTadawul, setIsCheckingTadawul] = useState(false);
  const [tadawulMatches, setTadawulMatches] = useState<FetchedDividendAnnouncement[]>([]);
  const [tadawulCheckDone, setTadawulCheckDone] = useState(false);
  const [tadawulError, setTadawulError] = useState<string | null>(null);

  // Manual Cash Deposit state
  const [depositAmountStr, setDepositAmountStr] = useState('');
  const [depositDate, setDepositDate] = useState(() => getLocalTodayIso());
  const [depositNote, setDepositNote] = useState('');

  // Withdraw state
  const [withdrawAmountStr, setWithdrawAmountStr] = useState('');
  const [withdrawDate, setWithdrawDate] = useState(() => getLocalTodayIso());
  const [withdrawNote, setWithdrawNote] = useState('');

  const [formError, setFormError] = useState<string | null>(null);

  const todayIso = useMemo(() => getLocalTodayIso(), [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setFormError(null);
    setTadawulError(null);
    setTadawulMatches([]);
    setTadawulCheckDone(false);

    const matchedHolding = initialSymbol
      ? holdings.find((h) => canonicalSymbolKey(h.asset.symbol) === canonicalSymbolKey(initialSymbol))
      : holdings[0];
    setSelectedSymbol(matchedHolding?.asset.symbol ?? '');
    setDividendPerShareStr('');
    setEligibilityDate(getLocalTodayIso());
    setAnnouncementNote('');

    setDepositAmountStr('');
    setDepositDate(getLocalTodayIso());
    setDepositNote('');

    setWithdrawAmountStr('');
    setWithdrawDate(getLocalTodayIso());
    setWithdrawNote('');
  }, [isOpen, initialMode, initialSymbol, holdings]);

  const selectedHolding = useMemo(
    () =>
      holdings.find((h) => canonicalSymbolKey(h.asset.symbol) === canonicalSymbolKey(selectedSymbol)) ??
      null,
    [holdings, selectedSymbol]
  );

  const perShareNum = Math.max(0, parseArabicNumber(dividendPerShareStr));

  const livePreview = useMemo(() => {
    if (!selectedHolding || perShareNum <= 0) {
      return {
        eligibleShares: selectedHolding?.totalShares ?? 0,
        payoutSar: 0,
        currency: selectedHolding?.asset.currency ?? ('SAR' as const),
      };
    }
    return calculateAnnouncementPayoutSar(
      {
        symbol: selectedHolding.asset.symbol,
        dividendPerShare: perShareNum,
        currency: selectedHolding.asset.currency,
        eligibilityDate: eligibilityDate || todayIso,
      },
      transactions,
      assets
    );
  }, [selectedHolding, perShareNum, eligibilityDate, todayIso, transactions, assets]);

  const depositAmountNum = Math.max(0, parseArabicNumber(depositAmountStr));
  const balanceAfterDepositSar = round2(walletBalanceSar + depositAmountNum);

  const withdrawAmountNum = Math.max(0, parseArabicNumber(withdrawAmountStr));
  const remainingAfterWithdrawSar = round2(Math.max(0, walletBalanceSar - withdrawAmountNum));

  const isDueImmediately = Boolean(eligibilityDate && eligibilityDate <= todayIso);

  if (!isOpen) return null;

  const handleCheckTadawulAnnouncements = async () => {
    if (holdings.length === 0) return;
    setIsCheckingTadawul(true);
    setTadawulError(null);
    try {
      const res = await fetchAnnouncedDividends(holdings.map((h) => h.asset));
      setTadawulMatches(res.announcements || []);
      setTadawulCheckDone(true);
    } catch (err) {
      setTadawulError(
        err instanceof Error ? err.message : 'تعذر فحص إعلانات التوزيع من تداول حالياً.'
      );
    } finally {
      setIsCheckingTadawul(false);
    }
  };

  const handleAdoptTadawulMatch = (item: FetchedDividendAnnouncement) => {
    const matched = holdings.find(
      (h) => canonicalSymbolKey(h.asset.symbol) === canonicalSymbolKey(item.symbol)
    );
    if (!matched) return;
    onAddAnnouncement({
      symbol: matched.asset.symbol,
      dividendPerShare: item.dividendPerShare,
      currency: matched.asset.currency,
      eligibilityDate: item.eligibilityDate,
      paymentDate: item.paymentDate,
      note: item.note || `إعلان توزيع أرباح (${item.sourceName ?? 'تداول'})`,
    });
    setTadawulMatches((prev) =>
      prev.filter(
        (m) =>
          !(
            canonicalSymbolKey(m.symbol) === canonicalSymbolKey(item.symbol) &&
            m.eligibilityDate === item.eligibilityDate
          )
      )
    );
  };

  const handleAnnounceSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedHolding) {
      setFormError('يرجى اختيار الشركة من محفظتك.');
      return;
    }
    if (!Number.isFinite(perShareNum) || perShareNum <= 0) {
      setFormError('يرجى إدخال مبلغ التوزيع للسهم الواحد بشكل صحيح أكبر من الصفر.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eligibilityDate)) {
      setFormError('يرجى تحديد تاريخ الاستحقاق بشكل صحيح.');
      return;
    }

    onAddAnnouncement({
      symbol: selectedHolding.asset.symbol,
      dividendPerShare: perShareNum,
      currency: selectedHolding.asset.currency,
      eligibilityDate,
      note: announcementNote.trim() || undefined,
    });
    onClose();
  };

  const handleDepositSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!Number.isFinite(depositAmountNum) || depositAmountNum <= 0) {
      setFormError('يرجى إدخال مبلغ إيداع صالح أكبر من الصفر.');
      return;
    }

    onDepositCash({
      amountSar: round2(depositAmountNum),
      date: depositDate || todayIso,
      note: depositNote.trim() || 'إيداع رصيد نقدي يدوي في المحفظة',
    });
    onClose();
  };

  const handleWithdrawSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (walletBalanceSar <= 0) {
      setFormError('لا يوجد رصيد متاح للسحب في المحفظة حالياً.');
      return;
    }
    if (!Number.isFinite(withdrawAmountNum) || withdrawAmountNum <= 0) {
      setFormError('يرجى إدخال مبلغ سحب صالح أكبر من الصفر.');
      return;
    }
    if (withdrawAmountNum > walletBalanceSar + 0.01) {
      setFormError(
        `المبلغ المدخل أكبر من رصيد المحفظة المتاح حالياً (${walletBalanceSar.toFixed(2)} ر.س).`
      );
      return;
    }

    onWithdrawProfits({
      amountSar: round2(Math.min(withdrawAmountNum, walletBalanceSar)),
      date: withdrawDate || todayIso,
      note: withdrawNote.trim() || 'سحب نقدي من المحفظة',
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profit-actions-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto my-2.5 h-1.5 w-10 rounded-full bg-stone-300 sm:hidden" />

        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <h2 id="profit-actions-modal-title" className="text-base font-bold text-slate-950">
            إدارة المحفظة والتوزيعات
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة المحفظة"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-stone-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('deposit');
                setFormError(null);
              }}
              className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'deposit'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              إيداع رصيد
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('announce');
                setFormError(null);
              }}
              className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'announce'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              إعلان توزيع
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('withdraw');
                setFormError(null);
              }}
              className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'withdraw'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              سحب رصيد
            </button>
          </div>

          {mode === 'deposit' ? (
            <form onSubmit={handleDepositSubmit} noValidate className="space-y-4">
              <div className="rounded-xl border border-emerald-900/15 bg-emerald-50/50 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-emerald-950/80">رصيد المحفظة الحالي</p>
                  <p data-testid="deposit-current-balance" className="mt-0.5 text-2xl font-bold text-[#0F5132]">
                    <Money value={walletBalanceSar} />
                  </p>
                </div>
                <span className="text-[11px] font-medium text-emerald-900/75">
                  إضافة يدوية
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="deposit-amount"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    مبلغ الإيداع (ر.س)
                  </label>
                  <input
                    id="deposit-amount"
                    type="text"
                    inputMode="decimal"
                    value={depositAmountStr}
                    onChange={(e) => setDepositAmountStr(e.target.value)}
                    placeholder="مثال: 5000"
                    className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="deposit-date"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    تاريخ الإيداع
                  </label>
                  <input
                    id="deposit-date"
                    type="date"
                    value={depositDate}
                    onChange={(e) => setDepositDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="deposit-note"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  ملاحظة الإيداع (اختياري)
                </label>
                <input
                  id="deposit-note"
                  type="text"
                  value={depositNote}
                  onChange={(e) => setDepositNote(e.target.value)}
                  placeholder="مثال: تحويل بنكي لزيادة رصيد المحفظة"
                  className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm focus:border-[#0F5132] focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-xs flex items-center justify-between">
                <span className="text-slate-600">رصيد المحفظة بعد الإيداع:</span>
                <Money value={balanceAfterDepositSar} className="font-bold text-[#0F5132]" />
              </div>

              {formError && (
                <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-stone-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="submit-deposit-wallet-btn"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#0F5132] px-5 text-sm font-semibold text-white hover:bg-[#0B3D26]"
                >
                  <ArrowUpRight className="h-4 w-4" />
                  <span>إضافة الرصيد للمحفظة</span>
                </button>
              </div>
            </form>
          ) : mode === 'announce' ? (
            <form onSubmit={handleAnnounceSubmit} noValidate className="space-y-4">
              {holdings.length === 0 ? (
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-6 text-center text-sm text-slate-600">
                  أضف شركة إلى محفظتك أولاً لحساب إعلانات توزيعاتها تلقائياً.
                </div>
              ) : (
                <>
                  {/* Optional one-click Tadawul announcement scan */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-900/15 bg-emerald-50/50 px-3.5 py-2.5">
                    <div className="text-xs text-emerald-950">
                      <span className="font-semibold">فحص تلقائي من تداول</span>
                      <span className="block text-[11px] text-emerald-900/75">
                        البحث عن إعلانات التوزيع الرسمية لشركات محفظتك
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCheckTadawulAnnouncements()}
                      disabled={isCheckingTadawul}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-900/20 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F5132] hover:bg-emerald-50 disabled:opacity-60 whitespace-nowrap"
                    >
                      {isCheckingTadawul ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5" />
                      )}
                      <span>{isCheckingTadawul ? 'جاري الفحص...' : 'فحص تداول'}</span>
                    </button>
                  </div>

                  {tadawulError && (
                    <p role="alert" className="text-xs font-medium text-amber-800">
                      {tadawulError}
                    </p>
                  )}

                  {tadawulCheckDone && tadawulMatches.length === 0 && !tadawulError && (
                    <p className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs text-slate-600">
                      لم تُرصد إعلانات توزيع جديدة حالياً في تداول — يمكنك تسجيل الإعلان يدوياً أدناه.
                    </p>
                  )}

                  {tadawulMatches.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                      <p className="text-xs font-bold text-emerald-950">
                        إعلانات توزيع رسمية مرصودة ({tadawulMatches.length}):
                      </p>
                      {tadawulMatches.map((item) => {
                        const preview = calculateAnnouncementPayoutSar(
                          {
                            symbol: item.symbol,
                            dividendPerShare: item.dividendPerShare,
                            currency: item.currency,
                            eligibilityDate: item.eligibilityDate,
                          },
                          transactions,
                          assets
                        );
                        const isFuture = item.eligibilityDate > todayIso;
                        return (
                          <div
                            key={`${item.symbol}-${item.eligibilityDate}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                                <span>
                                  {item.companyName} ({stripTadawulSuffix(item.symbol)})
                                </span>
                                <span
                                  className={`text-[10px] font-semibold ${
                                    isFuture ? 'text-emerald-800' : 'text-amber-800'
                                  }`}
                                >
                                  {isFuture ? '· قادم' : '· مستحق'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600">
                                <span className="font-mono num-ltr">{item.dividendPerShare}</span>{' '}
                                {item.currency === 'USD' ? '$' : 'ر.س'}/سهم ×{' '}
                                <span className="font-mono num-ltr">{formatShares(preview.eligibleShares)}</span> ·
                                استحقاق{' '}
                                <span className="font-mono num-ltr">{item.eligibilityDate}</span> ·
                                الأرباح:{' '}
                                <Money value={preview.payoutSar} className="font-bold text-[#0F5132]" />
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAdoptTadawulMatch(item)}
                              className="shrink-0 rounded-lg bg-[#0F5132] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0B3D26]"
                            >
                              {isFuture ? 'اعتماد' : 'إضافة للأرباح'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="announce-company-select"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      الشركة المعلِنة عن التوزيع
                    </label>
                    <select
                      id="announce-company-select"
                      value={selectedSymbol}
                      onChange={(e) => setSelectedSymbol(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
                    >
                      {holdings.map((h) => (
                        <option key={h.asset.symbol} value={h.asset.symbol}>
                          {stripTadawulSuffix(h.asset.symbol)} — {h.asset.name} ({formatShares(h.totalShares)} سهم)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="announce-per-share"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        مبلغ التوزيع للسهم ({selectedHolding?.asset.currency === 'USD' ? '$' : 'ر.س'})
                      </label>
                      <input
                        id="announce-per-share"
                        type="number"
                        step="any"
                        min="0"
                        value={dividendPerShareStr}
                        onChange={(e) => setDividendPerShareStr(e.target.value)}
                        placeholder="مثال: 0.45"
                        className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="announce-eligibility-date"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        تاريخ الاستحقاق (يوم الاستحقاق)
                      </label>
                      <input
                        id="announce-eligibility-date"
                        type="date"
                        value={eligibilityDate}
                        onChange={(e) => setEligibilityDate(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="announce-note"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      ملاحظة (اختياري)
                    </label>
                    <input
                      id="announce-note"
                      type="text"
                      value={announcementNote}
                      onChange={(e) => setAnnouncementNote(e.target.value)}
                      placeholder="مثال: توزيع أرباح الربع الرابع 2026"
                      className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm focus:border-[#0F5132] focus:outline-none"
                    />
                  </div>

                  {/* Live Calculated Payout Preview */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>عدد الأسهم المستحقة:</span>
                      <span className="font-mono font-semibold text-slate-900 num-ltr">
                        {formatShares(livePreview.eligibleShares)} سهم
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-emerald-200/70 pt-2">
                      <span className="font-semibold text-emerald-950">إجمالي الأرباح المحسوبة:</span>
                      <span
                        data-testid="announced-calculated-total"
                        className="text-base font-bold text-[#0F5132]"
                      >
                        <Money value={livePreview.payoutSar} />
                      </span>
                    </div>
                    <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-emerald-900">
                      {isDueImmediately ? (
                        <>
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F5132]" />
                          <span>
                            يوم الاستحقاق اليوم أو سابق — سيُضاف المبلغ تلقائياً إلى خانة الأرباح فور الحفظ.
                          </span>
                        </>
                      ) : (
                        <>
                          <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F5132]" />
                          <span>
                            سيظهر الربح المحسوب في خانة الأرباح ويُضاف تلقائياً إلى رصيدك يوم الاستحقاق (
                            <span className="font-mono num-ltr">{eligibilityDate}</span>).
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {formError && (
                    <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                      {formError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-stone-50"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      data-testid="submit-announce-dividend-btn"
                      className="min-h-[44px] rounded-xl bg-[#0F5132] px-5 text-sm font-semibold text-white hover:bg-[#0B3D26]"
                    >
                      {isDueImmediately ? 'حساب وإضافة للأرباح فوراً' : 'حفظ إعلان التوزيع'}
                    </button>
                  </div>
                </>
              )}

              {/* Pending Announced Dividends List */}
              {pendingAnnouncements.length > 0 && (
                <div className="space-y-2 border-t border-stone-200 pt-4">
                  <h3 className="text-xs font-bold text-slate-800">
                    التوزيعات المعلنة بانتظار يوم الاستحقاق ({pendingAnnouncements.length})
                  </h3>
                  <div className="space-y-2">
                    {pendingAnnouncements.map((ann) => {
                      const calc = calculateAnnouncementPayoutSar(ann, transactions, assets);
                      const asset = assets.find(
                        (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(ann.symbol)
                      );
                      return (
                        <div
                          key={ann.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">
                              {asset?.name ?? stripTadawulSuffix(ann.symbol)}{' '}
                              <span className="font-mono text-slate-500 num-ltr">
                                ({stripTadawulSuffix(ann.symbol)})
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-600">
                              <span className="font-mono num-ltr">{ann.dividendPerShare}</span>{' '}
                              {ann.currency === 'USD' ? '$' : 'ر.س'}/سهم · استحقاق{' '}
                              <span className="font-mono font-medium text-slate-800 num-ltr">
                                {ann.eligibilityDate}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Money value={calc.payoutSar} showPlus className="font-bold text-[#0F5132]" />
                            <button
                              type="button"
                              onClick={() => onDeleteAnnouncement(ann.id)}
                              aria-label={`حذف إعلان توزيع ${asset?.name ?? ann.symbol}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleWithdrawSubmit} noValidate className="space-y-4">
              <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-slate-500">رصيد المحفظة المتاح للسحب</p>
                  <p data-testid="withdraw-available-balance" className="mt-0.5 text-2xl font-bold text-slate-950">
                    <Money value={walletBalanceSar} />
                  </p>
                </div>
                {walletBalanceSar > 0 && (
                  <button
                    type="button"
                    onClick={() => setWithdrawAmountStr(String(walletBalanceSar))}
                    className="min-h-[36px] rounded-xl border border-emerald-900/20 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100 whitespace-nowrap"
                  >
                    سحب كامل الرصيد
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="withdraw-amount"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    مبلغ السحب (ر.س)
                  </label>
                  <input
                    id="withdraw-amount"
                    type="text"
                    inputMode="decimal"
                    value={withdrawAmountStr}
                    onChange={(e) => setWithdrawAmountStr(e.target.value)}
                    placeholder="مثال: 500"
                    className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="withdraw-date"
                    className="mb-1 block text-xs font-semibold text-slate-700"
                  >
                    تاريخ السحب
                  </label>
                  <input
                    id="withdraw-date"
                    type="date"
                    value={withdrawDate}
                    onChange={(e) => setWithdrawDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="withdraw-note"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  ملاحظة السحب (اختياري)
                </label>
                <input
                  id="withdraw-note"
                  type="text"
                  value={withdrawNote}
                  onChange={(e) => setWithdrawNote(e.target.value)}
                  placeholder="مثال: تحويل إلى الحساب البنكي الشخصي"
                  className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm focus:border-[#0F5132] focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-xs flex items-center justify-between">
                <span className="text-slate-600">رصيد المحفظة المتبقي بعد السحب:</span>
                <Money value={remainingAfterWithdrawSar} className="font-bold text-slate-950" />
              </div>

              {formError && (
                <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-stone-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="submit-withdraw-profits-btn"
                  disabled={walletBalanceSar <= 0}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-950 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ArrowDownLeft className="h-4 w-4" />
                  <span>تأكيد السحب</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
