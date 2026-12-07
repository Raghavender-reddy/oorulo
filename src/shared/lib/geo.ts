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
