import { z } from 'zod';
import { ListingTypeSchema } from '@/entities/listing';

export const OrderStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PaymentMethodSchema = z.enum(['COD', 'UPI_INTENT', 'UPI_QR']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum([
  'UNPAID',
  'PENDING_VERIFICATION',
  'PAID',
  'REFUNDED',
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const ALLOWED_ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransitionOrderStatus(
  fromStatus: OrderStatus,
  toStatus: OrderStatus,
  actorRole: 'BUYER' | 'SELLER' | 'ADMIN',
): boolean {
  const allowed = ALLOWED_ORDER_TRANSITIONS[fromStatus];
  if (!allowed.includes(toStatus)) {
    return false;
  }
  if (actorRole === 'BUYER') {
    return fromStatus === 'PENDING' && toStatus === 'CANCELLED';
  }
  return true;
}

export const OrderItemSchema = z.object({
  id: z.string().uuid().optional(),
  listing_id: z.string().uuid(),
  listing_type: ListingTypeSchema,
  title_snapshot: z.string(),
  unit_price_paise: z.number().int().nonnegative(),
  qty: z.number().int().positive(),
  line_total_paise: z.number().int().nonnegative(),
});

export type OrderItem = z.infer<typeof OrderItemSchema>;

export const OrderStatusHistorySchema = z.object({
  id: z.string().uuid(),
  order_id: z.string().uuid(),
  from_status: OrderStatusSchema.nullable(),
  to_status: OrderStatusSchema,
  changed_by: z.string().uuid(),
  reason: z.string().nullable(),
  created_at: z.string(),
});

export type OrderStatusHistory = z.infer<typeof OrderStatusHistorySchema>;

export const OrderMessageSchema = z.object({
  id: z.string().uuid(),
  order_id: z.string().uuid(),
  sender_id: z.string().uuid(),
  sender_name: z.string(),
  body: z.string(),
  created_at: z.string(),
});

export type OrderMessage = z.infer<typeof OrderMessageSchema>;

export const OrderShopSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  phone_whatsapp: z.string(),
  upi_id: z.string().nullable(),
  address_line: z.string(),
});

export const OrderSchema = z.object({
  id: z.string().uuid(),
  order_number: z.string(),
  town_id: z.string().uuid(),
  buyer_id: z.string().uuid(),
  shop_id: z.string().uuid(),
  status: OrderStatusSchema,
  payment_method: PaymentMethodSchema,
  payment_status: PaymentStatusSchema,
  subtotal_paise: z.number().int().nonnegative(),
  delivery_fee_paise: z.number().int().nonnegative(),
  commission_paise: z.number().int().nonnegative(),
  total_paise: z.number().int().nonnegative(),
  delivery_address: z.string(),
  buyer_phone: z.string(),
  service_slot: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string().optional(),
  items: z.array(OrderItemSchema).default([]),
  shop: OrderShopSummarySchema.optional(),
  status_history: z.array(OrderStatusHistorySchema).optional(),
});

export type Order = z.infer<typeof OrderSchema>;

export const CreateOrderInputSchema = z.object({
  townId: z.string().uuid(),
  shopId: z.string().uuid(),
  items: z
    .array(
      z.object({
        listing_id: z.string().uuid(),
        qty: z.number().int().positive(),
      }),
    )
    .min(1),
  paymentMethod: PaymentMethodSchema,
  deliveryAddress: z.string().trim().min(5, 'Please enter your full address'),
  buyerPhone: z.string().trim().min(10, 'Enter a valid 10-digit phone number').max(16),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  serviceSlot: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().uuid().optional(),
});

export type CreateOrderInput = z.infer<typeof CreateOrderInputSchema>;

export const CreateOrderV3ItemSchema = z.object({
  listing_id: z.string().uuid(),
  qty: z.number().int().positive(),
  variant_id: z.string().uuid().nullable().optional(),
  service_slug: z.string().trim().min(1).max(60).optional(),
  shop_id: z.string().uuid().optional(),
});

/**
 * SEC-05 checkout payload: the server resolves the hub from the town (no
 * shopId) and re-checks eligibility from a fresh device fix plus the
 * confirmed drop point.
 */
export const CreateOrderV3InputSchema = z.object({
  townId: z.string().uuid(),
  items: z.array(CreateOrderV3ItemSchema).min(1),
  paymentMethod: PaymentMethodSchema,
  deliveryAddress: z.string().trim().min(5, 'Please enter your full address'),
  buyerPhone: z.string().trim().min(10, 'Enter a valid 10-digit phone number').max(16),
  // Null when the customer orders for someone else from outside the delivery area.
  deviceLat: z.number().min(-90).max(90).nullable(),
  deviceLng: z.number().min(-180).max(180).nullable(),
  deviceAccuracyM: z.number().nonnegative().nullable(),
  dropLat: z.number().min(-90).max(90),
  dropLng: z.number().min(-180).max(180),
  addressId: z.string().uuid().optional(),
  serviceSlot: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(400).optional(),
  couponCode: z.string().trim().max(40).optional(),
  receiverName: z.string().trim().max(80).optional(),
  receiverPhone: z.string().trim().max(16).optional(),
  /** One per checkout attempt; makes the call safe to repeat. */
  idempotencyKey: z.string().uuid().nullable().optional(),
});

export type CreateOrderV3Input = z.infer<typeof CreateOrderV3InputSchema>;
export type CreateOrderV3Item = z.infer<typeof CreateOrderV3ItemSchema>;

/** Fields returned by create_order_v3 (totals are server-authoritative). */
export const PlacedOrderSummarySchema = z.object({
  id: z.string().uuid(),
  order_number: z.string(),
  subtotal_paise: z.number().int().nonnegative(),
  delivery_fee_paise: z.number().int().nonnegative(),
  total_paise: z.number().int().nonnegative(),
});

export type PlacedOrderSummary = z.infer<typeof PlacedOrderSummarySchema>;

export const BuyerAddressSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  label: z.string().min(1).max(40),
  address_line: z.string().min(5).max(300),
  landmark: z.string().nullable().optional(),
  phone: z.string().min(10).max(16),
  is_default: z.boolean().default(false),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  town_id: z.string().uuid().nullable().optional(),
  is_deliverable: z.boolean().optional(),
  receiver_name: z.string().nullable().optional(),
  receiver_phone: z.string().nullable().optional(),
  house_no: z.string().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export type BuyerAddress = z.infer<typeof BuyerAddressSchema>;

export const CreateBuyerAddressInputSchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(40).default('Home'),
  addressLine: z.string().trim().min(5, 'Enter your full address').max(300),
  landmark: z.string().trim().max(120).optional(),
  phone: z.string().trim().min(10, 'Enter a valid 10-digit phone number').max(16),
  isDefault: z.boolean().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  townId: z.string().uuid().optional(),
  houseNo: z.string().trim().max(60).optional(),
  receiverName: z.string().trim().max(80).optional(),
  receiverPhone: z.string().trim().max(16).optional(),
});

