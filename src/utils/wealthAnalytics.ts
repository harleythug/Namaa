import type {
  HoldingPosition,
  PortfolioSummary,
  StockAsset,
  ZakatSettings,
  ZakatStatus,
} from '../types/portfolio';

export const ARABIC_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export interface ZakatHoldingBreakdown {
  symbol: string;
  name: string;
  market: StockAsset['market'];
  sector: string;
  marketValueSar: number;
  zakatStatus: ZakatStatus;
  zakatNote: string;
  isExcludedBySetting: boolean;
  zakatableBaseSar: number;
  zakatDueSar: number;
  purificationRatioPercent: number;
  estimatedAnnualDividendSar: number;
  purificationDueSar: number;
}

export interface PortfolioZakatReport {
  items: ZakatHoldingBreakdown[];
  totalPortfolioMarketValueSar: number;
  companyPaidCount: number;
  investorPaidCount: number;
  unknownCount: number;
  excludedMarketValueSar: number;
  zakatableBaseTotalSar: number;
  totalZakatDueSar: number;
  totalPurificationDueSar: number;
  combinedObligationSar: number;
}

/**
 * Resolves a sensible default Zakat status & note when an asset has not yet been
 * explicitly researched online or overridden by the investor.
 */
export function resolveDefaultZakatInfo(asset: StockAsset): {
  zakatStatus: ZakatStatus;
  zakatNote: string;
  purificationRatioPercent: number;
} {
  if (asset.zakatStatus && asset.zakatNote) {
    return {
      zakatStatus: asset.zakatStatus,
      zakatNote: asset.zakatNote,
      purificationRatioPercent: Math.max(0, asset.purificationRatioPercent ?? 0),
    };
  }

  if (asset.market === 'TADAWUL' || asset.symbol.toUpperCase().endsWith('.SR')) {
    return {
      zakatStatus: asset.zakatStatus ?? 'company_pays',
      zakatNote:
        asset.zakatNote ||
        'شركة مساهمة سعودية مدرجة في تداول — تدفع الزكاة لهيئة الزكاة والضريبة والجمارك (يُنصح بالفحص للتأكد من آخر القوائم).',
      purificationRatioPercent: Math.max(0, asset.purificationRatioPercent ?? 0),
    };
  }

  return {
    zakatStatus: asset.zakatStatus ?? 'investor_pays',
    zakatNote:
      asset.zakatNote ||
      'شركة / صندوق أجنبي خارج السوق السعودي — الشركة لا تدفع الزكاة نيابةً عن المساهمين، ويلزم المستثمر حساب زكاتها.',
    purificationRatioPercent: Math.max(0, asset.purificationRatioPercent ?? 0),
  };
}

/**
 * Calculates personal Islamic Zakat & Shariah dividend purification for every holding.
 * Strictly honors `settings.excludeCompanyPaidZakat`:
 * - When true, holdings with `zakatStatus === 'company_pays'` have 0 SAR personal Zakat due
 *   and are clearly flagged as excluded by user setting while still displaying their status note.
 * - When false, all holdings are included in the personal Zakat estimate.
 */
