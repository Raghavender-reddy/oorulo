import { beforeEach, describe, expect, it } from 'vitest';
import { canTransitionOrderStatus, type Order } from '@/entities/order';
import {
  computeCartTotals,
  useCartStore,
  type CartShopMeta,
} from '@/features/cart';
import {
  detectIsIosDevice,
  MultiPlatformUpiPaymentAdapter,
} from '@/shared/adapters/payment/MultiPlatformUpiPaymentAdapter';
import { extractGeoPoint } from '@/shared/lib/geo';

const SHOP_A: CartShopMeta = {
  id: 'c1000000-0000-4000-8000-000000000011',
  townId: 'a1000000-0000-4000-8000-000000000004',
  name: 'Sri Venkateshwara Kirana',
  slug: 'sri-venkateshwara-kirana',
  minOrderPaise: 10000,
  deliveryFeePaise: 2000,
  freeDeliveryAbovePaise: 30000,
  phoneWhatsapp: '919848011101',
  upiId: 'svkirana@okicici',
};

const SHOP_B: CartShopMeta = {
  ...SHOP_A,
  id: 'c1000000-0000-4000-8000-000000000012',
  name: 'Narayanpet Care Medicals',
  slug: 'narayanpet-care-medicals',
};

describe('Marketplace Core Features — Cart, FSM, UPI/WhatsApp & Geo', () => {
  beforeEach(() => {
    localStorage.clear();
    useCartStore.getState().clearCart();
  });

  describe('Cart invariants & delivery fee calculation', () => {
    it('enforces single-shop basket invariant and supports replacement', () => {
      const first = useCartStore.getState().addItem(SHOP_A, {
        listingId: 'd1000000-0000-4000-8000-000000000101',
        title: 'Telangana Sona Rice',
        listingType: 'PRODUCT',
        pricePaise: 15000,
        unitLabel: '10 kg',
        stockQty: 5,
        imageUrl: null,
      });
      expect(first).toEqual({ status: 'added' });

      const conflict = useCartStore.getState().addItem(SHOP_B, {
        listingId: 'd1000000-0000-4000-8000-000000000104',
        title: 'Digital Thermometer',
        listingType: 'PRODUCT',
        pricePaise: 84900,
        unitLabel: '1 unit',
        stockQty: 3,
        imageUrl: null,
      });
      expect(conflict).toEqual({
        status: 'shop_conflict',
        existingShopName: 'Sri Venkateshwara Kirana',
      });

      useCartStore.getState().replaceCartWithItem(SHOP_B, {
        listingId: 'd1000000-0000-4000-8000-000000000104',
        title: 'Digital Thermometer',
        listingType: 'PRODUCT',
        pricePaise: 84900,
        unitLabel: '1 unit',
        stockQty: 3,
        imageUrl: null,
      });
      expect(useCartStore.getState().shop?.id).toBe(SHOP_B.id);
      expect(useCartStore.getState().items).toHaveLength(1);
    });

    it('caps product stock quantity and bypasses stock cap for SERVICE items', () => {
      const store = useCartStore.getState();
      const overStock = store.addItem(
        SHOP_A,
        {
          listingId: 'd1',
          title: 'Limited Oil',
          listingType: 'PRODUCT',
          pricePaise: 12000,
          unitLabel: '1 L',
          stockQty: 2,
          imageUrl: null,
        },
        3,
      );
      expect(overStock).toEqual({ status: 'stock_limit', maxQty: 2 });

      const serviceAdd = store.addItem(
        SHOP_A,
        {
          listingId: 's1',
          title: 'Electrician Visit',
          listingType: 'SERVICE',
          pricePaise: 19900,
          unitLabel: 'per visit',
          stockQty: 0,
          imageUrl: null,
        },
        2,
      );
      expect(serviceAdd).toEqual({ status: 'added' });
    });

    it('waives delivery fee when subtotal reaches freeDeliveryAbovePaise', () => {
      const store = useCartStore.getState();
      store.addItem(
        SHOP_A,
        {
          listingId: 'd1',
          title: 'Rice',
          listingType: 'PRODUCT',
          pricePaise: 15000,
          unitLabel: 'bag',
          stockQty: 10,
          imageUrl: null,
        },
        1,
      );
      let totals = computeCartTotals(useCartStore.getState().items, useCartStore.getState().shop);
      expect(totals.deliveryFeePaise).toBe(2000);
      expect(totals.totalPaise).toBe(17000);

      store.updateQty('d1', 2);
      totals = computeCartTotals(useCartStore.getState().items, useCartStore.getState().shop);
      expect(totals.deliveryFeePaise).toBe(0);
      expect(totals.totalPaise).toBe(30000);
    });
  });

  describe('Order FSM transitions', () => {
    it('allows buyer to cancel only PENDING orders and blocks illegal transitions', () => {
      expect(canTransitionOrderStatus('PENDING', 'CANCELLED', 'BUYER')).toBe(true);
      expect(canTransitionOrderStatus('CONFIRMED', 'CANCELLED', 'BUYER')).toBe(false);
      expect(canTransitionOrderStatus('PENDING', 'CONFIRMED', 'BUYER')).toBe(false);
      expect(canTransitionOrderStatus('PENDING', 'CONFIRMED', 'SELLER')).toBe(true);
      expect(canTransitionOrderStatus('DELIVERED', 'CANCELLED', 'ADMIN')).toBe(false);
    });
  });

  describe('MultiPlatformUpiPaymentAdapter & WhatsApp order slip', () => {
    it('builds valid UPI QR, GPay, PhonePe, and WhatsApp links', () => {
      const adapter = new MultiPlatformUpiPaymentAdapter();
      const links = adapter.buildUpiLinks({
        upiId: 'svkirana@okicici',
        payeeName: 'Sri Venkateshwara Kirana',
        amountPaise: 32550,
        orderNumber: 'ORL-261207-ABC123',
      });

      expect(links.qrPayload).toContain('upi://pay?');
      expect(links.qrPayload).toContain('am=325.50');
      expect(links.gpayLink.startsWith('tez://upi/pay?')).toBe(true);
      expect(links.phonepeLink.startsWith('phonepe://pay?')).toBe(true);

      const sampleOrder: Order = {
        id: 'o1000000-0000-4000-8000-000000000001',
        order_number: 'ORL-261207-ABC123',
        town_id: SHOP_A.townId,
        buyer_id: 'b1000000-0000-4000-8000-000000000001',
        shop_id: SHOP_A.id,
        status: 'PENDING',
        payment_method: 'UPI_QR',
        payment_status: 'UNPAID',
        subtotal_paise: 32550,
        delivery_fee_paise: 0,
        commission_paise: 0,
        total_paise: 32550,
        delivery_address: 'Main Road, Makthal',
        buyer_phone: '9848011101',
        service_slot: 'Today, 4:00 PM – 8:00 PM',
        created_at: new Date().toISOString(),
        items: [
          {
            listing_id: 'd1000000-0000-4000-8000-000000000101',
            listing_type: 'SERVICE',
            title_snapshot: 'Electrician Visit',
            unit_price_paise: 32550,
            qty: 1,
            line_total_paise: 32550,
          },
        ],
      };

      const waUrl = adapter.buildWhatsAppOrderSlipUrl(
        sampleOrder,
        '+91 98480-11101',
        'Makthal QuickFix',
      );
      expect(waUrl.startsWith('https://wa.me/919848011101?text=')).toBe(true);
      expect(decodeURIComponent(waUrl)).toContain('ORL-261207-ABC123');
      expect(decodeURIComponent(waUrl)).toContain('Today, 4:00 PM – 8:00 PM');
    });

    it('detects iOS user agents accurately', () => {
      expect(detectIsIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)', 0)).toBe(
        true,
      );
      expect(detectIsIosDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 0)).toBe(false);
    });
  });

  describe('Geo coordinate extraction', () => {
    it('parses GeoJSON, WKT, and lat/lng fields', () => {
      expect(extractGeoPoint({ lat: 16.5011, lng: 77.5133 })).toEqual({
        lat: 16.5011,
        lng: 77.5133,
      });
      expect(
        extractGeoPoint({ location: { type: 'Point', coordinates: [77.5133, 16.5011] } }),
      ).toEqual({ lat: 16.5011, lng: 77.5133 });
      expect(extractGeoPoint({ location: 'POINT(77.5133 16.5011)' })).toEqual({
        lat: 16.5011,
        lng: 77.5133,
      });
    });
  });
});
