import { MapPin, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Shop } from '@/entities/shop';
import { formatMetersToKm } from '@/shared/lib/format';

export interface MapViewModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly townSlug: string;
  readonly centerLat: number;
  readonly centerLng: number;
  readonly radiusMeters: number;
  readonly shops: readonly Shop[];
}

export function MapViewModal({
  isOpen,
  onClose,
  townSlug,
  centerLat,
  centerLng,
  radiusMeters,
  shops,
}: MapViewModalProps) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen || !containerRef.current) {
      return;
    }

    let cleanupMap: (() => void) | undefined;
    let cancelled = false;

    void (async () => {
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');

      if (cancelled || !containerRef.current) {
        return;
      }

      const map = L.map(containerRef.current).setView([centerLat, centerLng], 13);

      map.attributionControl?.setPrefix(false);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OSM',
        maxZoom: 19,
      }).addTo(map);

      L.circle([centerLat, centerLng], {
        radius: radiusMeters,
        color: '#006D6F',
        fillColor: '#006D6F',
        fillOpacity: 0.08,
        weight: 2,
      }).addTo(map);

      L.circleMarker([centerLat, centerLng], {
        radius: 7,
        color: '#06282B',
        fillColor: '#006D6F',
        fillOpacity: 1,
        weight: 2,
      })
        .addTo(map)
        .bindPopup('<strong>Your Search Center</strong>');

      for (const shop of shops) {
        const marker = L.circleMarker([shop.lat, shop.lng], {
          radius: 9,
          color: '#FFFFFF',
          fillColor: shop.is_open ? '#006D6F' : '#64748B',
          fillOpacity: 1,
          weight: 2,
        }).addTo(map);

        const popupNode = document.createElement('div');
        popupNode.className = 'text-xs space-y-1';

        const titleEl = document.createElement('p');
        titleEl.className = 'font-bold text-ink m-0';
        titleEl.textContent = shop.name;
        popupNode.appendChild(titleEl);

        const metaEl = document.createElement('p');
        metaEl.className = 'text-muted m-0';
        metaEl.textContent = `${shop.category} • ${shop.is_open ? 'Open' : 'Closed'}`;
        popupNode.appendChild(metaEl);

        const btnEl = document.createElement('button');
        btnEl.type = 'button';
        btnEl.className =
          'mt-1.5 rounded-md bg-cta px-2.5 py-1 text-[11px] font-semibold text-white';
        btnEl.textContent = 'Open Storefront';
        btnEl.onclick = () => {
          onClose();
          navigate(`/t/${townSlug}/shop/${shop.slug}`);
        };
        popupNode.appendChild(btnEl);

        marker.bindPopup(popupNode);
      }

      cleanupMap = () => {
        map.remove();
      };
    })();

    return () => {
      cancelled = true;
      cleanupMap?.();
    };
  }, [isOpen, centerLat, centerLng, radiusMeters, shops, townSlug, navigate, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Map view of nearby shops"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-3 sm:p-6"
    >
      <div className="flex h-[80dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold text-ink">
                Nearby Shops &amp; Service Providers ({formatMetersToKm(radiusMeters)} radius)
              </h2>
              <p className="text-[11px] text-muted">
                Green pins are open now • Tap any pin to open storefront
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map"
            className="rounded-lg p-1.5 text-muted hover:bg-tint"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div ref={containerRef} className="w-full flex-1 bg-tint" />
      </div>
    </div>
  );
}
