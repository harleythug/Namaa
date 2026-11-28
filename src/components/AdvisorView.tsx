import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Loader2,
  Newspaper,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  CompanyEventItem,
  GroundedSource,
  PortfolioSummary,
} from '../types/portfolio';
import { askInvestmentAdvisor, fetchCompanyEvents } from '../services/api';
import { Money } from './Formatters';

interface AdvisorViewProps {
  summary: PortfolioSummary;
}

interface AdvisorMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: GroundedSource[];
  timestamp: string;
}

const SUGGESTED_QUESTIONS = [
  'قيّم توازن محفظتي وتوزيعها القطاعي للاستثمار طويل المدى',
  'كيف أستثمر رصيد الأرباح المتاح حالياً لزيادة الأسهم المجانية بأمان؟',
  'ما مدى استقرار التوزيعات النقدية في شركات محفظتي الحالية؟',
  'اشرح لي أثر إعادة استثمار الأرباح على خفض متوسط التكلفة الفعلية',
];

const CATEGORY_META: Record<
  CompanyEventItem['category'],
  { label: string; badgeClass: string }
> = {
  dividend: {
    label: 'توزيعات أرباح',
    badgeClass: 'bg-emerald-50 text-[#0F5132]',
  },
  earnings: {
    label: 'نتائج مالية',
    badgeClass: 'bg-stone-100 text-slate-800',
  },
  corporate_action: {
    label: 'منح وإجراءات',
    badgeClass: 'bg-amber-50 text-amber-900',
  },
  zakat: {
    label: 'تحديث الزكاة',
    badgeClass: 'bg-emerald-50 text-emerald-900',
  },
};

