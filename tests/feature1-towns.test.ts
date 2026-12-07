import type { SupabaseClient } from '@supabase/supabase-js';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResolveNearestTownResponseSchema } from '@/entities/town';
import {
  detectPwaPlatform,
  usePwaInstall,
  type BeforeInstallPromptEvent,
} from '@/features/pwa-install';
import { SupabaseTownRepository } from '@/shared/adapters/supabase/SupabaseTownRepository';
import {
  DatabaseError,
  InvalidStatusTransitionError,
  MinOrderError,
  NetworkError,
  NotFoundError,
  OutOfStockError,
  ShopClosedError,
  UnauthorizedError,
  ValidationError,
} from '@/shared/lib/result';

const SAMPLE_TOWN = {
  id: 'a1000000-0000-4000-8000-000000000001',
  name: 'Dharwad',
  slug: 'dharwad',
  state: 'Karnataka',
  lat: 15.4589,
  lng: 75.0078,
  service_radius_meters: 15000,
  default_search_radius_meters: 10000,
  default_delivery_fee_paise: 2000,
  free_delivery_above_paise: 29900,
  commission_bps: 0,
  enabled_categories: ['Groceries', 'Food', 'Pharmacy', 'Home Services', 'Repairs'],
  is_launched: true,
};

describe('Feature 1 — Town Geo-Discovery & PWA Shell', () => {
  describe('(a) Zod validation of resolve_nearest_town payloads', () => {
    it('validates a matched resolve_nearest_town response', () => {
      const payload = {
        matched: true,
        town: SAMPLE_TOWN,
        distance_km: 1.42,
        all_launched_towns: [SAMPLE_TOWN],
      };

      const parsed = ResolveNearestTownResponseSchema.safeParse(payload);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.matched).toBe(true);
        expect(parsed.data.town?.slug).toBe('dharwad');
        expect(parsed.data.distance_km).toBe(1.42);
      }
    });

    it('validates an unmatched resolve_nearest_town response with fallback towns', () => {
      const payload = {
        matched: false,
        town: null,
        distance_km: null,
        all_launched_towns: [SAMPLE_TOWN],
      };

      const parsed = ResolveNearestTownResponseSchema.safeParse(payload);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.matched).toBe(false);
        expect(parsed.data.town).toBeNull();
        expect(parsed.data.all_launched_towns).toHaveLength(1);
      }
    });

    it('rejects inconsistent matched=true with town=null', () => {
      const parsed = ResolveNearestTownResponseSchema.safeParse({
        matched: true,
        town: null,
        distance_km: null,
        all_launched_towns: [],
      });
      expect(parsed.success).toBe(false);
    });

    it('rejects inconsistent matched=false with non-null town', () => {
      const parsed = ResolveNearestTownResponseSchema.safeParse({
        matched: false,
        town: SAMPLE_TOWN,
        distance_km: 5,
        all_launched_towns: [SAMPLE_TOWN],
      });
      expect(parsed.success).toBe(false);
    });
  });

  describe('(b) SupabaseTownRepository error mapping & query adapters', () => {
    function createMockClient(overrides: {
      rpc?: ReturnType<typeof vi.fn>;
      from?: ReturnType<typeof vi.fn>;
    }): SupabaseClient {
      return {
        rpc: overrides.rpc ?? vi.fn(),
        from: overrides.from ?? vi.fn(),
      } as unknown as SupabaseClient;
    }

    it('rejects out-of-range coordinates before calling RPC', async () => {
      const rpc = vi.fn();
      const repo = new SupabaseTownRepository(createMockClient({ rpc }));

      const res = await repo.resolveNearestTown(120, 75);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
      expect(rpc).not.toHaveBeenCalled();
    });

    it.each([
      ['P0001', OutOfStockError],
      ['P0002', ShopClosedError],
      ['P0003', MinOrderError],
      ['P0004', InvalidStatusTransitionError],
      ['42501', UnauthorizedError],
      ['22023', ValidationError],
      ['99999', DatabaseError],
    ] as const)('maps SQLSTATE %s to the expected DomainError subclass', async (sqlState, ErrorClass) => {
      const rpc = vi.fn().mockResolvedValue({
        data: null,
        error: { code: sqlState, message: `Simulated ${sqlState} error`, details: null },
      });
      const repo = new SupabaseTownRepository(createMockClient({ rpc }));

      const res = await repo.resolveNearestTown(15.4589, 75.0078);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ErrorClass);
      }
    });

    it('maps thrown network failures to NetworkError', async () => {
      const rpc = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
      const repo = new SupabaseTownRepository(createMockClient({ rpc }));

      const res = await repo.resolveNearestTown(15.4589, 75.0078);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(NetworkError);
      }
    });

    it('maps malformed RPC response to ValidationError', async () => {
      const rpc = vi.fn().mockResolvedValue({
        data: { matched: true, town: null, all_launched_towns: [] },
        error: null,
      });
      const repo = new SupabaseTownRepository(createMockClient({ rpc }));

      const res = await repo.resolveNearestTown(15.4589, 75.0078);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('returns NotFoundError when getTownBySlug finds no row', async () => {
      const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      const eqLaunched = vi.fn().mockReturnValue({ maybeSingle });
      const eqSlug = vi.fn().mockReturnValue({ eq: eqLaunched });
      const select = vi.fn().mockReturnValue({ eq: eqSlug });
      const from = vi.fn().mockReturnValue({ select });

      const repo = new SupabaseTownRepository(createMockClient({ from }));
      const res = await repo.getTownBySlug('unknown-town');

      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(NotFoundError);
      }
    });

    it('parses GeoJSON Point coordinates in listLaunchedTowns', async () => {
      const order = vi.fn().mockResolvedValue({
        data: [
          {
            ...SAMPLE_TOWN,
            center: { type: 'Point', coordinates: [75.0078, 15.4589] },
          },
        ],
        error: null,
      });
      const eq = vi.fn().mockReturnValue({ order });
      const select = vi.fn().mockReturnValue({ eq });
      const from = vi.fn().mockReturnValue({ select });

      const repo = new SupabaseTownRepository(createMockClient({ from }));
      const res = await repo.listLaunchedTowns();

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(1);
        expect(res.value[0]?.lat).toBeCloseTo(15.4589, 4);
        expect(res.value[0]?.lng).toBeCloseTo(75.0078, 4);
      }
    });
  });

  describe('(c) usePwaInstall platform detection for iOS Safari vs. Android Chrome', () => {
    const IOS_SAFARI_UA =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const IOS_CHROME_UA =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.6422.80 Mobile/15E148 Safari/604.1';
    const ANDROID_CHROME_UA =
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36';
    const IPAD_DESKTOP_UA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

    const originalUserAgent = navigator.userAgent;

    beforeEach(() => {
      localStorage.clear();
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    });

    afterEach(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: originalUserAgent,
        configurable: true,
      });
      vi.restoreAllMocks();
    });

    it('detects iOS Safari and iPadOS Safari correctly while excluding iOS Chrome', () => {
      expect(detectPwaPlatform(IOS_SAFARI_UA, false)).toEqual({
        platform: 'ios-safari',
        isIosSafari: true,
        isStandalone: false,
      });

      expect(detectPwaPlatform(IPAD_DESKTOP_UA, false, 5)).toEqual({
        platform: 'ios-safari',
        isIosSafari: true,
        isStandalone: false,
      });

      expect(detectPwaPlatform(IOS_CHROME_UA, false).isIosSafari).toBe(false);

      expect(detectPwaPlatform(ANDROID_CHROME_UA, false)).toEqual({
        platform: 'android-chromium',
        isIosSafari: false,
        isStandalone: false,
      });
    });

    it('shows dismissible iOS Safari banner and persists dismissal', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: IOS_SAFARI_UA,
        configurable: true,
      });

      const { result } = renderHook(() => usePwaInstall());
      expect(result.current.platformInfo.isIosSafari).toBe(true);
      expect(result.current.showIosBanner).toBe(true);
      expect(result.current.canPromptInstall).toBe(false);

      act(() => {
        result.current.dismissIosBanner();
      });

      expect(result.current.showIosBanner).toBe(false);
      expect(localStorage.getItem('townmarket_ios_install_banner_dismissed_v1')).toBe('1');
    });

    it('captures Android Chrome beforeinstallprompt and triggers install', async () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: ANDROID_CHROME_UA,
        configurable: true,
      });

      const { result } = renderHook(() => usePwaInstall());
      expect(result.current.platformInfo.platform).toBe('android-chromium');
      expect(result.current.showIosBanner).toBe(false);
      expect(result.current.canPromptInstall).toBe(false);

      const promptSpy = vi.fn().mockResolvedValue(undefined);
      const fakeEvent = new Event('beforeinstallprompt') as BeforeInstallPromptEvent;
      Object.defineProperty(fakeEvent, 'platforms', { value: ['web'] });
      Object.defineProperty(fakeEvent, 'prompt', { value: promptSpy });
      Object.defineProperty(fakeEvent, 'userChoice', {
        value: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
      });

      act(() => {
        window.dispatchEvent(fakeEvent);
      });

      expect(result.current.canPromptInstall).toBe(true);

      let outcome: 'accepted' | 'dismissed' | 'unavailable' = 'unavailable';
      await act(async () => {
        outcome = await result.current.promptInstall();
      });

      expect(promptSpy).toHaveBeenCalledTimes(1);
      expect(outcome).toBe('accepted');
      expect(result.current.canPromptInstall).toBe(false);
    });
  });
});
