import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import { ArrowLeft, Bike, Check, HelpCircle, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Order, OrderStatus } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { DEFAULT_LOST_AFTER_SECONDS, isSignalLost, telHref } from '../model/delivery';
import { DeliveredPanel, PayAtDoorPanel, RiderBar, type RiderInfo } from './DeliveryPanels';

interface LiveCoords {
  readonly lat: number;
  readonly lng: number;
  readonly recordedAt: string;
}

interface OrderMapInfo {
  readonly delivery_lat: number | null;
  readonly delivery_lng: number | null;
  readonly shop_name: string | null;
  readonly shop_lat: number | null;
  readonly shop_lng: number | null;
  readonly distance_m?: number | null;
}

function statusCopy(
  status: OrderStatus | undefined,
  riderName: string | null,
): { readonly title: string; readonly detail: string } {
  switch (status) {
    case 'CONFIRMED':
      return { title: 'Order confirmed', detail: 'The shop is getting your items ready.' };
    case 'PREPARING':
      return { title: 'Packing your order', detail: 'Your items are being packed at the shop.' };
    case 'OUT_FOR_DELIVERY':
      return {
        title: riderName ? `${riderName} is on the way` : 'Your order is on the way',
        detail: 'Your delivery partner is bringing your order to your door.',
      };
    case 'DELIVERED':
      return { title: 'Delivered', detail: 'Your order has reached you. Enjoy.' };
    case 'CANCELLED':
      return { title: 'Order cancelled', detail: 'This order was cancelled.' };
    default:
      return {
        title: 'Waiting for the shop to confirm',
        detail: 'We will update you as soon as the shop accepts your order.',
      };
  }
}