export function calculatePortfolioZakat(
  summary: PortfolioSummary,
  settings: ZakatSettings
): PortfolioZakatReport {
  const ZAKAT_RATE = 0.025; // 2.5% Hijri annual Zakat rate
  const LONG_TERM_ZAKATABLE_POOL_FACTOR = 0.25; // Standard conservative ~25% net zakatable assets ratio for long-term investors

  const items: ZakatHoldingBreakdown[] = [];
  let companyPaidCount = 0;
  let investorPaidCount = 0;
  let unknownCount = 0;
  let excludedMarketValueSar = 0;
  let zakatableBaseTotalSar = 0;
  let totalZakatDueSar = 0;
  let totalPurificationDueSar = 0;

  for (const holding of summary.holdings) {
    const resolved = resolveDefaultZakatInfo(holding.asset);
    if (resolved.zakatStatus === 'company_pays') companyPaidCount++;
    else if (resolved.zakatStatus === 'investor_pays') investorPaidCount++;
    else unknownCount++;

    const isExcludedBySetting =
      settings.excludeCompanyPaidZakat && resolved.zakatStatus === 'company_pays';

    const poolFactor =
      settings.zakatBasis === 'full_market_value' ? 1 : LONG_TERM_ZAKATABLE_POOL_FACTOR;

    const zakatableBaseSar = isExcludedBySetting
      ? 0
      : round2(holding.marketValueSar * poolFactor);

    const zakatDueSar = isExcludedBySetting ? 0 : round2(zakatableBaseSar * ZAKAT_RATE);

    if (isExcludedBySetting) {
      excludedMarketValueSar += holding.marketValueSar;
    }

    const estimatedAnnualDividendSar = round2(
      holding.marketValueSar * (Math.max(0, holding.asset.dividendYieldPercent || 0) / 100)
    );
    const purificationDueSar = round2(
      estimatedAnnualDividendSar * (resolved.purificationRatioPercent / 100)
    );

    zakatableBaseTotalSar += zakatableBaseSar;
    totalZakatDueSar += zakatDueSar;
    totalPurificationDueSar += purificationDueSar;

    items.push({
      symbol: holding.asset.symbol,
      name: holding.asset.name,
      market: holding.asset.market,
      sector: holding.asset.sector,
      marketValueSar: round2(holding.marketValueSar),
      zakatStatus: resolved.zakatStatus,
      zakatNote: resolved.zakatNote,
      isExcludedBySetting,
      zakatableBaseSar,
      zakatDueSar,
      purificationRatioPercent: resolved.purificationRatioPercent,
      estimatedAnnualDividendSar,
      purificationDueSar,
    });
  }

  return {
    items,
    totalPortfolioMarketValueSar: round2(summary.totalMarketValueSar),
    companyPaidCount,
    investorPaidCount,
    unknownCount,
    excludedMarketValueSar: round2(excludedMarketValueSar),
    zakatableBaseTotalSar: round2(zakatableBaseTotalSar),
    totalZakatDueSar: round2(totalZakatDueSar),
    totalPurificationDueSar: round2(totalPurificationDueSar),
    combinedObligationSar: round2(totalZakatDueSar + totalPurificationDueSar),
  };
}

export interface MonthlyDividendPayoutItem {
  symbol: string;
  name: string;
  estimatedPayoutSar: number;
  dividendYieldPercent: number;
}

export interface DividendCalendarMonth {
  monthIndex: number; // 1..12
  monthName: string;
  totalEstimatedSar: number;
  isCurrentMonth: boolean;
  isUpcoming: boolean;
  payouts: MonthlyDividendPayoutItem[];
}

export interface DividendCalendarReport {
  months: DividendCalendarMonth[];
  annualTotalSar: number;
  monthlyAverageSar: number;
  nextPayoutMonth: DividendCalendarMonth | null;
  peakMonth: DividendCalendarMonth | null;
}

const KNOWN_DIVIDEND_MONTHS: Record<string, number[]> = {
  '2222.SR': [3, 6, 9, 12],
  '7010.SR': [3, 6, 9, 12],
  '4190.SR': [3, 6, 9, 12],
  '1150.SR': [3, 6, 9, 12],
  '1120.SR': [4, 10],
  '1180.SR': [4, 10],
  '2010.SR': [4, 10],
  '2280.SR': [5],
  '5110.SR': [5],
  '4013.SR': [3, 6, 9, 12],
  AAPL: [2, 5, 8, 11],
  MSFT: [3, 6, 9, 12],
  SCHD: [3, 6, 9, 12],
};

export function resolveDividendMonths(asset: StockAsset): number[] {
  if (Array.isArray(asset.dividendMonths) && asset.dividendMonths.length > 0) {
    return Array.from(
      new Set(
        asset.dividendMonths
          .map((m) => Math.trunc(m))
          .filter((m) => m >= 1 && m <= 12)
      )
    ).sort((a, b) => a - b);
  }
  const sym = asset.symbol.toUpperCase();
  if (KNOWN_DIVIDEND_MONTHS[sym]) {
    return KNOWN_DIVIDEND_MONTHS[sym];
  }
  if ((asset.dividendYieldPercent || 0) <= 0) {
    return [];
  }
  return asset.market === 'US' ? [3, 6, 9, 12] : [4, 10];
}

/**
 * Builds a 12-month expected cash dividend calendar based on current holdings,
 * estimated dividend yields, and each company's distribution schedule.
 */
