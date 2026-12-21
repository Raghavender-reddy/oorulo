export interface RulesForm {
  readonly start: string;
  readonly end: string;
  readonly radiusKm: string;
  readonly feeRs: string;
  readonly minOrderRs: string;
  readonly acceptSeconds: string;
  readonly codEnabled: boolean;
  readonly upiEnabled: boolean;
  readonly autoAssign: boolean;
}

export const DEFAULT_RULES: RulesForm = {
  start: '07:00',
  end: '19:00',
  radiusKm: '5',
  feeRs: '20',
  minOrderRs: '200',
  acceptSeconds: '300',
  codEnabled: true,
  upiEnabled: true,
  autoAssign: false,
};

type Raw = ReadonlyMap<string, unknown>;

const num = (raw: unknown): number | null => {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** Current values from platform_settings rows; missing keys fall back to the defaults. */
export function rulesFromSettings(map: Raw): RulesForm {
  const text = (k: string, d: string) => (typeof map.get(k) === 'string' && String(map.get(k)).trim() ? String(map.get(k)).trim() : d);
  const bool = (k: string, d: boolean) => (typeof map.get(k) === 'boolean' ? (map.get(k) as boolean) : d);
  const radius = num(map.get('service_radius_meters'));
  const fee = num(map.get('delivery_fee_paise'));
  const min = num(map.get('min_order_paise'));
  const sla = num(map.get('restaurant_sla_seconds'));
  return {
    start: text('service_start_ist', DEFAULT_RULES.start),
    end: text('service_end_ist', DEFAULT_RULES.end),
    radiusKm: radius !== null ? String(radius / 1000) : DEFAULT_RULES.radiusKm,
    feeRs: fee !== null ? String(fee / 100) : DEFAULT_RULES.feeRs,
    minOrderRs: min !== null ? String(min / 100) : DEFAULT_RULES.minOrderRs,
    acceptSeconds: sla !== null ? String(sla) : DEFAULT_RULES.acceptSeconds,
    codEnabled: bool('cod_enabled', true),
    upiEnabled: bool('upi_enabled', true),
    autoAssign: bool('auto_assign_riders', bool('auto_assign_enabled', false)),
  };
}

export type RulesCheck =
  | { readonly ok: true; readonly payload: Record<string, string | number | boolean> }
  | { readonly ok: false; readonly message: string };

/** Same checks as the server, so the admin sees the problem before saving. */
export function checkRules(form: RulesForm): RulesCheck {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!time.test(form.start) || !time.test(form.end)) {
    return { ok: false, message: 'Enter opening and closing time like 07:00.' };
  }
  if (form.end <= form.start) {
    return { ok: false, message: 'Closing time must be after opening time.' };
  }
  const radius = Number(form.radiusKm);
  if (!Number.isFinite(radius) || radius <= 0 || radius > 50) {
    return { ok: false, message: 'Delivery radius must be above 0 and at most 50 km.' };
  }
  const fee = Number(form.feeRs);
  if (!Number.isFinite(fee) || fee < 0) {
    return { ok: false, message: 'Delivery fee cannot be negative.' };
  }
  const min = Number(form.minOrderRs);
  if (!Number.isFinite(min) || min < 0) {
    return { ok: false, message: 'Minimum order cannot be negative.' };
  }
  const sla = Number(form.acceptSeconds);
  if (!Number.isInteger(sla) || sla < 30 || sla > 3600) {
    return { ok: false, message: 'Restaurant accept time must be between 30 and 3600 seconds.' };
  }
  return {
    ok: true,
    payload: {
      service_start_ist: form.start,
      service_end_ist: form.end,
      service_radius_meters: Math.round(radius * 1000),
      delivery_fee_paise: Math.round(fee * 100),
      min_order_paise: Math.round(min * 100),
      restaurant_sla_seconds: sla,
      cod_enabled: form.codEnabled,
      upi_enabled: form.upiEnabled,
      auto_assign_riders: form.autoAssign,
    },
  };
}
