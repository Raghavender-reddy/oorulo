import type {
  BuyerAddress,
  CreateBuyerAddressInput,
  CreateOrderInput,
  Order,
  OrderMessage,
  OrderStatus,
  PaymentStatus,
  ReorderBasket,
  Review,
} from '@/entities/order';
import type { DomainError, Result } from '@/shared/lib/result';

export interface IOrderRepository {
  createOrderAtomic(input: CreateOrderInput): Promise<Result<Order, DomainError>>;
  transitionOrderStatus(
    orderId: string,
    toStatus: OrderStatus,
    reason?: string,
  ): Promise<Result<{ readonly id: string; readonly status: OrderStatus; readonly payment_status: PaymentStatus }, DomainError>>;
  markPaymentStatus(
    orderId: string,
    paymentStatus: PaymentStatus,
  ): Promise<Result<{ readonly id: string; readonly payment_status: PaymentStatus }, DomainError>>;
  listBuyerOrders(buyerId: string): Promise<Result<Order[], DomainError>>;
  listShopOrders(shopId: string): Promise<Result<Order[], DomainError>>;
  getReorderBaskets(townId: string, limit?: number): Promise<Result<ReorderBasket[], DomainError>>;
  listOrderMessages(orderId: string): Promise<Result<OrderMessage[], DomainError>>;
  sendOrderMessage(
    orderId: string,
    senderId: string,
    senderName: string,
    body: string,
  ): Promise<Result<OrderMessage, DomainError>>;
  listShopReviews(shopId: string): Promise<Result<Review[], DomainError>>;
  submitReview(input: {
    readonly orderId: string;
    readonly shopId: string;
    readonly townId: string;
    readonly buyerId: string;
    readonly rating: number;
    readonly comment?: string;
  }): Promise<Result<Review, DomainError>>;
  listSavedAddresses(userId: string): Promise<Result<BuyerAddress[], DomainError>>;
  saveAddress(
    userId: string,
    input: CreateBuyerAddressInput,
  ): Promise<Result<BuyerAddress, DomainError>>;
  deleteAddress(addressId: string): Promise<Result<void, DomainError>>;
}
