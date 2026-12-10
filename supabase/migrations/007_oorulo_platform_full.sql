-- ============================================================================
-- 007_oorulo_platform_full.sql
-- OoruLo Unified Platform Schema (Additive & Backward-Compatible with 001-006)
--   1. Multi-Role RBAC (roles, permissions, role_permissions, user_roles, audit_logs)
--   2. Configurable Services, Operating Hours & Platform Settings
--   3. Full Product Catalog (brands, categories, products, variants, barcodes, images)
--   4. Transactional Inventory & Warehouse Operations (batches, movements, reservations, pick/pack/handover)
--   5. Multi-Category Order Fulfillments & Coupons
--   6. Delivery Fleet & Separate/Consolidated Runs + Live Stops & Location Updates
--   7. Support Tickets/Messages & Notifications
--   8. Payments, Webhooks, Refunds & Double-Entry Immutable Finance Journals
--   9. Atomic PostgreSQL RPCs & Strict RLS Policies
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. MULTI-ROLE RBAC & AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  module TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  town_id UUID REFERENCES public.towns(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate scoped role assignments including NULL town_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_roles_unique_scope
  ON public.user_roles (
    user_id,
    role_id,
    COALESCE(town_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

CREATE INDEX IF NOT EXISTS idx_user_roles_user_active
  ON public.user_roles (user_id, is_active);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);

-- Seed canonical OoruLo roles
INSERT INTO public.roles (code, name, description) VALUES
  ('SUPER_ADMIN', 'Super Admin', 'Full platform control across all towns and modules'),
  ('ADMIN', 'Admin', 'Town & platform operations administration'),
  ('OPERATIONS_MANAGER', 'Operations Manager', 'Oversees orders, services, and fulfillment'),
  ('CATALOG_MANAGER', 'Catalog Manager', 'Manages products, variants, categories, brands, and barcodes'),
  ('INVENTORY_MANAGER', 'Inventory Manager', 'Manages stock levels, inward, batches, and adjustments'),
  ('WAREHOUSE_MANAGER', 'Warehouse Manager', 'Oversees receiving, picking, packing, and handover'),
  ('PICKER_PACKER', 'Picker & Packer', 'Executes warehouse pick & pack tasks'),
  ('DELIVERY_SUPERVISOR', 'Delivery Supervisor', 'Assigns and monitors delivery runs'),
  ('DELIVERY_PARTNER', 'Delivery Partner', 'Executes assigned pickups and deliveries'),
  ('CUSTOMER_SUPPORT', 'Customer Support', 'Handles customer tickets and order assistance'),
  ('FINANCE_MANAGER', 'Finance Manager', 'Manages payments, COD reconciliation, refunds, and journals'),
  ('CUSTOMER', 'Customer', 'Standard OoruLo shopper')
ON CONFLICT (code) DO NOTHING;

-- Seed canonical OoruLo permissions
INSERT INTO public.permissions (code, module, description) VALUES
  ('CATALOG_READ', 'catalog', 'View products, variants, and catalog entries'),
  ('CATALOG_CREATE', 'catalog', 'Add products, variants, barcodes, and images'),
  ('CATALOG_EDIT', 'catalog', 'Update product pricing, descriptions, and visibility'),
  ('INVENTORY_READ', 'inventory', 'View warehouse stock and movements'),
  ('INVENTORY_ADJUST', 'inventory', 'Receive, adjust, reduce, and manage stock batches'),
  ('WAREHOUSE_PICK', 'warehouse', 'Pick and verify order items in warehouse'),
  ('WAREHOUSE_PACK', 'warehouse', 'Pack and hand over verified orders'),
  ('WAREHOUSE_RECEIVE', 'warehouse', 'Receive incoming stock shipments in warehouse'),
  ('DELIVERY_ASSIGN', 'delivery', 'Assign and consolidate delivery runs'),
  ('DELIVERY_EXECUTE', 'delivery', 'Accept runs, update stops, and stream delivery location'),
  ('SUPPORT_MANAGE', 'support', 'View and reply to customer support tickets'),
  ('REFUND_INITIATE', 'support', 'Initiate customer refund requests'),
  ('REFUND_APPROVE', 'finance', 'Approve or reject refund requests'),
  ('FINANCE_READ', 'finance', 'View payments, COD records, and financial journals'),
  ('FINANCE_JOURNAL', 'finance', 'Post balanced double-entry journals and reversals'),
  ('SERVICE_CONFIGURE', 'admin', 'Enable/disable services, coupons, and town hours'),
  ('ROLE_MANAGE', 'admin', 'Assign and revoke user roles'),
  ('ORDER_READ_ALL', 'operations', 'View all operational orders and fulfillment states'),
  ('AUDIT_READ', 'admin', 'Inspect audit logs'),
  ('PLATFORM_CONFIG', 'admin', 'Modify platform-level system settings')
ON CONFLICT (code) DO NOTHING;

-- Map roles to canonical permissions
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON (
  r.code = 'SUPER_ADMIN'
  OR (r.code = 'ADMIN' AND p.code <> 'PLATFORM_CONFIG')
  OR (r.code = 'OPERATIONS_MANAGER' AND p.code IN ('CATALOG_READ','INVENTORY_READ','WAREHOUSE_PICK','WAREHOUSE_PACK','WAREHOUSE_RECEIVE','DELIVERY_ASSIGN','SUPPORT_MANAGE','SERVICE_CONFIGURE','ORDER_READ_ALL'))
  OR (r.code = 'CATALOG_MANAGER' AND p.code IN ('CATALOG_READ','CATALOG_CREATE','CATALOG_EDIT','INVENTORY_READ'))
  OR (r.code = 'INVENTORY_MANAGER' AND p.code IN ('CATALOG_READ','CATALOG_CREATE','CATALOG_EDIT','INVENTORY_READ','INVENTORY_ADJUST','WAREHOUSE_RECEIVE'))
  OR (r.code = 'WAREHOUSE_MANAGER' AND p.code IN ('CATALOG_READ','INVENTORY_READ','INVENTORY_ADJUST','WAREHOUSE_PICK','WAREHOUSE_PACK','WAREHOUSE_RECEIVE','ORDER_READ_ALL'))
  OR (r.code = 'PICKER_PACKER' AND p.code IN ('INVENTORY_READ','WAREHOUSE_PICK','WAREHOUSE_PACK'))
  OR (r.code = 'DELIVERY_SUPERVISOR' AND p.code IN ('DELIVERY_ASSIGN','DELIVERY_EXECUTE','ORDER_READ_ALL'))
  OR (r.code = 'DELIVERY_PARTNER' AND p.code IN ('DELIVERY_EXECUTE'))
  OR (r.code = 'CUSTOMER_SUPPORT' AND p.code IN ('SUPPORT_MANAGE','REFUND_INITIATE','ORDER_READ_ALL'))
  OR (r.code = 'FINANCE_MANAGER' AND p.code IN ('FINANCE_READ','FINANCE_JOURNAL','REFUND_APPROVE','ORDER_READ_ALL'))
  OR (r.code = 'CUSTOMER' AND p.code IN ('CATALOG_READ'))
)
ON CONFLICT DO NOTHING;

-- Backfill existing SUPER_ADMIN & town_admins into user_roles
INSERT INTO public.user_roles (user_id, role_id, town_id)
SELECT p.id, r.id, NULL
FROM public.profiles p
JOIN public.roles r ON r.code = 'SUPER_ADMIN'
WHERE p.role = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO public.user_roles (user_id, role_id, town_id)
SELECT ta.user_id, r.id, ta.town_id
FROM public.town_admins ta
JOIN public.roles r ON r.code = 'ADMIN'
ON CONFLICT DO NOTHING;

-- Role check helper (SECURITY DEFINER so RLS policies stay fast & recursion-free)
CREATE OR REPLACE FUNCTION public.has_role(p_role_code TEXT, p_town_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = auth.uid()
        AND ur.is_active = true
        AND r.code IN (p_role_code, 'SUPER_ADMIN', 'ADMIN')
        AND (p_town_id IS NULL OR ur.town_id IS NULL OR ur.town_id = p_town_id)
    )
    OR (p_town_id IS NOT NULL AND public.is_town_admin(p_town_id));
$$;

CREATE OR REPLACE FUNCTION public.has_exact_role(p_role_codes TEXT[], p_town_id UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.user_roles ur
      JOIN public.roles r ON r.id = ur.role_id
      WHERE ur.user_id = auth.uid()
        AND ur.is_active = true
        AND r.code = ANY(p_role_codes)
        AND (p_town_id IS NULL OR ur.town_id IS NULL OR ur.town_id = p_town_id)
    );
$$;

CREATE OR REPLACE FUNCTION public.log_audit_event(
  p_action TEXT,
  p_entity_type TEXT,
  p_entity_id TEXT DEFAULT NULL,
  p_town_id UUID DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, town_id, metadata)
  VALUES (auth.uid(), p_action, p_entity_type, p_entity_id, p_town_id, COALESCE(p_metadata, '{}'::jsonb))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. CONFIGURABLE SERVICES, OPERATING HOURS & PLATFORM SETTINGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  icon_name TEXT NOT NULL DEFAULT 'ShoppingBag',
  is_enabled_globally BOOLEAN NOT NULL DEFAULT true,
  supports_consolidated_delivery BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  town_id UUID NOT NULL REFERENCES public.towns(id) ON DELETE CASCADE,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  min_order_paise BIGINT NOT NULL DEFAULT 0 CHECK (min_order_paise >= 0),
  delivery_fee_paise BIGINT NOT NULL DEFAULT 2000 CHECK (delivery_fee_paise >= 0),
  free_delivery_above_paise BIGINT NOT NULL DEFAULT 29900 CHECK (free_delivery_above_paise >= 0),
  service_radius_meters INT NOT NULL DEFAULT 10000 CHECK (service_radius_meters > 0),
  open_time TIME NOT NULL DEFAULT '06:00:00',
  close_time TIME NOT NULL DEFAULT '23:00:00',
  allow_consolidated_delivery BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (service_id, town_id)
);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.service_availability_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  town_id UUID REFERENCES public.towns(id) ON DELETE CASCADE,
  is_available BOOLEAN NOT NULL,
  reason TEXT,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.services (slug, name, description, icon_name, is_enabled_globally, supports_consolidated_delivery, sort_order) VALUES
  ('grocery', 'Grocery & Staples', 'Daily kirana, rice, atta, pulses, oils & household essentials', 'ShoppingBasket', true, true, 1),
  ('vegetables_fruits', 'Vegetables & Fruits', 'Farm-fresh vegetables, leafy greens & seasonal fruits', 'Carrot', true, true, 2),
  ('food', 'Food & Tiffins', 'Hot meals, tiffins & snacks from OoruLo kitchen partners', 'UtensilsCrossed', true, false, 3),
  ('pharmacy', 'Pharmacy', 'OTC medicines, wellness & healthcare essentials', 'Pill', true, true, 4),
  ('electronics', 'Electronics', 'Accessories, bulbs, chargers & small appliances', 'Cpu', false, true, 5),
  ('home_services', 'Home Services', 'Electrician, plumbing & appliance repair visits', 'Wrench', true, false, 6)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.platform_settings (key, value, description) VALUES
  ('default_serviceability_radius_meters', '10000'::jsonb, 'Default PostGIS ST_DWithin radius in meters (10 km)'),
  ('platform_maintenance_mode', '{"enabled": false, "message": ""}'::jsonb, 'Emergency maintenance toggle'),
  ('consolidation_rules', '{"enabled": true, "max_stops_per_run": 5, "max_radius_meters": 5000}'::jsonb, 'Delivery consolidation rules')
ON CONFLICT (key) DO NOTHING;

-- Seed per-town service configs for existing towns
INSERT INTO public.service_configs (service_id, town_id, is_enabled, delivery_fee_paise, free_delivery_above_paise, service_radius_meters, allow_consolidated_delivery)
SELECT s.id, t.id, s.is_enabled_globally, t.default_delivery_fee_paise, t.free_delivery_above_paise, t.default_search_radius_meters, s.supports_consolidated_delivery
FROM public.services s
CROSS JOIN public.towns t
ON CONFLICT (service_id, town_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. PRODUCT CATALOG (BRANDS, CATEGORIES, PRODUCTS, VARIANTS, BARCODES, IMAGES)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  logo_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  parent_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  image_url TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id UUID REFERENCES public.services(id) ON DELETE SET NULL,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  brand_id UUID REFERENCES public.brands(id) ON DELETE SET NULL,
  legacy_listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  search_keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku TEXT UNIQUE NOT NULL,
  variant_name TEXT NOT NULL,
  unit_of_measure TEXT NOT NULL DEFAULT 'unit',
  package_size TEXT NOT NULL,
  mrp_paise BIGINT NOT NULL CHECK (mrp_paise >= 0),
  selling_price_paise BIGINT NOT NULL CHECK (selling_price_paise >= 0),
  tax_bps INT NOT NULL DEFAULT 0 CHECK (tax_bps BETWEEN 0 AND 2800),
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_variant_price_le_mrp CHECK (selling_price_paise <= mrp_paise OR mrp_paise = 0)
);

CREATE TABLE IF NOT EXISTS public.product_barcodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  barcode TEXT UNIQUE NOT NULL,
  barcode_format TEXT NOT NULL DEFAULT 'EAN_13' CHECK (barcode_format IN ('EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'QR')),
  is_primary BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE CASCADE,
  object_key TEXT,
  public_url TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON public.products (category_id, is_active);
CREATE INDEX IF NOT EXISTS idx_variants_product ON public.product_variants (product_id, is_active);
CREATE INDEX IF NOT EXISTS idx_barcodes_code ON public.product_barcodes (barcode);

-- ----------------------------------------------------------------------------
-- 4. WAREHOUSES, TRANSACTIONAL INVENTORY & WAREHOUSE OPERATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  location GEOGRAPHY(Point, 4326),
  is_operational BOOLEAN NOT NULL DEFAULT true,
  is_central BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.warehouses (id, town_id, code, name, address, location, is_operational, is_central)
VALUES (
  'e1000000-0000-4000-8000-000000000001',
  'a1000000-0000-4000-8000-000000000002',
  'OORULO-CENTRAL-01',
  'OoruLo Central Warehouse',
  'Main Market Road, Central Hub',
  ST_SetSRID(ST_MakePoint(72.9289, 22.5645), 4326)::geography,
  true,
  true
)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.inventory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  physical_qty INT NOT NULL DEFAULT 0 CHECK (physical_qty >= 0),
  reserved_qty INT NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  damaged_qty INT NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  expired_qty INT NOT NULL DEFAULT 0 CHECK (expired_qty >= 0),
  min_stock_threshold INT NOT NULL DEFAULT 5 CHECK (min_stock_threshold >= 0),
  available_qty INT GENERATED ALWAYS AS (GREATEST(0, physical_qty - reserved_qty - damaged_qty - expired_qty)) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, variant_id)
);

CREATE TABLE IF NOT EXISTS public.inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  batch_number TEXT NOT NULL,
  expiry_date DATE,
  received_qty INT NOT NULL CHECK (received_qty >= 0),
  remaining_qty INT NOT NULL CHECK (remaining_qty >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (warehouse_id, variant_id, batch_number)
);

CREATE TABLE IF NOT EXISTS public.inventory_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  qty INT NOT NULL CHECK (qty > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RELEASED', 'CONSUMED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '15 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  movement_type TEXT NOT NULL CHECK (movement_type IN (
    'INWARD', 'ADJUSTMENT', 'REDUCTION', 'REPLENISHMENT', 'DAMAGED', 'EXPIRED',
    'RESERVE', 'RELEASE', 'CONSUME', 'RETURN'
  )),
  qty_delta INT NOT NULL,
  previous_qty INT NOT NULL,
  new_qty INT NOT NULL,
  reason TEXT NOT NULL,
  reference_id TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_variant_time
  ON public.stock_movements (variant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.order_pick_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PICKING', 'VERIFIED', 'PACKED', 'HANDED_OVER')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (order_id, warehouse_id)
);

