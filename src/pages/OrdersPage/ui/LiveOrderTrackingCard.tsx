import type { CircleMarker, Map as LeafletMap } from 'leaflet';
import {
  ArrowLeft,
  Bike,
  Check,
  HelpCircle,
  MapPin,
  MessageSquare,
  Share2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Order, OrderStatus } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { DEFAULT_LOST_AFTER_SECONDS, isSignalLost, telHref } from '../model/delivery';
import { DeliveredPanel, PayAtDoorPanel, RiderBar, type RiderInfo } from './DeliveryPanels';

interface LiveCoords {
  readonly lat: number;
  readonly lng: number;
  readonly recordedAt: string;
}

export interface LiveOrderTrackingCardProps {
  readonly order?: Order | null;
  readonly townName: string;
  readonly onOpenChat?: () => void;
  readonly onRate?: () => void;
  readonly onOrderChanged?: () => void;
}

const STEPS: ReadonlyArray<{ readonly key: string; readonly label: string }> = [
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'packed', label: 'Packed' },
  { key: 'way', label: 'On way' },
  { key: 'delivered', label: 'Delivered' },
];

const FOOD_STEPS: ReadonlyArray<{ readonly key: string; readonly label: string }> = [
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'cooking', label: 'Cooking' },
  { key: 'way', label: 'On way' },
  { key: 'delivered', label: 'Delivered' },
];

function getStepIndex(status?: OrderStatus): number {
  switch (status) {
    case 'PENDING':
      return 0;
    case 'CONFIRMED':
      return 1;
    case 'PREPARING':
      return 1;
    case 'OUT_FOR_DELIVERY':
      return 2;
    case 'DELIVERED':
      return 3;
    default:
      return 0;
  }
}

