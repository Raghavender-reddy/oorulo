import {
  Bike,
  Check,
  CheckCircle2,
  Copy,
  MapPin,
  Phone,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { Order } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { LoadingRegion, Skeleton } from '@/shared/ui/Skeleton';
import { CustomerScreen, ScreenHeader } from './kit';

type OrderStage =
  | 'waiting'
  | 'confirmed'
  | 'tracking'
  | 'upi-door'
  | 'waiting-rider'
  | 'payment-not-received'
  | 'switched-cash'
  | 'delivered'
  | 'cancelled'
  | 'too-late'
  | 'restaurant-not-responding'
  | 'food-rejected'
  | 'report-problem'
  | 'problem-sent'
  | 'not-completed';

const STAGE_LABEL: Record<OrderStage, string> = {
  waiting: 'Waiting for confirmation',
  confirmed: 'Order confirmed',
  tracking: 'Track order',
  'upi-door': 'Pay the rider',
  'waiting-rider': 'Waiting for rider',
  'payment-not-received': 'Payment not received',
  'switched-cash': 'Switched to cash',
  delivered: 'Delivered',
  cancelled: 'Order cancelled',
  'too-late': 'Too late to cancel',
  'restaurant-not-responding': 'Restaurant not responding',
  'food-rejected': 'Food rejected',
  'report-problem': 'Report a problem',
  'problem-sent': 'Problem sent',
  'not-completed': 'Delivery not completed',
};

export function OrderStatusScreen({
  orderId: paramOrderId,
  stage: paramStage,
}: {
  readonly orderId?: string;
  readonly stage?: OrderStage;
}) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { orderId } = useParams<{ orderId: string }>();
  const orderIdResolved = paramOrderId ?? orderId ?? '';
  const stage = (params.get('stage') as OrderStage | undefined) ?? paramStage;

  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [problemSent, setProblemSent] = useState(false);
  const [selectedProblem, setSelectedProblem] = useState<string | null>(null);

  const stageDerived = (() => {
    if (stage) return stage;
    if (!order) return 'tracking';
    switch (order.status) {
      case 'PENDING':
        return 'waiting';
      case 'CONFIRMED':
        return 'confirmed';
      case 'PREPARING':
        return 'confirmed';
      case 'OUT_FOR_DELIVERY':
        return 'tracking';
      case 'DELIVERED':
        return 'delivered';
      case 'CANCELLED':
        return 'cancelled';
      default:
        return 'tracking';
    }
  })();

  const total = formatPaiseToInr(order?.total_paise ?? 0);
  const shopName = order?.shop?.name ?? 'Mana Oori Hub';
  const hasFood = (order?.items ?? []).some((i) => i.listing_type === 'SERVICE');

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    if (!isSupabaseConfigured() || !orderIdResolved) {
      setIsLoading(false);
      return;
    }
    void (async () => {
      const client = getSupabaseClient();
      const { data, error } = await client
        .from('orders')
        .select(
          `*, items(*), shop:shops(id, name, slug, phone_whatsapp, upi_id)`,
        )
        .eq('id', orderIdResolved)
        .maybeSingle();
      if (!active) return;
      if (error) {
        setErrorMsg(error.message);
        setIsLoading(false);
        return;
      }
      setOrder((data ?? null) as Order | null);
      setIsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [orderIdResolved]);

  return (
    <CustomerScreen>
      <ScreenHeader
        title={STAGE_LABEL[stageDerived]}
        subtitle={`${shopName} · ${total}`}
        onBack={() => navigate('/orders')}
      />

      <div className="md:mx-auto md:max-w-2xl md:py-4">
      {isLoading ? (
        <LoadingRegion label="Loading order…" className="space-y-4 px-4 py-4">
          <div className="rounded-2xl border border-line bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-3 w-24 rounded-full" />
                <Skeleton className="h-4 w-32 rounded-full" />
              </div>
              <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            </div>
            <Skeleton className="mt-4 h-2 w-full rounded-full" />
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          </div>
          <div className="space-y-2 rounded-2xl border border-line bg-white p-4">
            <Skeleton className="h-3 w-1/3 rounded-full" />
            <Skeleton className="h-3 w-2/3 rounded-full" />
            <Skeleton className="h-3 w-1/2 rounded-full" />
          </div>
          <Skeleton className="h-28 w-full rounded-2xl" />
        </LoadingRegion>
      ) : errorMsg ? (
        <div className="px-4 py-8 text-center">
          <X className="mx-auto h-8 w-8 text-error" aria-hidden="true" />
          <h1 className="mt-3 text-base font-extrabold text-ink">{STAGE_LABEL[stageDerived]}</h1>
          <p className="mt-1 text-xs text-muted">{errorMsg}</p>
          <button
            type="button"
            onClick={() => navigate('/orders')}
            className="mt-4 h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
          >
            Back to orders
          </button>
        </div>
      ) : (
        <>
          {stageDerived === 'waiting' && order && (
            <WaitingState total={total} navigate={navigate} />
          )}
          {stageDerived === 'confirmed' && order && (
            <ConfirmedState
              order={order}
              hasFood={hasFood}
              navigate={navigate}
              orderId={orderIdResolved}
            />
          )}
          {stageDerived === 'tracking' && order && (
            <TrackingState order={order} hasFood={hasFood} />
          )}
          {stageDerived === 'upi-door' && (
            <UpiDoorState total={total} />
          )}
          {stageDerived === 'waiting-rider' && (
            <WaitingRiderState />
          )}
          {stageDerived === 'payment-not-received' && (
            <PaymentNotReceivedState total={total} />
          )}
          {stageDerived === 'switched-cash' && (
            <SwitchedCashState total={total} />
          )}
          {stageDerived === 'delivered' && (
            <DeliveredState total={total} hasFood={hasFood} />
          )}
          {stageDerived === 'cancelled' && (
            <CancelledState />
          )}
          {stageDerived === 'too-late' && (
            <TooLateState />
          )}
          {stageDerived === 'restaurant-not-responding' && (
            <RestaurantNotRespondingState total={total} />
          )}
          {stageDerived === 'food-rejected' && order && (
            <FoodRejectedState
              order={order}
              total={total}
              shopName={shopName}
            />
          )}
          {stageDerived === 'report-problem' && order && (
            <ReportProblemState
              selectedProblem={selectedProblem}
              setSelectedProblem={setSelectedProblem}
              problemSent={problemSent}
              setProblemSent={setProblemSent}
            />
          )}
          {stageDerived === 'problem-sent' && (
            <ProblemSentState />
          )}
          {stageDerived === 'not-completed' && (
            <NotCompletedState />
          )}
        </>
      )}
      </div>
    </CustomerScreen>
  );
}

/* ---------- waiting for confirmation ---------- */
function WaitingState({
  total,
  navigate,
}: {
  readonly total: string;
  readonly navigate: (to: string) => void;
}) {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-extrabold text-ink">
              Waiting for confirmation
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              The store and restaurant are checking your order.
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-extrabold text-ink">{total}</p>
            <p className="text-[11px] text-muted">Placed</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1 py-2 text-center">
        {['Placed', 'Confirmed', 'On way', 'Delivered'].map((label, i) => {
          const completed = i <= 0;
          const current = i === 0;
          return (
            <div key={label} className="flex flex-col items-center">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                  completed || current
                    ? 'border-brand bg-brand text-white'
                    : 'border-line bg-white text-muted'
                }`}
              >
                {current ? <Bike className="h-3 w-3" /> : i + 1}
              </span>
              <span className={`mt-1 text-[10px] ${
                current ? 'font-extrabold text-ink' : 'text-muted'
              }`}>
                {label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => navigate('/orders?action=cancel')}
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Cancel order
        </button>
        <button
          type="button"
          onClick={() => navigate('/orders')}
          className="w-full h-11 rounded-xl text-center text-xs font-extrabold text-muted"
        >
          Demo: order confirmed
        </button>
      </div>
    </div>
  );
}

/* ---------- order confirmed ---------- */
function ConfirmedState({
  order,
  hasFood,
  navigate,
  orderId,
}: {
  readonly order: Order;
  readonly hasFood: boolean;
  readonly navigate: (to: string) => void;
  readonly orderId: string;
}) {
  const groceryDone = order.status === 'CONFIRMED';
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-white p-4">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-brand" aria-hidden="true" />
          <span className="text-[13px] font-extrabold text-ink">Confirmed</span>
        </div>
        <span className="text-[11px] font-extrabold text-cta">Cancellation closed</span>
      </div>

      <div className="grid grid-cols-4 gap-1 py-2 text-center">
        {['Confirmed', hasFood ? 'Cooking' : 'Packing', 'On way', 'Delivered'].map(
          (label, i) => {
            const completed = i < 1;
            const current = i === 1;
            return (
              <div key={label} className="flex flex-col items-center">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                    completed || current
                      ? 'border-brand bg-brand text-white'
                      : 'border-line bg-white text-muted'
                  }`}
                >
                  {completed ? <Check className="h-3 w-3" /> : current ? <Bike className="h-3 w-3" /> : i + 1}
                </span>
                <span className={`mt-1 text-[10px] ${
                  current ? 'font-extrabold text-ink' : 'text-muted'
                }`}>
                  {label}
                </span>
              </div>
            );
          },
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-extrabold text-ink">Grocery</p>
          <p className="mt-0.5 text-[11px] text-muted">
            {groceryDone ? 'Packing' : 'Preparing'}
          </p>
        </div>
        {hasFood ? (
          <div className="rounded-2xl border border-food-bg bg-food-bg/40 p-3">
            <p className="text-[11px] font-extrabold text-food">Food</p>
            <p className="mt-0.5 text-[11px] text-muted">Cooking</p>
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => navigate(`/orders/${orderId}?stage=tracking`)}
          className="w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
        >
          Track order
        </button>
        <button
          type="button"
          onClick={() => navigate('/orders')}
          className="w-full h-11 rounded-xl text-center text-xs font-extrabold text-ink"
        >
          Help / call store
        </button>
      </div>
    </div>
  );
}

/* ---------- live tracking summary ---------- */
function TrackingState({
  order,
  hasFood,
}: {
  readonly order: Order;
  readonly hasFood: boolean;
}) {
  const activeStep =
    order.status === 'OUT_FOR_DELIVERY' ? 2 : order.status === 'CONFIRMED' ? 1 : 0;
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="flex items-start justify-between gap-2 rounded-2xl border border-line bg-white p-4">
        <div className="min-w-0">
          <p className="text-[13px] font-extrabold text-ink">
            Grocery is on the way
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Rider from hub · Order #{order.order_number}
          </p>
        </div>
        <a
          href="tel:+919876543210"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[10px] border border-line px-2.5 text-[11px] font-extrabold text-brand"
        >
          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
          Call
        </a>
      </div>

      <div className="grid grid-cols-4 gap-1 py-2 text-center">
        {['Confirmed', 'Packed', 'On way', 'Delivered'].map((label, i) => {
          const completed = i < activeStep;
          const current = i === activeStep;
          return (
            <div key={label} className="flex flex-col items-center">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                  completed || current
                    ? 'border-cta bg-cta text-white'
                    : 'border-line bg-white text-muted'
                }`}
              >
                {current ? <Bike className="h-3 w-3" /> : completed ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span className={`mt-1 text-[10px] ${
                current ? 'font-extrabold text-ink' : 'text-muted'
              }`}>
                {label}
              </span>
            </div>
          );
        })}
      </div>

      {hasFood ? (
        <div className="rounded-2xl border border-food-bg bg-food-bg/40 p-3">
          <p className="text-[11px] font-extrabold text-food">Food is being prepared</p>
          <p className="mt-0.5 text-[11px] text-muted">Mana Oori Kitchen</p>
          <a
            href="tel:+919876543210"
            className="mt-2 inline-flex h-7 shrink-0 items-center gap-1 rounded-[10px] border border-food/30 bg-white px-2 text-[10px] font-extrabold text-food"
          >
            <Phone className="h-3 w-3" aria-hidden="true" />
            Call
          </a>
        </div>
      ) : null}

      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Share live location
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Need help?
        </button>
      </div>
    </div>
  );
}

/* ---------- UPI at the door ---------- */
function UpiDoorState({ total }: { readonly total: string }) {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-extrabold text-ink">Pay the rider</p>
            <p className="mt-0.5 text-[11px] text-muted">Rider is at your door</p>
          </div>
          <div className="text-right">
            <p className="text-sm font-extrabold text-ink">{total}</p>
          </div>
        </div>
        <div className="mt-4 rounded-2xl border border-line bg-white p-3 text-center">
          <p className="text-[11px] font-extrabold text-muted">
            Scan the QR on the rider’s phone
          </p>
          <div className="mt-2 h-24 w-24 mx-auto rounded-xl border border-line bg-white flex items-center justify-center">
            <Copy className="h-8 w-8 text-brand/40" aria-hidden="true" />
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          Pay in your UPI app, then show the rider. The app marks it paid only after the rider
          confirms.
        </p>
      </div>

      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
        >
          I have paid
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Pay cash instead
        </button>
      </div>
    </div>
  );
}

/* ---------- waiting for rider ---------- */
function WaitingRiderState() {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-[13px] font-extrabold text-ink">Waiting for rider to confirm</p>
        <p className="mt-1 text-[11px] text-muted">
          Payment is not marked as paid yet.
        </p>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl text-center text-xs font-extrabold text-brand"
        >
          Demo: rider confirmed
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl text-center text-xs font-extrabold text-muted"
        >
          Demo: money not received
        </button>
      </div>
    </div>
  );
}

/* ---------- payment not received ---------- */
function PaymentNotReceivedState({ total }: { readonly total: string }) {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-xl border border-error/25 bg-error-bg p-4 text-center">
        <X className="mx-auto h-6 w-6 text-error" aria-hidden="true" />
        <h2 className="mt-2 text-base font-extrabold text-error">Payment not received</h2>
        <p className="mt-1 text-xs text-muted">
          The rider has not got {total}. Check your UPI app. If money left your account, don’t
          pay again; call the store.
        </p>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
        >
          Retry UPI
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Pay cash instead
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Call store
        </button>
      </div>
    </div>
  );
}

/* ---------- switched to cash ---------- */
function SwitchedCashState({ total }: { readonly total: string }) {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4 text-center">
        <p className="text-xs font-extrabold text-ink">₹</p>
        <p className="mt-1 text-sm font-extrabold text-ink">Pay {total} in cash</p>
        <p className="mt-0.5 text-[11px] text-muted">
          The rider will confirm after collecting it.
        </p>
      </div>
      <button
        type="button"
        className="w-full h-11 rounded-xl text-center text-xs font-extrabold text-brand"
      >
        Demo: rider collected cash
      </button>
    </div>
  );
}

/* ---------- delivered ---------- */
function DeliveredState({ total, hasFood }: { readonly total: string; readonly hasFood: boolean }) {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-xl border border-brand bg-tint/20 p-4 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-brand" aria-hidden="true" />
        <h2 className="mt-2 text-base font-extrabold text-brand">Delivered</h2>
        <p className="mt-1 text-xs text-muted">
          {hasFood ? 'Grocery delivered and food arrives separately.' : 'Grocery delivered.'}
          {total ? ` Paid ${total}.` : ''}
        </p>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
        >
          Done
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-error"
        >
          Something is wrong
        </button>
      </div>
    </div>
  );
}

/* ---------- cancelled ---------- */
function CancelledState() {
  return (
    <div className="space-y-4 px-4 py-4 text-center">
      <X className="mx-auto h-8 w-8 text-error" aria-hidden="true" />
      <h1 className="mt-3 text-base font-extrabold text-ink">Order cancelled</h1>
      <p className="mt-1 text-xs text-muted">
        Nothing to pay. Your items are still in the cart.
      </p>
      <button
        type="button"
        className="mt-4 w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
      >
        Back to cart
      </button>
    </div>
  );
}

/* ---------- too late to cancel ---------- */
function TooLateState() {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-xl border border-error/25 bg-error-bg p-4 text-center">
        <X className="mx-auto h-6 w-6 text-error" aria-hidden="true" />
        <h2 className="mt-2 text-base font-extrabold text-error">Already confirmed</h2>
        <p className="mt-1 text-xs text-muted">
          This order can’t be cancelled in the app. Call the store for help.
        </p>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-brand bg-white px-3 py-2 text-xs font-extrabold text-brand"
        >
          Call store
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-ink"
        >
          Back to order
        </button>
      </div>
    </div>
  );
}

/* ---------- restaurant not responding ---------- */
function RestaurantNotRespondingState({
  total,
}: {
  readonly total: string;
}) {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-extrabold text-ink">
              The restaurant has not accepted yet.
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Our team has been alerted and will call you.
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-extrabold text-ink">{total}</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <div className="rounded-2xl border border-line bg-white p-3">
            <p className="text-[11px] font-extrabold text-ink">Grocery</p>
            <p className="mt-0.5 text-[11px] text-muted">Confirmed</p>
          </div>
          <div className="rounded-2xl border border-line/25 bg-white p-3">
            <p className="text-[11px] font-extrabold text-ink">Food</p>
            <p className="mt-0.5 text-[11px] text-muted">Waiting</p>
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-brand bg-white px-3 py-2 text-xs font-extrabold text-brand"
        >
          Call store
        </button>
      </div>
    </div>
  );
}

/* ---------- food rejected ---------- */
function FoodRejectedState({
  order,
  total,
  shopName,
}: {
  readonly order: Order;
  readonly total: string;
  readonly shopName: string;
}) {
  const rejected = order.items.find((i) => i.listing_type === 'SERVICE');
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[13px] font-extrabold text-ink">
              The restaurant can’t make{' '}
              {rejected?.title_snapshot ?? 'an item'} today.
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              {shopName} marked it unavailable.
            </p>
          </div>
        </div>
        <div className="mt-3 rounded-2xl border border-line bg-white p-3">
          <p className="text-[11px] font-extrabold text-ink">New total (grocery + delivery)</p>
          <p className="mt-0.5 text-sm font-extrabold text-ink">{total}</p>
        </div>
      </div>
      <div className="space-y-2">
        <button
          type="button"
          className="w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
        >
          Continue with grocery only
        </button>
        <button
          type="button"
          className="w-full h-11 rounded-xl border border-line bg-white px-3 py-2 text-xs font-extrabold text-brand"
        >
          Call store
        </button>
      </div>
    </div>
  );
}

/* ---------- report a problem ---------- */
function ReportProblemState({
  selectedProblem,
  setSelectedProblem,
  problemSent,
  setProblemSent,
}: {
  readonly selectedProblem: string | null;
  readonly setSelectedProblem: (v: string | null) => void;
  readonly problemSent: boolean;
  readonly setProblemSent: (v: boolean) => void;
}) {
  const problems = ['Item missing', 'Wrong item', 'Damaged or stale', 'Paid twice'];
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-[11px] font-extrabold tracking-wide text-muted uppercase">
          Report a problem
        </p>
        <div className="space-y-2">
          {problems.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setSelectedProblem(p)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-extrabold ${
                selectedProblem === p
                  ? 'border-brand bg-tint text-brand'
                  : 'border-line bg-white text-ink'
              }`}
            >
              {p}
              {selectedProblem === p && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </div>
      {!problemSent ? (
        <button
          type="button"
          onClick={() => setProblemSent(true)}
          className="w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
        >
          Send to store
        </button>
      ) : null}
    </div>
  );
}

/* ---------- problem sent ---------- */
function ProblemSentState() {
  return (
    <div className="space-y-4 px-4 py-4 text-center">
      <CheckCircle2 className="mx-auto h-8 w-8 text-brand" aria-hidden="true" />
      <h1 className="mt-3 text-base font-extrabold text-ink">Problem sent</h1>
      <p className="mt-1 text-xs text-muted">
        The store will call you about this order.
      </p>
      <button
        type="button"
        className="mt-4 w-full h-11 rounded-xl bg-brand px-5 text-xs font-extrabold text-white"
      >
        My orders
      </button>
    </div>
  );
}

/* ---------- delivery not completed ---------- */
function NotCompletedState() {
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-xl border border-warn-bg bg-warn-bg p-4 text-center">
        <MapPin className="mx-auto h-6 w-6 text-warn-ink" aria-hidden="true" />
        <h2 className="mt-2 text-base font-extrabold text-warn-ink">We could not reach you</h2>
        <p className="mt-1 text-xs text-muted">
          The rider waited and called. Call the store to arrange delivery again.
        </p>
      </div>
      <button
        type="button"
        className="w-full h-11 rounded-xl border border-brand bg-white px-3 py-2 text-xs font-extrabold text-brand"
      >
        Call store
      </button>
    </div>
  );
}
