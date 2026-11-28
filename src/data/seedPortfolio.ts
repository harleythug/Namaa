import type { PortfolioTransaction, StockAsset } from '../types/portfolio';

export interface PortfolioState {
  assets: StockAsset[];
  transactions: PortfolioTransaction[];
}

/**
 * Realistic Saudi long-term dividend investing starter portfolio.
 * Demonstrates the exact free-shares mechanism:
 * - Aramco (2222.SR) & Al Rajhi (1120.SR) & stc (7010.SR) bought from own capital.
 * - Dividends collected from those holdings were used to purchase Alinma Bank (1150.SR)
 *   as 100% FREE profit-funded shares (0 SAR out-of-pocket cost, full market value added!),
 *   plus additional free shares of stc (7010.SR) lowering its effective out-of-pocket cost.
 */
export const SEED_PORTFOLIO: PortfolioState = {
  assets: [
    {
      symbol: '2222.SR',
      name: 'أرامكو السعودية',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 27.6,
      changePercent: 0.36,
      dividendYieldPercent: 6.4,
      priceSource: 'سعر مرجعي (تداول)',
    },
    {
      symbol: '1120.SR',
      name: 'مصرف الراجحي',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 91.4,
      changePercent: 0.88,
      dividendYieldPercent: 3.0,
      priceSource: 'سعر مرجعي (تداول)',
    },
    {
      symbol: '7010.SR',
      name: 'شركة الاتصالات السعودية (stc)',
      sector: 'الاتصالات',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 41.2,
      changePercent: -0.24,
      dividendYieldPercent: 5.3,
      priceSource: 'سعر مرجعي (تداول)',
    },
    {
      symbol: '1150.SR',
      name: 'مصرف الإنماء',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 29.5,
      changePercent: 0.68,
      dividendYieldPercent: 3.9,
      priceSource: 'سعر مرجعي (تداول)',
    },
  ],
  transactions: [
    {
      id: 'seed-1',
      date: '2024-03-10',
      type: 'buy',
      symbol: '2222.SR',
      shares: 1000,
      pricePerShare: 28.0,
      totalAmountSar: 28000,
      fundingSource: 'capital',
      capitalFundedAmountSar: 28000,
      profitFundedAmountSar: 0,
      note: 'تأسيس مركز استثماري طويل المدى للتوزيعات الربع سنوية',
    },
    {
      id: 'seed-2',
      date: '2024-05-14',
      type: 'buy',
      symbol: '1120.SR',
      shares: 250,
      pricePerShare: 82.0,
      totalAmountSar: 20500,
      fundingSource: 'capital',
      capitalFundedAmountSar: 20500,
      profitFundedAmountSar: 0,
      note: 'شراء من رأس المال الشخصي — نمو وتوزيعات',
    },
    {
      id: 'seed-3',
      date: '2024-08-05',
      type: 'buy',
      symbol: '7010.SR',
      shares: 300,
      pricePerShare: 38.5,
      totalAmountSar: 11550,
      fundingSource: 'capital',
      capitalFundedAmountSar: 11550,
      profitFundedAmountSar: 0,
      note: 'شراء من رأس المال الشخصي',
    },
    {
      id: 'seed-4',
      date: '2025-03-20',
      type: 'dividend',
      symbol: '2222.SR',
      totalAmountSar: 2150,
      note: 'توزيعات أرباح نقدية ربع سنوية من أرامكو',
    },
    {
      id: 'seed-5',
      date: '2025-04-12',
      type: 'dividend',
      symbol: '1120.SR',
      totalAmountSar: 1125,
      note: 'توزيعات أرباح نقدية من مصرف الراجحي',
    },
    {
      id: 'seed-6',
      date: '2025-09-18',
      type: 'dividend',
      symbol: '7010.SR',
      totalAmountSar: 960,
      note: 'توزيعات أرباح نقدية من stc',
    },
    {
      id: 'seed-7',
      date: '2025-10-02',
      type: 'buy',
      symbol: '1150.SR',
      shares: 100,
      pricePerShare: 28.0,
      totalAmountSar: 2800,
      fundingSource: 'profits',
      capitalFundedAmountSar: 0,
      profitFundedAmountSar: 2800,
      note: 'شراء 100 سهم مجاني بالكامل من أرباح أرامكو والراجحي (تكلفة صفر من مالي الخاص)',
    },
    {
      id: 'seed-8',
      date: '2026-02-15',
      type: 'dividend',
      symbol: '2222.SR',
      totalAmountSar: 1850,
      note: 'توزيعات أرباح نقدية إضافية',
    },
    {
      id: 'seed-9',
      date: '2026-03-01',
      type: 'buy',
      symbol: '7010.SR',
      shares: 50,
      pricePerShare: 40.0,
      totalAmountSar: 2000,
      fundingSource: 'profits',
      capitalFundedAmountSar: 0,
      profitFundedAmountSar: 2000,
      note: 'إعادة استثمار الأرباح لخفض متوسط التكلفة الفعلية لسهم stc',
    },
  ],
};

