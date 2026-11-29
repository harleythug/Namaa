import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidEmailAddress,
  mapFirebaseAuthError,
  validateEmailAuthInput,
} from './authValidation';

test('accepts any valid email domain (iCloud, Outlook, Yahoo, custom corporate, Gmail)', () => {
  assert.equal(isValidEmailAddress('investor@icloud.com'), true);
  assert.equal(isValidEmailAddress('mohamed@outlook.sa'), true);
  assert.equal(isValidEmailAddress('sara.ali@yahoo.com'), true);
  assert.equal(isValidEmailAddress('cfo@company.com.sa'), true);
  assert.equal(isValidEmailAddress('user+dividends@proton.me'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress('missing@domain'), false);
});

test('validates signup password length and confirmation match', () => {
  assert.ok(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'investor@icloud.com',
      password: '123',
      confirmPassword: '123',
    })
  );
  assert.ok(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'investor@icloud.com',
      password: 'password123',
      confirmPassword: 'password456',
    })
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      email: 'investor@icloud.com',
      password: 'password123',
      confirmPassword: 'password123',
      displayName: 'أحمد',
    }),
    null
  );
});

test('validates password reset mode with email only', () => {
  assert.equal(
    validateEmailAuthInput({
      mode: 'reset',
      email: 'investor@outlook.com',
    }),
    null
  );
  assert.ok(
    validateEmailAuthInput({
      mode: 'reset',
      email: 'invalid',
    })
  );
});

test('maps Firebase auth error codes to clear Arabic guidance', () => {
  assert.ok(mapFirebaseAuthError('auth/operation-not-allowed').includes('Firebase'));
  assert.ok(
    mapFirebaseAuthError('auth/operation-not-allowed', { provider: 'google' }).includes('Google')
  );
  assert.ok(
    mapFirebaseAuthError('auth/unauthorized-domain', {
      hostname: 'ais-dev-example.run.app',
      provider: 'google',
    }).includes('ais-dev-example.run.app')
  );
  assert.ok(
    mapFirebaseAuthError('auth/unauthorized-domain', {
      hostname: 'ais-dev-example.run.app',
      provider: 'google',
    }).includes('Authorized domains')
  );
  assert.ok(mapFirebaseAuthError('auth/configuration-not-found').includes('Authentication'));
  assert.ok(mapFirebaseAuthError('auth/some-future-code').includes('auth/some-future-code'));
  assert.ok(mapFirebaseAuthError('auth/email-already-in-use').includes('مسجل مسبقاً'));
  assert.ok(mapFirebaseAuthError('auth/invalid-credential').includes('غير صحيحة'));
  assert.equal(mapFirebaseAuthError('auth/popup-closed-by-user'), '');
});
