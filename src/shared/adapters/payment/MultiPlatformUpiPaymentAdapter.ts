import type { Order } from '@/entities/order';
import { formatPaiseToInr } from '@/shared/lib/format';
import type { IPaymentGateway, UpiPaymentLinks } from '@/shared/ports/IPaymentGateway';

export function detectIsIosDevice(userAgent?: string, maxTouchPoints?: number): boolean {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const touch =
    maxTouchPoints ?? (typeof navigator !== 'undefined' ? (navigator.maxTouchPoints ?? 0) : 0);
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touch > 1);
}

export class MultiPlatformUpiPaymentAdapter implements IPaymentGateway {
  public buildUpiLinks(params: {
    readonly upiId: string;
    readonly payeeName: string;
    readonly amountPaise: number;
    readonly orderNumber: string;
  }): UpiPaymentLinks {
    const amountInr = (Math.max(0, params.amountPaise) / 100).toFixed(2);
    const query = new URLSearchParams({
      pa: params.upiId.trim(),
      pn: params.payeeName.trim(),
      am: amountInr,
      cu: 'INR',
      tn: `Order ${params.orderNumber}`,
    }).toString();

    return {
      isIos: detectIsIosDevice(),
      qrPayload: `upi://pay?${query}`,
      genericUpiLink: `upi://pay?${query}`,
      gpayLink: `tez://upi/pay?${query}`,
      phonepeLink: `phonepe://pay?${query}`,
    };
  }

  public buildWhatsAppOrderSlipUrl(order: Order, shopWhatsapp: string, shopName: string): string {
    const digitsOnly = shopWhatsapp.replace(/[^0-9]/g, '');
    const itemLines = order.items
      .map(
        (item) =>
          `• ${item.title_snapshot} x ${item.qty} = ${formatPaiseToInr(item.line_total_paise)}`,
      )
      .join('\n');

    const lines = [
      `*New Order ${order.order_number}* — ${shopName}`,
      '',
      itemLines,
      '',
      `Subtotal: ${formatPaiseToInr(order.subtotal_paise)}`,
      `Delivery: ${order.delivery_fee_paise === 0 ? 'Free' : formatPaiseToInr(order.delivery_fee_paise)}`,
      `*Total: ${formatPaiseToInr(order.total_paise)}* (${order.payment_method})`,
      order.service_slot ? `Preferred Slot: ${order.service_slot}` : null,
      `Address: ${order.delivery_address}`,
      `Phone: ${order.buyer_phone}`,
      order.notes ? `Notes: ${order.notes}` : null,
    ].filter((line): line is string => line !== null);

    return `https://wa.me/${digitsOnly}?text=${encodeURIComponent(lines.join('\n'))}`;
  }
}