export function buildDividendCalendar(
  summary: PortfolioSummary,
  referenceDate: Date = new Date()
): DividendCalendarReport {
  const currentMonth = referenceDate.getMonth() + 1; // 1..12

  const months: DividendCalendarMonth[] = ARABIC_MONTH_NAMES.map((monthName, idx) => ({
    monthIndex: idx + 1,
    monthName,
    totalEstimatedSar: 0,
    isCurrentMonth: idx + 1 === currentMonth,
    isUpcoming: idx + 1 >= currentMonth,
    payouts: [],
  }));

  for (const holding of summary.holdings) {
    const yieldPct = Math.max(0, holding.asset.dividendYieldPercent || 0);
    if (yieldPct <= 0 || holding.marketValueSar <= 0) continue;

    const schedule = resolveDividendMonths(holding.asset);
    if (schedule.length === 0) continue;

    const annualSar = holding.marketValueSar * (yieldPct / 100);
    const perPayoutSar = round2(annualSar / schedule.length);

    for (const m of schedule) {
      const target = months[m - 1];
      if (!target) continue;
      target.payouts.push({
        symbol: holding.asset.symbol,
        name: holding.asset.name,
        estimatedPayoutSar: perPayoutSar,
        dividendYieldPercent: yieldPct,
      });
      target.totalEstimatedSar = round2(target.totalEstimatedSar + perPayoutSar);
    }
  }

  for (const m of months) {
    m.payouts.sort((a, b) => b.estimatedPayoutSar - a.estimatedPayoutSar);
  }

  const annualTotalSar = round2(months.reduce((acc, m) => acc + m.totalEstimatedSar, 0));
  const monthlyAverageSar = round2(annualTotalSar / 12);

  // Find next month with payouts starting from currentMonth wrapping around the year
  let nextPayoutMonth: DividendCalendarMonth | null = null;
  for (let offset = 0; offset < 12; offset++) {
    const idx = (currentMonth - 1 + offset) % 12;
    if (months[idx].totalEstimatedSar > 0) {
      nextPayoutMonth = months[idx];
      break;
    }
  }

  const peakMonth =
    months.reduce<DividendCalendarMonth | null>(
      (best, m) => (m.totalEstimatedSar > (best?.totalEstimatedSar ?? 0) ? m : best),
      null
    );

  return {
    months,
    annualTotalSar,
    monthlyAverageSar,
    nextPayoutMonth,
    peakMonth,
  };
}

export interface SectorAllocationItem {
  sector: string;
  marketValueSar: number;
  weightPercent: number;
  holdingsCount: number;
  isConcentrated: boolean;
}

export interface ConcentrationAlert {
  id: string;
  severity: 'info' | 'warning';
  title: string;
  detail: string;
}

export interface ConcentrationReport {
  sectors: SectorAllocationItem[];
  alerts: ConcentrationAlert[];
  diversificationScore: number; // 0..100
  topHoldingWeightPercent: number;
  topSectorWeightPercent: number;
}

/**
 * Analyzes sector and single-stock concentration to gently alert long-term investors
 * when a single holding exceeds 25% or a single sector exceeds 40%.
 */
export function analyzeConcentration(summary: PortfolioSummary): ConcentrationReport {
  const sectorMap = new Map<string, { value: number; count: number }>();

  for (const h of summary.holdings) {
    const sector = h.asset.sector?.trim() || 'عام';
    const prev = sectorMap.get(sector) ?? { value: 0, count: 0 };
    sectorMap.set(sector, {
      value: prev.value + h.marketValueSar,
      count: prev.count + 1,
    });
  }

  const total = summary.totalMarketValueSar;
  const sectors: SectorAllocationItem[] = Array.from(sectorMap.entries())
    .map(([sector, data]) => {
      const weightPercent = total > 0 ? round2((data.value / total) * 100) : 0;
      return {
        sector,
        marketValueSar: round2(data.value),
        weightPercent,
        holdingsCount: data.count,
        isConcentrated: weightPercent > 40,
      };
    })
    .sort((a, b) => b.marketValueSar - a.marketValueSar);

  const alerts: ConcentrationAlert[] = [];

  for (const h of summary.holdings) {
    if (h.weightPercent > 25 && summary.holdings.length > 1) {
      alerts.push({
        id: `stock-${h.asset.symbol}`,
        severity: 'warning',
        title: `تركّز مرتفع في سهم ${h.asset.name}`,
        detail: `يمثل السهم ${h.weightPercent.toFixed(1)}% من إجمالي المحفظة (الحد الصحي الموصى به للمستثمر طويل المدى أقل من 25%). يُفضّل توجيه الأرباح القادمة لأسهم أخرى بدون الحاجة للبيع.`,
      });
    }
  }

  for (const s of sectors) {
    if (s.weightPercent > 40 && sectors.length > 1) {
      alerts.push({
        id: `sector-${s.sector}`,
        severity: 'warning',
        title: `تركّز قطاعي في قطاع ${s.sector}`,
        detail: `يستحوذ قطاع ${s.sector} على ${s.weightPercent.toFixed(1)}% من المحفظة (أعلى من 40%). يمكنك تعزيز قطاعات أخرى تدريجياً من أرباحك النقدية.`,
      });
    }
  }

  if (summary.holdings.length > 0 && summary.holdings.length < 4) {
    alerts.push({
      id: 'holdings-count',
      severity: 'info',
      title: 'فرصة لزيادة التنويع التدريجي',
      detail: `تحتوي محفظتك حالياً على ${summary.holdings.length} شركات فقط. إعادة استثمار التوزيعات في شركة جديدة عالية الجودة يرفع الأمان ويصنع لك أسهماً مجانية بتكلفة صفرية.`,
    });
  }

  const topHoldingWeightPercent = summary.holdings[0]?.weightPercent ?? 0;
  const topSectorWeightPercent = sectors[0]?.weightPercent ?? 0;

  // Herfindahl-Hirschman inspired diversification score (0..100)
  let diversificationScore = 0;
  if (summary.holdings.length > 0 && total > 0) {
    const hhi = summary.holdings.reduce((sum, h) => {
      const w = h.marketValueSar / total;
      return sum + w * w;
    }, 0);
    const sectorHhi = sectors.reduce((sum, s) => {
      const w = s.marketValueSar / total;
      return sum + w * w;
    }, 0);
    const rawScore = (1 - (hhi * 0.6 + sectorHhi * 0.4)) * 120;
    diversificationScore = Math.max(15, Math.min(100, Math.round(rawScore)));
  }

  return {
    sectors,
    alerts,
    diversificationScore,
    topHoldingWeightPercent: round2(topHoldingWeightPercent),
    topSectorWeightPercent: round2(topSectorWeightPercent),
  };
}

