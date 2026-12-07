import { LocateFixed } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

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

  const reverseGeocode = async (nextLat: number, nextLng: number) => {
    setGeocoding(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${nextLat}&lon=${nextLng}`,
        { headers: { Accept: 'application/json' } },
      );
      if (res.ok) {
        const json = (await res.json()) as { display_name?: string };
        onChangeRef.current({
          lat: nextLat,
          lng: nextLng,
          suggestedAddress: json.display_name,
        });
        return;
      }
    } catch {
      // Ignore reverse geocoding failures; coordinates remain exact
    } finally {
      setGeocoding(false);
    }
    onChangeRef.current({ lat: nextLat, lng: nextLng });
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
      return;
    }
    navigator.geolocation.getCurrentPosition((pos) => {
      const nextLat = Number(pos.coords.latitude.toFixed(6));
      const nextLng = Number(pos.coords.longitude.toFixed(6));
      void reverseGeocode(nextLat, nextLng);
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">
          Pin Shop / Service Location ({lat.toFixed(4)}, {lng.toFixed(4)})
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
          ? 'Looking up street address via OpenStreetMap...'
          : 'Tap anywhere on the map to move your store pin and auto-fill address.'}
      </p>
    </div>
  );
}
