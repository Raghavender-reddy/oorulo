# Oorulo Map Features v2 — Corrected Sections (Hub Model)

**Status:** Phase A implemented on top of this spec (migration `014`, checkout
`create_order_v3`, tracking scoping). Phase B (map UI, geocoding cache, drop-point
picker) is not started. Owner review still required before merge.
**Replaces:** §2 (Current state), SEC‑05, and §6 (Data model) of *Oorulo map features:
requirements v2 (hub model)*.
**Verified against:** repo `Raghavender-reddy/oorulo`, HEAD `799e9f6` (13 migrations).
The original draft was written against `217c99b` and is stale.

**Model decision (updated in Phase 0 audit remediation, 2026-12-30):** each town has
**one town-local Oorulo hub shop** (`shops.is_hub = true`) for Grocery, delivering within
that shop's own radius (default 5 km), **plus separate partner shops** (`shops.is_hub = false`)
for Food/Restaurants. Other partner verticals (`pharmacy`, `electronics`, `home_services`)
are feature-flagged OFF globally (`services.is_enabled_globally = false`) via migration `047`
until vertical-specific compliance flows (e.g., prescription upload) ship in Phase 1/2.
There is no separate `hubs` table and no `partners` table in phase 1.

---

## §2 Current state (verified at HEAD `799e9f6`)

> Use this section in place of the original §2. Items marked **FIXED** should be
> removed from the blocker list; items marked **PARTIAL** keep only the stated gap.

| Area | Reality at HEAD | Status |
|---|---|---|
| `delivery_location_updates` RLS | `USING (true)` from `007:1585` was **replaced** in `009:677`: riders see own rows, customers see rows for their order's run, staff by role. | **FIXED** — drop SEC‑01; add a regression test. |
| Staff read policies | `inventory`, `stock_movements`, `delivery_runs` are role-gated in `007`/`009`, but **not town-scoped** (policies check role only). | **PARTIAL** — SEC‑02 reduces to town scoping. |
| Customer tracking query | `LiveOrderTrackingCard.tsx:79` selected the latest row with **no `run_id` filter**; Realtime at `:94` had **no filter**; the map was recreated whenever `liveCoords` changed (`:150`). | **FIXED in Phase A** — run ids are resolved from `delivery_run_fulfillments`, the query and Realtime channels filter on `run_id`, and the map is created once with the marker moved in place. |
| Checkout hardcodes | `CheckoutModal.tsx:88` (`Flat 302, …`), `:91` and `:270` (`9876543210`), `:269` address fallback. A demo/template branch built an order **client-side** without the server. | **FIXED in Phase A** — real address/phone only, fresh device fix, server call via `create_order_v3`, template orders rejected. |
| Server-side order checks | No `place_order`. Checkout called **`create_order_atomic_v2`** (`009:160`), which enforced 5 km from a warehouse and 07:00–19:00 and computes totals. A legacy `create_order_atomic` still enforced the **shop's 10 km** radius. | **FIXED in Phase A** — `create_order_v3` resolves the hub and re-checks eligibility; v1/v2 execute is revoked. |
| Radius values | Town `15000` (`001:31`), shop `10000` (`003:154`), platform `5000` (`009:14`), address trigger default `5000` (`012:31`). | **UNFIXED** — four values; per-shop radius removes the ambiguity. |
| `buyer_addresses` geo | `lat`, `lng`, `is_deliverable`, `town_id` already added in `012:15`; a deliverability trigger exists (`012:25`) but uses **warehouses + the global platform radius**. | **CHANGED** — reuse these; retarget the trigger to the hub shop. |
| Pilot hub row | The only seeded warehouse was the **central Ahmedabad** row (`007:388`, `72.9289,22.5645`). Makthal is `77.5133,16.5011` (`002:68`). `create_order_atomic_v2` therefore selected the central warehouse and **rejected every Makthal order** with `P0005`. | **FIXED in Phase A** — migration `014` seeds the Oorulo Makthal hub shop + hub warehouse and points radius/hours at the hub. |
| Restaurants | `shop_kind` has no `RESTAURANT` (`003:25`), and `RestaurantMenuPage.tsx:76` queries a non-existent `kind` column, so live menus always fall back to templates. Under the locked model, food is a service (`services.slug = 'food'`, `007:271`) listed by the hub shop — not a separate shop. | **REWORK** — point the page/storefront at the hub shop's `food` listings; do not add a `RESTAURANT` shop kind. |
| `geo.ts` | Browser calls to Photon + Nominatim, no User-Agent, no cache, no rate limit. | **UNFIXED** — as drafted. |
| `TownProvider` | `enableHighAccuracy:false`, 8 s timeout, 5 min maxAge (`:126–128`). | **UNFIXED** — becomes the eligibility flow. |
| `LocationPickerMap` | Map recreated on `[lat, lng]` (`:115`); `maxZoom: 19` (`:85`); copy still says “set verified coordinates” (`:202`). | **UNFIXED** — replace with `DropPointPicker`. |
| `MapViewModal` | Unused. | **UNFIXED** — delete. |
| `.env.example` | `VITE_APP_NAME=TownMarket`. | **UNFIXED** — rename to `Oorulo`. |

