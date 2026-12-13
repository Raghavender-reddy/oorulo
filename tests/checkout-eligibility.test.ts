import { describe, expect, it } from 'vitest';
import {
  MAX_DEVICE_ACCURACY_METERS,
  isAcceptableAccuracy,
  isValidAddress,
  isValidDropPoint,
  isValidPhone,
  normalizePhone,
} from '@/features/checkout/model/checkoutRules';
import { EligibilityError, mapPostgrestError } from '@/shared/lib/result';

describe('checkout eligibility rules', () => {
  it('normalises 10-digit Indian numbers and keeps country codes', () => {
    expect(normalizePhone('98480 11101')).toBe('+919848011101');
    expect(normalizePhone('+91 98480 11101')).toBe('+919848011101');
    expect(normalizePhone('')).toBe('');
  });

  it('accepts 10–15 digits only', () => {
    expect(isValidPhone('+919848011101')).toBe(true);
    expect(isValidPhone('9848011101')).toBe(true);
    expect(isValidPhone('98480')).toBe(false);
    expect(isValidPhone('1234567890123456')).toBe(false);
  });

  it('requires a real address and a valid drop point', () => {
    expect(isValidAddress('12-4 Main Bazar, Makthal')).toBe(true);
    expect(isValidAddress('   ')).toBe(false);
    expect(isValidDropPoint(16.5011, 77.5133)).toBe(true);
    expect(isValidDropPoint(null, 77.5133)).toBe(false);
    expect(isValidDropPoint(16.5011, 200)).toBe(false);
  });

  it('rejects weak GPS fixes above the 100 m budget', () => {
    expect(isAcceptableAccuracy(10)).toBe(true);
    expect(isAcceptableAccuracy(MAX_DEVICE_ACCURACY_METERS)).toBe(true);
    expect(isAcceptableAccuracy(MAX_DEVICE_ACCURACY_METERS + 1)).toBe(false);
    expect(isAcceptableAccuracy(0)).toBe(false);
    expect(isAcceptableAccuracy(Number.NaN)).toBe(false);
  });

  it.each([
    ['P0016', 'outside delivery area'],
    ['P0017', 'outside operating hours'],
    ['P0018', 'hub paused'],
    ['P0019', 'weak GPS fix'],
    ['P0020', 'no hub for this town'],
  ])('maps %s to EligibilityError', (code, message) => {
    const mapped = mapPostgrestError({ code, message }, 'createOrderV3');
    expect(mapped).toBeInstanceOf(EligibilityError);
    expect(mapped.code).toBe('ELIGIBILITY_FAILED');
    expect(mapped.sqlState).toBe(code);
    expect(mapped.message).toBe(message);
  });
});
