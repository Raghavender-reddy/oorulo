import type { Order } from '@/entities/order';

export interface UpiPaymentLinks {
  readonly isIos: boolean;
  readonly qrPayload: string;
  readonly genericUpiLink: string;
  readonly gpayLink: string;
  readonly phonepeLink: string;
}

export interface IPaymentGateway {
  buildUpiLinks(params: {
    readonly upiId: string;
    readonly payeeName: string;
    readonly amountPaise: number;
    readonly orderNumber: string;
  }): UpiPaymentLinks;
  buildWhatsAppOrderSlipUrl(order: Order, shopWhatsapp: string, shopName: string): string;
}
