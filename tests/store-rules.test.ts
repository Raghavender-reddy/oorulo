import { describe, expect, it } from 'vitest';
import { checkRules, DEFAULT_RULES, rulesFromSettings } from '@/pages/workspaces/admin-rules/rules';

describe('store rules', () => {
  it('starts from the saved values', () => {
    const f = rulesFromSettings(new Map<string, unknown>([['min_order_paise', 25000], ['service_radius_meters', 5000], ['cod_enabled', false]]));
    expect(f.minOrderRs).toBe('250');
    expect(f.radiusKm).toBe('5');
    expect(f.codEnabled).toBe(false);
    expect(f.start).toBe('07:00');
  });
  it('turns the form into server values', () => {
    const r = checkRules({ ...DEFAULT_RULES, minOrderRs: '300', radiusKm: '4.5' });
    expect(r.ok && r.payload.min_order_paise).toBe(30000);
    expect(r.ok && r.payload.service_radius_meters).toBe(4500);
  });
  it('refuses closing before opening', () => {
    const r = checkRules({ ...DEFAULT_RULES, start: '19:00', end: '07:00' });
    expect(r.ok).toBe(false);
  });
  it('refuses a zero radius and a negative fee', () => {
    expect(checkRules({ ...DEFAULT_RULES, radiusKm: '0' }).ok).toBe(false);
    expect(checkRules({ ...DEFAULT_RULES, feeRs: '-1' }).ok).toBe(false);
  });
  it('refuses a very short accept time', () => {
    expect(checkRules({ ...DEFAULT_RULES, acceptSeconds: '10' }).ok).toBe(false);
  });
});
