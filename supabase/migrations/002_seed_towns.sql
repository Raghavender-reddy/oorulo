-- ============================================================================
-- 002_seed_towns.sql
-- Seed 2 launched towns with distinct delivery/category rules + 1 unlaunched town
-- ============================================================================

INSERT INTO public.towns (
  id,
  name,
  slug,
  state,
  center,
  service_radius_meters,
  default_search_radius_meters,
  default_delivery_fee_paise,
  free_delivery_above_paise,
  commission_bps,
  enabled_categories,
  is_launched
)
VALUES
  (
    'a1000000-0000-4000-8000-000000000001',
    'Dharwad',
    'dharwad',
    'Karnataka',
    ST_SetSRID(ST_MakePoint(75.0078, 15.4589), 4326)::geography,
    15000,
    10000,
    2000,
    29900,
    0,
    ARRAY['Groceries', 'Food', 'Pharmacy', 'Home Services', 'Repairs'],
    true
  ),
  (
    'a1000000-0000-4000-8000-000000000002',
    'Anand',
    'anand',
    'Gujarat',
    ST_SetSRID(ST_MakePoint(72.9289, 22.5645), 4326)::geography,
    12000,
    8000,
    1500,
    49900,
    250,
    ARRAY['Groceries', 'Food', 'Electronics', 'Dairy & Bakery', 'Repairs'],
    true
  ),
  (
    'a1000000-0000-4000-8000-000000000003',
    'Satara',
    'satara',
    'Maharashtra',
    ST_SetSRID(ST_MakePoint(74.0183, 17.6805), 4326)::geography,
    15000,
    10000,
    2500,
    39900,
    0,
    ARRAY['Groceries', 'Food', 'Pharmacy', 'Electronics', 'Home Services', 'Repairs'],
    false
  ),
  (
    'a1000000-0000-4000-8000-000000000004',
    'Makthal',
    'makthal',
    'Telangana',
    ST_SetSRID(ST_MakePoint(77.5133, 16.5011), 4326)::geography,
    15000,
    10000,
    2000,
    29900,
    0,
    ARRAY['Groceries', 'Food', 'Pharmacy', 'Electronics', 'Home Services', 'Repairs'],
    true
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  state = EXCLUDED.state,
  center = EXCLUDED.center,
  service_radius_meters = EXCLUDED.service_radius_meters,
  default_search_radius_meters = EXCLUDED.default_search_radius_meters,
  default_delivery_fee_paise = EXCLUDED.default_delivery_fee_paise,
  free_delivery_above_paise = EXCLUDED.free_delivery_above_paise,
  commission_bps = EXCLUDED.commission_bps,
  enabled_categories = EXCLUDED.enabled_categories,
  is_launched = EXCLUDED.is_launched;

INSERT INTO public.town_waitlist (
  id,
  requested_town_name,
  state,
  location,
  contact_handle,
  interest_type
)
VALUES
  (
    'e1000000-0000-4000-8000-000000000001',
    'Satara',
    'Maharashtra',
    ST_SetSRID(ST_MakePoint(74.0183, 17.6805), 4326)::geography,
    '+919822055501',
    'SHOP_OWNER'
  ),
  (
    'e1000000-0000-4000-8000-000000000002',
    'Satara',
    'Maharashtra',
    ST_SetSRID(ST_MakePoint(74.0120, 17.6850), 4326)::geography,
    'priya.satara@example.com',
    'BUYER'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.feature_flags (key, town_id, enabled, payload)
VALUES
  ('upi_intent_enabled', NULL, true, '{"providers":["gpay","phonepe","paytm"]}'::jsonb),
  ('whatsapp_order_slip', NULL, true, '{"include_items":true}'::jsonb),
  ('zero_commission_promo', 'a1000000-0000-4000-8000-000000000001', true, '{"badge":"0% Launch Fee"}'::jsonb)
ON CONFLICT (key, town_id) DO UPDATE SET
  enabled = EXCLUDED.enabled,
  payload = EXCLUDED.payload;