export type RebalanceStrategy = 'balanced_weight' | 'income_boost' | 'lower_cost';

export interface RebalanceRecommendation {
  holding: HoldingPosition;
  currentWeightPercent: number;
  targetWeightPercent: number;
  projectedWeightPercent: number;
  allocatedBudgetSar: number;
  estimatedFreeShares: number;
  estimatedExtraAnnualDividendSar: number;
  reason: string;
}

export interface ProfitRebalancePlan {
  budgetSar: number;
  strategy: RebalanceStrategy;
  recommendations: RebalanceRecommendation[];
  totalAllocatedSar: number;
  remainingCashSar: number;
  totalNewFreeShares: number;
  totalExtraAnnualDividendSar: number;
}

/**
 * Generates a 100% NO-SELL profit-funded rebalancing plan:
 * Directs available cash dividends/profits into underweight, high-yield, or capital-heavy
 * holdings to acquire FREE shares without selling a single share.
 */
export function computeProfitRebalancePlan(
  summary: PortfolioSummary,
  budgetSar: number,
  strategy: RebalanceStrategy = 'balanced_weight'
): ProfitRebalancePlan {
  const safeBudget = Math.max(0, round2(budgetSar));
  if (summary.holdings.length === 0 || safeBudget <= 0) {
    return {
      budgetSar: safeBudget,
      strategy,
      recommendations: [],
      totalAllocatedSar: 0,
      remainingCashSar: safeBudget,
      totalNewFreeShares: 0,
      totalExtraAnnualDividendSar: 0,
    };
  }

  const n = summary.holdings.length;
  const equalWeight = 100 / n;
  const newTotalPortfolioSar = summary.totalMarketValueSar + safeBudget;

  // Score each holding strictly for long-term accumulation (NO selling)
  const scored = summary.holdings.map((h) => {
    const gap = Math.max(0, equalWeight - h.weightPercent);
    const yieldVal = Math.max(0, h.asset.dividendYieldPercent || 0);
    const capitalRatio = Math.max(0, 100 - h.freeShareRatioPercent) / 100;

    let score = 0;
    let reason = '';

    if (strategy === 'balanced_weight') {
      score = gap > 0.2 ? gap * 2 + 1 : 0.35;
      reason =
        gap > 0.5
          ? `وزنه الحالي (${h.weightPercent.toFixed(1)}%) أقل من التوازن المستهدف (${equalWeight.toFixed(1)}%) — تعزيزه من الأرباح يوازن محفظتك بدون بيع.`
          : 'توزيع تكميلي للحفاظ على توازن المحفظة وتنمية الأسهم المجانية.';
    } else if (strategy === 'income_boost') {
      score = yieldVal > 0 ? yieldVal * (1 + gap / 40) : 0.1;
      reason =
        yieldVal > 0
          ? `يقدّم عائداً توزيعياً سنوياً (${yieldVal.toFixed(1)}%) يسرّع نمو رصيد الأرباح القادمة.`
          : 'شركة نمو بدون توزيعات حالية — نصيب رمزي فقط في استراتيجية تعظيم الدخل.';
    } else {
      // 'lower_cost': prioritize stocks where user still has low free-share ratio & high out-of-pocket cost
      score = capitalRatio * (1 + (h.outOfPocketCostSar > 0 ? 1 : 0)) + gap / 50;
      reason =
        h.freeShareRatioPercent < 15
          ? `نسبة الأسهم المجانية فيه منخفضة (${h.freeShareRatioPercent.toFixed(1)}%) — شراء أسهم مجانية يخفض متوسط تكلفتك الفعلية للسهم.`
          : 'مواصلة خفض متوسط التكلفة الفعلية للسهم بتمويل ذاتي من الأرباح.';
    }

    return { holding: h, score: Math.max(0.05, score), reason };
  });

  // Focus on top 3 candidates when there are many holdings so budget isn't fragmented into tiny slivers
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const selected = ranked.slice(0, Math.min(3, ranked.length));
  const scoreSum = selected.reduce((acc, s) => acc + s.score, 0);

  let totalAllocatedSar = 0;
  let totalNewFreeShares = 0;
  let totalExtraAnnualDividendSar = 0;

  const recommendations: RebalanceRecommendation[] = selected
    .map((item) => {
      const shareOfBudget = safeBudget * (item.score / scoreSum);
      const priceSar = item.holding.marketPriceSar;
      // Use whole shares if affordable so investor can execute directly in Tadawul
      const exactShares = priceSar > 0 ? shareOfBudget / priceSar : 0;
      const wholeShares = exactShares >= 1 ? Math.floor(exactShares) : round2(exactShares);
      const allocatedBudgetSar =
        priceSar > 0 ? round2(wholeShares * priceSar) : round2(shareOfBudget);

      if (allocatedBudgetSar <= 0 || wholeShares <= 0) {
        return null;
      }

      const projectedWeightPercent =
        newTotalPortfolioSar > 0
          ? round2(((item.holding.marketValueSar + allocatedBudgetSar) / newTotalPortfolioSar) * 100)
          : item.holding.weightPercent;

      const estimatedExtraAnnualDividendSar = round2(
        allocatedBudgetSar * (Math.max(0, item.holding.asset.dividendYieldPercent || 0) / 100)
      );

      totalAllocatedSar = round2(totalAllocatedSar + allocatedBudgetSar);
      totalNewFreeShares = round2(totalNewFreeShares + wholeShares);
      totalExtraAnnualDividendSar = round2(
        totalExtraAnnualDividendSar + estimatedExtraAnnualDividendSar
      );

      return {
        holding: item.holding,
        currentWeightPercent: round2(item.holding.weightPercent),
        targetWeightPercent: round2(equalWeight),
        projectedWeightPercent,
        allocatedBudgetSar,
        estimatedFreeShares: wholeShares,
        estimatedExtraAnnualDividendSar,
        reason: item.reason,
      };
    })
    .filter((r): r is RebalanceRecommendation => r !== null);

  return {
    budgetSar: safeBudget,
    strategy,
    recommendations,
    totalAllocatedSar,
    remainingCashSar: Math.max(0, round2(safeBudget - totalAllocatedSar)),
    totalNewFreeShares,
    totalExtraAnnualDividendSar,
  };
}