### Two bugs this exposes (both addressed in Phase A)

1. **Makthal could not take an order.** The hub/warehouse for the pilot town did not
   exist; the radius check ran from Ahmedabad and failed. Migration `014` adds the
   Makthal hub shop + warehouse.
2. **The customer path still shows third-party shops.** `DiscoveryFeed.tsx:194` calls
   `getNearbyShops`, and `RestaurantMenuPage.tsx:76` filters on a non-existent column.
   **Still open (Phase B):** the customer path must resolve only the Oorulo hub shop
   (`is_hub = true`) and its `food` listings.

---

## §5 SEC‑05 (replacement)

**Requirement:** eligibility is re-checked on the server inside the order RPC. The
client result is never trusted.

### Target function

Replace `create_order_atomic_v2` with **`create_order_v3`** (a new name so the two
contracts cannot be confused), and revoke execute on `create_order_atomic` (v1) and
`create_order_atomic_v2`.

### Contract

`create_order_v3` takes the **device location** (used for eligibility) and the
**drop point** (used for delivery) as separate inputs:

```
p_town_id            uuid
p_payment_method     public.payment_method
p_device_lat         double precision   -- eligibility fix
p_device_lng         double precision
p_device_accuracy_m  double precision   -- reject > 100 m
p_drop_lat           double precision   -- confirmed drop point
p_drop_lng           double precision
p_delivery_address   text
p_buyer_phone        text
p_items              jsonb
p_notes              text default null
p_coupon_code        text default null
p_address_id         uuid default null  -- optional saved address
p_service_slot       text default null  -- scheduled delivery slot
```

`p_primary_shop_id` is **removed**: the server resolves the hub shop from
`p_town_id` (`shops.is_hub = true`). Totals, fees, COD cap, and item prices remain
server-authoritative.

### Steps inside the RPC

1. Authenticate (`auth.uid()`).
2. Resolve the hub shop: `shops WHERE town_id = p_town_id AND is_hub`
   (do **not** filter on `is_open` here, or a paused hub would report `NO_HUB`).
   If none → `NO_HUB`.
3. Reject `p_device_accuracy_m > 100` → `WEAK_FIX`.
4. Reject when the device point is outside
   `ST_DWithin(hub.location, device, hub.delivery_radius_meters)`, or outside
   `hub.service_zone` when a zone is set → `OUTSIDE_AREA`.
5. Reject outside `hub.opens_at … hub.closes_at` in `Asia/Kolkata` (unless SUPER_ADMIN
   test override) → `OUTSIDE_HOURS`.
6. Reject when `hub.is_open = false` → `HUB_PAUSED`.
7. Validate items and compute subtotal/total server-side.
8. Insert the order with the device fix, the eligibility result, and the drop point
   (see §6.2).

### Error codes

`P0001–P0015` are already used in the repo. Assign the next free codes
(`P0016–P0020`):

| Reason | SQLSTATE |
|---|---|
| `OUTSIDE_AREA` | `P0016` |
| `OUTSIDE_HOURS` | `P0017` |
| `HUB_PAUSED` | `P0018` |
| `WEAK_FIX` | `P0019` |
| `NO_HUB` | `P0020` |