function StepBar({
  steps,
  active,
}: {
  readonly steps: ReadonlyArray<{ readonly key: string; readonly label: string }>;
  readonly active: number;
}) {
  return (
    <ol className="grid grid-cols-4 gap-1 text-center">
      {steps.map((step, index) => {
        const completed = index < active;
        const current = index === active;
        return (
          <li key={step.key} className="flex flex-col items-center">
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-[11px] font-extrabold ${
                completed || current
                  ? 'border-cta bg-cta text-white'
                  : 'border-line bg-white text-muted'
              }`}
            >
              {completed ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : current ? (
                <Bike className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                index + 1
              )}
            </span>
            <span
              className={`mt-1 text-[10px] leading-3 ${
                current
                  ? 'font-extrabold text-ink'
                  : completed
                    ? 'font-semibold text-muted'
                    : 'font-medium text-muted/60'
              }`}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function LiveOrderTrackingCard({
  order,
  townName,
  onOpenChat,
  onRate,
  onOrderChanged,
}: LiveOrderTrackingCardProps) {
  const navigate = useNavigate();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<CircleMarker | null>(null);
  const [liveCoords, setLiveCoords] = useState<LiveCoords | null>(null);
  const [runIds, setRunIds] = useState<string[]>([]);
  const [rider, setRider] = useState<RiderInfo | null>(null);
  const [lostAfter, setLostAfter] = useState(DEFAULT_LOST_AFTER_SECONDS);
  const [now, setNow] = useState(() => Date.now());
  const [copiedShare, setCopiedShare] = useState(false);

  const handleShare = async () => {
    const num = order?.order_number ?? 'Order';
    const summary = `Mana Oori Order #${num} · ${formatPaiseToInr(order?.total_paise ?? 0)}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: `Order #${num}`, text: summary, url: window.location.href });
        return;
      }
      await navigator.clipboard?.writeText(`${summary} — ${window.location.href}`);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // Cancelled share or clipboard denied
    }
  };

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  // Rider name, phone and the how-long-is-too-long setting come from the server.
  useEffect(() => {
    const orderId = order?.id;
    if (!orderId || orderId.startsWith('demo-') || !isSupabaseConfigured()) return;
    let alive = true;
    const client = getSupabaseClient();
    void (async () => {
      const { data } = await client.rpc('get_order_rider', { p_order_id: orderId });
      const row = Array.isArray(data) ? data[0] : data;
      if (alive) setRider((row as RiderInfo | undefined) ?? null);
      const settings = await client.rpc('get_tracking_settings');
      const srow = Array.isArray(settings.data) ? settings.data[0] : settings.data;
      const secs = (srow as { lost_after_seconds?: number } | undefined)?.lost_after_seconds;
      if (alive && typeof secs === 'number' && secs > 0) setLostAfter(secs);
    })();
    return () => {
      alive = false;
    };
  }, [order?.id, order?.status]);

  const orderNumber = order?.order_number ?? 'OL123456789';
  const shopName = order?.shop?.name ?? 'Mana Oori Hub';
  const activeStep = getStepIndex(order?.status);
  const totalFormatted = formatPaiseToInr(order?.total_paise ?? 0);
  const active = order ? order.status !== 'DELIVERED' && order.status !== 'CANCELLED' : true;
  const hasFood = (order?.items ?? []).some((item) => item.listing_type === 'SERVICE');
  const statusLabel =
    order?.status === 'DELIVERED'
      ? 'Delivered'
      : order?.status === 'OUT_FOR_DELIVERY'
        ? 'Grocery is on the way'
        : order?.status === 'PREPARING'
          ? 'Packing your order'
          : order?.status === 'CONFIRMED'
            ? 'Order confirmed'
            : 'Waiting for confirmation';

  const lastPing = liveCoords?.recordedAt ?? rider?.last_seen_at ?? null;
  const signalLost = order?.status === 'OUT_FOR_DELIVERY' && isSignalLost(lastPing, now, lostAfter);
  const riderTel = telHref(rider?.rider_phone);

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
        map.attributionControl?.setPrefix(false);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OSM',
        }).addTo(map);
        markerRef.current = L.circleMarker([liveCoords.lat, liveCoords.lng], {
          radius: 8,
          color: '#006D6F',
          fillColor: '#0A7F6E',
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
    <div className="overflow-hidden rounded-3xl border border-line bg-white">
      {/* Map with floating header */}
      <div className="relative h-56 w-full overflow-hidden bg-tint">
        <div
          ref={mapContainerRef}
          className="h-full w-full"
          aria-label="Live OpenStreetMap tracking"
        />
        {!liveCoords ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-tint px-6 text-center">
            <MapPin className="h-8 w-8 text-brand/60" aria-hidden="true" />
            <p className="mt-2 text-xs font-extrabold text-ink">
              Waiting for live rider GPS signal
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              The map activates automatically once the delivery partner starts
              sharing GPS.
            </p>
          </div>
        ) : null}

        <div className="absolute top-3 right-3 left-3 rounded-2xl bg-white/95 px-3 py-2 shadow-sm backdrop-blur-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label="Back"
              className="flex h-7 w-7 items-center justify-center rounded-full text-ink hover:bg-tint"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0 text-center">
              <p className="truncate text-[13px] font-extrabold text-ink">Track order</p>
              <p className="truncate text-[10px] text-muted">
                {totalFormatted} · {hasFood ? '2 deliveries' : '1 delivery'} · {townName}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[11px] font-extrabold text-ink hover:bg-tint"
            >
              Help
            </button>
          </div>
        </div>

        <div className="absolute right-4 bottom-3 left-4 z-10 flex items-center gap-2.5 rounded-2xl border border-line bg-white px-3 py-2 shadow-md">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-brand">
            <Bike className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-extrabold text-ink">
              {liveCoords
                ? signalLost
                  ? 'Rider signal lost. Showing last known place'
                  : 'Rider location is live'
                : 'Awaiting live rider GPS update'}
            </p>
            <p className="text-[11px] font-medium text-muted">
              {liveCoords
                ? `Last update ${new Date(liveCoords.recordedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
                : `Fulfilment in ${townName}`}
            </p>
          </div>
        </div>
      </div>

      {/* Route + legs */}
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-2 text-[11px] font-extrabold text-ink">
          <span className="rounded-full bg-tint px-2.5 py-1 text-brand">Hub</span>
          <span className="h-px flex-1 border-t border-dashed border-line" />
          <span className="rounded-full bg-tint px-2.5 py-1 text-brand">Home</span>
        </div>

        <section className="space-y-3 rounded-2xl border border-line bg-white p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[13px] font-extrabold text-ink">{statusLabel}</p>
              <p className="text-[11px] text-muted">
                {shopName} · Order #{orderNumber}
              </p>
            </div>
          </div>
          <StepBar steps={STEPS} active={activeStep} />
        </section>

        {hasFood ? (
          <section className="space-y-3 rounded-2xl border border-food-bg bg-food-bg/40 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-extrabold text-ink">
                  {order?.status === 'DELIVERED'
                    ? 'Food delivered'
                    : order?.status === 'PREPARING'
                      ? 'Food is being prepared'
                      : 'Food order'}
                </p>
                <p className="text-[11px] text-muted">Mana Oori Kitchen</p>
              </div>
            </div>
            <StepBar steps={FOOD_STEPS} active={activeStep} />
          </section>
        ) : null}

        {signalLost ? (
          <div
            role="alert"
            className="rounded-xl border border-gold bg-gold/30 px-3.5 py-2.5 text-xs font-bold text-ink"
          >
            We have not received the rider&apos;s location for a while. The map shows the last known
            place. Your order is still on its way.
            {riderTel ? (
              <a href={riderTel} className="ml-1 font-extrabold text-brand underline">
                Call rider
              </a>
            ) : null}
          </div>
        ) : null}

        {active ? <RiderBar rider={rider} /> : null}

        {order && order.status === 'OUT_FOR_DELIVERY' ? (
          <PayAtDoorPanel order={order} onChanged={onOrderChanged} />
        ) : null}

        {order && order.status === 'DELIVERED' ? (
          <DeliveredPanel order={order} onRate={onRate} />
        ) : null}

        <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-white p-3">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-ink">
              Items in this delivery ({order?.items?.length || 0} items)
            </p>
            <p className="text-[11px] text-muted">
              {totalFormatted} · {order?.payment_method === 'COD' ? 'Cash on delivery' : 'UPI on delivery'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {previewThumbs.map((src) => (
              <img
                key={src}
                src={src}
                alt=""
                className="h-8 w-8 rounded-lg border border-line bg-white object-contain p-0.5"
              />
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white py-2.5 text-xs font-extrabold text-ink"
          >
            <Share2 className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            {copiedShare ? 'Copied!' : 'Share'}
          </button>
          <button
            type="button"
            onClick={() => navigate(`/support?order=${encodeURIComponent(orderNumber)}`)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white py-2.5 text-xs font-extrabold text-ink"
          >
            <HelpCircle className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            Need help?
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenChat}
          className="hidden"
          aria-hidden="true"
        >
          <MessageSquare className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
