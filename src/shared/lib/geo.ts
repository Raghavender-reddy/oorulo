export interface GeoCoordinates {
  readonly lat: number;
  readonly lng: number;
}

function parseEwkbHexPoint(hex: string): GeoCoordinates | null {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length < 42) {
    return null;
  }

  const byteLength = clean.length / 2;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i += 1) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }

  const view = new DataView(bytes.buffer);
  const littleEndian = view.getUint8(0) === 1;
  const typeWithFlags = view.getUint32(1, littleEndian);
  const hasSrid = (typeWithFlags & 0x20000000) !== 0;
  const coordOffset = hasSrid ? 9 : 5;

  if (bytes.byteLength < coordOffset + 16) {
    return null;
  }

  const lng = view.getFloat64(coordOffset, littleEndian);
  const lat = view.getFloat64(coordOffset + 8, littleEndian);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

export function extractGeoPoint(row: {
  readonly lat?: unknown;
  readonly lng?: unknown;
  readonly location?: unknown;
  readonly center?: unknown;
}): GeoCoordinates | null {
  if (typeof row.lat === 'number' && typeof row.lng === 'number') {
    return { lat: row.lat, lng: row.lng };
  }

  const rawGeo = row.location ?? row.center;
  if (rawGeo !== null && typeof rawGeo === 'object') {
    const geo = rawGeo as { type?: unknown; coordinates?: unknown };
    if (geo.type === 'Point' && Array.isArray(geo.coordinates) && geo.coordinates.length >= 2) {
      const lngVal = geo.coordinates[0];
      const latVal = geo.coordinates[1];
      if (typeof lngVal === 'number' && typeof latVal === 'number') {
        return { lat: latVal, lng: lngVal };
      }
    }
  }

  if (typeof rawGeo === 'string') {
    const wktMatch = /^POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)$/i.exec(
      rawGeo.trim(),
    );
    if (wktMatch !== null) {
      const lngStr = wktMatch[1];
      const latStr = wktMatch[2];
      if (lngStr !== undefined && latStr !== undefined) {
        return { lat: Number(latStr), lng: Number(lngStr) };
      }
    }
    return parseEwkbHexPoint(rawGeo);
  }

  return null;
}

export interface AddressSuggestion {
  readonly displayName: string;
  readonly lat: number;
  readonly lng: number;
  readonly postcode?: string;
  readonly locality?: string;
  readonly provider: 'PHOTON' | 'NOMINATIM';
}

export interface GeocodeSearchResult {
  readonly suggestions: AddressSuggestion[];
  readonly error: string | null;
}

/**
 * Great-circle Haversine distance in meters (matches PostGIS ST_DWithin within <0.5% tolerance).
 */
export function haversineDistanceMeters(a: GeoCoordinates, b: GeoCoordinates): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
}

export function isWithinServiceRadius(
  center: GeoCoordinates,
  point: GeoCoordinates,
  radiusMeters = 10_000,
): { readonly serviceable: boolean; readonly distanceMeters: number } {
  const distanceMeters = haversineDistanceMeters(center, point);
  return {
    serviceable: distanceMeters <= radiusMeters,
    distanceMeters,
  };
}

/**
 * Queries Photon geocoder first, falling back to Nominatim for forward address lookup.
 * Rejects empty/unverified coordinates and returns an explicit error message if unreachable.
 */
export async function searchAddressSuggestions(
  rawQuery: string,
  limit = 5,
): Promise<GeocodeSearchResult> {
  const query = rawQuery.trim();
  if (query.length < 3) {
    return { suggestions: [], error: 'Enter at least 3 characters to search an address.' };
  }

  try {
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=16.4978&lon=77.5108&limit=${limit}&lang=en`;
    const res = await fetch(photonUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const json = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            city?: string;
            town?: string;
            state?: string;
            postcode?: string;
            countrycode?: string;
          };
        }>;
      };
      const suggestions: AddressSuggestion[] = [];
      for (const f of json.features ?? []) {
        const coords = f.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
        const p = f.properties ?? {};
        if (p.countrycode && p.countrycode.toUpperCase() !== 'IN') continue;
        if (lat < 6 || lat > 38 || lng < 68 || lng > 98) continue;
        const locality = p.city ?? p.town ?? p.state;
        const label = [p.name, p.street, locality, p.postcode].filter(Boolean).join(', ');
        if (!label) continue;
        suggestions.push({
          displayName: label,
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          postcode: p.postcode,
          locality,
          provider: 'PHOTON',
        });
      }
      if (suggestions.length > 0) {
        return { suggestions, error: null };
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=${limit}&q=${encodeURIComponent(query)}`;
    const res = await fetch(nomUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      return { suggestions: [], error: `Location lookup failed (HTTP ${res.status}).` };
    }
    const items = (await res.json()) as Array<{
      display_name?: string;
      lat?: string;
      lon?: string;
      address?: { postcode?: string; city?: string; town?: string; village?: string; state?: string };
    }>;
    const suggestions: AddressSuggestion[] = [];
    for (const item of items) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!item.display_name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      suggestions.push({
        displayName: item.display_name,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        postcode: item.address?.postcode,
        locality: item.address?.city ?? item.address?.town ?? item.address?.village ?? item.address?.state,
        provider: 'NOMINATIM',
      });
    }
    if (suggestions.length === 0) {
      return {
        suggestions: [],
        error: 'Location could not be verified. Check spelling or pick manually on the map.',
      };
    }
    return { suggestions, error: null };
  } catch {
    return {
      suggestions: [],
      error: 'Geocoding service timed out or is offline. Verify manually on the map.',
    };
  }
}

export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
): Promise<{ readonly displayName: string | null; readonly error: string | null }> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) },
    );
    if (!res.ok) {
      return { displayName: null, error: `Reverse geocoding failed (HTTP ${res.status})` };
    }
    const json = (await res.json()) as { display_name?: string };
    return { displayName: json.display_name ?? null, error: null };
  } catch {
    return { displayName: null, error: 'Reverse geocoding timed out or offline' };
  }
}