The message must stay human-readable; the app switches on the code, not the text.

### Checkout changes (client)

- Remove the hardcoded address and phone; require the confirmed drop point and a
  10–16 digit phone.
- Send the fresh device fix and the drop point as separate fields.
- Remove the demo/template branch that builds an order locally; it bypasses the server.
- On rejection, keep the cart and show the reason.

---

## §6 Data model (replacement)

### 6.1 Hub = the town-local shop

No `hubs` table. Extend `shops`:

```sql
ALTER TABLE public.shops
  ADD COLUMN is_hub    BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN opens_at  TIME NOT NULL DEFAULT '07:00',
  ADD COLUMN closes_at TIME NOT NULL DEFAULT '19:00',
  ADD COLUMN service_zone GEOGRAPHY(Polygon, 4326);

-- exactly one hub shop per town
CREATE UNIQUE INDEX one_hub_shop_per_town
  ON public.shops (town_id) WHERE is_hub;
```

- **Pause** reuses the existing `shops.is_open` (`false` = paused). No new flag.
- **Radius** reuses the existing `shops.delivery_radius_meters`; set the hub row to
  `5000`. This becomes the single source of truth and replaces
  `platform_settings.service_radius_meters` for eligibility.
- `shops (town_id, slug)` is already unique, so the hub shop slots in cleanly.

**Customer visibility (STR‑01):** customer queries must filter `shops.is_hub = true`.
The legacy `get_nearby_shops` / `DiscoveryFeed` path (`DiscoveryFeed.tsx:194`) and the
seeded third-party shops (`Sri Venkateshwara Kirana`, the pharmacy, the service
provider) are removed from the customer home. Keep those rows for seller/admin
history; do not delete them. The app is the shop.

Link stock to the storefront:

```sql
ALTER TABLE public.warehouses
  ADD COLUMN hub_shop_id UUID REFERENCES public.shops(id) ON DELETE SET NULL;
```

For the pilot the hub shop and its warehouse are at the same coordinates. The
warehouse remains the inventory/fulfilment location (`inventory`, `stock_movements`,
`order_fulfillments`, … all reference `warehouse_id`), so it is not removed.

### 6.2 Orders — eligibility snapshot

```sql
ALTER TABLE public.orders
  ADD COLUMN device_lat            DOUBLE PRECISION,
  ADD COLUMN device_lng            DOUBLE PRECISION,
  ADD COLUMN device_accuracy_m     DOUBLE PRECISION,
  ADD COLUMN eligibility_result    TEXT,
  ADD COLUMN eligibility_checked_at TIMESTAMPTZ;
```

`orders.delivery_location`, `delivery_address`, `buyer_phone`, and `shop_id` already
exist. For hub orders, `shop_id` is the hub shop. Do not add a second `hub_shop_id`
until partner pickups exist.

### 6.3 `buyer_addresses` — drop point and last check

`lat`, `lng`, `is_deliverable`, `town_id` already exist (`012:15`). Add:

```sql
ALTER TABLE public.buyer_addresses
  ADD COLUMN drop_location        GEOGRAPHY(Point, 4326),
  ADD COLUMN last_check_result    TEXT,
  ADD COLUMN eligibility_checked_at TIMESTAMPTZ;
```

Rules:

- `is_deliverable` is a **cache**, not a gate. Ordering always re-runs
  `check_eligibility`; DRP‑02 re-checks saved addresses on app open.
- Retarget `trg_buyer_address_deliverability` (`012:25`) from
  “warehouses + global radius” to “the town's hub shop + its radius,” so checkout and
  saved addresses agree.

### 6.4 Rider location pipeline

```sql
ALTER TABLE public.delivery_runs
  ADD COLUMN hub_shop_id UUID REFERENCES public.shops(id);

ALTER TABLE public.delivery_location_updates
  ADD COLUMN accuracy_m  DOUBLE PRECISION,
  ADD COLUMN hub_shop_id UUID REFERENCES public.shops(id);

CREATE INDEX idx_delivery_loc_hub_time
  ON public.delivery_location_updates (hub_shop_id, recorded_at DESC);
```