export interface LiveOrderTrackingCardProps {
  readonly order?: Order | null;
  readonly townName: string;
  readonly onOpenChat?: () => void;
  readonly onRate?: () => void;
  readonly existingRating?: number | null;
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
  existingRating,
  onOrderChanged,
}: LiveOrderTrackingCardProps) {
  const navigate = useNavigate();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const fittedPointsRef = useRef(0);
  const [liveCoords, setLiveCoords] = useState<LiveCoords | null>(null);
  const [runIds, setRunIds] = useState<string[]>([]);
  const [rider, setRider] = useState<RiderInfo | null>(null);
  const [lostAfter, setLostAfter] = useState(DEFAULT_LOST_AFTER_SECONDS);
  const [now, setNow] = useState(() => Date.now());
  const [copiedShare, setCopiedShare] = useState(false);
  const [mapInfo, setMapInfo] = useState<OrderMapInfo | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  // Reset per-order live state immediately when switching tracked orders (no cross-order pin leak).
  useEffect(() => {
    setLiveCoords(null);
    setRunIds([]);
    setRider(null);
    setMapInfo(null);
    setThumbs({});
    fittedPointsRef.current = 0;
  }, [order?.id]);

  const handleShare = async () => {
    const num = order?.order_number ?? 'Order';
    const summary = `Oorulo Order #${num} · ${formatPaiseToInr(order?.total_paise ?? 0)}`;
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

  // Shop and delivery pins for the map.
  useEffect(() => {
    const orderId = order?.id;
    if (!orderId || orderId.startsWith('demo-') || !isSupabaseConfigured()) return;
    let alive = true;
    void (async () => {
      const { data } = await getSupabaseClient().rpc('get_order_map', { p_order_id: orderId });
      const row = Array.isArray(data) ? data[0] : data;
      if (alive && row) setMapInfo(row as OrderMapInfo);
    })();
    return () => {
      alive = false;
    };
  }, [order?.id]);

  // Real product photos for the items in this order.
  const itemIds = (order?.items ?? []).map((item) => item.listing_id).join(',');
  useEffect(() => {
    if (!itemIds || !isSupabaseConfigured()) return;
    let alive = true;
    void (async () => {
      const { data } = await getSupabaseClient()
        .from('listings')
        .select('id, title, category, image_url')
        .in('id', itemIds.split(','));
      if (!alive || !data) return;
      const next: Record<string, string> = {};
      for (const row of data as Array<{ id: string; title: string; category: string; image_url: string | null }>) {
        next[row.id] = resolveProductImageUrl(row.title, row.category, row.image_url);
      }
      setThumbs(next);
    })();
    return () => {
      alive = false;
    };
  }, [itemIds]);

  const orderNumber = order?.order_number ?? 'OL123456789';
  const shopName = order?.shop?.name ?? 'Oorulo Hub';
  const activeStep = getStepIndex(order?.status);
  const totalFormatted = formatPaiseToInr(order?.total_paise ?? 0);
  const active = order ? order.status !== 'DELIVERED' && order.status !== 'CANCELLED' : true;
  const hasFood = (order?.items ?? []).some((item) => item.listing_type === 'SERVICE');
  const copy = statusCopy(order?.status, rider?.rider_name ?? null);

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
      setRunIds((prev) => {
        const nextKey = [...ids].sort().join(',');
        const prevKey = [...prev].sort().join(',');
        return nextKey === prevKey ? prev : ids;
      });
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

  // Shop, home and (once assigned) rider pins on one map.
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!mapInfo || !container) return;
    const points: Array<{ lat: number; lng: number; label: string; color: string }> = [];
    if (mapInfo.shop_lat !== null && mapInfo.shop_lng !== null) {
      points.push({ lat: mapInfo.shop_lat, lng: mapInfo.shop_lng, label: 'Shop', color: '#006D6F' });
    }
    if (mapInfo.delivery_lat !== null && mapInfo.delivery_lng !== null) {
      points.push({ lat: mapInfo.delivery_lat, lng: mapInfo.delivery_lng, label: 'Home', color: '#C77700' });
    }
    if (liveCoords && active) {
      points.push({ lat: liveCoords.lat, lng: liveCoords.lng, label: 'Rider', color: '#1B5FAA' });
    }
    if (points.length === 0) return;
    let cancelled = false;

    void (async () => {
      try {
        const L = (await import('leaflet')).default;
        await import('leaflet/dist/leaflet.css');
        if (cancelled || !mapContainerRef.current) return;

        if (!mapRef.current) {
          const map = L.map(mapContainerRef.current);
          map.attributionControl?.setPrefix(false);
          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OSM',
            maxZoom: 19,
          }).addTo(map);
          mapRef.current = map;
        }
        const map = mapRef.current;
        layerRef.current?.remove();
        const group = L.layerGroup().addTo(map);
        layerRef.current = group;
        for (const point of points) {
          L.circleMarker([point.lat, point.lng], {
            radius: 9,
            color: '#FFFFFF',
            weight: 3,
            fillColor: point.color,
            fillOpacity: 1,
          })
            .addTo(group)
            .bindTooltip(point.label, { permanent: true, direction: 'top', offset: [0, -8] });
        }
        if (fittedPointsRef.current !== points.length) {
          fittedPointsRef.current = points.length;
          if (points.length > 1) {
            map.fitBounds(
              points.map((point) => [point.lat, point.lng] as [number, number]),
              { padding: [40, 40], maxZoom: 16 },
            );
          } else if (points[0]) {
            map.setView([points[0].lat, points[0].lng], 15);
          }
        }
        window.setTimeout(() => map.invalidateSize(), 100);
      } catch {
        // The map is a nice to have. The status above still tells the whole story.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapInfo, liveCoords, active]);

  useEffect(
    () => () => {
      mapRef.current?.remove();
      mapRef.current = null;
      layerRef.current = null;
    },
    [],
  );

  const riderAssigned = Boolean(rider?.rider_name);
  const showMap =
    mapInfo !== null &&
    ((mapInfo.shop_lat !== null && mapInfo.shop_lng !== null) ||
      (mapInfo.delivery_lat !== null && mapInfo.delivery_lng !== null));

  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="flex h-8 w-8 items-center justify-center rounded-full text-ink hover:bg-tint"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 text-center">
          <p className="truncate text-[14px] font-extrabold text-ink">Track order</p>
          <p className="truncate text-[11px] text-muted">
            {totalFormatted} · {hasFood ? '2 deliveries' : '1 delivery'} · {townName}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenChat}
          className="inline-flex items-center rounded-lg border border-line px-2.5 py-1 text-[11px] font-extrabold text-ink hover:bg-tint"
        >
          Help
        </button>
      </div>

      {showMap ? (
        <div className="relative h-56 w-full overflow-hidden bg-tint">
          <div ref={mapContainerRef} className="h-full w-full" aria-label="Order map" />
        </div>
      ) : null}

      <div className="space-y-3 p-4">
        <section className="space-y-3 rounded-2xl border border-line bg-white p-3">
          <div>
            <p className="m-0 text-[15px] font-extrabold text-ink">{copy.title}</p>
            <p className="m-0 mt-0.5 text-[12px] text-muted">{copy.detail}</p>
            <p className="m-0 mt-1 text-[11px] text-muted">
              {shopName} · Order #{orderNumber}
              {typeof mapInfo?.distance_m === 'number'
                ? ` · ${
                    mapInfo.distance_m < 1000
                      ? `${Math.round(mapInfo.distance_m)} m`
                      : `${(mapInfo.distance_m / 1000).toFixed(1)} km`
                  } from shop`
                : ''}
            </p>
          </div>
          {order?.status !== 'CANCELLED' ? <StepBar steps={STEPS} active={activeStep} /> : null}
        </section>

        {hasFood ? (
          <section className="space-y-3 rounded-2xl border border-food-bg bg-food-bg/40 p-3">
            <div className="min-w-0">
              <p className="text-[13px] font-extrabold text-ink">
                {order?.status === 'DELIVERED'
                  ? 'Food delivered'
                  : order?.status === 'PREPARING'
                    ? 'Food is being prepared'
                    : 'Food order'}
              </p>
              <p className="text-[11px] text-muted">Oorulo Kitchen</p>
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

        {active ? (
          riderAssigned ? (
            <RiderBar rider={rider} />
          ) : (
            <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-white p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-brand">
                <Bike className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="m-0 text-[12px] text-muted">
                A delivery partner will be assigned once your order is packed. You will see them here.
              </p>
            </div>
          )
        ) : null}

        {order && order.status === 'OUT_FOR_DELIVERY' ? (
          <PayAtDoorPanel order={order} onChanged={onOrderChanged} />
        ) : null}

        {order && order.status === 'DELIVERED' ? (
          <DeliveredPanel order={order} onRate={onRate} existingRating={existingRating} />
        ) : null}

        <section className="rounded-2xl border border-line bg-white p-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="m-0 text-[13px] font-extrabold text-ink">
              Your items ({order?.items?.length ?? 0})
            </p>
            <p className="m-0 text-[11px] text-muted">
              {totalFormatted} · {order?.payment_method === 'COD' ? 'Cash on delivery' : 'UPI on delivery'}
            </p>
          </div>
          <ul className="m-0 mt-2 list-none divide-y divide-line p-0">
            {(order?.items ?? []).map((item) => (
              <li key={item.id ?? item.listing_id} className="flex items-center gap-3 py-2">
                {thumbs[item.listing_id] ? (
                  <img
                    src={thumbs[item.listing_id]}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg border border-line bg-white object-cover"
                  />
                ) : (
                  <span className="h-10 w-10 shrink-0 rounded-lg border border-line bg-tint" />
                )}
                <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-ink">
                  {item.title_snapshot}
                </span>
                <span className="shrink-0 text-[12px] text-muted">x {item.qty}</span>
              </li>
            ))}
          </ul>
        </section>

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
      </div>
    </div>
  );
}