CREATE TABLE IF NOT EXISTS public.order_pick_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_task_id UUID NOT NULL REFERENCES public.order_pick_tasks(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  item_title TEXT NOT NULL,
  expected_qty INT NOT NULL CHECK (expected_qty > 0),
  picked_qty INT NOT NULL DEFAULT 0 CHECK (picked_qty >= 0),
  verified_barcode TEXT,
  is_damaged BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.packing_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_task_id UUID NOT NULL UNIQUE REFERENCES public.order_pick_tasks(id) ON DELETE CASCADE,
  packed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  package_count INT NOT NULL DEFAULT 1 CHECK (package_count > 0),
  packed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.handover_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_task_id UUID NOT NULL REFERENCES public.order_pick_tasks(id) ON DELETE CASCADE,
  handed_over_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  received_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  handover_code TEXT,
  handed_over_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. COUPONS & MULTI-CATEGORY ORDER FULFILLMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('FLAT_PAISE', 'PERCENT_BPS')),
  discount_value INT NOT NULL CHECK (discount_value > 0),
  max_discount_paise BIGINT CHECK (max_discount_paise IS NULL OR max_discount_paise >= 0),
  min_order_paise BIGINT NOT NULL DEFAULT 0 CHECK (min_order_paise >= 0),
  max_uses INT,
  used_count INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  valid_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  valid_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.coupon_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id UUID NOT NULL REFERENCES public.coupons(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  discount_paise BIGINT NOT NULL CHECK (discount_paise >= 0),
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_fulfillments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  service_slug TEXT NOT NULL,
  warehouse_id UUID REFERENCES public.warehouses(id) ON DELETE SET NULL,
  delivery_mode TEXT NOT NULL DEFAULT 'CONSOLIDATED' CHECK (delivery_mode IN ('SEPARATE', 'CONSOLIDATED')),
  fulfillment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (fulfillment_status IN (
    'PENDING', 'CONFIRMED', 'PICKING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
  )),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.coupons (code, title, discount_type, discount_value, max_discount_paise, min_order_paise, is_active) VALUES
  ('OORU10', '10% Off Daily Essentials', 'PERCENT_BPS', 1000, 10000, 19900, true),
  ('OORU50', 'Flat ₹50 Off Above ₹299', 'FLAT_PAISE', 5000, 5000, 29900, true)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. DELIVERY FLEET, RUNS (SEPARATE & CONSOLIDATED), STOPS & LIVE LOCATION
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.delivery_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  vehicle_type TEXT NOT NULL DEFAULT 'BIKE' CHECK (vehicle_type IN ('BIKE', 'SCOOTER', 'EV_VAN', 'CYCLE')),
  vehicle_number TEXT,
  is_available BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  current_location GEOGRAPHY(Point, 4326),
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_number TEXT UNIQUE NOT NULL DEFAULT ('RUN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  delivery_partner_id UUID NOT NULL REFERENCES public.delivery_partners(id) ON DELETE RESTRICT,
  town_id UUID REFERENCES public.towns(id) ON DELETE SET NULL,
  run_mode TEXT NOT NULL DEFAULT 'SEPARATE' CHECK (run_mode IN ('SEPARATE', 'CONSOLIDATED')),
  status TEXT NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED', 'ACCEPTED', 'PICKED_UP', 'IN_TRANSIT', 'COMPLETED', 'FAILED', 'CANCELLED')),
  failure_reason TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_run_fulfillments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.delivery_runs(id) ON DELETE CASCADE,
  fulfillment_id UUID NOT NULL REFERENCES public.order_fulfillments(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent conflicting active assignments for the same fulfillment
CREATE UNIQUE INDEX IF NOT EXISTS idx_active_fulfillment_assignment
  ON public.delivery_run_fulfillments (fulfillment_id)
  WHERE is_active = true;

CREATE TABLE IF NOT EXISTS public.delivery_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.delivery_runs(id) ON DELETE CASCADE,
  fulfillment_id UUID REFERENCES public.order_fulfillments(id) ON DELETE SET NULL,
  stop_sequence INT NOT NULL CHECK (stop_sequence > 0),
  stop_type TEXT NOT NULL CHECK (stop_type IN ('PICKUP', 'DROP')),
  label TEXT NOT NULL,
  address TEXT NOT NULL,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ARRIVED', 'COMPLETED', 'SKIPPED')),
  completed_at TIMESTAMPTZ,
  UNIQUE (run_id, stop_sequence)
);

CREATE TABLE IF NOT EXISTS public.delivery_location_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.delivery_runs(id) ON DELETE CASCADE,
  delivery_partner_id UUID NOT NULL REFERENCES public.delivery_partners(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  speed_mps DOUBLE PRECISION,
  heading_deg DOUBLE PRECISION,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_delivery_loc_run_time
  ON public.delivery_location_updates (run_id, recorded_at DESC);

-- ----------------------------------------------------------------------------
-- 7. SUPPORT TICKETS & NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT UNIQUE NOT NULL DEFAULT ('TKT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  category TEXT NOT NULL DEFAULT 'ORDER_ISSUE',
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_staff BOOLEAN NOT NULL DEFAULT false,
  body TEXT NOT NULL CHECK (char_length(trim(body)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  notification_type TEXT NOT NULL DEFAULT 'ORDER_UPDATE',
  reference_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notification_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID REFERENCES public.notifications(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'FCM' CHECK (channel IN ('FCM', 'IN_APP', 'SMS')),
  status TEXT NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'FAILED')),
  provider_response TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 8. PAYMENTS, WEBHOOKS, REFUNDS & IMMUTABLE DOUBLE-ENTRY FINANCE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('UPI_INTENT', 'COD', 'GATEWAY')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise >= 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'INITIATED', 'VERIFIED', 'COD_COLLECTED', 'FAILED', 'REFUNDED')),
  upi_uri TEXT,
  external_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS public.refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  requested_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE', 'EQUITY')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.financial_accounts (code, name, account_type) VALUES
  ('1010', 'COD Cash Receivable', 'ASSET'),
  ('1020', 'UPI Bank Clearing', 'ASSET'),
  ('2010', 'GST Tax Payable', 'LIABILITY'),
  ('4010', 'Product Sales Revenue', 'REVENUE'),
  ('4020', 'Delivery Fee Revenue', 'REVENUE'),
  ('5010', 'Refunds & Adjustments Expense', 'EXPENSE'),
  ('5020', 'Coupon Discounts Expense', 'EXPENSE')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.financial_journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_number TEXT UNIQUE NOT NULL DEFAULT ('JRN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  description TEXT NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  reversal_of_id UUID REFERENCES public.financial_journals(id) ON DELETE RESTRICT,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.financial_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES public.financial_journals(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  debit_paise BIGINT NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);

-- Immutability guard on posted financial entries & journals
CREATE OR REPLACE FUNCTION public.prevent_financial_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Posted financial records are immutable. Create a reversal journal instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_journals ON public.financial_journals;
CREATE TRIGGER trg_immutable_journals
  BEFORE UPDATE OR DELETE ON public.financial_journals
  FOR EACH ROW EXECUTE FUNCTION public.prevent_financial_mutation();

DROP TRIGGER IF EXISTS trg_immutable_entries ON public.financial_entries;
CREATE TRIGGER trg_immutable_entries
  BEFORE UPDATE OR DELETE ON public.financial_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_financial_mutation();

-- ----------------------------------------------------------------------------
-- 9. ATOMIC POSTGRESQL RPC FUNCTIONS
-- ----------------------------------------------------------------------------

-- 9.1 Service Availability Check (PostGIS ST_DWithin + Config + Overrides)
CREATE OR REPLACE FUNCTION public.check_service_availability(
  p_town_id UUID,
  p_service_slug TEXT,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_service public.services%ROWTYPE;
  v_config public.service_configs%ROWTYPE;
  v_town public.towns%ROWTYPE;
  v_override RECORD;
  v_within_radius BOOLEAN := true;
  v_distance_m DOUBLE PRECISION := 0;
  v_now_time TIME := (now() AT TIME ZONE 'Asia/Kolkata')::time;
BEGIN
  SELECT * INTO v_service FROM public.services WHERE slug = p_service_slug;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('available', false, 'reason', 'SERVICE_NOT_FOUND');
  END IF;

  IF NOT v_service.is_enabled_globally THEN
    RETURN jsonb_build_object('available', false, 'reason', 'SERVICE_DISABLED_GLOBALLY');
  END IF;

  SELECT * INTO v_town FROM public.towns WHERE id = p_town_id;
  IF NOT FOUND OR NOT v_town.is_launched THEN
    RETURN jsonb_build_object('available', false, 'reason', 'TOWN_NOT_LAUNCHED');
  END IF;

  SELECT * INTO v_config FROM public.service_configs
  WHERE service_id = v_service.id AND town_id = p_town_id;

  IF FOUND AND NOT v_config.is_enabled THEN
    RETURN jsonb_build_object('available', false, 'reason', 'SERVICE_DISABLED_IN_TOWN');
  END IF;

  SELECT * INTO v_override
  FROM public.service_availability_overrides
  WHERE service_id = v_service.id
    AND (town_id IS NULL OR town_id = p_town_id)
    AND starts_at <= now()
    AND (ends_at IS NULL OR ends_at >= now())
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND AND NOT v_override.is_available THEN
    RETURN jsonb_build_object('available', false, 'reason', COALESCE(v_override.reason, 'ADMIN_OVERRIDE'));
  END IF;

  IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
    v_distance_m := ST_Distance(
      v_town.center,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
    );
    v_within_radius := ST_DWithin(
      v_town.center,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      COALESCE(v_config.service_radius_meters, 10000)
    );
  END IF;

  IF NOT v_within_radius THEN
    RETURN jsonb_build_object('available', false, 'reason', 'OUTSIDE_SERVICE_RADIUS', 'distance_meters', round(v_distance_m));
  END IF;

  IF FOUND AND (v_now_time < v_config.open_time OR v_now_time > v_config.close_time) THEN
    RETURN jsonb_build_object('available', false, 'reason', 'OUTSIDE_OPERATING_HOURS');
  END IF;

  RETURN jsonb_build_object(
    'available', true,
    'distance_meters', round(v_distance_m),
    'delivery_fee_paise', COALESCE(v_config.delivery_fee_paise, v_town.default_delivery_fee_paise),
    'free_delivery_above_paise', COALESCE(v_config.free_delivery_above_paise, v_town.free_delivery_above_paise),
    'allow_consolidated_delivery', COALESCE(v_config.allow_consolidated_delivery, v_service.supports_consolidated_delivery)
  );
END;
$$;

-- 9.2 Atomic Stock Adjustment / Receiving (Row-level Lock + Ledger)
CREATE OR REPLACE FUNCTION public.adjust_stock_atomic(
  p_warehouse_id UUID,
  p_variant_id UUID,
  p_movement_type TEXT,
  p_qty_delta INT,
  p_reason TEXT,
  p_reference_id TEXT DEFAULT NULL,
  p_batch_number TEXT DEFAULT NULL,
  p_expiry_date DATE DEFAULT NULL
)
RETURNS public.inventory
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.inventory%ROWTYPE;
  v_prev_qty INT;
  v_new_qty INT;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER', 'PICKER_PACKER']) THEN
    RAISE EXCEPTION 'Unauthorized inventory mutation' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.inventory (warehouse_id, variant_id)
  VALUES (p_warehouse_id, p_variant_id)
  ON CONFLICT (warehouse_id, variant_id) DO NOTHING;

  SELECT * INTO v_inv
  FROM public.inventory
  WHERE warehouse_id = p_warehouse_id AND variant_id = p_variant_id
  FOR UPDATE;

  v_prev_qty := v_inv.physical_qty;

  IF p_movement_type IN ('INWARD', 'REPLENISHMENT', 'RETURN') THEN
    IF p_qty_delta <= 0 THEN RAISE EXCEPTION 'Positive quantity required'; END IF;
    UPDATE public.inventory
    SET physical_qty = physical_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'REDUCTION' THEN
    IF p_qty_delta >= 0 THEN RAISE EXCEPTION 'Negative delta required for reduction'; END IF;
    IF v_inv.available_qty + p_qty_delta < 0 THEN
      RAISE EXCEPTION 'Insufficient available stock for reduction';
    END IF;
    UPDATE public.inventory
    SET physical_qty = physical_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'DAMAGED' THEN
    IF p_qty_delta <= 0 OR p_qty_delta > v_inv.available_qty THEN
      RAISE EXCEPTION 'Invalid damaged quantity';
    END IF;
    UPDATE public.inventory
    SET damaged_qty = damaged_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'EXPIRED' THEN
    IF p_qty_delta <= 0 OR p_qty_delta > v_inv.available_qty THEN
      RAISE EXCEPTION 'Invalid expired quantity';
    END IF;
    UPDATE public.inventory
    SET expired_qty = expired_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSIF p_movement_type = 'ADJUSTMENT' THEN
    IF v_inv.physical_qty + p_qty_delta < v_inv.reserved_qty + v_inv.damaged_qty + v_inv.expired_qty THEN
      RAISE EXCEPTION 'Adjustment would violate reserved/damaged/expired floor';
    END IF;
    UPDATE public.inventory
    SET physical_qty = physical_qty + p_qty_delta, updated_at = now()
    WHERE id = v_inv.id
    RETURNING * INTO v_inv;
  ELSE
    RAISE EXCEPTION 'Unsupported movement_type: %', p_movement_type;
  END IF;

  v_new_qty := v_inv.physical_qty;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty, reason, reference_id, updated_by
  ) VALUES (
    p_warehouse_id, p_variant_id, p_movement_type, p_qty_delta, v_prev_qty, v_new_qty, p_reason, p_reference_id, auth.uid()
  );

  IF p_batch_number IS NOT NULL AND p_qty_delta > 0 THEN
    INSERT INTO public.inventory_batches (warehouse_id, variant_id, batch_number, expiry_date, received_qty, remaining_qty)
    VALUES (p_warehouse_id, p_variant_id, p_batch_number, p_expiry_date, p_qty_delta, p_qty_delta)
    ON CONFLICT (warehouse_id, variant_id, batch_number)
    DO UPDATE SET
      received_qty = public.inventory_batches.received_qty + EXCLUDED.received_qty,
      remaining_qty = public.inventory_batches.remaining_qty + EXCLUDED.remaining_qty,
      expiry_date = COALESCE(EXCLUDED.expiry_date, public.inventory_batches.expiry_date);
  END IF;

  RETURN v_inv;
END;
$$;

-- 9.3 Stock Reservation, Release & Consumption
CREATE OR REPLACE FUNCTION public.reserve_stock_atomic(
  p_warehouse_id UUID,
  p_variant_id UUID,
  p_qty INT,
  p_order_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.inventory%ROWTYPE;
  v_res_id UUID;
BEGIN
  IF p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  SELECT * INTO v_inv
  FROM public.inventory
  WHERE warehouse_id = p_warehouse_id AND variant_id = p_variant_id
  FOR UPDATE;

  IF NOT FOUND OR v_inv.available_qty < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.inventory
  SET reserved_qty = reserved_qty + p_qty, updated_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.inventory_reservations (warehouse_id, variant_id, order_id, qty, status)
  VALUES (p_warehouse_id, p_variant_id, p_order_id, p_qty, 'ACTIVE')
  RETURNING id INTO v_res_id;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty, reason, reference_id, updated_by
  ) VALUES (
    p_warehouse_id, p_variant_id, 'RESERVE', -p_qty, v_inv.available_qty, v_inv.available_qty - p_qty,
    'Order stock reservation', COALESCE(p_order_id::text, v_res_id::text), auth.uid()
  );

  RETURN v_res_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_stock_reservation_atomic(p_reservation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res public.inventory_reservations%ROWTYPE;
  v_inv public.inventory%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM public.inventory_reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND OR v_res.status <> 'ACTIVE' THEN RETURN; END IF;

  SELECT * INTO v_inv
  FROM public.inventory
  WHERE warehouse_id = v_res.warehouse_id AND variant_id = v_res.variant_id
  FOR UPDATE;

  UPDATE public.inventory
  SET reserved_qty = GREATEST(0, reserved_qty - v_res.qty), updated_at = now()
  WHERE id = v_inv.id;

  UPDATE public.inventory_reservations SET status = 'RELEASED' WHERE id = v_res.id;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty, reason, reference_id, updated_by
  ) VALUES (
    v_res.warehouse_id, v_res.variant_id, 'RELEASE', v_res.qty, v_inv.available_qty, v_inv.available_qty + v_res.qty,
    'Reservation released', COALESCE(v_res.order_id::text, v_res.id::text), auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_reserved_stock_atomic(p_reservation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res public.inventory_reservations%ROWTYPE;
  v_inv public.inventory%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM public.inventory_reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND OR v_res.status <> 'ACTIVE' THEN RETURN; END IF;

  SELECT * INTO v_inv
  FROM public.inventory
  WHERE warehouse_id = v_res.warehouse_id AND variant_id = v_res.variant_id
  FOR UPDATE;

  UPDATE public.inventory
  SET
    physical_qty = GREATEST(0, physical_qty - v_res.qty),
    reserved_qty = GREATEST(0, reserved_qty - v_res.qty),
    updated_at = now()
  WHERE id = v_inv.id;

  UPDATE public.inventory_reservations SET status = 'CONSUMED' WHERE id = v_res.id;

  INSERT INTO public.stock_movements (
    warehouse_id, variant_id, movement_type, qty_delta, previous_qty, new_qty, reason, reference_id, updated_by
  ) VALUES (
    v_res.warehouse_id, v_res.variant_id, 'CONSUME', -v_res.qty, v_inv.physical_qty, GREATEST(0, v_inv.physical_qty - v_res.qty),
    'Order fulfilled', COALESCE(v_res.order_id::text, v_res.id::text), auth.uid()
  );
END;
$$;

-- 9.4 Coupon Validation
CREATE OR REPLACE FUNCTION public.validate_coupon_atomic(
  p_code TEXT,
  p_subtotal_paise BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_coupon public.coupons%ROWTYPE;
  v_discount BIGINT := 0;
BEGIN
  SELECT * INTO v_coupon
  FROM public.coupons
  WHERE upper(code) = upper(trim(p_code)) AND is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Coupon not found or inactive');
  END IF;

  IF v_coupon.valid_from > now() OR (v_coupon.valid_until IS NOT NULL AND v_coupon.valid_until < now()) THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Coupon expired');
  END IF;

  IF v_coupon.max_uses IS NOT NULL AND v_coupon.used_count >= v_coupon.max_uses THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Coupon usage limit reached');
  END IF;

  IF p_subtotal_paise < v_coupon.min_order_paise THEN
    RETURN jsonb_build_object('valid', false, 'reason', 'Minimum order amount not met');
  END IF;

  IF v_coupon.discount_type = 'FLAT_PAISE' THEN
    v_discount := v_coupon.discount_value;
  ELSE
    v_discount := (p_subtotal_paise * v_coupon.discount_value) / 10000;
  END IF;

  IF v_coupon.max_discount_paise IS NOT NULL THEN
    v_discount := LEAST(v_discount, v_coupon.max_discount_paise);
  END IF;

  v_discount := LEAST(v_discount, p_subtotal_paise);

  RETURN jsonb_build_object(
    'valid', true,
    'coupon_id', v_coupon.id,
    'code', v_coupon.code,
    'title', v_coupon.title,
    'discount_paise', v_discount
  );
END;
$$;

-- 9.5 Delivery Run Assignment (Separate or Consolidated)
CREATE OR REPLACE FUNCTION public.assign_delivery_run_atomic(
  p_partner_id UUID,
  p_fulfillment_ids UUID[],
  p_run_mode TEXT DEFAULT 'SEPARATE'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run_id UUID;
  v_fid UUID;
  v_seq INT := 1;
  v_fulfillment RECORD;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER', 'DELIVERY_SUPERVISOR', 'WAREHOUSE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized delivery assignment' USING ERRCODE = '42501';
  END IF;

  IF array_length(p_fulfillment_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'At least one fulfillment must be assigned';
  END IF;

  IF p_run_mode = 'SEPARATE' AND array_length(p_fulfillment_ids, 1) > 1 THEN
    RAISE EXCEPTION 'SEPARATE run can only hold one fulfillment group';
  END IF;

  INSERT INTO public.delivery_runs (delivery_partner_id, run_mode, status)
  VALUES (p_partner_id, p_run_mode, 'ASSIGNED')
  RETURNING id INTO v_run_id;

  -- Add warehouse pickup stop
  INSERT INTO public.delivery_stops (run_id, stop_sequence, stop_type, label, address)
  VALUES (v_run_id, v_seq, 'PICKUP', 'OoruLo Central Warehouse', 'Main Market Road, Central Hub');
  v_seq := v_seq + 1;

  FOREACH v_fid IN ARRAY p_fulfillment_ids LOOP
    INSERT INTO public.delivery_run_fulfillments (run_id, fulfillment_id, is_active)
    VALUES (v_run_id, v_fid, true);

    SELECT o.delivery_address, o.order_number INTO v_fulfillment
    FROM public.order_fulfillments f
    JOIN public.orders o ON o.id = f.order_id
    WHERE f.id = v_fid;

    INSERT INTO public.delivery_stops (run_id, fulfillment_id, stop_sequence, stop_type, label, address)
    VALUES (
      v_run_id,
      v_fid,
      v_seq,
      'DROP',
      COALESCE(v_fulfillment.order_number, 'Customer Drop'),
      COALESCE(v_fulfillment.delivery_address, 'Customer Address')
    );
    v_seq := v_seq + 1;

    UPDATE public.order_fulfillments
    SET fulfillment_status = 'OUT_FOR_DELIVERY', updated_at = now()
    WHERE id = v_fid AND fulfillment_status IN ('PENDING', 'CONFIRMED', 'PICKING', 'PACKED');
  END LOOP;

  RETURN v_run_id;
END;
$$;

-- 9.6 Delivery Location Recording
CREATE OR REPLACE FUNCTION public.record_delivery_location(
  p_run_id UUID,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_speed_mps DOUBLE PRECISION DEFAULT NULL,
  p_heading_deg DOUBLE PRECISION DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_partner_id UUID;
BEGIN
  SELECT id INTO v_partner_id FROM public.delivery_partners WHERE user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Delivery partner profile not found' USING ERRCODE = '42501';
  END IF;

  UPDATE public.delivery_partners
  SET current_location = ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      last_seen_at = now(),
      updated_at = now()
  WHERE id = v_partner_id;

  INSERT INTO public.delivery_location_updates (run_id, delivery_partner_id, lat, lng, speed_mps, heading_deg)
  VALUES (p_run_id, v_partner_id, p_lat, p_lng, p_speed_mps, p_heading_deg);
END;
$$;

-- 9.7 Balanced Double-Entry Financial Journal Posting
CREATE OR REPLACE FUNCTION public.post_financial_journal_atomic(
  p_description TEXT,
  p_reference_type TEXT,
  p_reference_id TEXT,
  p_entries JSONB,
  p_reversal_of_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_journal_id UUID;
  v_entry JSONB;
  v_total_debit BIGINT := 0;
  v_total_credit BIGINT := 0;
  v_account_id UUID;
  v_debit BIGINT;
  v_credit BIGINT;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized financial posting' USING ERRCODE = '42501';
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    v_debit := COALESCE((v_entry->>'debit_paise')::bigint, 0);
    v_credit := COALESCE((v_entry->>'credit_paise')::bigint, 0);
    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  END LOOP;

  IF v_total_debit <= 0 OR v_total_debit <> v_total_credit THEN
    RAISE EXCEPTION 'Financial journal must balance (debit=% vs credit=%)', v_total_debit, v_total_credit;
  END IF;

  INSERT INTO public.financial_journals (description, reference_type, reference_id, reversal_of_id, posted_by)
  VALUES (p_description, p_reference_type, p_reference_id, p_reversal_of_id, auth.uid())
  RETURNING id INTO v_journal_id;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_entries) LOOP
    SELECT id INTO v_account_id FROM public.financial_accounts WHERE code = (v_entry->>'account_code');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Unknown account code: %', v_entry->>'account_code';
    END IF;

    INSERT INTO public.financial_entries (journal_id, account_id, debit_paise, credit_paise)
    VALUES (
      v_journal_id,
      v_account_id,
      COALESCE((v_entry->>'debit_paise')::bigint, 0),
      COALESCE((v_entry->>'credit_paise')::bigint, 0)
    );
  END LOOP;

  RETURN v_journal_id;
END;
$$;

-- 9.8 Refund Approval
CREATE OR REPLACE FUNCTION public.approve_refund_atomic(
  p_refund_id UUID,
  p_decision TEXT
)
RETURNS public.refunds
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
BEGIN
  IF NOT public.has_exact_role(ARRAY['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER']) THEN
    RAISE EXCEPTION 'Unauthorized refund approval' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('APPROVED', 'REJECTED', 'PROCESSED') THEN
    RAISE EXCEPTION 'Invalid refund decision';
  END IF;

  UPDATE public.refunds
  SET status = p_decision, approved_by = auth.uid(), updated_at = now()
  WHERE id = p_refund_id
  RETURNING * INTO v_refund;

  IF NOT FOUND THEN RAISE EXCEPTION 'Refund not found'; END IF;

  PERFORM public.log_audit_event('REFUND_' || p_decision, 'refund', p_refund_id::text, NULL, jsonb_build_object('amount_paise', v_refund.amount_paise));

  RETURN v_refund;
END;
$$;

-- Automatically reflect warehouse inventory availability in linked storefront listings
CREATE OR REPLACE FUNCTION public.sync_inventory_to_listing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing_id UUID;
BEGIN
  SELECT p.legacy_listing_id INTO v_listing_id
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = NEW.variant_id;

  IF v_listing_id IS NOT NULL THEN
    UPDATE public.listings
    SET
      stock_qty = NEW.available_qty,
      is_available = (NEW.available_qty > 0),
      updated_at = now()
    WHERE id = v_listing_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_inventory_to_listing ON public.inventory;
CREATE TRIGGER trg_sync_inventory_to_listing
  AFTER INSERT OR UPDATE ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.sync_inventory_to_listing();

-- ----------------------------------------------------------------------------
-- 10. ENABLE RLS & STRICT POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_availability_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_pick_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_pick_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packing_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_fulfillments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_run_fulfillments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_location_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_entries ENABLE ROW LEVEL SECURITY;

-- Public / Authenticated Read Policies for Storefront Catalog & Services
DROP POLICY IF EXISTS "Public read services" ON public.services;
CREATE POLICY "Public read services" ON public.services FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read service_configs" ON public.service_configs;
CREATE POLICY "Public read service_configs" ON public.service_configs FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read brands" ON public.brands;
CREATE POLICY "Public read brands" ON public.brands FOR SELECT USING (is_active = true OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER']));

DROP POLICY IF EXISTS "Public read categories" ON public.categories;
CREATE POLICY "Public read categories" ON public.categories FOR SELECT USING (is_active = true OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER']));

DROP POLICY IF EXISTS "Public read products" ON public.products;
CREATE POLICY "Public read products" ON public.products FOR SELECT USING (is_active = true OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Public read variants" ON public.product_variants;
CREATE POLICY "Public read variants" ON public.product_variants FOR SELECT USING (is_active = true OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Public read barcodes" ON public.product_barcodes;
CREATE POLICY "Public read barcodes" ON public.product_barcodes FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read product_images" ON public.product_images;
CREATE POLICY "Public read product_images" ON public.product_images FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read active coupons" ON public.coupons;
CREATE POLICY "Public read active coupons" ON public.coupons FOR SELECT USING (is_active = true OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']));

DROP POLICY IF EXISTS "Public read roles" ON public.roles;
CREATE POLICY "Public read roles" ON public.roles FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Public read permissions" ON public.permissions;
CREATE POLICY "Public read permissions" ON public.permissions FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Public read role_permissions" ON public.role_permissions;
CREATE POLICY "Public read role_permissions" ON public.role_permissions FOR SELECT TO authenticated USING (true);

-- User own roles & notifications
DROP POLICY IF EXISTS "Users read own roles" ON public.user_roles;
CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']));

DROP POLICY IF EXISTS "Admins manage user roles" ON public.user_roles;
CREATE POLICY "Admins manage user roles" ON public.user_roles FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']));

DROP POLICY IF EXISTS "Users manage own notifications" ON public.notifications;
CREATE POLICY "Users manage own notifications" ON public.notifications FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']))
  WITH CHECK (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']));

-- Admin & Catalog Write Policies
DROP POLICY IF EXISTS "Admins manage services" ON public.services;
CREATE POLICY "Admins manage services" ON public.services FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Admins manage service_configs" ON public.service_configs;
CREATE POLICY "Admins manage service_configs" ON public.service_configs FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Admins manage platform_settings" ON public.platform_settings;
CREATE POLICY "Admins manage platform_settings" ON public.platform_settings FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']));

DROP POLICY IF EXISTS "Catalog staff manage catalog" ON public.products;
CREATE POLICY "Catalog staff manage catalog" ON public.products FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Catalog staff manage brands" ON public.brands;
CREATE POLICY "Catalog staff manage brands" ON public.brands FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Catalog staff manage categories" ON public.categories;
CREATE POLICY "Catalog staff manage categories" ON public.categories FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Staff manage coupons" ON public.coupons;
CREATE POLICY "Staff manage coupons" ON public.coupons FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Staff read all orders" ON public.orders;
CREATE POLICY "Staff read all orders" ON public.orders FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','OPERATIONS_MANAGER','CUSTOMER_SUPPORT','FINANCE_MANAGER','WAREHOUSE_MANAGER','DELIVERY_SUPERVISOR']));

DROP POLICY IF EXISTS "Catalog staff manage variants" ON public.product_variants;
CREATE POLICY "Catalog staff manage variants" ON public.product_variants FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Catalog staff manage barcodes" ON public.product_barcodes;
CREATE POLICY "Catalog staff manage barcodes" ON public.product_barcodes FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

DROP POLICY IF EXISTS "Catalog staff manage product_images" ON public.product_images;
CREATE POLICY "Catalog staff manage product_images" ON public.product_images FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CATALOG_MANAGER','INVENTORY_MANAGER']));

-- Inventory & Warehouse Policies
DROP POLICY IF EXISTS "Staff read inventory" ON public.inventory;
CREATE POLICY "Staff read inventory" ON public.inventory FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Inventory staff write inventory" ON public.inventory;
CREATE POLICY "Inventory staff write inventory" ON public.inventory FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','INVENTORY_MANAGER','WAREHOUSE_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','INVENTORY_MANAGER','WAREHOUSE_MANAGER']));

DROP POLICY IF EXISTS "Staff read stock_movements" ON public.stock_movements;
CREATE POLICY "Staff read stock_movements" ON public.stock_movements FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','INVENTORY_MANAGER','WAREHOUSE_MANAGER','FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Staff read warehouses" ON public.warehouses;
CREATE POLICY "Staff read warehouses" ON public.warehouses FOR SELECT USING (true);

DROP POLICY IF EXISTS "Warehouse staff manage pick tasks" ON public.order_pick_tasks;
CREATE POLICY "Warehouse staff manage pick tasks" ON public.order_pick_tasks FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Warehouse staff manage pick items" ON public.order_pick_items;
CREATE POLICY "Warehouse staff manage pick items" ON public.order_pick_items FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Staff read and manage batches" ON public.inventory_batches;
CREATE POLICY "Staff read and manage batches" ON public.inventory_batches FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','INVENTORY_MANAGER','WAREHOUSE_MANAGER','PICKER_PACKER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','INVENTORY_MANAGER','WAREHOUSE_MANAGER']));

DROP POLICY IF EXISTS "Warehouse staff manage packing tasks" ON public.packing_tasks;
CREATE POLICY "Warehouse staff manage packing tasks" ON public.packing_tasks FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Warehouse staff manage handover records" ON public.handover_records;
CREATE POLICY "Warehouse staff manage handover records" ON public.handover_records FOR ALL TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER','DELIVERY_PARTNER']))
  WITH CHECK (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','WAREHOUSE_MANAGER','PICKER_PACKER','OPERATIONS_MANAGER']));

-- Delivery Policies (Partners see & update only their assigned runs)
DROP POLICY IF EXISTS "Delivery partners read own or supervisor" ON public.delivery_partners;
CREATE POLICY "Delivery partners read own or supervisor" ON public.delivery_partners FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Delivery partners update own status" ON public.delivery_partners;
CREATE POLICY "Delivery partners update own status" ON public.delivery_partners FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR']))
  WITH CHECK (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR']));

DROP POLICY IF EXISTS "Delivery runs scoped access" ON public.delivery_runs;
CREATE POLICY "Delivery runs scoped access" ON public.delivery_runs FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.delivery_partners dp WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER','WAREHOUSE_MANAGER'])
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.delivery_partners dp WHERE dp.id = delivery_runs.delivery_partner_id AND dp.user_id = auth.uid())
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER'])
  );

DROP POLICY IF EXISTS "Delivery stops scoped access" ON public.delivery_stops;
CREATE POLICY "Delivery stops scoped access" ON public.delivery_stops FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_runs dr
      JOIN public.delivery_partners dp ON dp.id = dr.delivery_partner_id
      WHERE dr.id = delivery_stops.run_id AND dp.user_id = auth.uid()
    )
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER'])
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.delivery_runs dr
      JOIN public.delivery_partners dp ON dp.id = dr.delivery_partner_id
      WHERE dr.id = delivery_stops.run_id AND dp.user_id = auth.uid()
    )
    OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','DELIVERY_SUPERVISOR','OPERATIONS_MANAGER'])
  );

DROP POLICY IF EXISTS "Delivery location updates access" ON public.delivery_location_updates;
CREATE POLICY "Delivery location updates access" ON public.delivery_location_updates FOR SELECT TO authenticated
  USING (true);

-- Support Tickets & Messages
DROP POLICY IF EXISTS "Support tickets scoped access" ON public.support_tickets;
CREATE POLICY "Support tickets scoped access" ON public.support_tickets FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CUSTOMER_SUPPORT','OPERATIONS_MANAGER']))
  WITH CHECK (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CUSTOMER_SUPPORT','OPERATIONS_MANAGER']));

DROP POLICY IF EXISTS "Support messages scoped access" ON public.support_messages;
CREATE POLICY "Support messages scoped access" ON public.support_messages FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.support_tickets st WHERE st.id = support_messages.ticket_id AND (st.user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CUSTOMER_SUPPORT'])))
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.support_tickets st WHERE st.id = support_messages.ticket_id AND (st.user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','CUSTOMER_SUPPORT'])))
  );

-- Payments, Refunds & Finance (Strictly Finance/Admin or Customer own payment/refund)
DROP POLICY IF EXISTS "Payments scoped access" ON public.payments;
CREATE POLICY "Payments scoped access" ON public.payments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Refunds scoped access" ON public.refunds;
CREATE POLICY "Refunds scoped access" ON public.refunds FOR ALL TO authenticated
  USING (requested_by = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','FINANCE_MANAGER','CUSTOMER_SUPPORT']))
  WITH CHECK (requested_by = auth.uid() OR public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Finance staff read accounts" ON public.financial_accounts;
CREATE POLICY "Finance staff read accounts" ON public.financial_accounts FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Finance staff read journals" ON public.financial_journals;
CREATE POLICY "Finance staff read journals" ON public.financial_journals FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Finance staff read entries" ON public.financial_entries;
CREATE POLICY "Finance staff read entries" ON public.financial_entries FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN','FINANCE_MANAGER']));

DROP POLICY IF EXISTS "Admins read audit logs" ON public.audit_logs;
CREATE POLICY "Admins read audit logs" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_exact_role(ARRAY['SUPER_ADMIN','ADMIN']));

-- Realtime publication additions (idempotent)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_location_updates;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_runs;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.order_fulfillments;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.support_tickets;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Fix GoTrue nullable string fields on SQL-seeded demo accounts in 004_seed_makthal_and_towns.sql
-- so Supabase Auth signInWithPassword never fails with "Database error querying schema".
UPDATE auth.users
SET
  confirmation_token = COALESCE(confirmation_token, ''),
  recovery_token = COALESCE(recovery_token, ''),
  email_change_token_new = COALESCE(email_change_token_new, ''),
  email_change = COALESCE(email_change, ''),
  phone_change = COALESCE(phone_change, ''),
  phone_change_token = COALESCE(phone_change_token, ''),
  email_change_token_current = COALESCE(email_change_token_current, ''),
  reauthentication_token = COALESCE(reauthentication_token, '')
WHERE email LIKE '%@oorulo.local';

INSERT INTO auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email),
  'email',
  u.id::text,
  now(),
  now(),
  now()
FROM auth.users u
WHERE u.email LIKE '%@oorulo.local'
  AND NOT EXISTS (
    SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider = 'email'
  );

-- Assign SUPER_ADMIN to primary platform owner if present
INSERT INTO public.user_roles (user_id, role_id, town_id, is_active)
SELECT u.id, r.id, NULL, true
FROM auth.users u
JOIN public.roles r ON r.code = 'SUPER_ADMIN'
WHERE u.email = 'raghavreddy324@gmail.com'
ON CONFLICT DO NOTHING;

-- Assign distinct operational roles to seeded @oorulo.local demo accounts for E2E verification
INSERT INTO public.user_roles (user_id, role_id, town_id, is_active)
SELECT u.id, r.id, NULL, true
FROM auth.users u
JOIN public.roles r ON r.code IN ('CATALOG_MANAGER', 'INVENTORY_MANAGER', 'WAREHOUSE_MANAGER')
WHERE u.email = 'ramesh.kirana@oorulo.local'
ON CONFLICT DO NOTHING;

INSERT INTO public.user_roles (user_id, role_id, town_id, is_active)
SELECT u.id, r.id, NULL, true
FROM auth.users u
JOIN public.roles r ON r.code IN ('DELIVERY_PARTNER', 'DELIVERY_SUPERVISOR', 'CUSTOMER_SUPPORT')
WHERE u.email = 'sneha.services@oorulo.local'
ON CONFLICT DO NOTHING;

INSERT INTO public.user_roles (user_id, role_id, town_id, is_active)
SELECT u.id, r.id, NULL, true
FROM auth.users u
JOIN public.roles r ON r.code IN ('FINANCE_MANAGER', 'ADMIN')
WHERE u.email = 'kiran.anand@oorulo.local'
ON CONFLICT DO NOTHING;

-- Ensure seeded delivery partner profile exists for sneha.services@oorulo.local
INSERT INTO public.delivery_partners (user_id, town_id, vehicle_type, vehicle_number, is_available, is_active)
SELECT u.id, 'a1000000-0000-4000-8000-000000000002', 'BIKE', 'GJ 23 OL 1001', true, true
FROM auth.users u
WHERE u.email = 'sneha.services@oorulo.local'
ON CONFLICT (user_id) DO NOTHING;

-- Grants for authenticated role
GRANT SELECT ON public.roles, public.permissions, public.role_permissions, public.services, public.service_configs, public.brands, public.categories, public.products, public.product_variants, public.product_barcodes, public.product_images, public.warehouses, public.inventory, public.coupons TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles, public.services, public.service_configs, public.platform_settings, public.brands, public.categories, public.products, public.product_variants, public.product_barcodes, public.product_images, public.inventory, public.inventory_batches, public.order_pick_tasks, public.order_pick_items, public.packing_tasks, public.handover_records, public.delivery_partners, public.delivery_runs, public.delivery_run_fulfillments, public.delivery_stops, public.delivery_location_updates, public.support_tickets, public.support_messages, public.notifications, public.payments, public.refunds, public.order_fulfillments, public.coupons, public.coupon_redemptions TO authenticated;
GRANT SELECT ON public.stock_movements, public.audit_logs, public.financial_accounts, public.financial_journals, public.financial_entries TO authenticated;