export interface HoldingPaybackItem {
  symbol: string;
  name: string;
  outOfPocketCostSar: number;
  dividendsReceivedSar: number;
  freeSharesMarketValueSar: number;
  totalRecoveredSar: number;
  paybackPercent: number;
  isFullyPaidBack: boolean;
  estimatedAnnualDividendSar: number;
  estimatedYearsRemaining: number | null;
}

export interface FinancialFreedomReport {
  monthlyGoalSar: number;
  currentMonthlyDividendSar: number;
  currentAnnualDividendSar: number;
  progressPercent: number;
  monthlyGapSar: number;
  isGoalReached: boolean;
  estimatedYearsToGoal: number | null;
  portfolioPaybackPercent: number;
  holdingsPayback: HoldingPaybackItem[];
}

/**
 * Calculates Financial Freedom monthly passive dividend goal progress,
 * estimated years to reach the goal (assuming dividend reinvestment + optional monthly contribution),
 * and per-stock capital payback ratio (how much of own money has been recovered via dividends/free shares).
 */
export function calculateFreedomProgress(
  summary: PortfolioSummary,
  monthlyGoalSar: number,
  monthlyContributionSar = 0,
  assumedAnnualGrowthPercent = 4
): FinancialFreedomReport {
  const safeGoal = Math.max(100, round2(monthlyGoalSar));
  const currentAnnualDividendSar = round2(summary.estimatedAnnualDividendSar);
  const currentMonthlyDividendSar = round2(currentAnnualDividendSar / 12);
  const progressPercent = round2(Math.min(100, (currentMonthlyDividendSar / safeGoal) * 100));
  const monthlyGapSar = round2(Math.max(0, safeGoal - currentMonthlyDividendSar));
  const isGoalReached = currentMonthlyDividendSar >= safeGoal;

  // Compute effective portfolio dividend yield (fallback to 4.5% if portfolio is empty)
  const effectiveYieldRate =
    summary.totalMarketValueSar > 0 && currentAnnualDividendSar > 0
      ? currentAnnualDividendSar / summary.totalMarketValueSar
      : 0.045;

  let estimatedYearsToGoal: number | null = isGoalReached ? 0 : null;
  if (!isGoalReached && (summary.totalMarketValueSar > 0 || monthlyContributionSar > 0)) {
    let simulatedPortfolio = summary.totalMarketValueSar;
    const growthRate = Math.max(0, assumedAnnualGrowthPercent) / 100;
    const annualContribution = Math.max(0, monthlyContributionSar) * 12;

    for (let y = 1; y <= 45; y++) {
      const annualDiv = simulatedPortfolio * effectiveYieldRate;
      if (annualDiv / 12 >= safeGoal) {
        estimatedYearsToGoal = y;
        break;
      }
      simulatedPortfolio = simulatedPortfolio * (1 + growthRate) + annualDiv + annualContribution;
    }
  }

  const holdingsPayback: HoldingPaybackItem[] = summary.holdings.map((h) => {
    const annualDiv = round2(
      h.marketValueSar * (Math.max(0, h.asset.dividendYieldPercent || 0) / 100)
    );
    const totalRecoveredSar = round2(h.dividendsReceivedSar + h.freeSharesMarketValueSar);

    if (h.outOfPocketCostSar <= 0) {
      return {
        symbol: h.asset.symbol,
        name: h.asset.name,
        outOfPocketCostSar: 0,
        dividendsReceivedSar: round2(h.dividendsReceivedSar),
        freeSharesMarketValueSar: round2(h.freeSharesMarketValueSar),
        totalRecoveredSar,
        paybackPercent: 100,
        isFullyPaidBack: true,
        estimatedAnnualDividendSar: annualDiv,
        estimatedYearsRemaining: 0,
      };
    }

    const paybackPercent = round2(Math.min(100, (totalRecoveredSar / h.outOfPocketCostSar) * 100));
    const remainingToRecover = Math.max(0, h.outOfPocketCostSar - totalRecoveredSar);
    const isFullyPaidBack = remainingToRecover <= 0.01;
    const estimatedYearsRemaining = isFullyPaidBack
      ? 0
      : annualDiv > 0
      ? round2(remainingToRecover / annualDiv)
      : null;

    return {
      symbol: h.asset.symbol,
      name: h.asset.name,
      outOfPocketCostSar: round2(h.outOfPocketCostSar),
      dividendsReceivedSar: round2(h.dividendsReceivedSar),
      freeSharesMarketValueSar: round2(h.freeSharesMarketValueSar),
      totalRecoveredSar,
      paybackPercent,
      isFullyPaidBack,
      estimatedAnnualDividendSar: annualDiv,
      estimatedYearsRemaining,
    };
  });

  const totalRecoveredPortfolio = round2(
    summary.totalDividendsReceivedSar + summary.totalFreeSharesMarketValueSar
  );
  const portfolioPaybackPercent =
    summary.totalOutOfPocketCostSar > 0
      ? round2(Math.min(100, (totalRecoveredPortfolio / summary.totalOutOfPocketCostSar) * 100))
      : summary.totalMarketValueSar > 0
      ? 100
      : 0;

  return {
    monthlyGoalSar: safeGoal,
    currentMonthlyDividendSar,
    currentAnnualDividendSar,
    progressPercent,
    monthlyGapSar,
    isGoalReached,
    estimatedYearsToGoal,
    portfolioPaybackPercent,
    holdingsPayback,
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
