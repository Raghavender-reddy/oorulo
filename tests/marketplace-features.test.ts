import { beforeEach, describe, expect, it } from 'vitest';
import { UpdateListingInputSchema, type Listing } from '@/entities/listing';
import {
  BuyerAddressSchema,
  CreateBuyerAddressInputSchema,
  CreateOrderInputSchema,
  canTransitionOrderStatus,
  type Order,
} from '@/entities/order';
import { UpdateShopDetailsInputSchema } from '@/entities/shop';
import { computeDefaultVisiblePages } from '@/features/auth';
import {
  computeCartTotals,
  useCartStore,
  useSavedItemsStore,
  type CartShopMeta,
} from '@/features/cart';
import {
  detectIsIosDevice,
  MultiPlatformUpiPaymentAdapter,
} from '@/shared/adapters/payment/MultiPlatformUpiPaymentAdapter';
import { extractGeoPoint } from '@/shared/lib/geo';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { OutOfDeliveryRangeError, mapPostgrestError } from '@/shared/lib/result';
import { EXPLORE_CATEGORY_STYLES } from '@/shared/ui/uiKit';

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

  describe('P0 Reliability & Checkout Validation', () => {
    it('maps PostgreSQL P0005 error to OutOfDeliveryRangeError', () => {
      const mapped = mapPostgrestError(
        {
          code: 'P0005',
          message: 'Your delivery location is 12.4 km away from shop',
        },
        'createOrderAtomic',
      );
      expect(mapped).toBeInstanceOf(OutOfDeliveryRangeError);
      expect(mapped.code).toBe('OUT_OF_DELIVERY_RANGE');
      expect(mapped.sqlState).toBe('P0005');
    });

    it('validates idempotencyKey and buyer saved address schemas', () => {
      const orderParsed = CreateOrderInputSchema.safeParse({
        townId: SHOP_A.townId,
        shopId: SHOP_A.id,
        items: [{ listing_id: 'd1000000-0000-4000-8000-000000000101', qty: 1 }],
        paymentMethod: 'COD',
        deliveryAddress: '12-4 Main Bazar, Makthal',
        buyerPhone: '9848011101',
        idempotencyKey: 'f1000000-0000-4000-8000-000000000099',
      });
      expect(orderParsed.success).toBe(true);

      const addrInput = CreateBuyerAddressInputSchema.safeParse({
        label: 'Home',
        addressLine: 'Near Old Bus Stand, Makthal',
        phone: '9848011101',
        isDefault: true,
      });
      expect(addrInput.success).toBe(true);

      const addrRow = BuyerAddressSchema.safeParse({
        id: 'e1000000-0000-4000-8000-000000000001',
        user_id: 'b1000000-0000-4000-8000-000000000001',
        label: 'Home',
        address_line: 'Near Old Bus Stand, Makthal',
        landmark: null,
        phone: '9848011101',
        is_default: true,
      });
      expect(addrRow.success).toBe(true);
    });

    it('reconciles cart quantities, prices, and out-of-stock items against live listings', () => {
      const store = useCartStore.getState();
      store.addItem(
        SHOP_A,
        {
          listingId: 'd1000000-0000-4000-8000-000000000101',
          title: 'Sona Masoori Rice',
          listingType: 'PRODUCT',
          pricePaise: 15000,
          unitLabel: '5 kg',
          stockQty: 5,
          imageUrl: null,
        },
        4,
      );
      store.addItem(
        SHOP_A,
        {
          listingId: 'd1000000-0000-4000-8000-000000000102',
          title: 'Fresh Cow Milk',
          listingType: 'PRODUCT',
          pricePaise: 3000,
          unitLabel: '500 ml',
          stockQty: 3,
          imageUrl: null,
        },
        1,
      );

      const liveListings: Listing[] = [
        {
          id: 'd1000000-0000-4000-8000-000000000101',
          shop_id: SHOP_A.id,
          town_id: SHOP_A.townId,
          listing_type: 'PRODUCT',
          title: 'Sona Masoori Rice',
          description: null,
          category: 'Groceries',
          price_paise: 16500,
          mrp_paise: null,
          unit_label: '5 kg',
          stock_qty: 2,
          is_available: true,
          is_featured: false,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000102',
          shop_id: SHOP_A.id,
          town_id: SHOP_A.townId,
          listing_type: 'PRODUCT',
          title: 'Fresh Cow Milk',
          description: null,
          category: 'Dairy',
          price_paise: 3000,
          mrp_paise: null,
          unit_label: '500 ml',
          stock_qty: 0,
          is_available: true,
          is_featured: false,
        },
      ];

      const warnings = useCartStore.getState().reconcileWithListings(liveListings);
      expect(warnings.length).toBeGreaterThanOrEqual(2);

      const updatedItems = useCartStore.getState().items;
      expect(updatedItems[0]?.qty).toBe(2);
      expect(updatedItems[0]?.pricePaise).toBe(16500);
      expect(updatedItems[1]?.unavailable).toBe(true);
    });

    it('validates seller listing and shop settings update schemas', () => {
      expect(
        UpdateListingInputSchema.safeParse({
          title: 'Fresh Paneer',
          pricePaise: 9500,
          stockQty: 12,
        }).success,
      ).toBe(true);

      expect(
        UpdateShopDetailsInputSchema.safeParse({
          upiId: 'makthalkirana@okicici',
          minOrderPaise: 10000,
          deliveryRadiusMeters: 8000,
        }).success,
      ).toBe(true);

      expect(
        UpdateShopDetailsInputSchema.safeParse({
          upiId: 'invalid-upi-id',
        }).success,
      ).toBe(false);
    });

    it('resolves explicit image URLs or curated grocery images by title/category', () => {
      expect(resolveProductImageUrl('Rice', 'Groceries', 'https://cdn.test/custom.webp')).toBe(
        'https://cdn.test/custom.webp',
      );
      expect(resolveProductImageUrl('Fresh Malai Paneer', 'Dairy & Bakery', null)).toBe(
        '/images/grocery/dairy-paneer.webp',
      );
      expect(resolveProductImageUrl('Cold-Pressed Groundnut Oil', 'Groceries', '')).toBe(
        '/images/grocery/cooking-oil.webp',
      );
    });

    it('computes default visible pages based on user + admin + seller capabilities', () => {
      const buyerOnly = computeDefaultVisiblePages({
        isBuyer: true,
        isSeller: false,
        isAdmin: false,
        hasMultipleRoles: false,
        adminTownIds: [],
        ownedShopCount: 0,
      });
      expect(buyerOnly.admin).toBe(false);
      expect(buyerOnly.seller).toBe(false);
      expect(buyerOnly.saved).toBe(true);
      expect(buyerOnly.map).toBe(true);

      const userAndAdmin = computeDefaultVisiblePages({
        isBuyer: true,
        isSeller: false,
        isAdmin: true,
        hasMultipleRoles: true,
        adminTownIds: ['a1000000-0000-4000-8000-000000000004'],
        ownedShopCount: 0,
      });
      expect(userAndAdmin.admin).toBe(true);
      expect(userAndAdmin.seller).toBe(false);
    });

    it('toggles saved favorite items cleanly', () => {
      const store = useSavedItemsStore.getState();
      store.toggleSavedItem({
        listingId: 'd1000000-0000-4000-8000-000000000101',
        townSlug: 'makthal',
        shopId: SHOP_A.id,
        shopSlug: SHOP_A.slug,
        shopName: SHOP_A.name,
        title: 'Telangana Sona Rice',
        category: 'Groceries',
        listingType: 'PRODUCT',
        pricePaise: 62000,
        unitLabel: '10 kg bag',
        imageUrl: '/images/grocery/rice-sona.webp',
      });
      expect(useSavedItemsStore.getState().isSaved('d1000000-0000-4000-8000-000000000101')).toBe(
        true,
      );

      useSavedItemsStore.getState().toggleSavedItem({
        listingId: 'd1000000-0000-4000-8000-000000000101',
        townSlug: 'makthal',
        shopId: SHOP_A.id,
        shopSlug: SHOP_A.slug,
        shopName: SHOP_A.name,
        title: 'Telangana Sona Rice',
        category: 'Groceries',
        listingType: 'PRODUCT',
        pricePaise: 62000,
        unitLabel: '10 kg bag',
        imageUrl: '/images/grocery/rice-sona.webp',
      });
      expect(useSavedItemsStore.getState().isSaved('d1000000-0000-4000-8000-000000000101')).toBe(
        false,
      );
    });

    it('provides complete UI Kit category definitions with valid image assets', () => {
      expect(EXPLORE_CATEGORY_STYLES.length).toBe(6);
      for (const style of EXPLORE_CATEGORY_STYLES) {
        expect(style.imageUrl.startsWith('/images/grocery/')).toBe(true);
        expect(style.label.length).toBeGreaterThan(2);
      }
    });
  });
});
