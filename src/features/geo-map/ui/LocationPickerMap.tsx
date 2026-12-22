import { LocateFixed, MapPin, Search } from 'lucide-react';
import type { Map as LeafletMap } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import {
  reverseGeocodeCoords,
  searchAddressSuggestions,
  type AddressSuggestion,
} from '@/shared/lib/geo';

export interface LocationPickerMapProps {
  readonly lat: number;
  readonly lng: number;
  readonly onChange: (coords: {
    readonly lat: number;
    readonly lng: number;
    readonly suggestedAddress?: string;
  }) => void;
}

export function LocationPickerMap({ lat, lng, onChange }: LocationPickerMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const pinRef = useRef({ lat, lng });
  pinRef.current = { lat, lng };
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [isGeocoding, setGeocoding] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const reverseGeocode = async (nextLat: number, nextLng: number) => {
    setGeocoding(true);
    setGeoMessage(null);
    const { displayName, error } = await reverseGeocodeCoords(nextLat, nextLng);
    setGeocoding(false);
    if (error) {
      setGeoMessage(error);
    }
    onChangeRef.current({
      lat: nextLat,
      lng: nextLng,
      suggestedAddress: displayName ?? undefined,
    });
  };

  const handleAddressSearch = async () => {
    setGeocoding(true);
    setGeoMessage(null);
    const result = await searchAddressSuggestions(searchQuery, 5);
    setGeocoding(false);
    setSuggestions(result.suggestions);
    if (result.error) {
      setGeoMessage(result.error);
    }
  };

  const handleSelectSuggestion = (s: AddressSuggestion) => {
    setSuggestions([]);
    setSearchQuery(s.displayName);
    setGeoMessage(`Verified via ${s.provider}: ${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`);
    onChangeRef.current({
      lat: s.lat,
      lng: s.lng,
      suggestedAddress: s.displayName,
    });
  };

  useEffect(() => {
    if (!mapElRef.current) {
      return;
    }

    let cleanup: (() => void) | undefined;
    let cancelled = false;

    void (async () => {
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');

      if (cancelled || !mapElRef.current) {
        return;
      }

      // The pin stays fixed in the middle of the map; the customer drags the map under it.
      const start = pinRef.current;
      const map = L.map(mapElRef.current).setView([start.lat, start.lng], 17);
      mapRef.current = map;
      map.attributionControl?.setPrefix(false);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OSM',
        maxZoom: 19,
      }).addTo(map);

      // Ensure responsive resize recalculates tile bounds cleanly
      setTimeout(() => map.invalidateSize(), 150);

      map.on('moveend', () => {
        const c = map.getCenter();
        const nextLat = Number(c.lat.toFixed(6));
        const nextLng = Number(c.lng.toFixed(6));
        const cur = pinRef.current;
        if (Math.abs(nextLat - cur.lat) < 0.00001 && Math.abs(nextLng - cur.lng) < 0.00001) {
          return;
        }
        void reverseGeocode(nextLat, nextLng);
      });

      cleanup = () => {
        mapRef.current = null;
        map.remove();
      };
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  // When search or GPS changes the pin from outside, move the map to it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const c = map.getCenter();
    if (Math.abs(c.lat - lat) > 0.00001 || Math.abs(c.lng - lng) > 0.00001) {
      map.setView([lat, lng], Math.max(map.getZoom(), 17));
    }
  }, [lat, lng]);

  const handleUseCurrentGps = () => {
    if (!('geolocation' in navigator)) {
      setGeoMessage('Browser geolocation is unavailable on this device.');
      return;
    }
    setGeoMessage('Requesting GPS permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        void reverseGeocode(nextLat, nextLng);
      },
      (err) => {
        setGeoMessage(
          err.code === 1
            ? 'GPS permission denied. Search an address or tap the map instead.'
            : 'Unable to acquire GPS fix. Search an address or tap the map instead.',
        );
      },
      { timeout: 10000, enableHighAccuracy: true },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleAddressSearch();
            }
          }}
          placeholder="Search street, landmark or PIN code"
          className="min-w-0 flex-1 rounded-xl border border-line bg-white px-3 py-2.5 text-sm focus:border-brand focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void handleAddressSearch()}
          className="inline-flex items-center gap-1 rounded-xl bg-ink px-4 py-2.5 text-sm font-bold text-white"
        >
          <Search className="h-3.5 w-3.5" />
          Find
        </button>
      </div>

      {suggestions.length > 0 ? (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-line bg-white p-1.5 shadow-sm">
          {suggestions.map((s, idx) => (
            <button
              key={`${s.lat}-${s.lng}-${idx}`}
              type="button"
              onClick={() => handleSelectSuggestion(s)}
              className="flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] hover:bg-tint"
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
              <span className="min-w-0 flex-1 text-ink">{s.displayName}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-bold text-ink">Drag the map to put the pin on your house</span>
        <button
          type="button"
          onClick={handleUseCurrentGps}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand bg-white px-2.5 py-1.5 text-[12px] font-bold text-brand"
        >
          <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
          My location
        </button>
      </div>
      <div className="relative isolate">
        <div
          ref={mapElRef}
          className="h-[52vh] max-h-[480px] min-h-[320px] w-full overflow-hidden rounded-xl border border-line bg-tint"
        />
        <div className="pointer-events-none absolute top-1/2 left-1/2 z-[1000] -translate-x-1/2 -translate-y-full">
          <MapPin className="h-10 w-10 fill-brand text-white drop-shadow-md" aria-hidden="true" />
        </div>
      </div>
      <p className="text-[12px] text-muted">
        {isGeocoding
          ? 'Finding the address...'
          : geoMessage ?? 'Zoom in with + and drag the map until the pin is exactly on your house.'}
      </p>
    </div>
  );
}
