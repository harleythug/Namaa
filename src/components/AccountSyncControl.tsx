import type { User } from 'firebase/auth';
import {
  Cloud,
  CloudCheck,
  Loader2,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
} from 'lucide-react';

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'unverified' | 'error';

interface AccountSyncControlProps {
  variant: 'sidebar' | 'header';
  user: User | null;
  isAuthLoading: boolean;
  syncState: CloudSyncState;
  syncErrorMessage: string | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onManualSync: () => void;
  onCheckVerified: () => void;
  onResendVerification: () => void;
}

export function AccountSyncControl({
  variant,
  user,
  isAuthLoading,
  syncState,
  syncErrorMessage,
  onOpenAuth,
  onSignOut,
  onManualSync,
  onCheckVerified,
  onResendVerification,
}: AccountSyncControlProps) {
  if (variant === 'header') {
    if (isAuthLoading) return null;
    if (!user) {
      return (
        <button
          type="button"
          onClick={onOpenAuth}
          aria-label="تسجيل الدخول للمزامنة السحابية"
          className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50 lg:hidden whitespace-nowrap"
        >
          <Cloud className="h-4 w-4 text-[#0F5132]" />
          <span className="hidden sm:inline">مزامنة سحابية</span>
        </button>
      );
    }

    if (syncState === 'unverified') {
      return (
        <div className="flex items-center gap-1.5 lg:hidden">
          <button
            type="button"
            onClick={onCheckVerified}
            aria-label="تحقق من تفعيل البريد الإلكتروني"
            className="inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900"
          >
            <MailCheck className="h-4 w-4" />
            <span className="hidden sm:inline">تفعيل البريد</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="تسجيل الخروج من الحساب السحابي"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-slate-600 hover:bg-stone-50"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1.5 lg:hidden">
        <button
          type="button"
          onClick={onManualSync}
          aria-label="مزامنة المحفظة السحابية"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-[#0F5132] hover:bg-stone-50"
        >
          {syncState === 'syncing' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CloudCheck className="h-4 w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={onSignOut}
          aria-label="تسجيل الخروج من الحساب السحابي"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-200 bg-white text-slate-600 hover:bg-stone-50"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    );
  }

  // Sidebar variant
  if (isAuthLoading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>جاري التحقق من الحساب...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
          <Cloud className="h-3.5 w-3.5 text-[#0F5132]" />
          <span>المزامنة السحابية</span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-500">
          سجّل بأي بريد إلكتروني (iCloud، Outlook، Gmail...) أو بحساب Google لمزامنة محفظتك تلقائياً بين الجوال واللابتوب.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
        >
          <LogIn className="h-3.5 w-3.5" />
          <span>تسجيل الدخول / حساب جديد</span>
        </button>
        {syncErrorMessage && (
          <p className="text-[11px] font-medium text-amber-800">{syncErrorMessage}</p>
        )}
      </div>
    );
  }

  if (syncState === 'unverified') {
    return (
      <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
          <MailCheck className="h-3.5 w-3.5 text-amber-700" />
          <span>بانتظار تفعيل البريد</span>
        </div>
        <p className="truncate text-[11px] font-medium text-amber-900" dir="ltr">
          {user.email}
        </p>
        <p className="text-[11px] leading-relaxed text-amber-800">
          افتح رابط التفعيل المرسل إلى بريدك ثم اضغط «تحققت من بريدي» لبدء المزامنة السحابية.
        </p>
        {syncErrorMessage && (
          <p className="text-[11px] font-medium text-amber-950">{syncErrorMessage}</p>
        )}
        <div className="flex flex-col gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={onCheckVerified}
            className="inline-flex min-h-[34px] w-full items-center justify-center gap-1 rounded-lg bg-[#0F5132] px-2.5 text-[11px] font-semibold text-white hover:bg-[#0B3D26]"
          >
            <RefreshCw className="h-3 w-3" />
            <span>تحققت من بريدي</span>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onResendVerification}
              className="inline-flex min-h-[32px] flex-1 items-center justify-center rounded-lg border border-amber-300 bg-white px-2 text-[11px] font-semibold text-amber-900 hover:bg-amber-50"
            >
              إعادة الإرسال
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-stone-50"
            >
              <LogOut className="h-3 w-3" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-emerald-900/15 bg-emerald-50/50 p-3">
      <div className="flex min-w-0 items-center gap-2.5">
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt=""
            referrerPolicy="no-referrer"
            className="h-8 w-8 shrink-0 rounded-full border border-emerald-900/20"
          />
        ) : (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F5132] text-xs font-bold text-white uppercase">
            {(user.displayName || user.email || 'م').slice(0, 1)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-bold text-slate-950">
            {user.displayName || user.email?.split('@')[0] || 'مستثمر نماء'}
          </div>
          {user.email && (
            <div className="truncate text-[10px] text-slate-500" dir="ltr">
              {user.email}
            </div>
          )}
          <div className="flex items-center gap-1 text-[11px] text-[#0F5132]">
            {syncState === 'syncing' ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>جاري المزامنة...</span>
              </>
            ) : syncState === 'error' ? (
              <span className="text-amber-800">تعذرت المزامنة</span>
            ) : (
              <>
                <CloudCheck className="h-3 w-3" />
                <span>محفوظ سحابياً</span>
              </>
            )}
          </div>
        </div>
      </div>

      {syncErrorMessage && (
        <p className="text-[11px] leading-snug text-amber-800">{syncErrorMessage}</p>
      )}

      <div className="flex items-center gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={onManualSync}
          disabled={syncState === 'syncing'}
          className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-900/15 bg-white px-2 text-[11px] font-semibold text-[#0F5132] hover:bg-emerald-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
          <span>مزامنة</span>
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-stone-50"
        >
          <LogOut className="h-3 w-3" />
          <span>خروج</span>
        </button>
      </div>
    </div>
  );
}
