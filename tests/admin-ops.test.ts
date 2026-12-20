import { describe, expect, it } from 'vitest';
import { cashTotals, checkRefund, contactLooksValid, rpcProblem, todayIst, type CashRow } from '@/pages/workspaces/admin-rules/ops';

const row = (o: Partial<CashRow>): CashRow => ({ partner_id: 'p', name: 'R', expected_paise: 0, handed_over_paise: 0, shortfall_paise: 0, status: 'PENDING', notes: null, ...o });

describe('admin ops helpers', () => {
  it('adds up the day', () => {
    const t = cashTotals([
      row({ expected_paise: 50000, handed_over_paise: 50000, shortfall_paise: 0, status: 'SETTLED' }),
      row({ expected_paise: 30000, handed_over_paise: 25000, shortfall_paise: 5000, status: 'SHORTFALL_OPEN' }),
    ]);
    expect(t).toEqual({ expected: 80000, handed: 75000, open: 5000 });
  });
  it('checks a refund', () => {
    expect(checkRefund('', 10000)).toEqual({ ok: true, paise: null });
    expect(checkRefund('50', 10000)).toEqual({ ok: true, paise: 5000 });
    expect(checkRefund('101', 10000).ok).toBe(false);
    expect(checkRefund('0', 10000).ok).toBe(false);
    expect(checkRefund('10', null).ok).toBe(false);
  });
  it('checks a rider contact', () => {
    expect(contactLooksValid('a@b.co')).toBe(true);
    expect(contactLooksValid('98765 43210')).toBe(true);
    expect(contactLooksValid('12345')).toBe(false);
  });
  it('shows the day in IST', () => {
    expect(todayIst(new Date('2026-12-19T20:00:00Z'))).toBe('2026-12-20');
  });
  it('cleans server messages', () => {
    expect(rpcProblem({ message: 'RIDER_NOT_FOUND: that person has not signed in to the app yet' })).toBe('that person has not signed in to the app yet');
    expect(rpcProblem({ message: 'x', code: '42501' })).toBe('You do not have permission to do this.');
  });
});
