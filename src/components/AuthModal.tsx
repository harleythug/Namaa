import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  type AuthModalMode,
  validateEmailAuthInput,
} from '../utils/authValidation';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string, displayName: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
}

export function AuthModal({
  isOpen,
  onClose,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onGoogleSignIn,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const validationError = validateEmailAuthInput({
      mode,
      email,
      password,
      confirmPassword: mode === 'signup' ? confirmPassword : undefined,
      displayName,
    });
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      const normalizedEmail = email.trim();
      if (mode === 'signin') {
        await onEmailSignIn(normalizedEmail, password);
        onClose();
      } else if (mode === 'signup') {
        await onEmailSignUp(normalizedEmail, password, displayName.trim());
        setSuccessMessage(
          'تم إنشاء حسابك وإرسال رابط التفعيل إلى بريدك الإلكتروني. افتح الرابط لتفعيل المزامنة السحابية فوراً.'
        );
        setPassword('');
        setConfirmPassword('');
      } else {
        await onPasswordReset(normalizedEmail);
        setSuccessMessage(
          'تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني. تفقد صندوق الوارد أو الرسائل غير المرغوب فيها.'
        );
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'تعذر إتمام العملية حالياً. يرجى المحاولة مجدداً.';
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setIsGoogleLoading(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message) {
        setErrorMessage(message);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 bg-[#F8F7F4] px-5 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0F5132]/10 text-[#0F5132]">
                <Cloud className="h-4 w-4" />
              </div>
              <h2 id="auth-modal-title" className="text-base font-bold text-slate-950">
                المزامنة السحابية لحساب نماء
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              سجّل بأي بريد إلكتروني (iCloud، Outlook، Yahoo، Gmail، أو بريدك الخاص) لحفظ محفظتك ومزامنتها بين أجهزتك.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة تسجيل الدخول"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-slate-500 transition-colors hover:bg-stone-50 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Mode Tabs */}
          {mode !== 'reset' ? (
            <div
              role="tablist"
              aria-label="اختيار وضع الحساب"
              className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => setMode('signin')}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  mode === 'signin'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => setMode('signup')}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  mode === 'signup'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                إنشاء حساب جديد
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5">
              <span className="text-xs font-bold text-slate-900">استعادة كلمة المرور</span>
              <button
                type="button"
                onClick={() => setMode('signin')}
                className="text-xs font-semibold text-[#0F5132] hover:underline"
              >
                العودة لتسجيل الدخول
              </button>
            </div>
          )}

          {/* Email & Password Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-display-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  الاسم (اختياري)
                </label>
                <div className="relative">
                  <UserIcon className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثال: محمد العبدالله"
                    maxLength={80}
                    autoComplete="name"
                    className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white pr-9 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-slate-700"
              >
                البريد الإلكتروني (أي مزود بريد)
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-email"
                  type="email"
                  dir="ltr"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@icloud.com"
                  autoComplete="email"
                  className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white pr-9 pl-3 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    كلمة المرور
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => setMode('reset')}
                      className="text-[11px] font-semibold text-[#0F5132] hover:underline"
                    >
                      نسيت كلمة المرور؟
                    </button>
                  )}
                </div>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white pr-9 pl-10 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute top-1/2 left-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  تأكيد كلمة المرور
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    className="min-h-[42px] w-full rounded-xl border border-stone-200 bg-white pr-9 pl-3 text-left text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-amber-900"
              >
                {errorMessage}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-emerald-900"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5132]" />
                <span>{successMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || isGoogleLoading}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0B3D26] disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {mode === 'signin'
                  ? 'تسجيل الدخول بالبريد الإلكتروني'
                  : mode === 'signup'
                  ? 'إنشاء حساب ومزامنة المحفظة'
                  : 'إرسال رابط إعادة التعيين'}
              </span>
            </button>
          </form>

          {/* Divider + Quick Google Option */}
          {mode !== 'reset' && (
            <>
              <div className="relative flex items-center py-0.5">
                <div className="flex-1 border-t border-stone-200" />
                <span className="px-3 text-[11px] font-medium text-slate-400">
                  أو المتابعة السريعة عبر
                </span>
                <div className="flex-1 border-t border-stone-200" />
              </div>

              <button
                type="button"
                onClick={() => void handleGoogleClick()}
                disabled={isSubmitting || isGoogleLoading}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition-colors hover:bg-stone-50 disabled:opacity-60"
              >
                {isGoogleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span>المتابعة بحساب Google</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
