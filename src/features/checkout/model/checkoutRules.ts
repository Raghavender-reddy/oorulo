const MAX_ACCURACY_METERS = 100;

export function digitCount(value: string): number {
  return (value.match(/\d/g) ?? []).length;
}

/** 10–15 digits, with an optional country code. */
export function isValidPhone(value: string): boolean {
  const digits = digitCount(value);
  return digits >= 10 && digits <= 15;
}

/** Normalise to E.164-ish form so the server stores one shape. */
export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 0) {
    return '';
  }
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  return `+${digits}`;
}

export function isValidAddress(value: string): boolean {
  return value.trim().length >= 5;
}

export function isValidDropPoint(
  lat: number | null | undefined,
  lng: number | null | undefined,
): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isAcceptableAccuracy(accuracyM: number): boolean {
  return Number.isFinite(accuracyM) && accuracyM > 0 && accuracyM <= MAX_ACCURACY_METERS;
}

export const MAX_DEVICE_ACCURACY_METERS = MAX_ACCURACY_METERS;
