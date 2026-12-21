import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BuyerAddressSchema,
  CreateBuyerAddressInputSchema,
  CreateOrderV3InputSchema,
  OrderMessageSchema,
  OrderSchema,
  OrderStatusSchema,
  PaymentStatusSchema,
  PlacedOrderSummarySchema,
  ReorderBasketSchema,
  ReviewSchema,
  type BuyerAddress,
  type CreateBuyerAddressInput,
  type CreateOrderV3Input,
  type Order,
  type OrderMessage,
  type OrderStatus,
  type PaymentStatus,
  type PlacedOrderSummary,
  type ReorderBasket,
  type Review,
} from '@/entities/order';
import {
  NetworkError,
  ValidationError,
  err,
  mapPostgrestError,
  ok,
  type DomainError,
  type Result,
} from '@/shared/lib/result';
import type { IOrderRepository } from '@/shared/ports/IOrderRepository';
import { z } from 'zod';

const TransitionResponseSchema = z.object({
  id: z.string().uuid(),
  status: OrderStatusSchema,
  payment_status: PaymentStatusSchema,
});

const PaymentStatusResponseSchema = z.object({
  id: z.string().uuid(),
  payment_status: PaymentStatusSchema,
});

export class SupabaseOrderRepository implements IOrderRepository {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  public async createOrderV3(
    input: CreateOrderV3Input,
  ): Promise<Result<PlacedOrderSummary, DomainError>> {
    const parsedInput = CreateOrderV3InputSchema.safeParse(input);
    if (!parsedInput.success) {
      return err(
        new ValidationError(
          parsedInput.error.issues[0]?.message ?? 'Invalid checkout details',
          parsedInput.error.message,
        ),
      );
    }

    const v = parsedInput.data;

    try {
      const args = {
        p_town_id: v.townId,
        p_payment_method: v.paymentMethod,
        p_device_lat: v.deviceLat,
        p_device_lng: v.deviceLng,
        p_device_accuracy_m: v.deviceAccuracyM,
        p_drop_lat: v.dropLat,
        p_drop_lng: v.dropLng,
        p_delivery_address: v.deliveryAddress,
        p_buyer_phone: v.buyerPhone,
        p_items: v.items,
        p_notes: v.notes ?? null,
        p_coupon_code: v.couponCode ?? null,
        p_address_id: v.addressId ?? null,
        p_service_slot: v.serviceSlot ?? null,
        p_receiver_name: v.receiverName ?? null,
        p_receiver_phone: v.receiverPhone ?? null,
      };

      // v4 is v3 plus an idempotency key (migration 018). Until it is applied, fall back to v3.
      // v5 adds the server-side offer discount (migration 025). Fall back step by step.
      const withKey = { ...args, p_idempotency_key: v.idempotencyKey ?? null };
      let { data, error } = await this.client.rpc('create_order_v5', withKey);
      if (error && (error.code === 'PGRST202' || /create_order_v5/.test(error.message))) {
        ({ data, error } = await this.client.rpc('create_order_v4', withKey));
      }
      if (error && (error.code === 'PGRST202' || /create_order_v4/.test(error.message))) {
        ({ data, error } = await this.client.rpc('create_order_v3', args));
      }

      if (error) {
        return err(mapPostgrestError(error, 'createOrderV3'));
      }

      const parsed = PlacedOrderSummarySchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Malformed order response', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to place order', caught));
    }
  }

  public async findOrderByIdempotencyKey(
    key: string,
  ): Promise<Result<PlacedOrderSummary | null, DomainError>> {
    try {
      const { data, error } = await this.client
        .from('orders')
        .select('id, order_number, subtotal_paise, delivery_fee_paise, total_paise')
        .eq('idempotency_key', key)
        .maybeSingle();
      if (error) {
        return err(mapPostgrestError(error, 'findOrderByIdempotencyKey'));
      }
      if (!data) {
        return ok(null);
      }
      const parsed = PlacedOrderSummarySchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Malformed order lookup', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to check the order', caught));
    }
  }

  public async transitionOrderStatus(
    orderId: string,
    toStatus: OrderStatus,
    reason?: string,
  ): Promise<
    Result<
      { readonly id: string; readonly status: OrderStatus; readonly payment_status: PaymentStatus },
      DomainError
    >
  > {
    try {
      const { data, error } = await this.client.rpc('transition_order_status', {
        p_order_id: orderId,
        p_to_status: toStatus,
        p_reason: reason ?? null,
      });

      if (error) {
        return err(mapPostgrestError(error, 'transitionOrderStatus'));
      }

      const parsed = TransitionResponseSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Malformed status transition response', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to update order status', caught));
    }
  }

  public async markPaymentStatus(
    orderId: string,
    paymentStatus: PaymentStatus,
  ): Promise<Result<{ readonly id: string; readonly payment_status: PaymentStatus }, DomainError>> {
    try {
      const { data, error } = await this.client.rpc('mark_order_payment_status', {
        p_order_id: orderId,
        p_payment_status: paymentStatus,
      });

      if (error) {
        return err(mapPostgrestError(error, 'markPaymentStatus'));
      }

      const parsed = PaymentStatusResponseSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Malformed payment status response', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to update payment status', caught));
    }
  }

  public async listBuyerOrders(buyerId: string): Promise<Result<Order[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('orders')
        .select(
          `
          *,
          items:order_items(*),
          shop:shops(id, name, slug, phone_whatsapp, upi_id, address_line),
          status_history:order_status_history(*)
        `,
        )
        .eq('buyer_id', buyerId)
        .order('created_at', { ascending: false })
        .limit(40);

      if (error) {
        return err(mapPostgrestError(error, 'listBuyerOrders'));
      }

      const orders: Order[] = [];
      for (const row of data ?? []) {
        const parsed = OrderSchema.safeParse(row);
        if (parsed.success) {
          orders.push(parsed.data);
        }
      }
      return ok(orders);
    } catch (caught) {
      return err(new NetworkError('Failed to load your orders', caught));
    }
  }

  public async listShopOrders(shopId: string): Promise<Result<Order[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('orders')
        .select(
          `
          *,
          items:order_items(*),
          shop:shops(id, name, slug, phone_whatsapp, upi_id, address_line),
          status_history:order_status_history(*)
        `,
        )
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(60);

      if (error) {
        return err(mapPostgrestError(error, 'listShopOrders'));
      }

      const orders: Order[] = [];
      for (const row of data ?? []) {
        const parsed = OrderSchema.safeParse(row);
        if (parsed.success) {
          orders.push(parsed.data);
        }
      }
      return ok(orders);
    } catch (caught) {
      return err(new NetworkError('Failed to load shop orders', caught));
    }
  }

  public async getReorderBaskets(
    townId: string,
    limit = 3,
  ): Promise<Result<ReorderBasket[], DomainError>> {
    try {
      const { data, error } = await this.client.rpc('get_user_reorder_baskets', {
        p_town_id: townId,
        p_limit: limit,
      });

      if (error) {
        return err(mapPostgrestError(error, 'getReorderBaskets'));
      }

      const parsed = z.array(ReorderBasketSchema).safeParse(data ?? []);
      if (!parsed.success) {
        return err(new ValidationError('Malformed reorder baskets payload', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to load past order baskets', caught));
    }
  }

  public async listOrderMessages(orderId: string): Promise<Result<OrderMessage[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('order_messages')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true });

      if (error) {
        return err(mapPostgrestError(error, 'listOrderMessages'));
      }

      const parsed = z.array(OrderMessageSchema).safeParse(data ?? []);
      if (!parsed.success) {
        return err(new ValidationError('Invalid order messages payload', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to load chat messages', caught));
    }
  }

  public async sendOrderMessage(
    orderId: string,
    senderId: string,
    senderName: string,
    body: string,
  ): Promise<Result<OrderMessage, DomainError>> {
    const trimmed = body.trim();
    if (!trimmed) {
      return err(new ValidationError('Message cannot be empty'));
    }

    try {
      const { data, error } = await this.client
        .from('order_messages')
        .insert({
          order_id: orderId,
          sender_id: senderId,
          sender_name: senderName,
          body: trimmed,
        })
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'sendOrderMessage'));
      }

      const parsed = OrderMessageSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Invalid message response', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to send message', caught));
    }
  }

  public async listShopReviews(shopId: string): Promise<Result<Review[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('reviews')
        .select('*')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) {
        return err(mapPostgrestError(error, 'listShopReviews'));
      }

      const parsed = z.array(ReviewSchema).safeParse(data ?? []);
      if (!parsed.success) {
        return err(new ValidationError('Invalid reviews payload', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to load shop reviews', caught));
    }
  }

  public async submitReview(input: {
    readonly orderId: string;
    readonly shopId: string;
    readonly townId: string;
    readonly buyerId: string;
    readonly rating: number;
    readonly comment?: string;
  }): Promise<Result<Review, DomainError>> {
    if (input.rating < 1 || input.rating > 5) {
      return err(new ValidationError('Rating must be between 1 and 5 stars'));
    }

    try {
      const { data, error } = await this.client
        .from('reviews')
        .upsert(
          {
            order_id: input.orderId,
            shop_id: input.shopId,
            town_id: input.townId,
            buyer_id: input.buyerId,
            rating: Math.round(input.rating),
            comment: input.comment?.trim() || null,
          },
          { onConflict: 'order_id' },
        )
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'submitReview'));
      }

      const parsed = ReviewSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Invalid review response', parsed.error.message));
      }
      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to submit review', caught));
    }
  }

  public async listSavedAddresses(userId: string): Promise<Result<BuyerAddress[], DomainError>> {
    try {
      const { data, error } = await this.client
        .from('buyer_addresses')
        .select('*')
        .eq('user_id', userId)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) {
        return err(mapPostgrestError(error, 'listSavedAddresses'));
      }

      const parsed = z.array(BuyerAddressSchema).safeParse(data ?? []);
      if (!parsed.success) {
        return err(new ValidationError('Invalid saved addresses payload', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to load saved addresses', caught));
    }
  }

  public async saveAddress(
    userId: string,
    input: CreateBuyerAddressInput,
  ): Promise<Result<BuyerAddress, DomainError>> {
    const parsedInput = CreateBuyerAddressInputSchema.safeParse(input);
    if (!parsedInput.success) {
      return err(
        new ValidationError(
          parsedInput.error.issues[0]?.message ?? 'Invalid address details',
          parsedInput.error.message,
        ),
      );
    }

    const v = parsedInput.data;

    try {
      if (v.isDefault) {
        await this.client
          .from('buyer_addresses')
          .update({ is_default: false })
          .eq('user_id', userId);
      }

      const { data, error } = await this.client
        .from('buyer_addresses')
        .insert({
          user_id: userId,
          label: v.label,
          address_line: v.addressLine,
          landmark: v.landmark || null,
          phone: v.phone,
          is_default: v.isDefault ?? false,
          lat: v.lat ?? null,
          lng: v.lng ?? null,
          town_id: v.townId ?? null,
          house_no: v.houseNo || null,
          receiver_name: v.receiverName || null,
          receiver_phone: v.receiverPhone || null,
        })
        .select('*')
        .single();

      if (error) {
        return err(mapPostgrestError(error, 'saveAddress'));
      }

      const parsed = BuyerAddressSchema.safeParse(data);
      if (!parsed.success) {
        return err(new ValidationError('Invalid saved address response', parsed.error.message));
      }

      return ok(parsed.data);
    } catch (caught) {
      return err(new NetworkError('Failed to save address', caught));
    }
  }

  public async updateAddressLocation(
    addressId: string,
    lat: number,
    lng: number,
  ): Promise<Result<void, DomainError>> {
    try {
      const { error } = await this.client
        .from('buyer_addresses')
        .update({ lat, lng })
        .eq('id', addressId);
      if (error) {
        return err(mapPostgrestError(error, 'updateAddressLocation'));
      }
      return ok(undefined);
    } catch (caught) {
      return err(new NetworkError('Failed to update address location', caught));
    }
  }

  public async deleteAddress(addressId: string): Promise<Result<void, DomainError>> {
    try {
      const { error } = await this.client.from('buyer_addresses').delete().eq('id', addressId);
      if (error) {
        return err(mapPostgrestError(error, 'deleteAddress'));
      }
      return ok(undefined);
    } catch (caught) {
      return err(new NetworkError('Failed to delete address', caught));
    }
  }
}
