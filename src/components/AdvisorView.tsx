import { useState } from 'react';
import { ExternalLink, Loader2, Send, Sparkles } from 'lucide-react';
import type { GroundedSource, PortfolioSummary } from '../types/portfolio';
import { askInvestmentAdvisor } from '../services/api';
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

export function AdvisorView({ summary }: AdvisorViewProps) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  return (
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
  );
}