export function AdvisorView({ summary }: AdvisorViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<'advisor' | 'events'>('advisor');

  // Advisor Chat State
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Portfolio-Only Official Company Events State
  const [events, setEvents] = useState<CompanyEventItem[]>([]);
  const [eventSources, setEventSources] = useState<GroundedSource[]>([]);
  const [eventsFetchedAt, setEventsFetchedAt] = useState<string | null>(null);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [eventCategoryFilter, setEventCategoryFilter] = useState<
    'all' | CompanyEventItem['category']
  >('all');

  const loadCompanyEvents = async () => {
    if (summary.holdings.length === 0 || isLoadingEvents) return;
    setIsLoadingEvents(true);
    setEventsError(null);
    try {
      const res = await fetchCompanyEvents(summary.holdings.map((h) => h.asset));
      setEvents(res.events || []);
      setEventSources(res.sources || []);
      setEventsFetchedAt(res.fetchedAt);
    } catch (err) {
      setEventsError(
        err instanceof Error ? err.message : 'تعذر جلب إعلانات شركات محفظتك حالياً.'
      );
    } finally {
      setIsLoadingEvents(false);
    }
  };

  useEffect(() => {
    if (
      activeSubTab === 'events' &&
      events.length === 0 &&
      !eventsFetchedAt &&
      !isLoadingEvents &&
      summary.holdings.length > 0
    ) {
      void loadCompanyEvents();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSubTab]);

  const handleAsk = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || isLoading) return;

    const userMsg: AdvisorMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setError(null);
    setIsLoading(true);

    try {
      const result = await askInvestmentAdvisor(clean, summary);
      const aiMsg: AdvisorMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: result.answer,
        sources: result.sources,
        timestamp: result.generatedAt,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الحصول على التحليل الاستثماري حالياً.');
    } finally {
      setIsLoading(false);
    }
  };

  const filteredEvents =
    eventCategoryFilter === 'all'
      ? events
      : events.filter((e) => e.category === eventCategoryFilter);

  return (
    <div className="space-y-6">
      {/* Clean 2-Tab Switch: Smart Advisor | My Companies Announcements */}
      <div
        role="tablist"
        aria-label="المستشار وإعلانات الشركات"
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-stone-200 bg-white p-1.5 sm:max-w-md"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'advisor'}
          onClick={() => setActiveSubTab('advisor')}
          className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:text-sm ${
            activeSubTab === 'advisor'
              ? 'bg-[#0F5132] text-white'
              : 'text-slate-600 hover:bg-stone-100 hover:text-slate-950'
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span>المستشار الذكي</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'events'}
          onClick={() => setActiveSubTab('events')}
          className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:text-sm ${
            activeSubTab === 'events'
              ? 'bg-[#0F5132] text-white'
              : 'text-slate-600 hover:bg-stone-100 hover:text-slate-950'
          }`}
        >
          <Newspaper className="h-4 w-4 shrink-0" />
          <span>إعلانات شركاتي</span>
        </button>
      </div>

      {activeSubTab === 'advisor' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Main Advisor Workspace */}
          <section className="flex flex-col rounded-2xl border border-stone-200 bg-white lg:col-span-8">
            <div className="border-b border-stone-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#0F5132]" />
                <h2 className="text-base font-bold text-slate-950">
                  المستشار الاستثماري الذكي (للاستثمار طويل المدى فقط)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                يحلل أرقام محفظتك الحالية ويستعين بأحدث بيانات الشركات من الويب لمساعدتك في بناء ثروة
                تراكمية — بدون توصيات مضاربة.
              </p>
            </div>

            {/* Conversation Area */}
            <div className="flex-1 space-y-5 p-5 min-h-[360px]">
              {messages.length === 0 ? (
                <div className="space-y-4 py-4">
                  <p className="text-sm font-medium text-slate-700">
                    اختر سؤالاً استثمارياً للبدء أو اكتب استفسارك مباشرة:
                  </p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {SUGGESTED_QUESTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleAsk(q)}
                        className="min-h-[54px] rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 text-right text-xs font-semibold leading-relaxed text-slate-800 transition-colors hover:border-[#0F5132] hover:bg-emerald-50/40"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {messages.map((msg) => (
                    <article
                      key={msg.id}
                      className={`rounded-2xl p-4 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'mr-auto max-w-2xl bg-slate-900 text-white'
                          : 'border border-stone-200 bg-stone-50/70 text-slate-800'
                      }`}
                    >
                      <div className="mb-1.5 text-[11px] font-semibold opacity-70">
                        {msg.role === 'user' ? 'سؤالك الاستثماري' : 'تحليل المستشار الذكي'}
                      </div>
                      <div className="whitespace-pre-line">{msg.content}</div>
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-3 border-t border-stone-200 pt-2.5">
                          <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                            المصادر المستند إليها:
                          </span>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            {msg.sources.slice(0, 4).map((src) => (
                              <a
                                key={src.uri}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0F5132] hover:underline"
                              >
                                <span className="max-w-[180px] truncate">{src.title}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}

              {isLoading && (
                <div className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs font-medium text-slate-600">
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F5132]" />
                  <span>جاري مراجعة بيانات محفظتك والبحث في المصادر المالية الموثوقة...</span>
                </div>
              )}

              {error && (
                <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                  {error}
                </p>
              )}
            </div>

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAsk(question);
              }}
              className="border-t border-stone-200 p-4"
            >
              <div className="flex gap-2">
                <label htmlFor="advisor-input" className="sr-only">
                  اكتب سؤالك للمستشار الاستثماري
                </label>
                <input
                  id="advisor-input"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="اسأل عن تنويع محفظتك، التوزيعات، أو خطة استثمار الأرباح..."
                  className="min-h-[44px] flex-1 rounded-xl border border-stone-200 bg-stone-50 px-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isLoading || !question.trim()}
                  aria-label="إرسال السؤال للمستشار الذكي"
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0B3D26] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">تحليل</span>
                </button>
              </div>
            </form>
          </section>

          {/* Portfolio Context Snapshot Sent to AI */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-950">ملخص المحفظة المقروء آلياً</h3>
              <dl className="divide-y divide-stone-100 text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500">القيمة السوقية</dt>
                  <dd className="font-semibold text-slate-950">
                    <Money value={summary.totalMarketValueSar} />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500">التكلفة من مالك الخاص</dt>
                  <dd className="font-semibold text-slate-950">
                    <Money value={summary.totalOutOfPocketCostSar} />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500">قيمة الأسهم المجانية</dt>
                  <dd className="font-semibold text-[#0F5132]">
                    <Money value={summary.totalFreeSharesMarketValueSar} /> (
                    <span className="font-mono num-ltr">{summary.freePortfolioPercent.toFixed(1)}%</span>)
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500">رصيد الأرباح المتاح</dt>
                  <dd className="font-semibold text-slate-950">
                    <Money value={summary.availableProfitPoolSar} />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-500">التوزيعات السنوية المقدرة</dt>
                  <dd className="font-semibold text-slate-950">
                    <Money value={summary.estimatedAnnualDividendSar} />
                  </dd>
                </div>
              </dl>

              <div className="border-t border-stone-200 pt-3">
                <p className="text-[11px] leading-relaxed text-slate-500">
                  يعتمد المستشار مبادئ الاستثمار طويل الأجل (التنويع، جودة الأرباح، وإعادة استثمار
                  التوزيعات) ويتجنب تماماً المضاربة اليومية.
                </p>
              </div>
            </div>
          </aside>
        </div>
      ) : (
        /* Portfolio-Only Official Company Announcements Feed */
        <section className="rounded-2xl border border-stone-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-stone-200 p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div>
              <div className="flex items-center gap-2">
                <Newspaper className="h-4 w-4 text-[#0F5132]" />
                <h2 className="text-base font-bold text-slate-950">
                  موجز إعلانات وأحداث شركات محفظتك فقط ({summary.holdings.length} شركات)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                يجلب آخر إعلانات التوزيعات النقدية، النتائج المالية، والمنح الرسمية من تداول وأرقام لشركاتك فقط — بلا ضوضاء سوقية أو مضاربة.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadCompanyEvents()}
              disabled={isLoadingEvents || summary.holdings.length === 0}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-4 text-xs font-semibold text-white hover:bg-[#0B3D26] disabled:opacity-50 whitespace-nowrap"
            >
              {isLoadingEvents ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              <span>{isLoadingEvents ? 'جاري البحث في تداول وأرقام...' : 'تحديث إعلانات شركاتي'}</span>
            </button>
          </div>

          {/* Category filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 bg-stone-50/50 px-5 py-3 sm:px-6">
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-stone-100 p-1">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'dividend', label: 'توزيعات' },
                  { id: 'earnings', label: 'نتائج مالية' },
                  { id: 'corporate_action', label: 'منح وإجراءات' },
                  { id: 'zakat', label: 'الزكاة' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setEventCategoryFilter(cat.id)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    eventCategoryFilter === cat.id
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {eventSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span>المصادر:</span>
                {eventSources.slice(0, 3).map((src) => (
                  <a
                    key={src.uri}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#0F5132] hover:underline"
                  >
                    <span className="max-w-[140px] truncate">{src.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 sm:p-6">
            {summary.holdings.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                أضف أسهمك للمحفظة لمتابعة إعلانات التوزيعات والنتائج المالية الخاصة بها هنا.
              </p>
            ) : isLoadingEvents ? (
              <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600">
                <Loader2 className="h-5 w-5 animate-spin text-[#0F5132]" />
                <span>جاري جلب آخر الإعلانات الرسمية لشركات محفظتك من المصادر الموثوقة...</span>
              </div>
            ) : eventsError ? (
              <div className="rounded-xl bg-amber-50 p-4 text-xs font-medium text-amber-900">
                {eventsError}
              </div>
            ) : filteredEvents.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                لا توجد إعلانات ضمن هذا التصنيف حالياً. يمكنك الضغط على «تحديث إعلانات شركاتي» لإعادة البحث.
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredEvents.map((ev) => {
                  const cat = CATEGORY_META[ev.category] ?? CATEGORY_META.earnings;
                  return (
                    <article
                      key={ev.id}
                      className="rounded-xl border border-stone-200 bg-stone-50/40 p-4 space-y-2 transition-colors hover:bg-stone-50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-950">{ev.companyName}</span>
                          <span className="font-mono text-xs text-slate-500 num-ltr">{ev.symbol}</span>
                          <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${cat.badgeClass}`}>
                            {cat.label}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-slate-500 num-ltr">{ev.date}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">{ev.title}</h3>
                      <p className="text-xs leading-relaxed text-slate-600">{ev.summary}</p>
                      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                        <span>المصدر: {ev.sourceName}</span>
                        {ev.sourceUrl && (
                          <a
                            href={ev.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#0F5132] hover:underline"
                          >
                            <span>فتح المصدر</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