/**
 * Exact 100 + 50 = 150 illustrative preset matching the user's prompt example.
 */
export const EXAMPLE_100_50_PORTFOLIO: PortfolioState = {
  assets: [
    {
      symbol: '2222.SR',
      name: 'أرامكو السعودية (الشركة الأولى)',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 1.0,
      changePercent: 0,
      dividendYieldPercent: 6.0,
      priceSource: 'مثال توضيحي',
    },
    {
      symbol: '1120.SR',
      name: 'مصرف الراجحي (الشركة الثانية)',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 1.0,
      changePercent: 0,
      dividendYieldPercent: 3.5,
      priceSource: 'مثال توضيحي',
    },
  ],
  transactions: [
    {
      id: 'ex-1',
      date: '2026-01-01',
      type: 'buy',
      symbol: '2222.SR',
      shares: 100,
      pricePerShare: 1.0,
      totalAmountSar: 100,
      fundingSource: 'capital',
      capitalFundedAmountSar: 100,
      profitFundedAmountSar: 0,
      note: 'شراء 100 سهم من مالي الخاص بمبلغ 100 ريال',
    },
    {
      id: 'ex-2',
      date: '2026-03-01',
      type: 'dividend',
      symbol: '2222.SR',
      totalAmountSar: 50,
      note: 'ربح وتوزيعات نقدية بقيمة 50 ريال',
    },
    {
      id: 'ex-3',
      date: '2026-03-02',
      type: 'buy',
      symbol: '1120.SR',
      shares: 50,
      pricePerShare: 1.0,
      totalAmountSar: 50,
      fundingSource: 'profits',
      capitalFundedAmountSar: 0,
      profitFundedAmountSar: 50,
      note: 'شراء 50 سهم من أرباح الشركة الأولى — تحسب مجانية بتكلفة 0 ريال وتضاف قيمتها السوقية',
    },
  ],
};

export const POPULAR_STOCKS_CATALOG: Array<
  Pick<StockAsset, 'symbol' | 'name' | 'sector' | 'market' | 'currency' | 'currentPrice' | 'dividendYieldPercent'>
> = [
  { symbol: '2222.SR', name: 'أرامكو السعودية', sector: 'الطاقة', market: 'TADAWUL', currency: 'SAR', currentPrice: 27.6, dividendYieldPercent: 6.4 },
  { symbol: '1120.SR', name: 'مصرف الراجحي', sector: 'المصارف', market: 'TADAWUL', currency: 'SAR', currentPrice: 91.4, dividendYieldPercent: 3.0 },
  { symbol: '7010.SR', name: 'شركة الاتصالات السعودية (stc)', sector: 'الاتصالات', market: 'TADAWUL', currency: 'SAR', currentPrice: 41.2, dividendYieldPercent: 5.3 },
  { symbol: '1180.SR', name: 'البنك الأهلي السعودي', sector: 'المصارف', market: 'TADAWUL', currency: 'SAR', currentPrice: 34.5, dividendYieldPercent: 5.1 },
  { symbol: '1150.SR', name: 'مصرف الإنماء', sector: 'المصارف', market: 'TADAWUL', currency: 'SAR', currentPrice: 29.5, dividendYieldPercent: 3.9 },
  { symbol: '2010.SR', name: 'سابك', sector: 'المواد الأساسية', market: 'TADAWUL', currency: 'SAR', currentPrice: 68.2, dividendYieldPercent: 4.8 },
  { symbol: '2280.SR', name: 'المراعي', sector: 'إنتاج الأغذية', market: 'TADAWUL', currency: 'SAR', currentPrice: 56.8, dividendYieldPercent: 1.8 },
  { symbol: '1211.SR', name: 'معادن', sector: 'المواد الأساسية', market: 'TADAWUL', currency: 'SAR', currentPrice: 48.9, dividendYieldPercent: 0 },
  { symbol: '5110.SR', name: 'السعودية للكهرباء', sector: 'المرافق العامة', market: 'TADAWUL', currency: 'SAR', currentPrice: 16.4, dividendYieldPercent: 4.2 },
  { symbol: '4013.SR', name: 'سليمان الحبيب', sector: 'الرعاية الصحية', market: 'TADAWUL', currency: 'SAR', currentPrice: 288.0, dividendYieldPercent: 1.6 },
  { symbol: 'AAPL', name: 'أبل (Apple)', sector: 'التقنية', market: 'US', currency: 'USD', currentPrice: 228.0, dividendYieldPercent: 0.45 },
  { symbol: 'MSFT', name: 'مايكروسوفت (Microsoft)', sector: 'التقنية', market: 'US', currency: 'USD', currentPrice: 425.0, dividendYieldPercent: 0.72 },
  { symbol: 'SCHD', name: 'صندوق التوزيعات الأمريكي (SCHD)', sector: 'صناديق توزيعات', market: 'US', currency: 'USD', currentPrice: 28.4, dividendYieldPercent: 3.5 },
];
