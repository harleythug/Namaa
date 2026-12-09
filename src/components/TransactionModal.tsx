import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Gift, Loader2, Wallet, X } from 'lucide-react';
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
import {
  canonicalSymbolKey,
  compareSymbolsByCompanyNumber,
  computeBuySplit,
  extractAutoLookupCode,
  formatSar,
  formatShares,
  normalizeArabicDigits,
  stripTadawulSuffix,
  toSar,
} from '../utils/portfolioMath';
import { lookupStockByQuery } from '../services/api';
import { parseArabicNumber } from '../utils/dividendAnnouncements';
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
  const [stockMode, setStockMode] = useState<'existing' | 'new'>('new');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('');

  // New stock fields
  const [lookupInput, setLookupInput] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupSuccess, setLookupSuccess] = useState(false);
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

  const lookupRequestIdRef = useRef(0);
  const lastLookedUpQueryRef = useRef('');

  const sortedAssets = useMemo(
    () => [...assets].sort((a, b) => compareSymbolsByCompanyNumber(a.symbol, b.symbol)),
    [assets]
  );

  const resetNewStockFields = useCallback(() => {
    setLookupInput('');
    setIsLookingUp(false);
    setLookupSuccess(false);
    setLookupFeedback(null);
    setNewSymbol('');
    setNewName('');
    setNewSector('');
    setNewMarket('TADAWUL');
    setNewCurrency('SAR');
    setNewYield('');
    setNewZakatStatus('company_pays');
    setNewZakatNote('');
    setNewPurification(0);
    setNewDividendMonths([]);
    lastLookedUpQueryRef.current = '';
    lookupRequestIdRef.current += 1;
  }, []);

  const populateFormFromAsset = useCallback((asset: StockAsset, actionLabel: string) => {
    const cleanSym = stripTadawulSuffix(asset.symbol);
    setStockMode('new');
    setSelectedSymbol(asset.symbol);
    setLookupInput(cleanSym);
    lastLookedUpQueryRef.current = cleanSym.toUpperCase();
    setNewSymbol(cleanSym);
    setNewName(asset.name);
    setNewSector(asset.sector);
    setNewMarket(asset.market);
    setNewCurrency(asset.currency);
    setNewYield(String(asset.dividendYieldPercent ?? 0));
    setNewZakatStatus(asset.zakatStatus ?? (asset.market === 'TADAWUL' ? 'company_pays' : 'investor_pays'));
    setNewZakatNote(asset.zakatNote ?? '');
    setNewPurification(asset.purificationRatioPercent ?? 0);
    setNewDividendMonths(asset.dividendMonths ?? []);
    setPriceStr(String(asset.currentPrice));
    setLookupSuccess(true);
    setLookupFeedback(actionLabel);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setTxType(initialType);
    setFormError(null);
    resetNewStockFields();
    setDate(new Date().toISOString().slice(0, 10));
    setNote('');
    setSharesStr('');
    setDividendAmountStr('');
    setBonusInputMode('shares');
    setBonusRatioNew('1');
    setBonusRatioPer('4');
    setSplitFactorStr('10');

    // 1) Opened from Watchlist "شراء وإضافة للمحفظة"
    if (prefillWatchlistItem) {
      const existing = sortedAssets.find(
        (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(prefillWatchlistItem.symbol)
      );
      if (existing) {
        populateFormFromAsset(
          existing,
          `تم تعبئة بيانات ${existing.name} (${stripTadawulSuffix(existing.symbol)}) بسعرها الحالي.`
        );
      } else {
        const cleanSym = stripTadawulSuffix(prefillWatchlistItem.symbol);
        setStockMode('new');
        setSelectedSymbol('');
        setLookupInput(cleanSym);
        lastLookedUpQueryRef.current = cleanSym.toUpperCase();
        setNewSymbol(cleanSym);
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
        setLookupSuccess(true);
        setLookupFeedback(`تم تحويل ${prefillWatchlistItem.name} من قائمة المتابعة بسعره الحالي.`);
      }
    } else if (initialSymbol) {
      // 2) Opened from a specific company row button (شراء / بيع) — same new-operation form pre-filled with that company
      const matched = sortedAssets.find(
        (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(initialSymbol)
      );
      if (matched) {
        const cleanSym = stripTadawulSuffix(matched.symbol);
        populateFormFromAsset(
          matched,
          initialType === 'sell'
            ? `تم تحديد ${matched.name} (${cleanSym}) — أدخل عدد الأسهم وسعر البيع.`
            : `تم تحديد ${matched.name} (${cleanSym}) بنفس نموذج الشراء الجديد — أدخل عدد الأسهم لإتمام الشراء.`
        );
      } else {
        setStockMode('new');
        setSelectedSymbol('');
        setPriceStr('');
      }
    } else {
      // 3) Any new operation starts completely empty — user enters the 4-digit symbol to auto-import company data
      setStockMode('new');
      setSelectedSymbol('');
      setPriceStr('');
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
    sortedAssets,
    availableProfitPoolSar,
    resetNewStockFields,
    populateFormFromAsset,
  ]);

  const performSmartLookup = useCallback(async (rawQuery: string) => {
    const query = normalizeArabicDigits(rawQuery).trim();
    if (!query) return;

    const normalizedKey = query.toUpperCase();
    lastLookedUpQueryRef.current = normalizedKey;
    const reqId = ++lookupRequestIdRef.current;

    setIsLookingUp(true);
    setLookupSuccess(false);
    setLookupFeedback(null);

    try {
      const result = await lookupStockByQuery(query);
      if (reqId !== lookupRequestIdRef.current) return;

      const cleanReturnedSymbol = stripTadawulSuffix(result.symbol);
      setNewSymbol(cleanReturnedSymbol);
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
      setLookupSuccess(true);
      const zakatLabel =
        result.zakatStatus === 'company_pays'
          ? 'ملاحظة الزكاة: الشركة تدفع الزكاة.'
          : 'ملاحظة الزكاة: الشركة لا تدفع الزكاة.';
      setLookupFeedback(
        `تم جلب سعر ${result.name} (${cleanReturnedSymbol}) تلقائياً: ${result.currentPrice} ${
          result.currency === 'USD' ? '$' : 'ر.س'
        } من ${result.sourceName}. ${zakatLabel} ${result.zakatNote}`
      );
    } catch (err) {
      if (reqId !== lookupRequestIdRef.current) return;
      setLookupSuccess(false);
      setLookupFeedback(err instanceof Error ? err.message : 'تعذر البحث عن السهم حالياً.');
    } finally {
      if (reqId === lookupRequestIdRef.current) {
        setIsLookingUp(false);
      }
    }
  }, []);

  // Automatic lookup for non-numeric queries (e.g., US tickers like AAPL or Arabic company names) after a short pause
  useEffect(() => {
    if (!isOpen || stockMode !== 'new') return;
    const trimmed = normalizeArabicDigits(lookupInput).trim();
    if (!trimmed) return;

    // 4-digit Tadawul company numbers are triggered immediately inside onChange; skip debounce for digits-only input
    if (/^\d+$/.test(trimmed)) return;
    if (trimmed.length < 2) return;
    if (trimmed.toUpperCase() === lastLookedUpQueryRef.current) return;

    const timer = window.setTimeout(() => {
      void performSmartLookup(trimmed);
    }, 650);

    return () => window.clearTimeout(timer);
  }, [isOpen, stockMode, lookupInput, performSmartLookup]);

  const activeAsset = useMemo(() => {
    if (stockMode === 'existing') {
      return sortedAssets.find((a) => a.symbol === selectedSymbol) ?? null;
    }
    const cleanNew = newSymbol.trim();
    if (!cleanNew) return null;
    return (
      sortedAssets.find((a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(cleanNew)) ??
      null
    );
  }, [stockMode, sortedAssets, selectedSymbol, newSymbol]);

  const activeCurrency: CurrencyCode =
    stockMode === 'existing' ? activeAsset?.currency ?? 'SAR' : newCurrency;

  const sharesNum = Math.max(0, parseArabicNumber(sharesStr));
  const priceNum = Math.max(0, parseArabicNumber(priceStr));
  const customProfitNum = Math.max(0, parseArabicNumber(customProfitSarStr));
  const activeSymbolKey = stockMode === 'existing' ? selectedSymbol : newSymbol;
  const ownedSelectedShares =
    holdingSharesBySymbol[activeSymbolKey.trim().toUpperCase()] ??
    holdingSharesBySymbol[canonicalSymbolKey(activeSymbolKey)] ??
    0;
  const splitFactorNum = Math.max(0, parseArabicNumber(splitFactorStr));
  const computedBonusShares = useMemo(() => {
    if (bonusInputMode === 'shares') return sharesNum;
    const n = Math.max(0, parseArabicNumber(bonusRatioNew));
    const per = Math.max(0, parseArabicNumber(bonusRatioPer));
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
    const asset = sortedAssets.find((a) => a.symbol === sym);
    if (asset) {
      setPriceStr(String(asset.currentPrice));
    }
  };

  const handleLookupInputChange = (rawValue: string) => {
    setLookupInput(rawValue);
    setLookupSuccess(false);

    const normalized = normalizeArabicDigits(rawValue).trim().replace(/\.sr$/i, '');
    if (/^[0-9A-Za-z.]{1,8}$/.test(normalized)) {
      setNewSymbol(normalized.toUpperCase());
    }

    const fourDigitCode = extractAutoLookupCode(rawValue);
    if (fourDigitCode && fourDigitCode !== lastLookedUpQueryRef.current) {
      // Immediately pre-fill local metadata if the stock already exists, then refresh live market price
      const existing = sortedAssets.find(
        (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(fourDigitCode)
      );
      if (existing) {
        setSelectedSymbol(existing.symbol);
        setNewSymbol(stripTadawulSuffix(existing.symbol));
        setNewName(existing.name);
        setNewSector(existing.sector);
        setNewMarket(existing.market);
        setNewCurrency(existing.currency);
        setNewYield(String(existing.dividendYieldPercent ?? 0));
        setPriceStr(String(existing.currentPrice));
      }
      void performSmartLookup(fourDigitCode);
    } else if (!rawValue.trim()) {
      lastLookedUpQueryRef.current = '';
      setSelectedSymbol('');
      setNewSymbol('');
      setNewName('');
      setNewSector('');
      setPriceStr('');
      setLookupFeedback(null);
    }
  };

  const handlePickCatalog = (item: (typeof POPULAR_STOCKS_CATALOG)[number]) => {
    const existing = sortedAssets.find(
      (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(item.symbol)
    );
    if (existing) {
      populateFormFromAsset(
        existing,
        `تم اختيار ${existing.name} (${stripTadawulSuffix(existing.symbol)}) المسجل مسبقاً في محفظتك.`
      );
      return;
    }
    const cleanSym = stripTadawulSuffix(item.symbol);
    setLookupInput(cleanSym);
    lastLookedUpQueryRef.current = cleanSym.toUpperCase();
    setNewSymbol(cleanSym);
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
    setLookupSuccess(true);
    setLookupFeedback(
      `تم تعبئة بيانات ${item.name} — ${
        item.zakatStatus === 'company_pays' ? 'الشركة تدفع الزكاة.' : 'الشركة لا تدفع الزكاة.'
      }`
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    let targetSymbol = selectedSymbol.trim().toUpperCase();
    let createdAsset: StockAsset | undefined;

    if (stockMode === 'new') {
      const cleanSym = stripTadawulSuffix(newSymbol || lookupInput);
      const cleanName = newName.trim();
      if (!cleanSym) {
        setFormError('يرجى إدخال رمز الشركة (4 أرقام للسوق السعودي) لاستيراد بياناتها تلقائياً.');
        return;
      }

      const matchedExisting = assets.find(
        (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(cleanSym)
      );
      targetSymbol = matchedExisting ? matchedExisting.symbol : cleanSym;

      if (txType === 'buy' || (txType === 'dividend' && !matchedExisting)) {
        if (!cleanName && !matchedExisting) {
          setFormError('يرجى إدخال رمز السهم واسم الشركة (أو انتظار استيرادها تلقائياً عند الرقم الرابع).');
          return;
        }
        if (txType === 'buy' && priceNum <= 0) {
          setFormError('يرجى إدخال سعر شراء صالح أكبر من الصفر.');
          return;
        }
        if (!matchedExisting) {
          createdAsset = {
            symbol: cleanSym,
            name: cleanName || cleanSym,
            sector: newSector.trim() || 'السوق السعودي',
            market: newMarket,
            currency: newCurrency,
            currentPrice: priceNum > 0 ? priceNum : 1,
            changePercent: 0,
            dividendYieldPercent: Math.max(0, parseArabicNumber(newYield)),
            priceSource: priceNum > 0 ? 'سعر السوق / الشراء' : 'تقديري',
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
      }
    } else {
      if (!targetSymbol) {
        setFormError('يرجى اختيار الشركة المسجلة في المحفظة.');
        return;
      }
    }

    if (txType === 'dividend') {
      const amount = parseArabicNumber(dividendAmountStr);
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
        newAsset: createdAsset,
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
      const owned =
        holdingSharesBySymbol[targetSymbol] ??
        holdingSharesBySymbol[canonicalSymbolKey(targetSymbol)] ??
        0;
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

        <form onSubmit={handleSubmit} noValidate className="space-y-5 p-5">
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
              <label
                htmlFor={stockMode === 'existing' ? 'stock-select' : 'smart-lookup'}
                className="text-xs font-semibold text-slate-700"
              >
                الشركة / السهم
              </label>
              {sortedAssets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (stockMode === 'existing') {
                      setStockMode('new');
                      resetNewStockFields();
                      setSelectedSymbol('');
                      setPriceStr('');
                    } else {
                      setStockMode('existing');
                      const sym = selectedSymbol || sortedAssets[0].symbol;
                      setSelectedSymbol(sym);
                      const asset = sortedAssets.find((a) => a.symbol === sym);
                      if (asset) setPriceStr(String(asset.currentPrice));
                    }
                  }}
                  className="text-xs font-semibold text-[#0F5132] hover:underline"
                >
                  {stockMode === 'existing' ? '+ إدخال برقم الشركة' : 'اختيار من شركاتي الحالية'}
                </button>
              )}
            </div>

            {stockMode === 'existing' && sortedAssets.length > 0 ? (
              <select
                id="stock-select"
                value={selectedSymbol}
                onChange={(e) => handleSelectExisting(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#0F5132] focus:outline-none"
              >
                {sortedAssets.map((asset) => (
                  <option key={asset.symbol} value={asset.symbol}>
                    {asset.symbol.replace('.SR', '')} — {asset.name} ({formatSar(asset.currentPrice)}{' '}
                    {asset.currency === 'USD' ? '$' : 'ر.س'})
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                {/* Auto Lookup on 4th Digit */}
                <div className="space-y-1.5">
                  <label htmlFor="smart-lookup" className="block text-xs font-medium text-slate-700">
                    رقم الشركة (يُجلب السعر وبيانات الشركة تلقائياً فور اكتمال الرقم الرابع)
                  </label>
                  <div className="relative">
                    <input
                      id="smart-lookup"
                      type="text"
                      inputMode="text"
                      value={lookupInput}
                      onChange={(e) => handleLookupInputChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && lookupInput.trim()) {
                          e.preventDefault();
                          void performSmartLookup(lookupInput);
                        }
                      }}
                      placeholder="اكتب رقم الشركة من 4 أرقام مثل: 2010 أو 2222 أو AAPL"
                      className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
                    />
                    <div
                      aria-live="polite"
                      className="pointer-events-none absolute left-3 top-1/2 flex -translate-y-1/2 items-center"
                    >
                      {isLookingUp ? (
                        <Loader2
                          aria-label="جاري جلب السعر تلقائياً"
                          className="h-4 w-4 animate-spin text-[#0F5132]"
                        />
                      ) : lookupSuccess ? (
                        <CheckCircle2
                          aria-label="تم جلب السعر تلقائياً"
                          className="h-4 w-4 text-[#0F5132]"
                        />
                      ) : null}
                    </div>
                  </div>
                  {isLookingUp && (
                    <p className="text-xs font-medium text-slate-600">
                      جاري جلب السعر وبيانات الشركة تلقائياً...
                    </p>
                  )}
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
                      onChange={(e) => {
                        const val = e.target.value.replace(/\.sr$/i, '');
                        setNewSymbol(val);
                        const fourDigit = extractAutoLookupCode(val);
                        if (fourDigit && fourDigit !== lastLookedUpQueryRef.current) {
                          setLookupInput(fourDigit);
                          void performSmartLookup(fourDigit);
                        }
                      }}
                      placeholder="مثال: 2010 أو AAPL"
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
                  <div className={txType === 'buy' ? 'grid grid-cols-2 gap-2' : ''}>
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
                    {txType === 'buy' && (
                      <div>
                        <label htmlFor="new-yield" className="mb-1 block text-xs font-medium text-slate-700">
                          العائد % (اختياري)
                        </label>
                        <input
                          id="new-yield"
                          type="text"
                          inputMode="decimal"
                          value={newYield}
                          onChange={(e) => setNewYield(e.target.value)}
                          placeholder="اختياري"
                          className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-white px-2 text-sm font-mono num-ltr"
                        />
                      </div>
                    )}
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
                  step="any"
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
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="tx-shares" className="block text-xs font-semibold text-slate-700">
                    عدد الأسهم
                  </label>
                  {txType === 'sell' && ownedSelectedShares > 0 && (
                    <span className="text-[11px] font-medium text-slate-500">
                      المملوك:{' '}
                      <strong className="font-mono text-slate-800 num-ltr">
                        {formatShares(ownedSelectedShares)}
                      </strong>
                    </span>
                  )}
                </div>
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
                    step="any"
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
