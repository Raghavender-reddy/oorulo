export interface DeviceFix {
  readonly lat: number;
  readonly lng: number;
  readonly accuracyM: number;
}

export type DeviceFixFailureReason = 'unsupported' | 'denied' | 'unavailable' | 'timeout';

export type DeviceFixResult =
  | { readonly ok: true; readonly value: DeviceFix }
  | {
      readonly ok: false;
      readonly reason: DeviceFixFailureReason;
      readonly message: string;
    };

/**
 * One high-accuracy device fix for eligibility. Never returns a cached or
 * default location: a missing or weak fix must block ordering.
 */
export function getFreshDeviceFix(timeoutMs = 10_000): Promise<DeviceFixResult> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return Promise.resolve({
      ok: false,
      reason: 'unsupported',
      message: 'Location is not supported on this device. Ordering is unavailable.',
    });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          ok: true,
          value: {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracyM: position.coords.accuracy,
          },
        });
      },
      (error) => {
        if (error.code === 1) {
          resolve({
            ok: false,
            reason: 'denied',
            message:
              'Location permission is required to order. Enable it for Mana Oori, then retry.',
          });
          return;
        }
        if (error.code === 3) {
          resolve({
            ok: false,
            reason: 'timeout',
            message: 'Could not get a location fix. Move to an open area and retry.',
          });
          return;
        }
        resolve({
          ok: false,
          reason: 'unavailable',
          message: 'Could not determine your location. Check GPS and retry.',
        });
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}
