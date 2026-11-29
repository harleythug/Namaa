import { useEffect } from 'react';
import { Cloud, X } from 'lucide-react';
import { EmailPasswordAuthForm } from './EmailPasswordAuthForm';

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
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3 sm:p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-200 bg-[#F8F7F4] px-5 py-3.5">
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
              سجّل بأي بريد إلكتروني (iCloud، Outlook، Yahoo، Gmail، أو بريدك الخاص) لتفعيل المزامنة السحابية فوراً بين أجهزتك.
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

        <div className="overflow-y-auto p-5">
          <EmailPasswordAuthForm
            idPrefix="modal-auth"
            onEmailSignIn={onEmailSignIn}
            onEmailSignUp={onEmailSignUp}
            onPasswordReset={onPasswordReset}
            onGoogleSignIn={onGoogleSignIn}
            onSuccess={onClose}
          />
        </div>
      </div>
    </div>
  );
}
