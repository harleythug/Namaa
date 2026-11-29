export type AuthModalMode = 'signin' | 'signup' | 'reset';

export interface EmailAuthFormValues {
  mode: AuthModalMode;
  email: string;
  password?: string;
  confirmPassword?: string;
  displayName?: string;
}

const STANDARD_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmailAddress(rawEmail: string): boolean {
  const email = rawEmail.trim();
  if (email.length < 5 || email.length > 254) return false;
  return STANDARD_EMAIL_REGEX.test(email);
}

export function validateEmailAuthInput(values: EmailAuthFormValues): string | null {
  const email = values.email.trim();
  if (!isValidEmailAddress(email)) {
    return 'يرجى إدخال بريد إلكتروني صحيح (مثل name@icloud.com أو name@outlook.com).';
  }

  if (values.mode === 'reset') {
    return null;
  }

  const password = values.password ?? '';
  if (password.length < 6) {
    return 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.';
  }
  if (password.length > 128) {
    return 'كلمة المرور طويلة جداً.';
  }

  if (values.mode === 'signup') {
    if (values.confirmPassword !== undefined && password !== values.confirmPassword) {
      return 'كلمتا المرور غير متطابقتين.';
    }
    if (values.displayName && values.displayName.trim().length > 80) {
      return 'الاسم يجب ألا يتجاوز 80 حرفاً.';
    }
  }

  return null;
}

export function mapFirebaseAuthError(
  code: string | undefined,
  options?: { hostname?: string; provider?: 'email' | 'google' }
): string {
  const host = options?.hostname?.trim();
  switch (code) {
    case 'auth/email-already-in-use':
      return 'هذا البريد الإلكتروني مسجل مسبقاً. يمكنك تسجيل الدخول مباشرة أو استعادة كلمة المرور.';
    case 'auth/invalid-email':
      return 'صيغة البريد الإلكتروني غير صحيحة.';
    case 'auth/weak-password':
      return 'كلمة المرور ضعيفة — يرجى اختيار 6 أحرف أو أرقام على الأقل.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    case 'auth/too-many-requests':
      return 'تم إجراء محاولات متكررة، يرجى الانتظار قليلاً ثم المحاولة مجدداً.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بالشبكة. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.';
    case 'auth/unauthorized-domain':
      return host
        ? `نطاق المعاينة (${host}) غير مضاف بعد في قائمة Authorized domains داخل Firebase Console (Authentication > Settings > Authorized domains) لتسجيل دخول Google. يمكنك التسجيل فوراً بالبريد الإلكتروني وكلمة المرور أعلاه، أو إضافة هذا النطاق في Firebase.`
        : 'هذا النطاق غير مضاف بعد في Authorized domains داخل Firebase Console لتسجيل دخول Google. يمكنك التسجيل فوراً بالبريد الإلكتروني وكلمة المرور أعلاه، أو إضافة النطاق في إعدادات Firebase.';
    case 'auth/operation-not-allowed':
      return options?.provider === 'google'
        ? 'تسجيل الدخول بحساب Google غير مفعّل بعد في مشروع Firebase (Authentication > Sign-in method > Google). يمكنك استخدام البريد الإلكتروني وكلمة المرور أعلاه.'
        : 'خيار التسجيل بالبريد الإلكتروني غير مفعّل بعد في لوحة Firebase (Authentication > Sign-in method > Email/Password).';
    case 'auth/configuration-not-found':
      return 'خدمة Authentication غير مفعّلة بعد في مشروع Firebase. يرجى الضغط على Get Started داخل Authentication في لوحة Firebase.';
    case 'auth/account-exists-with-different-credential':
      return 'يوجد حساب مسجل مسبقاً بهذا البريد عبر طريقة دخول أخرى. جرّب تسجيل الدخول بالبريد الإلكتروني وكلمة المرور.';
    case 'auth/app-not-authorized':
    case 'auth/invalid-api-key':
      return 'يرجى التحقق من إعدادات مشروع Firebase ومفتاح الـ API وصلاحيات النطاق.';
    case 'auth/user-disabled':
      return 'تم تعطيل هذا الحساب مؤقتاً.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/popup-blocked':
      return 'المتصفح منع النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة أو استخدام البريد الإلكتروني وكلمة المرور.';
    default:
      return code
        ? `تعذر إتمام تسجيل الدخول (${code}). جرّب التسجيل بالبريد الإلكتروني وكلمة المرور أو تحقق من إعدادات Firebase.`
        : 'تعذر إتمام العملية حالياً. يرجى المحاولة مجدداً.';
  }
}
