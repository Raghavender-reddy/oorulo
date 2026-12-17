import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeCapabilitiesFromContext } from '@/features/auth';
import { normalizeBarcodeFormat } from '@/features/barcode-scanner/ui/BarcodeScannerModal';
import {
  computeMultiCategoryCartSummary,
  type CartItem,
  type CartShopMeta,
} from '@/features/cart';
import {
  lookupBarcodeAcrossSources,
  searchWebProducts,
} from '@/shared/lib/barcodeLookup';
import {
  computeAvailableStock,
  isBalancedJournal,
  parseBulkProductCsv,
} from '@/shared/lib/inventory';

const OORULO_MART: CartShopMeta = {
  id: 'c1000000-0000-4000-8000-000000000001',
  townId: 'a1000000-0000-4000-8000-000000000002',
  name: 'Mana Oori Mart',
  slug: 'mana-oori-mart',
  minOrderPaise: 9900,
  deliveryFeePaise: 2000,
  freeDeliveryAbovePaise: 29900,
  phoneWhatsapp: '919999999999',
  upiId: 'manaoori@upi',
};

describe('Mana Oori Platform — RBAC, Multi-Category Cart, Inventory, Barcode & Finance', () => {
  describe('Multi-role RBAC workspace capabilities', () => {
    it('restricts standard CUSTOMER to buyer workspace only', () => {
      const caps = computeCapabilitiesFromContext({
        profileRole: 'BUYER',
        adminTownIds: [],
        ownedShopCount: 0,
        roleCodes: ['CUSTOMER'],
      });
      expect(caps.authorizedWorkspaces).toEqual(['buyer']);
      expect(caps.hasMultipleRoles).toBe(false);
      expect(caps.isAdmin).toBe(false);
      expect(caps.canAccessInventory).toBe(false);
      expect(caps.canAccessFinance).toBe(false);
    });

    it('grants simultaneous CUSTOMER + INVENTORY_MANAGER + WAREHOUSE_MANAGER workspaces', () => {
      const caps = computeCapabilitiesFromContext({
        profileRole: 'BUYER',
        adminTownIds: [],
        ownedShopCount: 0,
        roleCodes: ['CUSTOMER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER'],
      });
      expect(caps.hasMultipleRoles).toBe(true);
      expect(caps.canAccessInventory).toBe(true);
      expect(caps.canAccessWarehouse).toBe(true);
      expect(caps.canAccessDelivery).toBe(false);
      expect(caps.canAccessFinance).toBe(false);
      expect(caps.authorizedWorkspaces).toEqual(['buyer', 'inventory', 'warehouse']);
    });

    it('grants SUPER_ADMIN access to all operational workspaces', () => {
      const caps = computeCapabilitiesFromContext({
        profileRole: 'SUPER_ADMIN',
        adminTownIds: [],
        ownedShopCount: 0,
        roleCodes: [],
      });
      expect(caps.isAdmin).toBe(true);
      expect(caps.canAccessInventory).toBe(true);
      expect(caps.canAccessWarehouse).toBe(true);
      expect(caps.canAccessDelivery).toBe(true);
      expect(caps.canAccessSupport).toBe(true);
      expect(caps.canAccessFinance).toBe(true);
    });
  });

  describe('Multi-category cart, fulfillment grouping, tax & coupons', () => {
    it('groups grocery, vegetables, and pharmacy items and computes tax & coupon discount', () => {
      const items: CartItem[] = [
        {
          listingId: 'p1',
          serviceSlug: 'grocery',
          taxBps: 500, // 5%
          title: 'Sona Masoori Rice 5kg',
          listingType: 'PRODUCT',
          pricePaise: 25000,
          unitLabel: '5 kg',
          stockQty: 10,
          imageUrl: null,
          qty: 1,
        },
        {
          listingId: 'p2',
          serviceSlug: 'vegetables_fruits',
          taxBps: 0,
          title: 'Fresh Tomatoes 1kg',
          listingType: 'PRODUCT',
          pricePaise: 4000,
          unitLabel: '1 kg',
          stockQty: 20,
          imageUrl: null,
          qty: 2,
        },
      ];

      const summary = computeMultiCategoryCartSummary(items, OORULO_MART, 3000);
      expect(summary.itemCount).toBe(3);
      expect(summary.subtotalPaise).toBe(33000);
      expect(summary.taxPaise).toBe(1250);
      expect(summary.discountPaise).toBe(3000);
      expect(summary.deliveryFeePaise).toBe(0); // >= 29900 free delivery
      expect(summary.totalPaise).toBe(31250);
      expect(summary.fulfillmentGroups).toHaveLength(2);
    });
  });

  describe('Inventory stock invariants & CSV bulk import', () => {
    it('excludes reserved, damaged, and expired stock from available quantity', () => {
      expect(
        computeAvailableStock({
          physicalQty: 100,
          reservedQty: 15,
          damagedQty: 5,
          expiredQty: 10,
        }),
      ).toBe(70);

      expect(
        computeAvailableStock({
          physicalQty: 10,
          reservedQty: 12,
          damagedQty: 0,
          expiredQty: 0,
        }),
      ).toBe(0);
    });

    it('parses bulk CSV product rows accurately', () => {
      const csv = [
        'name,sku,variant_name,package_size,mrp_inr,selling_inr,barcode,initial_stock',
        'Nandini Milk,MILK-500,500ml Pouch,500 ml,28,27,8901234567890,40',
      ].join('\n');
      const rows = parseBulkProductCsv(csv);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.sku).toBe('MILK-500');
      expect(rows[0]?.mrpPaise).toBe(2800);
      expect(rows[0]?.sellingPricePaise).toBe(2700);
      expect(rows[0]?.initialStock).toBe(40);
    });
  });

  describe('Barcode format normalization', () => {
    it('normalizes supported 1D and 2D barcode formats', () => {
      expect(normalizeBarcodeFormat('EAN_13')).toBe('EAN_13');
      expect(normalizeBarcodeFormat('EAN-8')).toBe('EAN_8');
      expect(normalizeBarcodeFormat('UPC_A')).toBe('UPC_A');
      expect(normalizeBarcodeFormat('CODE_128')).toBe('CODE_128');
      expect(normalizeBarcodeFormat('QR_CODE')).toBe('QR');
    });
  });

  describe('Double-entry financial journal invariants', () => {
    it('accepts balanced journals and rejects unbalanced or single-sided entries', () => {
      expect(
        isBalancedJournal([
          { accountCode: '1010', debitPaise: 25000, creditPaise: 0 },
          { accountCode: '4010', debitPaise: 0, creditPaise: 25000 },
        ]),
      ).toBe(true);

      expect(
        isBalancedJournal([
          { accountCode: '1010', debitPaise: 25000, creditPaise: 0 },
          { accountCode: '4010', debitPaise: 0, creditPaise: 24000 },
        ]),
      ).toBe(false);

      expect(
        isBalancedJournal([{ accountCode: '1010', debitPaise: 1000, creditPaise: 0 }]),
      ).toBe(false);
    });
  });

  describe('Multi-source barcode lookup & web product search', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('falls back to Open Food Facts when internal DB & edge function return empty', async () => {
      const mockClient = {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
        functions: {
          invoke: async () => ({ data: null, error: new Error('Not deployed') }),
        },
      } as unknown as SupabaseClient;

      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('world.openfoodfacts.org')) {
          return new Response(
            JSON.stringify({
              status: 1,
              product: {
                product_name: 'Maggi Noodles Masala',
                brands: 'Nestle',
                quantity: '70 g',
                image_front_url: 'https://images.openfoodfacts.org/maggi.jpg',
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ status: 0 }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const outcome = await lookupBarcodeAcrossSources(mockClient, '8901058851298');
      expect(outcome.found).toBe(true);
      expect(outcome.source).toBe('OPEN_FOOD_FACTS');
      expect(outcome.draft?.name).toBe('Maggi Noodles Masala');
      expect(outcome.draft?.packageSize).toBe('70 g');
    });

    it('searches public web product catalog by query string', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            hits: [
              {
                code: '8901063092617',
                product_name: 'Parle-G Gold Biscuits',
                brands: 'Parle',
                quantity: '100 g',
                image_front_url: 'https://images.openfoodfacts.org/parleg.jpg',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const hits = await searchWebProducts('Parle G');
      expect(hits).toHaveLength(1);
      expect(hits[0]?.name).toBe('Parle-G Gold Biscuits');
      expect(hits[0]?.barcode).toBe('8901063092617');
    });
  });
});