export type CreateBuyerAddressInput = z.infer<typeof CreateBuyerAddressInputSchema>;

export const ReorderBasketSchema = z.object({
  order_id: z.string().uuid(),
  order_number: z.string(),
  delivered_at: z.string(),
  shop_id: z.string().uuid(),
  shop_name: z.string(),
  shop_slug: z.string(),
  shop_is_open: z.boolean(),
  shop_phone_whatsapp: z.string(),
  shop_upi_id: z.string().nullable(),
  shop_min_order_paise: z.number().int().nonnegative(),
  shop_delivery_fee_paise: z.number().int().nonnegative(),
  can_reorder_all: z.boolean(),
  items: z.array(
    z.object({
      listing_id: z.string().uuid(),
      title: z.string(),
      listing_type: ListingTypeSchema,
      qty: z.number().int().positive(),
      old_unit_price_paise: z.number().int().nonnegative(),
      current_price_paise: z.number().int().nonnegative(),
      unit_label: z.string(),
      image_url: z.string().nullable().optional(),
      stock_qty: z.number().int().nonnegative(),
      is_available: z.boolean(),
    }),
  ),
});

export type ReorderBasket = z.infer<typeof ReorderBasketSchema>;

export const ReviewSchema = z.object({
  id: z.string().uuid(),
  order_id: z.string().uuid(),
  shop_id: z.string().uuid(),
  town_id: z.string().uuid(),
  buyer_id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().nullable(),
  created_at: z.string(),
});

export type Review = z.infer<typeof ReviewSchema>;
