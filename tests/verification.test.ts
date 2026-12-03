import { describe, expect, it } from 'vitest';
import { turnstileEnabled } from '../src/config/env.js';
import { verificationChange } from '../src/verification/onVerified.js';

describe('verificationChange', () => {
  it('Verified added (Captcha.bot, Double Counter, Turnstile, or by us) → welcome + mod-log', () => {
    expect(verificationChange({ verified: false }, { verified: true })).toBe('verified');
    expect(verificationChange({ verified: undefined }, { verified: true })).toBe('verified');
  });

  it('Security removes Unverified without giving Verified → we give Verified', () => {
    expect(verificationChange({ verified: false, unverified: true }, { verified: false, unverified: false })).toBe('grant');
  });

  it('Security removes Unverified AND gives Verified → only one welcome', () => {
    expect(verificationChange({ verified: false, unverified: true }, { verified: true, unverified: false })).toBe('verified');
  });

  it('ignores joins, unrelated role changes and unknown old state', () => {
    expect(verificationChange({ verified: false, unverified: false }, { verified: false, unverified: true })).toBeNull();
    expect(verificationChange({ verified: true }, { verified: true })).toBeNull();
    expect(verificationChange({ verified: false }, { verified: false, unverified: false })).toBeNull();
    expect(verificationChange({}, { verified: false, unverified: false })).toBeNull();
  });
});

describe('verification providers', () => {
  it('only turnstile and both need the web page', () => {
    expect(turnstileEnabled({ VERIFICATION_PROVIDER: 'external' })).toBe(false);
    expect(turnstileEnabled({ VERIFICATION_PROVIDER: 'captchabot' })).toBe(false);
    expect(turnstileEnabled({ VERIFICATION_PROVIDER: 'both' })).toBe(true);
  });
});
