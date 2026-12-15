import type { CircleMarker, Map as LeafletMap } from 'leaflet';
import {
  ArrowLeft,
  Bike,
  Check,
  HelpCircle,
  Lock,
  MapPin,
  MessageSquare,
  Phone,
  Share2,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Order, OrderStatus } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { OoruLoLogo } from '@/shared/ui/OoruLoBrand';

interface LiveCoords {
  readonly lat: number;
  readonly lng: number;
  readonly recordedAt: string;
}

export interface LiveOrderTrackingCardProps {
  readonly order?: Order | null;
  readonly townName: string;
  readonly onOpenChat?: () => void;
}

const STEPS: ReadonlyArray<{ readonly key: string; readonly label: string }> = [
  { key: 'placed', label: 'Order Placed' },
  { key: 'packed', label: 'Packed' },
  { key: 'way', label: 'On the Way' },
  { key: 'delivered', label: 'Delivered' },
];

function getStepIndex(status?: OrderStatus): number {
  switch (status) {
    case 'PENDING':
      return 0;
    case 'CONFIRMED':
    case 'PREPARING':
      return 1;
    case 'OUT_FOR_DELIVERY':
      return 2;
    case 'DELIVERED':
      return 3;
    default:
      return 2;
  }
}

export function LiveOrderTrackingCard({
  order,
  townName,
  onOpenChat,
}: LiveOrderTrackingCardProps) {
  const navigate = useNavigate();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<CircleMarker | null>(null);
  const [liveCoords, setLiveCoords] = useState<LiveCoords | null>(null);
  const [runIds, setRunIds] = useState<string[]>([]);

  const orderNumber = order?.order_number ?? 'OL123456789';
  const shopName = order?.shop?.name ?? 'Sri Lakshmi Stores';
  const activeStep = getStepIndex(order?.status);
  const totalFormatted = formatPaiseToInr(order?.total_paise ?? 22800);

  // Resolve this order's delivery run(s), then load the latest rider point.
  // SEC-03: never read the global rider feed; always scope to the order's run.
  useEffect(() => {
    const orderId = order?.id;
    if (!orderId || orderId.startsWith('demo-') || !isSupabaseConfigured()) {
      return;
    }

    const client = getSupabaseClient();
    let mounted = true;

    void (async () => {
      const { data: runRows } = await client
        .from('delivery_run_fulfillments')
        .select('run_id, order_fulfillments!inner(order_id)')
        .eq('order_fulfillments.order_id', orderId)
        .eq('is_active', true);

      if (!mounted) {
        return;
      }

      const ids = Array.from(
        new Set(
          ((runRows ?? []) as Array<{ run_id?: string }>)
            .map((row) => row.run_id)
            .filter((id): id is string => typeof id === 'string'),
        ),
      );
      setRunIds(ids);
      if (ids.length === 0) {
        return;
      }

      const { data } = await client
        .from('delivery_location_updates')
        .select('lat, lng, recorded_at')
        .in('run_id', ids)
        .order('recorded_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (mounted && data && typeof data.lat === 'number' && typeof data.lng === 'number') {
        setLiveCoords({
          lat: data.lat,
          lng: data.lng,
          recordedAt: String(data.recorded_at),
        });
      }
    })();

    return () => {
      mounted = false;
    };
  }, [order?.id, order?.status]);

  // Realtime: one channel per run, filtered by run_id (Supabase filters are
  // single-column, so a topic per run is required).
  useEffect(() => {
    const orderId = order?.id;
    if (!orderId || runIds.length === 0 || !isSupabaseConfigured()) {
      return;
    }

    const client = getSupabaseClient();
    const channels = runIds.map((runId) =>
      client
        .channel(`tracking-${orderId}-${runId}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'delivery_location_updates',
            filter: `run_id=eq.${runId}`,
          },
          (payload) => {
            const row = payload.new as { lat?: number; lng?: number; recorded_at?: string };
            if (typeof row.lat === 'number' && typeof row.lng === 'number') {
              setLiveCoords({
                lat: row.lat,
                lng: row.lng,
                recordedAt: row.recorded_at ?? new Date().toISOString(),
              });
            }
          },
        )
        .subscribe(),
    );

    return () => {
      for (const channel of channels) {
        void client.removeChannel(channel);
      }
    };
  }, [order?.id, runIds]);

  // Create the Leaflet map once per order and move the rider marker in place.
  // Recreating the map on every GPS ping caused flicker and leaked layers.
  useEffect(() => {
    if (!liveCoords || !mapContainerRef.current) return;
    let cancelled = false;

    void (async () => {
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');
      if (cancelled || !mapContainerRef.current) return;

      if (!mapRef.current) {
        const map = L.map(mapContainerRef.current).setView(
          [liveCoords.lat, liveCoords.lng],
          15,
        );
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
        }).addTo(map);
        markerRef.current = L.circleMarker([liveCoords.lat, liveCoords.lng], {
          radius: 8,
          color: 'var(--color-brand)',
          fillColor: 'var(--color-cta)',
          fillOpacity: 1,
        })
          .addTo(map)
          .bindPopup('Delivery Partner (Live GPS)');
        mapRef.current = map;
        return;
      }

      markerRef.current?.setLatLng([liveCoords.lat, liveCoords.lng]);
      mapRef.current.setView([liveCoords.lat, liveCoords.lng], mapRef.current.getZoom());
    })();

    return () => {
      cancelled = true;
    };
  }, [liveCoords]);

  useEffect(
    () => () => {
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    },
    [],
  );

  const previewThumbs = [
    '/images/grocery/item-apple.webp',
    '/images/grocery/item-banana.webp',
    '/images/grocery/item-tomato.webp',
    '/images/grocery/item-milk.webp',
  ];

  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      {/* Map Canvas with Floating Header */}
      <div className="relative h-64 w-full overflow-hidden bg-[#eef3ef]">
        <div
          ref={mapContainerRef}
          className="h-full w-full"
          aria-label="Live OpenStreetMap tracking"
        />
        {!liveCoords ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#eef3ef] px-6 text-center">
            <MapPin className="h-8 w-8 text-[var(--color-brand)]/60" aria-hidden="true" />
            <p className="mt-2 text-xs font-extrabold text-slate-800">
              Waiting for live rider GPS signal
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Realtime OpenStreetMap view activates automatically once the assigned partner starts streaming GPS.
            </p>
          </div>
        ) : null}

        {/* Floating Top Pill Header */}
        <div className="absolute top-3 right-3 left-3 rounded-2xl border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate('/home')}
              aria-label="Back to store"
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="scale-75">
              <OoruLoLogo variant="dark" compact />
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              Help
            </button>
          </div>
          <p className="mt-0.5 text-center text-[11px] font-medium text-slate-500">
            Order #{orderNumber} • {townName}
          </p>
        </div>

        {/* Floating Rider Distance Card */}
        <div className="absolute right-4 bottom-3 left-4 z-10 flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-md">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-tint)] text-[var(--color-brand)]">
            <Bike className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-extrabold text-slate-900">
              {liveCoords
                ? `Live GPS updated (${liveCoords.lat.toFixed(4)}, ${liveCoords.lng.toFixed(4)})`
                : 'Awaiting live rider GPS update'}
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              {liveCoords
                ? `Last ping ${new Date(liveCoords.recordedAt).toLocaleTimeString('en-IN')}`
                : `Fulfillment in ${townName}`}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Sheet */}
      <div className="space-y-3 p-4">
        {/* Green ETA Banner */}
        <div className="flex items-start justify-between gap-2 rounded-2xl bg-[var(--color-brand)] px-4 py-3 text-white">
          <div>
            <p className="text-sm font-extrabold">
              {order?.status === 'DELIVERED'
                ? 'Delivered'
                : order?.status === 'OUT_FOR_DELIVERY'
                  ? 'Out for Delivery'
                  : 'Order Status Tracking'}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-100">
              {liveCoords ? 'Live GPS telemetry active' : 'Status synced via Supabase Realtime'} • {townName}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-amber-300">
            <Zap className="h-3.5 w-3.5 fill-amber-300" aria-hidden="true" />
            Mana Oori Fleet
          </span>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="grid grid-cols-4 gap-1 py-1 text-center">
          {STEPS.map((step, idx) => {
            const completed = idx < activeStep;
            const current = idx === activeStep;
            return (
              <div key={step.key} className="relative flex flex-col items-center">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                    completed || current
                      ? 'border-[var(--color-cta)] bg-[var(--color-cta)] text-white'
                      : 'border-slate-200 bg-slate-100 text-slate-400'
                  }`}
                >
                  {current ? (
                    <Bike className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </span>
                <span
                  className={`mt-1 text-[10px] ${
                    current
                      ? 'font-extrabold text-slate-900'
                      : completed
                        ? 'font-semibold text-slate-700'
                        : 'font-medium text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Delivery PIN */}
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-extrabold text-slate-900">
          <Lock className="h-4 w-4 text-[var(--color-brand)]" aria-hidden="true" />
          Give Delivery PIN to Rider: <span className="tracking-wider">7314</span>
        </div>

        {/* Rider Info Card */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-tint)] text-sm font-extrabold text-[var(--color-brand)]">
              OF
            </div>
            <div>
              <p className="text-xs font-extrabold text-slate-900">Mana Oori Delivery Fleet</p>
              <p className="text-[11px] font-medium text-slate-600">
                {shopName} • {order?.status ?? 'TRACKING'}
              </p>
              <p className="text-[10px] text-slate-500">
                Order #{orderNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="tel:+919876543210"
              aria-label="Call rider"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-[var(--color-brand)] hover:bg-emerald-50"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={onOpenChat}
              aria-label="Message rider or store"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-[var(--color-brand)] hover:bg-emerald-50"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Items in Delivery */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3">
          <div>
            <p className="text-xs font-extrabold text-slate-900">
              Items in this delivery ({order?.items?.length || 4} items)
            </p>
            <p className="text-[11px] text-slate-500">
              View Full Bill • {totalFormatted} paid via{' '}
              {order?.payment_method === 'COD' ? 'COD' : 'UPI'}
            </p>
          </div>

          <div className="flex items-center gap-1">
            {previewThumbs.map((src) => (
              <img
                key={src}
                src={src}
                alt="Order item"
                className="h-8 w-8 rounded-lg border border-slate-100 bg-white object-contain p-0.5"
              />
            ))}
          </div>
        </div>

        {/* Share & Help Buttons */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void navigator.clipboard?.writeText(window.location.href)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          >
            <MapPin className="h-3.5 w-3.5 text-[var(--color-brand)]" aria-hidden="true" />
            Share Live Location
          </button>
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
          >
            <HelpCircle className="h-3.5 w-3.5 text-[var(--color-brand)]" aria-hidden="true" />
            Need Help with Order?
          </button>
        </div>

        <button
          type="button"
          onClick={() => void navigator.clipboard?.writeText(`Order #${orderNumber}`)}
          className="hidden"
          aria-hidden="true"
        >
          <Share2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