`hub_shop_id` is **required for ADM‑02**. Supabase Realtime filters are single-column
equality; “one channel per hub” is only possible if the hub is denormalized onto the
location row at insert time.

`report_rider_location(run_id, lat, lng, accuracy, recorded_at)` replaces/extends
`record_delivery_location` (`007:1192`): validate the caller is the rider on an active
run, reject accuracy > 100 m and timestamps > 2 min in the future, and write
`accuracy_m` + `hub_shop_id`.

### 6.5 Supporting tables

```sql
CREATE TABLE public.geocode_cache (
  query_key  TEXT PRIMARY KEY,
  result     JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.location_consents (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  purpose        TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  granted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at     TIMESTAMPTZ
);
```

- `geocode_cache` gets a 30-day TTL cleanup in the same scheduled job as retention.
- `location_consents` satisfies the DPDP requirement to record consent; wording is
  pending legal review.

### 6.6 RPCs

| RPC | Notes |
|---|---|
| `check_eligibility(p_lat, p_lng, p_accuracy_m, p_town_id default null)` | Returns `{eligible, reason, hub_shop_id, distance_m}`. Resolves the hub by `p_town_id`, else nearest hub shop. Reason codes: `outside_area`, `outside_hours`, `paused`, `weak_fix`, `no_hub`. |
| `create_order_v3(...)` | See SEC‑05. |
| `report_rider_location(...)` | See §6.4. |
| `order_density_grid(p_town_id, p_days, p_cell_m default 200)` | Server aggregate for HEAT‑01 (grid cells), so raw coordinates never reach the client. |

Retention: `pg_cron` deletes rider points and trails older than 7 days; logs counts
only. `geocode_cache` rows older than 30 days are deleted by the same job.

### 6.7 Pilot seed (Makthal, town `…0004`)

```sql
-- 1. Create an auth user for the Oorulo hub owner (profiles.id references
--    auth.users; migration 004 seeds auth.users first, then profiles). The
--    handle_new_user trigger creates the matching profile.
-- 2. One hub shop at the town centre
INSERT INTO public.shops (
  id, owner_id, town_id, name, slug, shop_kind, category, description,
  phone_whatsapp, address_line, location, delivery_radius_meters,
  min_order_paise, delivery_fee_paise,
  is_open, is_verified, is_hub
) VALUES (
  'c1000000-0000-4000-8000-0000000000f4',
  '<oorulo-hub-profile-uuid>',
  'a1000000-0000-4000-8000-000000000004',
  'OoruLo Makthal', 'oorulo-makthal', 'HYBRID', 'OoruLo Store',
  'Your Ooru''s superfast store, delivered in 5 km.',
  '<phone>', 'Main Bazar Road, Makthal',
  ST_SetSRID(ST_MakePoint(77.5133, 16.5011), 4326)::geography,
  5000, 20000, 2000, true, true, true
)
ON CONFLICT (id) DO NOTHING;

-- 3. Matching stock location
INSERT INTO public.warehouses (
  id, town_id, code, name, address, location, is_operational, is_central, hub_shop_id
) VALUES (
  'e1000000-0000-4000-8000-000000000004',
  'a1000000-0000-4000-8000-000000000004',
  'OORULO-MAKTHAL-HUB', 'OoruLo Makthal Hub', 'Main Bazar Road, Makthal',
  ST_SetSRID(ST_MakePoint(77.5133, 16.5011), 4326)::geography,
  true, false, 'c1000000-0000-4000-8000-0000000000f4'
)
ON CONFLICT (code) DO NOTHING;
```

**Locked:** always create a **dedicated Oorulo-owned hub shop**. Do **not** mark
`Sri Venkateshwara Kirana` (`c100…0011`), the pharmacy, or the service shop as the
hub, and do not show them to customers. They stay in the database for seller/admin
history but are filtered out of the customer path by `is_hub = true`.

**Catalogue:** attach the hub shop's listings after the seed — grocery items and food
items. Food listings live under the `food` service; the cart payload must carry
`service_slug = 'food'` for them (checkout currently defaults every item to
`grocery`). `create_order_v3` keeps the existing `RESTAURANT_FOOD` leg keyed by
`shop_id`; because every item is owned by the hub shop, the food and grocery pickups
are coalesced into **one hub stop**.

