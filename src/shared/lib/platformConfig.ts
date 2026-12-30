import { useEffect, useState } from 'react';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export interface PlatformConfig {
  readonly serviceStartIst: string;
  readonly serviceEndIst: string;
  readonly serviceRadiusMeters: number;
  readonly deliveryFeePaise: number;
  readonly minOrderPaise: number;
  readonly codMaxPaise: number;
  readonly restaurantSlaSeconds: number;
  readonly codEnabled: boolean;
  readonly upiEnabled: boolean;
  readonly pilotTownId: string;
}

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  serviceStartIst: '07:00',
  serviceEndIst: '19:00',
  serviceRadiusMeters: 5000,
  deliveryFeePaise: 2000,
  minOrderPaise: 20000,
  codMaxPaise: 200000,
  restaurantSlaSeconds: 300,
  codEnabled: true,
  upiEnabled: true,
  pilotTownId: 'a1000000-0000-4000-8000-000000000004',
};

function parseStringValue(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return fallback;
}

function parseNumberValue(raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export async function fetchPlatformConfig(): Promise<PlatformConfig> {
  if (!isSupabaseConfigured()) {
    return DEFAULT_PLATFORM_CONFIG;
  }

  try {
    const { data, error } = await getSupabaseClient()
      .from('platform_settings')
      .select('key, value')
      .in('key', [
        'service_start_ist',
        'service_end_ist',
        'service_radius_meters',
        'delivery_fee_paise',
        'min_order_paise',
        'cod_max_paise',
        'restaurant_sla_seconds',
        'cod_enabled',
        'upi_enabled',
        'pilot_town_id',
      ]);

    if (error || !data) {
      return DEFAULT_PLATFORM_CONFIG;
    }

    const map = new Map<string, unknown>(
      (data as Array<{ key: string; value: unknown }>).map((r) => [r.key, r.value]),
    );

    return {
      serviceStartIst: parseStringValue(
        map.get('service_start_ist'),
        DEFAULT_PLATFORM_CONFIG.serviceStartIst,
      ),
      serviceEndIst: parseStringValue(
        map.get('service_end_ist'),
        DEFAULT_PLATFORM_CONFIG.serviceEndIst,
      ),
      serviceRadiusMeters: parseNumberValue(
        map.get('service_radius_meters'),
        DEFAULT_PLATFORM_CONFIG.serviceRadiusMeters,
      ),
      deliveryFeePaise: parseNumberValue(
        map.get('delivery_fee_paise'),
        DEFAULT_PLATFORM_CONFIG.deliveryFeePaise,
      ),
      minOrderPaise: parseNumberValue(
        map.get('min_order_paise'),
        DEFAULT_PLATFORM_CONFIG.minOrderPaise,
      ),
      codMaxPaise: parseNumberValue(
        map.get('cod_max_paise'),
        DEFAULT_PLATFORM_CONFIG.codMaxPaise,
      ),
      restaurantSlaSeconds: parseNumberValue(
        map.get('restaurant_sla_seconds'),
        DEFAULT_PLATFORM_CONFIG.restaurantSlaSeconds,
      ),
      codEnabled:
        typeof map.get('cod_enabled') === 'boolean'
          ? (map.get('cod_enabled') as boolean)
          : DEFAULT_PLATFORM_CONFIG.codEnabled,
      upiEnabled:
        typeof map.get('upi_enabled') === 'boolean'
          ? (map.get('upi_enabled') as boolean)
          : DEFAULT_PLATFORM_CONFIG.upiEnabled,
      pilotTownId: parseStringValue(
        map.get('pilot_town_id'),
        DEFAULT_PLATFORM_CONFIG.pilotTownId,
      ),
    };
  } catch {
    return DEFAULT_PLATFORM_CONFIG;
  }
}

export function isWithinServiceHoursIst(
  config: PlatformConfig = DEFAULT_PLATFORM_CONFIG,
  now: Date = new Date(),
): boolean {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const currentHm = formatter.format(now).replace(/^24:/, '00:');
  return currentHm >= config.serviceStartIst && currentHm <= config.serviceEndIst;
}

/**
 * Formats a 24-hour time string ("07:00", "19:30", or "07:00:00") into a
 * compact 12-hour label such as "7am", "7:30pm", or "12pm".
 */
export function formatTimeLabel(time24: string): string {
  const [rawHour = '0', rawMinute = '0'] = time24.trim().split(':');
  const hour24 = Number.parseInt(rawHour, 10);
  const minute = Number.parseInt(rawMinute, 10);
  if (!Number.isFinite(hour24) || hour24 < 0 || hour24 > 23) {
    return time24;
  }
  const suffix = hour24 >= 12 ? 'pm' : 'am';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  if (Number.isFinite(minute) && minute > 0) {
    return `${hour12}:${String(minute).padStart(2, '0')}${suffix}`;
  }
  return `${hour12}${suffix}`;
}

export function formatServiceHoursRange(startTime24: string, endTime24: string): string {
  return `${formatTimeLabel(startTime24)}–${formatTimeLabel(endTime24)}`;
}

export function formatPaymentMethodsLabel(
  config: Pick<PlatformConfig, 'codEnabled' | 'upiEnabled'>,
): string {
  if (config.codEnabled && config.upiEnabled) return 'Cash / UPI';
  if (config.codEnabled) return 'Cash on Delivery';
  if (config.upiEnabled) return 'UPI';
  return 'Pay at door';
}

let cachedPlatformConfig: PlatformConfig | null = null;
let cachedAtMs = 0;
const PLATFORM_CONFIG_TTL_MS = 1000 * 60 * 5;

export function invalidatePlatformConfigCache(): void {
  cachedPlatformConfig = null;
  cachedAtMs = 0;
}

export function usePlatformConfig(): PlatformConfig {
  const [config, setConfig] = useState<PlatformConfig>(
    cachedPlatformConfig ?? DEFAULT_PLATFORM_CONFIG,
  );

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      return;
    }
    if (cachedPlatformConfig && Date.now() - cachedAtMs < PLATFORM_CONFIG_TTL_MS) {
      setConfig(cachedPlatformConfig);
      return;
    }

    let cancelled = false;
    void fetchPlatformConfig().then((next) => {
      cachedPlatformConfig = next;
      cachedAtMs = Date.now();
      if (!cancelled) {
        setConfig(next);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return config;
}
