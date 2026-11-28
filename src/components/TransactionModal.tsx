import { useEffect, useMemo, useState } from 'react';
import { Gift, Loader2, Search, Wallet, X } from 'lucide-react';
import type {
  CurrencyCode,
  FundingSource,
  MarketType,
  PortfolioTransaction,
  StockAsset,
  TransactionType,
  WatchlistItem,
} from '../types/portfolio';
import { POPULAR_STOCKS_CATALOG } from '../data/seedPortfolio';
import { computeBuySplit, formatSar, formatShares, toSar } from '../utils/portfolioMath';
import { lookupStockByQuery } from '../services/api';
import { Money, SharesDisplay } from './Formatters';

interface TransactionModalProps {
  isOpen: boolean;
  initialType?: TransactionType;
  initialSymbol?: string;
  preferProfits?: boolean;
  prefillWatchlistItem?: WatchlistItem | null;
  assets: StockAsset[];
  availableProfitPoolSar: number;
  holdingSharesBySymbol: Record<string, number>;
  onClose: () => void;
  onSubmit: (payload: {
    transaction: Omit<PortfolioTransaction, 'id'>;
    newAsset?: StockAsset;
  }) => void;
}

export function TransactionModal({
  isOpen,
  initialType = 'buy',
  initialSymbol,
  preferProfits = false,
  prefillWatchlistItem = null,
  assets,
  availableProfitPoolSar,
  holdingSharesBySymbol,
  onClose,
  onSubmit,
}: TransactionModalProps) {
  const [txType, setTxType] = useState<TransactionType>(initialType);
  const [stockMode, setStockMode] = useState<'existing' | 'new'>('existing');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('');

  // New stock fields
  const [lookupInput, setLookupInput] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<string | null>(null);
  const [newSymbol, setNewSymbol] = useState('');
  const [newName, setNewName] = useState('');
  const [newSector, setNewSector] = useState('عام');
  const [newMarket, setNewMarket] = useState<MarketType>('TADAWUL');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('SAR');
  const [newYield, setNewYield] = useState('4.0');
  const [newZakatStatus, setNewZakatStatus] = useState<'company_pays' | 'investor_pays' | 'unknown'>('company_pays');
  const [newZakatNote, setNewZakatNote] = useState('');
  const [newPurification, setNewPurification] = useState(0);
  const [newDividendMonths, setNewDividendMonths] = useState<number[]>([]);

  // Transaction details
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sharesStr, setSharesStr] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [dividendAmountStr, setDividendAmountStr] = useState('');
  const [fundingSource, setFundingSource] = useState<FundingSource>('capital');
  const [customProfitSarStr, setCustomProfitSarStr] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Bonus & Stock Split state
  const [bonusInputMode, setBonusInputMode] = useState<'shares' | 'ratio'>('shares');
  const [bonusRatioNew, setBonusRatioNew] = useState('1');
  const [bonusRatioPer, setBonusRatioPer] = useState('4');
  const [splitFactorStr, setSplitFactorStr] = useState('10');

  useEffect(() => {
    if (!isOpen) return;
    setTxType(initialType);
    setFormError(null);
    setLookupFeedback(null);
    setLookupInput('');
    setDate(new Date().toISOString().slice(0, 10));
    setNote('');
    setSharesStr('');
    setDividendAmountStr('');
    setBonusInputMode('shares');
    setBonusRatioNew('1');
    setBonusRatioPer('4');
    setSplitFactorStr('10');

    // If opened from Watchlist "شراء وإضافة للمحفظة"
    if (prefillWatchlistItem) {
      const existing = assets.find(
        (a) => a.symbol.toUpperCase() === prefillWatchlistItem.symbol.toUpperCase()
      );
      if (existing) {
        setStockMode('existing');
        setSelectedSymbol(existing.symbol);
        setPriceStr(String(existing.currentPrice));
      } else {
        setStockMode('new');
        setSelectedSymbol('');
        setNewSymbol(prefillWatchlistItem.symbol);
        setNewName(prefillWatchlistItem.name);
        setNewSector(prefillWatchlistItem.sector);
        setNewMarket(prefillWatchlistItem.market);
        setNewCurrency(prefillWatchlistItem.currency);
        setNewYield(String(prefillWatchlistItem.dividendYieldPercent));
        setNewZakatStatus(prefillWatchlistItem.zakatStatus ?? 'unknown');
        setNewZakatNote(prefillWatchlistItem.zakatNote ?? '');
        setNewPurification(0);
        setNewDividendMonths([]);
        setPriceStr(String(prefillWatchlistItem.currentPrice));
        setLookupFeedback(`تم تحويل ${prefillWatchlistItem.name} من قائمة المتابعة بسعره الحالي.`);
      }
    } else {
      const hasExisting = assets.length > 0;
      const defaultSym =
        initialSymbol && assets.some((a) => a.symbol === initialSymbol)
          ? initialSymbol
          : assets[0]?.symbol ?? '';

      if (hasExisting) {
        setStockMode('existing');
        setSelectedSymbol(defaultSym);
        const asset = assets.find((a) => a.symbol === defaultSym);
        setPriceStr(asset ? String(asset.currentPrice) : '');
      } else {
        setStockMode('new');
        setSelectedSymbol('');
        setPriceStr('');
      }
    }

    if (initialType === 'buy' && preferProfits && availableProfitPoolSar > 0) {
      setFundingSource('profits');
    } else {
      setFundingSource('capital');
    }
    setCustomProfitSarStr(availableProfitPoolSar > 0 ? String(availableProfitPoolSar) : '');
  }, [
    isOpen,
    initialType,
    initialSymbol,
    preferProfits,
    prefillWatchlistItem,
    assets,
    availableProfitPoolSar,
  ]);

  const activeAsset = useMemo(() => {
    if (stockMode === 'existing') {
      return assets.find((a) => a.symbol === selectedSymbol) ?? null;
    }
    return null;
  }, [stockMode, assets, selectedSymbol]);

  const activeCurrency: CurrencyCode =
    stockMode === 'existing' ? activeAsset?.currency ?? 'SAR' : newCurrency;

  const sharesNum = Number(sharesStr) || 0;
  const priceNum = Number(priceStr) || 0;
  const customProfitNum = Number(customProfitSarStr) || 0;
  const ownedSelectedShares = holdingSharesBySymbol[selectedSymbol.toUpperCase()] ?? 0;
  const splitFactorNum = Number(splitFactorStr) || 0;
  const computedBonusShares = useMemo(() => {
    if (bonusInputMode === 'shares') return sharesNum;
    const n = Number(bonusRatioNew) || 0;
    const per = Number(bonusRatioPer) || 0;
    if (n <= 0 || per <= 0 || ownedSelectedShares <= 0) return 0;
    return Math.round(((ownedSelectedShares * n) / per) * 10000) / 10000;
  }, [bonusInputMode, sharesNum, bonusRatioNew, bonusRatioPer, ownedSelectedShares]);

  const buyPreview = useMemo(() => {
    return computeBuySplit({
      shares: sharesNum,
      pricePerShare: priceNum,
      currency: activeCurrency,
      fundingSource,
      customProfitAmountSar: customProfitNum,
    });
  }, [sharesNum, priceNum, activeCurrency, fundingSource, customProfitNum]);

  if (!isOpen) return null;

  const handleSelectExisting = (sym: string) => {
    setSelectedSymbol(sym);
    const asset = assets.find((a) => a.symbol === sym);
    if (asset) {
      setPriceStr(String(asset.currentPrice));
    }
  };

  const handlePickCatalog = (item: (typeof POPULAR_STOCKS_CATALOG)[number]) => {
    const existing = assets.find((a) => a.symbol === item.symbol);
    if (existing) {
      setStockMode('existing');
      setSelectedSymbol(existing.symbol);
      setPriceStr(String(existing.currentPrice));
      setLookupFeedback(`تم اختيار ${existing.name} المسجل مسبقاً في محفظتك.`);
      return;
    }
    setNewSymbol(item.symbol);
    setNewName(item.name);
    setNewSector(item.sector);
    setNewMarket(item.market);
    setNewCurrency(item.currency);
    setNewYield(String(item.dividendYieldPercent));
    setNewZakatStatus(item.zakatStatus ?? (item.market === 'TADAWUL' ? 'company_pays' : 'investor_pays'));
    setNewZakatNote(item.zakatNote ?? '');
    setNewPurification(item.purificationRatioPercent ?? 0);
    setNewDividendMonths(item.dividendMonths ?? []);
    setPriceStr(String(item.currentPrice));
    setLookupFeedback(
      `تم تعبئة بيانات ${item.name} — ${
        item.zakatStatus === 'company_pays' ? 'الشركة تدفع الزكاة.' : 'الشركة لا تدفع الزكاة.'
      }`
    );
  };

  const handleSmartLookup = async () => {
    const query = lookupInput.trim();
    if (!query) {
      setLookupFeedback('اكتب اسم الشركة أو رمز السهم أولاً (مثل: سابك أو 2010 أو AAPL).');
      return;
    }
    setIsLookingUp(true);
    setLookupFeedback(null);
    try {
      const result = await lookupStockByQuery(query);
      setNewSymbol(result.symbol);
      setNewName(result.name);
      setNewSector(result.sector);
      setNewMarket(result.market);
      setNewCurrency(result.currency);
      setNewYield(String(result.dividendYieldPercent));
      setNewZakatStatus(result.zakatStatus);
      setNewZakatNote(result.zakatNote);
      setNewPurification(result.purificationRatioPercent ?? 0);
      setNewDividendMonths(result.dividendMonths ?? []);
      setPriceStr(String(result.currentPrice));
      const zakatLabel =
        result.zakatStatus === 'company_pays'
          ? 'ملاحظة الزكاة: الشركة تدفع الزكاة.'
          : 'ملاحظة الزكاة: الشركة لا تدفع الزكاة.';
      setLookupFeedback(
        `تم جلب سعر ${result.name} (${result.symbol}): ${result.currentPrice} ${
          result.currency === 'USD' ? '$' : 'ر.س'
        } من ${result.sourceName}. ${zakatLabel} ${result.zakatNote}`
      );
    } catch (err) {
      setLookupFeedback(err instanceof Error ? err.message : 'تعذر البحث عن السهم حالياً.');
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    let targetSymbol = selectedSymbol.trim().toUpperCase();
    let createdAsset: StockAsset | undefined;

    if (stockMode === 'new' && txType === 'buy') {
      const cleanSym = newSymbol.trim().toUpperCase();
      const cleanName = newName.trim();
      if (!cleanSym || !cleanName) {
        setFormError('يرجى إدخال رمز السهم واسم الشركة (أو اختيارها من القائمة السريعة).');
        return;
      }
      if (priceNum <= 0) {
        setFormError('يرجى إدخال سعر شراء صالح أكبر من الصفر.');
        return;
      }
      targetSymbol = cleanSym;
      if (!assets.some((a) => a.symbol.toUpperCase() === cleanSym)) {
        createdAsset = {
          symbol: cleanSym,
          name: cleanName,
          sector: newSector.trim() || 'عام',
          market: newMarket,
          currency: newCurrency,
          currentPrice: priceNum,
          changePercent: 0,
          dividendYieldPercent: Math.max(0, Number(newYield) || 0),
          priceSource: 'سعر الشراء المدخل',
          zakatStatus: newZakatStatus,
          zakatNote:
            newZakatNote ||
            (newMarket === 'TADAWUL'
              ? 'شركة مساهمة سعودية تدفع الزكاة لهيئة الزكاة والضريبة والجمارك.'
              : 'شركة / صندوق خارج السوق السعودي — الشركة لا تدفع الزكاة.'),
          purificationRatioPercent: newPurification,
          dividendMonths: newDividendMonths.length > 0 ? newDividendMonths : undefined,
        };
      }
    } else {
      if (!targetSymbol) {
        setFormError('يرجى اختيار الشركة المسجلة في المحفظة.');
        return;
      }
    }

    if (txType === 'dividend') {
      const amount = Number(dividendAmountStr);
      if (!Number.isFinite(amount) || amount <= 0) {
        setFormError('يرجى إدخال مبلغ الأرباح أو التوزيعات النقدية بشكل صحيح.');
        return;
      }
      onSubmit({
        transaction: {
          date,
          type: 'dividend',
          symbol: targetSymbol,
          totalAmountSar: Math.round(amount * 100) / 100,
          note: note.trim() || 'توزيعات أرباح نقدية مضافة لرصيد إعادة الاستثمار',
        },
      });
      onClose();
      return;
    }

    if (txType === 'bonus') {
      if (computedBonusShares <= 0) {
        setFormError('يرجى إدخال عدد أسهم المنحة أو نسبة المنحة بشكل صحيح.');
        return;
      }
      onSubmit({
        transaction: {
          date,
          type: 'bonus',
          symbol: targetSymbol,
          shares: computedBonusShares,
          pricePerShare: 0,
          totalAmountSar: 0,
          note:
            note.trim() ||
            (bonusInputMode === 'ratio'
              ? `أسهم منحة مجانية (${bonusRatioNew} سهم لكل ${bonusRatioPer} أسهم) — تكلفة 0 ر.س`
              : 'أسهم منحة مجانية من الشركة (تكلفة 0 ر.س دون خصم من رصيد الأرباح)'),
        },
      });
      onClose();
      return;
    }

    if (txType === 'split') {
      if (!Number.isFinite(splitFactorNum) || splitFactorNum <= 0 || splitFactorNum === 1) {
        setFormError('يرجى إدخال معامل تجزئة صالح أكبر من صفر (مثال: 10 لتجزئة 10:1).');
        return;
      }
      if (ownedSelectedShares <= 0) {
        setFormError('لا توجد أسهم مملوكة حالياً في هذه الشركة لتطبيق التجزئة عليها.');
        return;
      }
      onSubmit({
        transaction: {
          date,
          type: 'split',
          symbol: targetSymbol,
          splitFactor: splitFactorNum,
          totalAmountSar: 0,
          note: note.trim() || `تجزئة أسهم الشركة بنسبة ${splitFactorNum}:1 مع بقاء التكلفة كما هي`,
        },
      });
      onClose();
      return;
    }

    if (sharesNum <= 0 || priceNum <= 0) {
      setFormError('يرجى إدخال عدد أسهم وسعر سهم أكبر من الصفر.');
      return;
    }

    if (txType === 'sell') {
      const owned = holdingSharesBySymbol[targetSymbol] ?? 0;
      if (sharesNum > owned + 0.0001) {
        setFormError(`لا يمكنك بيع أكثر من الكمية المملوكة حالياً (${formatShares(owned)} سهم).`);
        return;
      }
      const proceedsSar = Math.round(toSar(sharesNum * priceNum, activeCurrency) * 100) / 100;
      onSubmit({
        transaction: {
          date,
          type: 'sell',
          symbol: targetSymbol,
          shares: sharesNum,
          pricePerShare: priceNum,
          totalAmountSar: proceedsSar,
          note: note.trim() || 'بيع جزئي / إعادة توازن للمحفظة',
        },
      });
      onClose();
      return;
    }

    // Buy transaction
    if (fundingSource === 'mixed' && (customProfitNum <= 0 || customProfitNum >= buyPreview.totalAmountSar)) {
      setFormError('في التمويل المختلط، أدخل مبلغاً من الأرباح أكبر من صفر وأقل من إجمالي الصفقة.');
      return;
    }

    onSubmit({
      transaction: {
        date,
        type: 'buy',
        symbol: targetSymbol,
        shares: sharesNum,
        pricePerShare: priceNum,
        totalAmountSar: buyPreview.totalAmountSar,
        fundingSource,
        capitalFundedAmountSar: buyPreview.capitalFundedAmountSar,
        profitFundedAmountSar: buyPreview.profitFundedAmountSar,
        note:
          note.trim() ||
          (fundingSource === 'profits'
            ? 'شراء أسهم مجانية ممولة بالكامل من أرباح الأسهم (تكلفة 0 ريال من المال الخاص)'
            : fundingSource === 'mixed'
            ? 'شراء بتمويل مختلط بين أرباح الأسهم ورأس المال الشخصي'
            : 'شراء استثماري من رأس المال الشخصي'),
      },
      newAsset: createdAsset,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:max-w-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="mx-auto my-2.5 h-1.5 w-10 rounded-full bg-stone-300 sm:hidden" />

        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
          <h2 id="tx-modal-title" className="text-base font-bold text-slate-950">
            تسجيل عملية استثمارية
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة العملية"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-stone-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          {/* Operation Type Segmented Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 sm:grid-cols-4">
            {(
              [
                { id: 'buy', label: 'شراء أسهم' },
                { id: 'dividend', label: 'أرباح نقدية' },
                { id: 'bonus', label: 'منحة / تجزئة' },
                { id: 'sell', label: 'بيع أسهم' },
              ] as const
            ).map((tab) => {
              const isCorporateTab = tab.id === 'bonus';
              const isActive = isCorporateTab
                ? txType === 'bonus' || txType === 'split'
                : txType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setTxType(tab.id);
                    setFormError(null);
                    if (tab.id !== 'buy' && assets.length > 0) {
                      setStockMode('existing');
                    }
                  }}
                  className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Company Selector / Add New Stock */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="stock-select" className="text-xs font-semibold text-slate-700">
                الشركة / السهم
              </label>
              {txType === 'buy' && assets.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStockMode(stockMode === 'existing' ? 'new' : 'existing')}
                  className="text-xs font-semibold text-[#0F5132] hover:underline"
                >
                  {stockMode === 'existing' ? '+ إضافة شركة جديدة للمحفظة' : 'اختيار من شركاتي الحالية'}
                </button>
              )}
            </div>

            {stockMode === 'existing' && assets.length > 0 ? (
              <select
                id="stock-select"
                value={selectedSymbol}
                onChange={(e) => handleSelectExisting(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              >
                {assets.map((asset) => (
                  <option key={asset.symbol} value={asset.symbol}>
                    {asset.name} ({asset.symbol}) — السعر الحالي {formatSar(asset.currentPrice)}{' '}
                    {asset.currency === 'USD' ? '$' : 'ر.س'}
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                {/* Smart AI Lookup */}
                <div className="space-y-1.5">
                  <label htmlFor="smart-lookup" className="block text-xs font-medium text-slate-700">
                    بحث ذكي لجلب السعر وبيانات الشركة من المصادر الموثوقة
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="smart-lookup"
                      type="text"
                      value={lookupInput}
                      onChange={(e) => setLookupInput(e.target.value)}
                      placeholder="اكتب مثلاً: سابك، المراعي، 2010، أو AAPL"
                      className="min-h-[42px] flex-1 rounded-xl border border-stone-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSmartLookup}
                      disabled={isLookingUp}
                      className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isLookingUp ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Search className="h-4 w-4" />
                      )}
                      <span>جلب السعر</span>
                    </button>
                  </div>
                  {lookupFeedback && (
                    <p className="text-xs font-medium text-emerald-900">{lookupFeedback}</p>
                  )}
                </div>

                {/* Quick popular picks */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-slate-500">
                    اختيار سريع من شركات استثمارية معروفة:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {POPULAR_STOCKS_CATALOG.slice(0, 7).map((item) => (
                      <button
                        key={item.symbol}
                        type="button"
                        onClick={() => handlePickCatalog(item)}
                        className="min-h-[32px] rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-[#0F5132] hover:text-[#0F5132]"
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="new-symbol" className="mb-1 block text-xs font-medium text-slate-700">
                      رمز السهم
                    </label>
                    <input
                      id="new-symbol"
                      type="text"
                      value={newSymbol}
                      onChange={(e) => setNewSymbol(e.target.value)}
                      placeholder="مثال: 2010.SR أو AAPL"
                      className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-name" className="mb-1 block text-xs font-medium text-slate-700">
                      اسم الشركة
                    </label>
                    <input
                      id="new-name"
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="مثال: سابك"
                      className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="new-sector" className="mb-1 block text-xs font-medium text-slate-700">
                      القطاع
                    </label>
                    <input
                      id="new-sector"
                      type="text"
                      value={newSector}
                      onChange={(e) => setNewSector(e.target.value)}
                      className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="new-market" className="mb-1 block text-xs font-medium text-slate-700">
                        السوق
                      </label>
                      <select
                        id="new-market"
                        value={newMarket}
                        onChange={(e) => {
                          const m = e.target.value as MarketType;
                          setNewMarket(m);
                          setNewCurrency(m === 'US' ? 'USD' : 'SAR');
                        }}
                        className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-2 text-xs"
                      >
                        <option value="TADAWUL">تداول (ر.س)</option>
                        <option value="US">أمريكي ($)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="new-yield" className="mb-1 block text-xs font-medium text-slate-700">
                        العائد %
                      </label>
                      <input
                        id="new-yield"
                        type="number"
                        step="0.1"
                        min="0"
                        value={newYield}
                        onChange={(e) => setNewYield(e.target.value)}
                        className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-2 text-sm font-mono num-ltr"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Conditional Numeric Fields */}
          {txType === 'dividend' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="dividend-amount" className="mb-1 block text-xs font-semibold text-slate-700">
                  مبلغ الربح / التوزيع النقدي (ر.س)
                </label>
                <input
                  id="dividend-amount"
                  type="number"
                  step="0.01"
                  min="0"
                  value={dividendAmountStr}
                  onChange={(e) => setDividendAmountStr(e.target.value)}
                  placeholder="مثال: 500"
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-date" className="mb-1 block text-xs font-semibold text-slate-700">
                  التاريخ
                </label>
                <input
                  id="tx-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                />
              </div>
            </div>
          ) : txType === 'bonus' || txType === 'split' ? (
            <div className="space-y-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              {/* Sub-mode toggle: Bonus Shares vs Stock Split */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTxType('bonus');
                    setFormError(null);
                  }}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    txType === 'bonus'
                      ? 'border-[#0F5132] bg-[#0F5132] text-white'
                      : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                  }`}
                >
                  أسهم منحة مجانية
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTxType('split');
                    setFormError(null);
                  }}
                  className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                    txType === 'split'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                  }`}
                >
                  تجزئة السهم (Split)
                </button>
              </div>

              {txType === 'bonus' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">طريقة إدخال أسهم المنحة</span>
                    <div className="flex items-center gap-1 rounded-lg bg-stone-200/70 p-0.5">
                      <button
                        type="button"
                        onClick={() => setBonusInputMode('shares')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          bonusInputMode === 'shares' ? 'bg-white text-slate-950' : 'text-slate-600'
                        }`}
                      >
                        عدد مباشر
                      </button>
                      <button
                        type="button"
                        onClick={() => setBonusInputMode('ratio')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          bonusInputMode === 'ratio' ? 'bg-white text-slate-950' : 'text-slate-600'
                        }`}
                      >
                        نسبة (مثل 1 لكل 4)
                      </button>
                    </div>
                  </div>

                  {bonusInputMode === 'shares' ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="bonus-shares" className="mb-1 block text-xs font-semibold text-slate-700">
                          عدد أسهم المنحة المجانية
                        </label>
                        <input
                          id="bonus-shares"
                          type="number"
                          step="any"
                          min="0"
                          value={sharesStr}
                          onChange={(e) => setSharesStr(e.target.value)}
                          placeholder="مثال: 25"
                          className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr"
                        />
                      </div>
                      <div>
                        <label htmlFor="tx-date" className="mb-1 block text-xs font-semibold text-slate-700">
                          تاريخ المنحة
                        </label>
                        <input
                          id="tx-date"
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                          className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor="bonus-new" className="mb-1 block text-xs font-semibold text-slate-700">
                          أسهم منحة
                        </label>
                        <input
                          id="bonus-new"
                          type="number"
                          step="any"
                          min="0"
                          value={bonusRatioNew}
                          onChange={(e) => setBonusRatioNew(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr"
                        />
                      </div>
                      <div>
                        <label htmlFor="bonus-per" className="mb-1 block text-xs font-semibold text-slate-700">
                          لكل عدد أسهم
                        </label>
                        <input
                          id="bonus-per"
                          type="number"
                          step="any"
                          min="1"
                          value={bonusRatioPer}
                          onChange={(e) => setBonusRatioPer(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr"
                        />
                      </div>
                      <div>
                        <label htmlFor="tx-date" className="mb-1 block text-xs font-semibold text-slate-700">
                          التاريخ
                        </label>
                        <input
                          id="tx-date"
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                          className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr"
                        />
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-xs space-y-1 text-emerald-950">
                    <div className="flex items-center justify-between">
                      <span>الأسهم المجانية التي ستُضاف (بتكلفة 0 ر.س):</span>
                      <SharesDisplay shares={computedBonusShares} className="font-bold text-[#0F5132]" />
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>إجمالي أسهمك بعد المنحة:</span>
                      <SharesDisplay shares={ownedSelectedShares + computedBonusShares} className="font-semibold" />
                    </div>
                    <p className="text-[11px] text-emerald-900/80 pt-1">
                      تُضاف المنحة كأسهم مجانية وتخفض متوسط تكلفتك الفعلي دون خصم ريال واحد من مالك الخاص أو رصيد أرباحك النقدية.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="split-factor" className="mb-1 block text-xs font-semibold text-slate-700">
                        معامل التجزئة (مثال: 10 لتجزئة 10:1)
                      </label>
                      <input
                        id="split-factor"
                        type="number"
                        step="any"
                        min="0.1"
                        value={splitFactorStr}
                        onChange={(e) => setSplitFactorStr(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr"
                      />
                    </div>
                    <div>
                      <label htmlFor="tx-date" className="mb-1 block text-xs font-semibold text-slate-700">
                        تاريخ التجزئة
                      </label>
                      <input
                        id="tx-date"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[10, 5, 2].map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setSplitFactorStr(String(f))}
                        className="min-h-[30px] rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-mono font-semibold text-slate-700 hover:border-[#0F5132]"
                      >
                        تجزئة {f}:1
                      </button>
                    ))}
                  </div>
                  <div className="rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">الكمية قبل ← بعد التجزئة:</span>
                      <span className="font-semibold text-slate-950">
                        <SharesDisplay shares={ownedSelectedShares} /> ←{' '}
                        <SharesDisplay
                          shares={ownedSelectedShares * (splitFactorNum > 0 ? splitFactorNum : 1)}
                          className="text-[#0F5132]"
                        />
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      تُضرب أسهمك الشخصية وأسهمك المجانية بنفس النسبة مع بقاء تكلفتك المدفوعة ثابتة تماماً.
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="tx-shares" className="mb-1 block text-xs font-semibold text-slate-700">
                  عدد الأسهم
                </label>
                <input
                  id="tx-shares"
                  type="number"
                  step="any"
                  min="0"
                  value={sharesStr}
                  onChange={(e) => setSharesStr(e.target.value)}
                  placeholder="مثال: 50"
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-price" className="mb-1 block text-xs font-semibold text-slate-700">
                  سعر السهم ({activeCurrency === 'USD' ? '$' : 'ر.س'})
                </label>
                <input
                  id="tx-price"
                  type="number"
                  step="any"
                  min="0"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  placeholder="مثال: 28.5"
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-date" className="mb-1 block text-xs font-semibold text-slate-700">
                  تاريخ العملية
                </label>
                <input
                  id="tx-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-mono num-ltr focus:border-[#0F5132] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Funding Source Selector (THE CORE FREE-SHARES INNOVATION) */}
          {txType === 'buy' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">مصدر تمويل شراء الأسهم</span>
                <span className="text-xs text-slate-500">
                  رصيد الأرباح المتاح:{' '}
                  <Money value={availableProfitPoolSar} className="font-bold text-[#0F5132]" />
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setFundingSource('capital')}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-right transition-colors ${
                    fundingSource === 'capital'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-stone-200 bg-white text-slate-800 hover:bg-stone-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <Wallet className="h-3.5 w-3.5" />
                    <span>من مالي الخاص</span>
                  </span>
                  <span
                    className={`text-[11px] leading-snug ${
                      fundingSource === 'capital' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    يُضاف إلى التكلفة الفعلية من جيبك
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFundingSource('profits')}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-right transition-colors ${
                    fundingSource === 'profits'
                      ? 'border-[#0F5132] bg-[#0F5132] text-white'
                      : 'border-stone-200 bg-white text-slate-800 hover:bg-emerald-50/50'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <Gift className="h-3.5 w-3.5" />
                    <span>من أرباح الأسهم</span>
                  </span>
                  <span
                    className={`text-[11px] leading-snug ${
                      fundingSource === 'profits' ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    أسهم مجانية بتكلفة 0 ر.س وتُضاف قيمتها السوقية
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFundingSource('mixed')}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-right transition-colors ${
                    fundingSource === 'mixed'
                      ? 'border-emerald-900 bg-emerald-950 text-white'
                      : 'border-stone-200 bg-white text-slate-800 hover:bg-stone-50'
                  }`}
                >
                  <span className="text-xs font-bold">تمويل مختلط</span>
                  <span
                    className={`text-[11px] leading-snug ${
                      fundingSource === 'mixed' ? 'text-emerald-200' : 'text-slate-500'
                    }`}
                  >
                    جزء من الأرباح + جزء من مالك الخاص
                  </span>
                </button>
              </div>

              {fundingSource === 'mixed' && (
                <div>
                  <label htmlFor="mixed-profit-amount" className="mb-1 block text-xs font-medium text-slate-700">
                    المبلغ المموّل من رصيد الأرباح (ر.س)
                  </label>
                  <input
                    id="mixed-profit-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={customProfitSarStr}
                    onChange={(e) => setCustomProfitSarStr(e.target.value)}
                    placeholder="أدخل المبلغ المأخوذ من الأرباح"
                    className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr"
                  />
                </div>
              )}

              {/* Real-time Accounting Impact Summary */}
              {buyPreview.totalAmountSar > 0 && (
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">القيمة السوقية المضافة للمحفظة:</span>
                    <Money
                      value={buyPreview.totalAmountSar}
                      showPlus
                      className="font-bold text-slate-950"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">ما يُضاف إلى تكلفتك من مالك الخاص:</span>
                    <Money
                      value={buyPreview.capitalFundedAmountSar}
                      className={`font-bold ${
                        buyPreview.capitalFundedAmountSar === 0 ? 'text-[#0F5132]' : 'text-slate-900'
                      }`}
                    />
                  </div>
                  {buyPreview.profitFundedShares > 0 && (
                    <div className="flex items-center justify-between border-t border-stone-200 pt-1.5 text-[#0F5132] font-semibold">
                      <span>الأسهم المجانية المكتسبة من الأرباح:</span>
                      <span>
                        <SharesDisplay shares={buyPreview.profitFundedShares} /> مجاني
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Optional Note */}
          <div>
            <label htmlFor="tx-note" className="mb-1 block text-xs font-semibold text-slate-700">
              ملاحظة استثمارية (اختياري)
            </label>
            <input
              id="tx-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: إعادة استثمار أرباح الربع الثاني لبناء دخل سلبي"
              className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
            />
          </div>

          {formError && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-stone-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-stone-50"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-[#0F5132] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3D26]"
            >
              {txType === 'dividend'
                ? 'حفظ الأرباح في الرصيد'
                : txType === 'bonus'
                ? 'إضافة أسهم المنحة المجانية'
                : txType === 'split'
                ? 'تطبيق تجزئة السهم'
                : txType === 'sell'
                ? 'تأكيد عملية البيع'
                : fundingSource === 'profits'
                ? 'إضافة الأسهم المجانية للمحفظة'
                : 'حفظ عملية الشراء'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
