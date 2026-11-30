import type { User } from 'firebase/auth';
import {
  Cloud,
  CloudCheck,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { EmailPasswordAuthForm } from './EmailPasswordAuthForm';

export type CloudSyncState = 'idle' | 'syncing' | 'synced' | 'error';

interface AccountSyncControlProps {
  variant: 'sidebar' | 'header';
  forceShowOnDesktop?: boolean;
  user: User | null;
  isAuthLoading: boolean;
  syncState: CloudSyncState;
  syncErrorMessage: string | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onManualSync: () => void;
  onEmailSignIn?: (email: string, password: string) => Promise<void>;
  onEmailSignUp?: (email: string, password: string, displayName: string) => Promise<void>;
  onPasswordReset?: (email: string) => Promise<void>;
  onGoogleSignIn?: () => Promise<void>;
}

export function AccountSyncControl({
  variant,
  forceShowOnDesktop = false,
  user,
  isAuthLoading,
  syncState,
  syncErrorMessage,
  onOpenAuth,
  onSignOut,
  onManualSync,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onGoogleSignIn,
}: AccountSyncControlProps) {
  if (variant === 'header') {
    if (isAuthLoading) return null;
    const visibilityClass = forceShowOnDesktop ? '' : 'lg:hidden';
    if (!user) {
      return (
        <button
          type="button"
          onClick={onOpenAuth}
          aria-label="تسجيل الدخول للمزامنة السحابية"
          className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50 whitespace-nowrap ${visibilityClass}`}
        >
          <Cloud className="h-4 w-4 text-[#0F5132]" />
          <span className="hidden sm:inline">مزامنة سحابية</span>
        </button>
      );
    }

    return (
      <div className={`flex items-center gap-1.5 ${visibilityClass}`}>
        <button
          type="button"
          onClick={onManualSync}
          disabled={syncState === 'syncing'}
          title={syncErrorMessage || 'مزامنة المحفظة السحابية'}
          aria-label="مزامنة المحفظة السحابية"
          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors disabled:opacity-60 ${
            syncState === 'error'
              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              : 'border-stone-200 bg-white text-[#0F5132] hover:bg-stone-50'
          }`}
        >
          {syncState === 'syncing' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : syncState === 'error' ? (
            <RefreshCw className="h-4 w-4" />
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
      <section
        aria-label="المزامنة السحابية"
        className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3"
      >
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Cloud className="h-3.5 w-3.5 text-[#0F5132]" />
            <span>المزامنة السحابية</span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            سجّل بأي بريد إلكتروني أو بحساب Google لحفظ محفظتك ومزامنتها بين أجهزتك.
          </p>
        </div>

        {onEmailSignIn && onEmailSignUp && onPasswordReset && onGoogleSignIn ? (
          <EmailPasswordAuthForm
            idPrefix="sidebar-auth"
            compact
            onEmailSignIn={onEmailSignIn}
            onEmailSignUp={onEmailSignUp}
            onPasswordReset={onPasswordReset}
            onGoogleSignIn={onGoogleSignIn}
            externalError={syncErrorMessage}
          />
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <span>تسجيل الدخول / حساب جديد</span>
          </button>
        )}
      </section>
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