### 6.8 Onboarding a new town later

1. Insert the town.
2. Insert one hub shop with its own `delivery_radius_meters`, `opens_at`, `closes_at`.
3. Insert one warehouse with `hub_shop_id`.

No schema change. “Different town, different shop, its own radius” is data.

---

## Consequences for the rest of the doc

- **RUN‑01:** a run has **one hub pickup**, then drops. If the order has both grocery
  and food legs, the two pickups at the same hub shop must be merged into one stop
  (run-assembly change still pending; v3 already records both legs under the hub).
  Partner/restaurant pickups are deferred.
- **HUB‑03 (partner locations):** deferred with the partners table.
- **STR‑01/02:** the customer storefront is the Oorulo hub shop and its catalogue
  categories (groceries, food, services). No shop list, no partner map, no third-party
  shops.
- **Food:** restaurants are a `food` service inside the hub shop, not separate shops.
  If a dish is later sourced from a restaurant kitchen, that adds a second pickup and
  becomes a future change.
- **§1 vs DRP‑01:** eligibility is decided by the **device location only**. The drop
  point is a separate *deliverability* check (rider must be able to reach it). Keep
  that wording consistent.
- **`check_eligibility`** is called on app open and at checkout; the server re-runs
  the same logic in `create_order_v3`.
- **`create_order_atomic` (v1)** and its 10 km shop radius must be retired so there is
  one order path.

## Open items before Phase A

1. Confirm where food is prepared: at the Oorulo hub kitchen (phase 1 assumption) or
   picked up from a restaurant kitchen (adds a second pickup later).
2. Legal review of the location-consent wording; the table is ready, the text is not.
3. Confirm the new SQLSTATE codes `P0016–P0020` are reserved for this feature.
4. Attach the hub catalogue (grocery + `food` listings owned by `oorulo-makthal`)
   before the pilot can transact. The hub starts empty; third-party listings are
   intentionally rejected by `create_order_v3` (`P0003`) so they cannot be sold
   through the hub.

## Phase A implementation (this change set)

- `supabase/migrations/014_map_hub_phase_a.sql`
  - hub columns + one-hub-per-town index; hub warehouse link
  - order/address eligibility snapshot columns; rider `accuracy_m` + `hub_shop_id`
  - `check_eligibility`, `create_order_v3`, `report_rider_location`
  - v2 patched to read the hub's radius/hours/pause and to reject non-hub items
  - town-scoped staff policies (SEC‑02) and location-update regression (SEC‑01)
  - run→hub stamping trigger; 7-day/30-day retention job
  - pilot seed: Makthal hub shop + warehouse
- `src/features/checkout/**`: fresh device fix, real address/phone, server call,
  template orders blocked
- `src/pages/OrdersPage/ui/LiveOrderTrackingCard.tsx`: run-scoped query + Realtime,
  map created once (SEC‑03)
- `src/shared/lib/result.ts`: `EligibilityError` for `P0016–P0020`
- `supabase/tests/hub_phase_a.sql`: seeded-hub, eligibility, SQLSTATE, hub
  uniqueness and rider-scope checks (psql, transactional)

### Known Phase A limits

- The drop point is the selected saved address's coordinates when present, else the
  current device fix. A dedicated map picker (`DropPointPicker`) is Phase B.
- Sales tax / scheduled slots / coupons on v3 are unchanged from v2. `p_service_slot`
  is carried through; coupon arithmetic remains server-side at `0` until the coupon
  work lands.
- No Node toolchain is installed in the base environment. A temporary Node 22 binary
  was used in `/tmp` to run `tsc --noEmit`, `eslint .`, and `vitest run`
  (82 tests) — all passed. The migration parses with `libpg_query`, and all seven
  PL/pgSQL functions were compiled against a throwaway PostgreSQL 19 instance
  (PostGIS types stubbed) with no errors. The SQL was not executed end-to-end
  against PostGIS/Supabase here, so `supabase/tests/hub_phase_a.sql` still needs a
  run on the local stack.
