import { LocateFixed, MapPin, Search } from 'lucide-react';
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

      const map = L.map(mapElRef.current).setView([lat, lng], 14);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const marker = L.circleMarker([lat, lng], {
        radius: 10,
        color: '#FFFFFF',
        fillColor: '#059669',
        fillOpacity: 1,
        weight: 3,
      }).addTo(map);

      // Ensure responsive resize recalculates tile bounds cleanly
      setTimeout(() => map.invalidateSize(), 150);

      map.on('click', (ev: { latlng: { lat: number; lng: number } }) => {
        const nextLat = Number(ev.latlng.lat.toFixed(6));
        const nextLng = Number(ev.latlng.lng.toFixed(6));
        marker.setLatLng([nextLat, nextLng]);
        void reverseGeocode(nextLat, nextLng);
      });

      cleanup = () => {
        map.remove();
      };
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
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
          placeholder="Search street, landmark, or PIN code (Photon / OSM)"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => void handleAddressSearch()}
          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
        >
          <Search className="h-3.5 w-3.5" />
          Find
        </button>
      </div>

      {suggestions.length > 0 ? (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          {suggestions.map((s, idx) => (
            <button
              key={`${s.lat}-${s.lng}-${idx}`}
              type="button"
              onClick={() => handleSelectSuggestion(s)}
              className="flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] hover:bg-emerald-50"
            >
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span className="min-w-0 flex-1 text-slate-800">{s.displayName}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">
          Pin Location ({lat.toFixed(4)}, {lng.toFixed(4)})
        </span>
        <button
          type="button"
          onClick={handleUseCurrentGps}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
        >
          <LocateFixed className="h-3 w-3" />
          Use Current GPS
        </button>
      </div>
      <div
        ref={mapElRef}
        className="h-52 w-full overflow-hidden rounded-xl border border-slate-300 bg-slate-100"
      />
      <p className="text-[11px] text-slate-500">
        {isGeocoding
          ? 'Looking up street address via OpenStreetMap / Photon...'
          : geoMessage ?? 'Search above or tap anywhere on the map to set verified coordinates.'}
      </p>
    </div>
  );
}
