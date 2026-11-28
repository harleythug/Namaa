import { useState } from 'react';
import { Download, Monitor, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Never show install controls once running in standalone installed mode
  if (isInstalled) {
    return null;
  }

  // In header: show cleanly only when native install prompt is ready or on iOS Safari
  if (variant === 'header' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          data-testid="pwa-install-header-btn"
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-[#0F5132] transition-colors hover:bg-emerald-100 whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>{isIOS && !isInstallable ? 'تثبيت على الآيفون' : 'تثبيت التطبيق'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          data-testid="pwa-install-sidebar-btn"
          className="mt-2 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-emerald-900/25 hover:bg-emerald-50/70 hover:text-[#0F5132]"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>تثبيت «نماء» كتطبيق</span>
        </button>
      )}

      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="أيقونة نماء"
                  className="h-12 w-12 rounded-2xl border border-stone-200 shadow-xs"
                />
                <div>
                  <h3 id="pwa-guide-title" className="text-base font-bold text-slate-950">
                    تثبيت تطبيق «نماء» بملء الشاشة
                  </h3>
                  <p className="text-xs text-slate-500">
                    يعمل كتطبيق مستقل على الشاشة الرئيسية بدون شريط المتصفح
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="إغلاق دليل التثبيت"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-stone-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed text-slate-700">
              {/* iOS Safari */}
              <div
                className={`rounded-xl border p-3.5 space-y-1.5 ${
                  isIOS
                    ? 'border-emerald-900/25 bg-emerald-50/60'
                    : 'border-stone-200 bg-stone-50/70'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Share className="h-4 w-4 text-[#0F5132]" />
                  <span>على الآيفون والآيباد (Safari)</span>
                </div>
                <ol className="list-decimal pr-4 space-y-1 text-slate-600">
                  <li>
                    اضغط على زر <strong>المشاركة (Share)</strong> أسفل متصفح سفاري.
                  </li>
                  <li>
                    مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
                  </li>
                  <li>
                    اضغط <strong>إضافة</strong> ليظهر تطبيق «نماء» بأيقونته الكاملة.
                  </li>
                </ol>
              </div>

              {/* Android Chrome */}
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Smartphone className="h-4 w-4 text-[#0F5132]" />
                  <span>على الأندرويد (Chrome)</span>
                </div>
                <p className="text-slate-600">
                  افتح قائمة المتصفح (⋮) ثم اختر <strong>تثبيت التطبيق</strong> أو{' '}
                  <strong>الإضافة إلى الشاشة الرئيسية</strong>.
                </p>
              </div>

              {/* Desktop Chrome / Edge */}
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <Monitor className="h-4 w-4 text-[#0F5132]" />
                  <span>على اللابتوب والكمبيوتر (Chrome / Edge)</span>
                </div>
                <p className="text-slate-600">
                  اضغط على أيقونة التثبيت في شريط العنوان بالأعلى لتثبيت «نماء» كتطبيق سطح مكتب
                  مستقل.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#0F5132] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3D26]"
            >
              حسناً، فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
