import { useEffect, useState } from 'react';
import { AlertTriangle, CloudOff, Loader2, Trash2, X } from 'lucide-react';
import type { DeleteDataScope } from '../utils/portfolioDeletion';

interface DeleteDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmDelete: (scope: DeleteDataScope) => Promise<void>;
  assetsCount: number;
  transactionsCount: number;
  watchlistCount: number;
  isSignedIn: boolean;
  userEmail?: string | null;
}

export function DeleteDataModal({
  isOpen,
  onClose,
  onConfirmDelete,
  assetsCount,
  transactionsCount,
  watchlistCount,
  isSignedIn,
  userEmail,
}: DeleteDataModalProps) {
  const [scope, setScope] = useState<DeleteDataScope>('portfolio');
  const [confirmed, setConfirmed] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmed(false);
    setErrorMessage(null);
    setIsDeleting(false);
  }, [isOpen]);

  useEffect(() => {
    setConfirmed(false);
    setErrorMessage(null);
  }, [scope]);

  useEffect(() => {
    if (!isOpen || isDeleting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isDeleting, onClose]);

  if (!isOpen) return null;

  const options: Array<{
    id: DeleteDataScope;
    title: string;
    description: string;
    countLabel: string;
  }> = [
    {
      id: 'portfolio',
      title: 'حذف أسهم وسجل المحفظة فقط',
      description: 'يمسح جميع الشركات والعمليات والتوزيعات المسجلة، مع الإبقاء على قائمة المتابعة وإعدادات الزكاة.',
      countLabel: `${assetsCount} شركة · ${transactionsCount} عملية`,
    },
    {
      id: 'watchlist',
      title: 'حذف قائمة المتابعة فقط',
      description: 'يمسح الأسهم المضافة في قائمة المتابعة والأسعار المستهدفة دون التأثير على محفظتك.',
      countLabel: `${watchlistCount} سهم متابعة`,
    },
    {
      id: 'all',
      title: 'حذف جميع البيانات بالكامل (تصفير شامل)',
      description: isSignedIn
        ? 'يحذف المحفظة وسجل العمليات وقائمة المتابعة والإعدادات من جهازك ومن النسخة السحابية نهائياً.'
        : 'يحذف المحفظة وسجل العمليات وقائمة المتابعة ويعيد جميع الإعدادات لحالتها الافتراضية.',
      countLabel: isSignedIn ? 'محلي + سحابي' : 'كامل بيانات التطبيق',
    },
  ];

  const handleConfirm = async () => {
    if (!confirmed || isDeleting) return;
    setIsDeleting(true);
    setErrorMessage(null);
    try {
      await onConfirmDelete(scope);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر حذف البيانات بالكامل حالياً. يرجى المحاولة مجدداً.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDeleting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-data-modal-title"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-[#F8F7F4] px-5 py-4">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <Trash2 className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <h2 id="delete-data-modal-title" className="text-base font-bold text-slate-950">
                حذف بيانات المحفظة
              </h2>
              <p className="text-xs leading-relaxed text-slate-600">
                اختر نطاق البيانات التي ترغب في حذفها نهائياً. يمكنك تصدير نسخة احتياطية JSON قبل الحذف من تبويب التحليلات.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            aria-label="إغلاق نافذة حذف البيانات"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-slate-500 transition-colors hover:bg-stone-50 hover:text-slate-900 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Scope Selection */}
          <div role="radiogroup" aria-label="نطاق حذف البيانات" className="space-y-2.5">
            {options.map((opt) => {
              const isSelected = scope === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'border-rose-300 bg-rose-50/60'
                      : 'border-stone-200 bg-white hover:bg-stone-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="delete-data-scope"
                    value={opt.id}
                    checked={isSelected}
                    onChange={() => setScope(opt.id)}
                    className="mt-1 h-4 w-4 accent-rose-700"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-950 sm:text-sm">
                        {opt.title}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {opt.countLabel}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600">{opt.description}</p>
                  </div>
                </label>
              );
            })}
          </div>

          {/* Cloud Sync Warning when signed in */}
          {isSignedIn && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                أنت مسجل حالياً بحساب{' '}
                <span className="font-mono font-semibold num-ltr">{userEmail || 'سحابي'}</span> —
                سيُطبَّق الحذف على جهازك وعلى النسخة المحفوظة في السحابة تلقائياً.
              </p>
            </div>
          )}

          {/* Explicit Confirmation Checkbox */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-3">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-rose-700"
            />
            <span className="text-xs font-semibold leading-relaxed text-slate-800">
              أؤكد رغبتي في حذف البيانات المحددة وأعلم أنه لا يمكن التراجع عن هذا الإجراء.
            </span>
          </label>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isDeleting}
              onClick={onClose}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-stone-50 disabled:opacity-50"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={!confirmed || isDeleting}
              onClick={() => void handleConfirm()}
              data-testid="confirm-delete-data-btn"
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDeleting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              <span>{isDeleting ? 'جاري الحذف...' : 'تأكيد الحذف النهائي'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
