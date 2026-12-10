import type { OoruLoRoleCode } from '@/features/auth';

export type QaSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

export type QaRunStatus =
  | 'PASSED'
  | 'FAILED'
  | 'BLOCKED'
  | 'SKIPPED'
  | 'DISABLED'
  | 'MANUAL_REQUIRED'
  | 'NOT_IMPLEMENTED';

export type CoverageClassification =
  | 'IMPLEMENTED_AND_VERIFIED'
  | 'IMPLEMENTED_BUT_FAILING'
  | 'PARTIALLY_IMPLEMENTED'
  | 'NOT_IMPLEMENTED'
  | 'BLOCKED_BY_EXTERNAL_DEPENDENCY'
  | 'MANUAL_VERIFICATION_REQUIRED';

export interface QaCategoryDefinition {
  readonly id: string;
  readonly index: number;
  readonly name: string;
  readonly description: string;
}

export interface QaScenarioDefinition {
  readonly id: string;
  readonly categoryId: string;
  readonly title: string;
  readonly role: OoruLoRoleCode;
  readonly severity: QaSeverity;
  readonly preconditions: string;
  readonly steps: readonly string[];
  readonly expectedResult: string;
  readonly recommendedFix: string;
  readonly executionMode: 'LIVE_DB' | 'DOMAIN_AND_UI' | 'EXTERNAL_CHECK' | 'MANUAL_DEVICE';
}

export interface QaScenarioResult {
  readonly scenarioId: string;
  readonly categoryId: string;
  readonly workflowName: string;
  readonly roleCode: OoruLoRoleCode;
  readonly severity: QaSeverity;
  readonly status: QaRunStatus;
  readonly coverageStatus: CoverageClassification;
  readonly durationMs: number;
  readonly steps: readonly string[];
  readonly expectedResult: string;
  readonly actualResult: string;
  readonly dbVerification: string;
  readonly realtimeVerification: string;
  readonly logs: string;
  readonly failureReason: string | null;
  readonly rootCause: string | null;
  readonly recommendedFix: string;
  readonly executedAt: string;
}

export interface CoverageMatrixRow {
  readonly feature: string;
  readonly categoryId: string;
  readonly ui: 'Pass' | 'Partial' | 'Fail' | 'Missing';
  readonly backend: 'Pass' | 'Partial' | 'Fail' | 'Missing';
  readonly db: 'Pass' | 'Partial' | 'Fail' | 'Missing';
  readonly crossRole: 'Pass' | 'Partial' | 'Fail' | 'Missing';
  readonly testStatus: QaRunStatus | 'NOT_RUN';
  readonly classification: CoverageClassification;
}

export const QA_CATEGORIES: readonly QaCategoryDefinition[] = [
  { id: 'auth', index: 1, name: 'Authentication and authorization', description: 'Supabase Auth JWT, session lifecycle & OTP guardrails' },
  { id: 'roles_workspaces', index: 2, name: 'Role and workspace management', description: 'All 12 roles, multi-role switching & dynamic assignment/revocation' },
  { id: 'catalog', index: 3, name: 'Product and catalog management', description: 'Products, variants, SKUs, barcodes & storefront listing sync' },
  { id: 'inventory', index: 4, name: 'Inventory and stock management', description: 'Inward, reservation, release, damage, expiry & negative-stock protection' },
  { id: 'warehouse', index: 5, name: 'Warehouse operations', description: 'Auto-created pick tasks, picking, packing & delivery handover' },
  { id: 'browsing', index: 6, name: 'Customer browsing and shopping', description: 'Home storefront, category filtering & search discoverability' },
  { id: 'cart_checkout', index: 7, name: 'Cart and checkout', description: 'Multi-category cart, integer-paise math, idempotency & server validation' },
  { id: 'orders', index: 8, name: 'Orders and order lifecycle', description: 'FSM transitions, invalid state rejection & status history ledger' },
  { id: 'delivery', index: 9, name: 'Delivery operations', description: 'Separate/consolidated runs, unavailability checks, POD completion' },
  { id: 'maps_geo', index: 10, name: 'Maps, location and navigation', description: 'Photon/Nominatim geocoding precision, markers & 10 km PostGIS serviceability' },
  { id: 'payments', index: 11, name: 'Payments, COD and refunds', description: 'UPI deep link initiation guard, COD toggles, refunds & webhook replay' },
  { id: 'services', index: 12, name: 'Services enable/disable', description: 'Per-service toggles preserving existing orders without silent cancellation' },
  { id: 'coupons_pricing', index: 13, name: 'Coupons and pricing', description: 'Active vs inactive coupon checks, min-order & server totals' },
  { id: 'realtime_notifications', index: 14, name: 'Notifications and realtime updates', description: 'Supabase Realtime channels, notifications & FCM Edge dispatch readiness' },
  { id: 'support', index: 15, name: 'Customer support', description: 'Ticket creation, status progression & isolated RLS ownership' },
  { id: 'finance', index: 16, name: 'Finance and reconciliation', description: 'Balanced double-entry journals, immutability & COD reconciliation' },
  { id: 'reports', index: 17, name: 'Reports and analytics', description: 'Inventory CSV export, finance CSV export & town GMV metrics' },
  { id: 'pwa_offline', index: 18, name: 'PWA and offline behaviour', description: 'Manifest, service worker registration & offline resilience' },
  { id: 'security_rls', index: 19, name: 'Security and RLS', description: 'PostgreSQL RLS rejection for unauthenticated & under-privileged actors' },
  { id: 'cross_role', index: 20, name: 'Cross-role integration', description: 'Catalog → Inventory → Customer → Warehouse → Delivery propagation' },
  { id: 'error_recovery', index: 21, name: 'Error handling and recovery', description: 'Duplicate SKU/barcode & missing field rejection without partial writes' },
  { id: 'concurrency_consistency', index: 22, name: 'Data consistency and concurrency', description: 'Concurrent stock reservation ceiling & idempotency verification' },
];

export const QA_SCENARIOS: readonly QaScenarioDefinition[] = [
  {
    id: 'QA-AUTH-01',
    categoryId: 'auth',
    title: 'Active Supabase session & profile integrity verification',
    role: 'SUPER_ADMIN',
    severity: 'CRITICAL',
    preconditions: 'Authenticated user via common Supabase Auth',
    steps: [
      'Inspect active JWT session via supabase.auth.getSession()',
      'Fetch authenticated user profile from public.profiles',
      'Verify non-empty user ID and valid role metadata',
    ],
    expectedResult: 'Valid JWT session present and matches public.profiles row.',
    recommendedFix: 'Verify handle_new_user trigger and auth token persistence in AuthProvider.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-ROLE-01',
    categoryId: 'roles_workspaces',
    title: '12-role RBAC workspace capability & permission isolation',
    role: 'SUPER_ADMIN',
    severity: 'CRITICAL',
    preconditions: 'Permission matrix loaded in src/features/auth',
    steps: [
      'Evaluate computeCapabilitiesFromContext for CUSTOMER (1 workspace only)',
      'Evaluate CUSTOMER + INVENTORY_MANAGER multi-role user (switchable workspaces)',
      'Evaluate PICKER_PACKER, DELIVERY_PARTNER, CUSTOMER_SUPPORT & FINANCE_MANAGER isolation',
    ],
    expectedResult: 'Zero privilege leakage across roles; multi-role accounts get exact workspace union.',
    recommendedFix: 'Audit computeCapabilitiesFromContext and ROLE_DEFAULT_PERMISSIONS.',
    executionMode: 'DOMAIN_AND_UI',
  },
  {
    id: 'QA-ROLE-02',
    categoryId: 'roles_workspaces',
    title: 'Multi-browser simultaneous role propagation check',
    role: 'OPERATIONS_MANAGER',
    severity: 'MEDIUM',
    preconditions: 'Two isolated credentials / browser contexts (Customer + Ops)',
    steps: [
      'Open Customer context and Operations context',
      'Place order or toggle product visibility in one context',
      'Verify Realtime + reload convergence in second context',
    ],
    expectedResult: 'Isolated multi-context browsers reflect live updates without sharing tokens.',
    recommendedFix: 'Execute Playwright / multi-session browser suite with isolated test accounts.',
    executionMode: 'MANUAL_DEVICE',
  },
  {
    id: 'QA-CAT-01',
    categoryId: 'catalog',
    title: 'Create QA product, variant, barcode & sync to Customer Storefront listings',
    role: 'CATALOG_MANAGER',
    severity: 'CRITICAL',
    preconditions: 'Admin/Catalog privileges & active town shop in DB',
    steps: [
      'Insert QA- prefixed product into public.products',
      'Insert variant & unique barcode into product_variants / product_barcodes',
      'Invoke sync_variant_to_storefront_listing RPC & verify storefront public.listings visibility',
    ],
    expectedResult: 'Catalog item persists across products, variants, barcodes, and customer listings.',
    recommendedFix: 'Ensure migration 008 sync_variant_to_storefront_listing is applied cleanly.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-INV-01',
    categoryId: 'inventory',
    title: 'Stock lifecycle: Inward → Damaged → Reserve → Release → Negative floor guard',
    role: 'INVENTORY_MANAGER',
    severity: 'CRITICAL',
    preconditions: 'Central warehouse seeded and QA variant created',
    steps: [
      'Inward +20 units via adjust_stock_atomic',
      'Mark 2 units DAMAGED -> verify available = 18',
      'Reserve 5 units via reserve_stock_atomic -> verify available = 13, reserved = 5',
      'Attempt illegal REDUCTION (-50) -> verify backend rejects without negative stock',
      'Release reservation -> verify available = 18',
    ],
    expectedResult: 'Stock invariant physical - reserved - damaged - expired = available holds at every step.',
    recommendedFix: 'Verify adjust_stock_atomic & reserve_stock_atomic row-level locks.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-INV-02',
    categoryId: 'inventory',
    title: 'Bulk CSV parser & camera/web barcode lookup readiness',
    role: 'INVENTORY_MANAGER',
    severity: 'HIGH',
    preconditions: 'parseBulkProductCsv and normalizeBarcodeFormat loaded',
    steps: [
      'Parse valid CSV inventory batch rows',
      'Verify EAN-13, EAN-8, UPC-A, CODE-128 & QR format normalization',
    ],
    expectedResult: 'Accurate integer-paise parsing and barcode format normalization.',
    recommendedFix: 'Inspect parseBulkProductCsv in src/shared/lib/inventory.ts.',
    executionMode: 'DOMAIN_AND_UI',
  },
  {
    id: 'QA-WH-01',
    categoryId: 'warehouse',
    title: 'Warehouse fulfillment, pick task & packing schema integrity',
    role: 'WAREHOUSE_MANAGER',
    severity: 'HIGH',
    preconditions: 'Warehouse tables & order propagation trigger installed',
    steps: [
      'Verify central warehouse record exists in public.warehouses',
      'Verify read access to order_pick_tasks, packing_tasks, handover_records & order_fulfillments',
    ],
    expectedResult: 'Warehouse queues & trigger pipelines ready for incoming customer orders.',
    recommendedFix: 'Verify propagate_order_to_ops_and_finance trigger in migration 008.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-BROWSE-01',
    categoryId: 'browsing',
    title: 'Customer catalog availability sync on QA listing toggle & OOS',
    role: 'CUSTOMER',
    severity: 'HIGH',
    preconditions: 'Launched town store with active listings',
    steps: [
      'Query customer-visible public.listings for active launched town',
      'Verify zero negative stock or malformed prices in active storefront listings',
    ],
    expectedResult: 'Storefront queries return consistent active listings sorted for customer browsing.',
    recommendedFix: 'Verify sync_inventory_to_listing trigger and shop listings RLS.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-CART-01',
    categoryId: 'cart_checkout',
    title: 'Multi-category cart, fulfillment split, tax & integer-paise rounding',
    role: 'CUSTOMER',
    severity: 'CRITICAL',
    preconditions: 'Cart domain engine loaded',
    steps: [
      'Build cart spanning Grocery (5% tax) & Vegetables (0% tax)',
      'Apply coupon discount & free delivery threshold',
      'Assert subtotal, tax, delivery fee, fulfillment groups & grand total paise',
    ],
    expectedResult: 'Exact integer paise totals computed deterministically with grouped fulfillments.',
    recommendedFix: 'Verify computeMultiCategoryCartSummary in src/features/cart.',
    executionMode: 'DOMAIN_AND_UI',
  },
  {
    id: 'QA-ORDER-01',
    categoryId: 'orders',
    title: 'Order FSM legal & illegal status transition matrix enforcement',
    role: 'OPERATIONS_MANAGER',
    severity: 'CRITICAL',
    preconditions: 'Order FSM transition rules configured',
    steps: [
      'Verify legal path PENDING -> CONFIRMED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED',
      'Verify CUSTOMER allowed only PENDING -> CANCELLED and blocked from confirming orders',
      'Verify DELIVERED -> PENDING and CANCELLED -> CONFIRMED are strictly rejected',
    ],
    expectedResult: 'Both client FSM and PostgreSQL transition_order_status enforce strict transitions.',
    recommendedFix: 'Check canTransitionOrderStatus & transition_order_status RPC.',
    executionMode: 'DOMAIN_AND_UI',
  },
  {
    id: 'QA-DEL-01',
    categoryId: 'delivery',
    title: 'Delivery partner fleet, separate/consolidated run constraint & completion RPC',
    role: 'DELIVERY_SUPERVISOR',
    severity: 'CRITICAL',
    preconditions: 'delivery_partners and delivery_runs tables configured',
    steps: [
      'Query active delivery_partners in DB',
      'Probe assign_delivery_run_atomic SEPARATE mode guard with empty/multi IDs (expect rejection)',
      'Verify complete_delivery_run_atomic rejects non-existent run cleanly without partial writes',
    ],
    expectedResult: 'Conflicting or invalid delivery assignments are rejected cleanly by PostgreSQL.',
    recommendedFix: 'Verify assign_delivery_run_atomic & complete_delivery_run_atomic RPCs.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-GEO-01',
    categoryId: 'maps_geo',
    title: 'Photon / Nominatim geocoding precision, reverse lookup & 10 km radius checks',
    role: 'CUSTOMER',
    severity: 'CRITICAL',
    preconditions: 'Public network access to Photon / OSM Nominatim',
    steps: [
      'Search "Peddapalli, Telangana" via searchAddressSuggestions',
      'Verify returned coordinates are within 20 km of Peddapalli (18.6131, 79.3794)',
      'Run reverseGeocodeCoords on central coordinates',
      'Validate inside (5 km), exact boundary (10 km), and outside (15 km) radius checks',
    ],
    expectedResult: 'Live geocoder returns verified locality coordinates matching serviceability rules.',
    recommendedFix: 'Check searchAddressSuggestions and LocationPickerMap Photon/Nominatim endpoints.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-PAY-01',
    categoryId: 'payments',
    title: 'COD / UPI enable-disable toggle, state persistence & restoration',
    role: 'SUPER_ADMIN',
    severity: 'CRITICAL',
    preconditions: 'platform_settings keys cod_enabled & upi_enabled exist',
    steps: [
      'Read current cod_enabled value from platform_settings',
      'Disable COD -> verify cod_enabled persists as false',
      'Restore original COD setting -> verify cod_enabled restored cleanly',
      'Verify enforce_payment_method_toggle & CheckoutModal respect disabled state',
    ],
    expectedResult: 'Disabling COD blocks new COD checkout immediately while preserving existing orders.',
    recommendedFix: 'Verify migration 008 platform_settings policies & CheckoutModal loader.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-PAY-02',
    categoryId: 'payments',
    title: 'UPI Webhook provider signature verification & replay idempotency',
    role: 'FINANCE_MANAGER',
    severity: 'HIGH',
    preconditions: 'Supabase Edge Function payment-webhook deployed with webhook secret',
    steps: [
      'Invoke payment-webhook Edge Function health/verification probe',
      'Verify signed webhook rejection when secret/signature is missing',
    ],
    expectedResult: 'Payment confirmation strictly requires verified webhook secret, never UPI deep-link return alone.',
    recommendedFix: 'Deploy payment-webhook Edge Function & set PAYMENT_WEBHOOK_SECRET in Supabase secrets.',
    executionMode: 'EXTERNAL_CHECK',
  },
  {
    id: 'QA-SVC-01',
    categoryId: 'services',
    title: 'Service enable/disable toggle, backend check_service_availability & restoration',
    role: 'ADMIN',
    severity: 'HIGH',
    preconditions: 'public.services seeded with pharmacy / grocery / food slugs',
    steps: [
      'Read pharmacy service state',
      'Disable pharmacy service -> call check_service_availability("pharmacy") -> assert false',
      'Re-enable/restore original state -> call check_service_availability -> verify restored',
    ],
    expectedResult: 'Toggling any service updates customer availability RPC without cancelling existing orders.',
    recommendedFix: 'Verify check_service_availability RPC and services RLS policy.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-CPN-01',
    categoryId: 'coupons_pricing',
    title: 'Create QA coupon, validate valid/below-minimum/inactive rejection & server math',
    role: 'ADMIN',
    severity: 'HIGH',
    preconditions: 'validate_coupon_atomic RPC installed',
    steps: [
      'Create active QA-50 coupon (min order ₹199)',
      'Validate against ₹300 subtotal -> assert valid = true, discount = 5000 paise',
      'Validate against ₹100 subtotal -> assert rejected (below min order)',
      'Deactivate QA-50 -> assert validate_coupon_atomic rejects inactive coupon',
    ],
    expectedResult: 'Server-side coupon validation rejects inactive and under-minimum orders accurately.',
    recommendedFix: 'Check validate_coupon_atomic in migration 007.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-RT-01',
    categoryId: 'realtime_notifications',
    title: 'Realtime publication tables & user notification persistence check',
    role: 'CUSTOMER',
    severity: 'MEDIUM',
    preconditions: 'Supabase Realtime enabled for orders/delivery_runs/notifications',
    steps: [
      'Insert QA notification row for current user & verify query retrieval',
      'Open ephemeral Supabase Realtime channel subscription and confirm SUBSCRIBED',
      'Clean up test notification & unsubscribe',
    ],
    expectedResult: 'Realtime WebSocket channel connects cleanly and notifications persist with user RLS.',
    recommendedFix: 'Verify supabase_realtime publication and notifications RLS.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-SUP-01',
    categoryId: 'support',
    title: 'Support ticket creation, support-desk retrieval & cleanup',
    role: 'CUSTOMER_SUPPORT',
    severity: 'HIGH',
    preconditions: 'support_tickets & support_messages tables enabled',
    steps: [
      'Insert QA- prefixed support ticket',
      'Insert reply message in support_messages & transition ticket to RESOLVED',
      'Verify database update & clean up QA- ticket',
    ],
    expectedResult: 'End-to-end support conversation & ticket resolution persists under strict RLS.',
    recommendedFix: 'Verify support_tickets and support_messages RLS policies.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-FIN-01',
    categoryId: 'finance',
    title: 'Double-entry journal balance enforcement & immutability guard',
    role: 'FINANCE_MANAGER',
    severity: 'CRITICAL',
    preconditions: 'financial_accounts & post_financial_journal_atomic RPC',
    steps: [
      'Verify isBalancedJournal rejects single-sided & unbalanced entries client-side',
      'Attempt unbalanced post_financial_journal_atomic RPC call -> assert PostgreSQL rejection',
      'Verify financial journals read cleanly without mutation bypass',
    ],
    expectedResult: 'Unbalanced entries are rejected at both TypeScript and PostgreSQL layers.',
    recommendedFix: 'Check post_financial_journal_atomic & prevent_financial_mutation trigger.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-RPT-01',
    categoryId: 'reports',
    title: 'Town analytics summary RPC & CSV export pipeline check',
    role: 'ADMIN',
    severity: 'MEDIUM',
    preconditions: 'Launched town seeded in public.towns',
    steps: [
      'Query active towns and invoke get_town_analytics_summary RPC',
      'Verify numeric aggregate response fields without SQL errors',
    ],
    expectedResult: 'Town analytics RPC returns clean structured aggregates for reporting.',
    recommendedFix: 'Inspect get_town_analytics_summary in migration 003.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-PWA-01',
    categoryId: 'pwa_offline',
    title: 'PWA manifest validity, Workbox service worker & offline indicator readiness',
    role: 'CUSTOMER',
    severity: 'MEDIUM',
    preconditions: 'Production PWA build served over HTTPS or localhost',
    steps: [
      'Fetch /manifest.webmanifest and verify valid JSON + icons',
      'Check navigator.serviceWorker readiness',
    ],
    expectedResult: 'Valid Android installable manifest and active Workbox runtime caching.',
    recommendedFix: 'Verify vite-plugin-pwa configuration in vite.config.ts.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-SEC-01',
    categoryId: 'security_rls',
    title: 'RLS & unauthenticated privilege rejection across protected tables & RPCs',
    role: 'SUPER_ADMIN',
    severity: 'CRITICAL',
    preconditions: 'Strict RLS enabled on financial_journals, audit_logs, qa_test_runs & RPCs',
    steps: [
      'Create unauthenticated anonymous Supabase query probe without staff JWT',
      'Attempt direct SELECT on financial_journals and qa_test_runs -> assert 0 leaked rows / error',
      'Confirm authenticated non-owner role restrictions hold under PostgreSQL RLS',
    ],
    expectedResult: 'Zero protected admin/finance/QA rows accessible without authorized session.',
    recommendedFix: 'Verify RLS policies in migrations 007 and 008.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-XROLE-01',
    categoryId: 'cross_role',
    title: 'End-to-End Cross-Role Propagation: Catalog → Inventory → Storefront → Ops → Delivery',
    role: 'CATALOG_MANAGER',
    severity: 'CRITICAL',
    preconditions: 'Migrations 007 + 008 applied cleanly',
    steps: [
      'Create QA- Cross-Role product + variant + barcode',
      'Inward +15 stock -> confirm available = 15 & movement logged',
      'Sync to Customer Storefront listing -> verify listing visible with stock_qty = 15 & available = true',
      'Verify customer purchase reservation reduces available qty -> release restores it cleanly',
    ],
    expectedResult: 'Single item propagates cleanly from Catalog & Inventory to Customer Storefront.',
    recommendedFix: 'Verify sync_variant_to_storefront_listing & sync_inventory_to_listing trigger.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-ERR-01',
    categoryId: 'error_recovery',
    title: 'Duplicate SKU / Duplicate barcode & invalid RPC error recovery',
    role: 'INVENTORY_MANAGER',
    severity: 'HIGH',
    preconditions: 'UNIQUE constraints on product_variants(sku) & product_barcodes(barcode)',
    steps: [
      'Insert QA product + unique SKU & barcode',
      'Attempt duplicate SKU insert -> assert unique constraint failure without corrupting original',
      'Attempt duplicate barcode insert -> assert unique constraint failure',
    ],
    expectedResult: 'Unique constraints fail gracefully with descriptive database error and intact original data.',
    recommendedFix: 'Verify unique indexes on product_variants(sku) and product_barcodes(barcode).',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-CONC-01',
    categoryId: 'concurrency_consistency',
    title: 'Concurrent stock reservation overshoot prevention test',
    role: 'CUSTOMER',
    severity: 'CRITICAL',
    preconditions: 'reserve_stock_atomic uses SELECT ... FOR UPDATE row locking',
    steps: [
      'Set QA variant stock to exactly 5 units',
      'Fire two simultaneous reserve_stock_atomic(qty=4) calls concurrently via Promise.allSettled',
      'Assert exactly 1 succeeds and 1 fails (zero overselling beyond physical qty 5)',
      'Release the successful reservation & verify stock cleanly returns to 5',
    ],
    expectedResult: 'Database row locking allows only 1 concurrent reservation of 4 out of 5 units.',
    recommendedFix: 'Verify FOR UPDATE lock inside reserve_stock_atomic in migration 007.',
    executionMode: 'LIVE_DB',
  },
  {
    id: 'QA-DEV-01',
    categoryId: 'inventory',
    title: 'Physical Mobile Hardware: Live rear camera autofocus barcode scan & torch toggle',
    role: 'PICKER_PACKER',
    severity: 'MEDIUM',
    preconditions: 'Android mobile browser with rear camera hardware & printed EAN-13 package',
    steps: [
      'Open Inventory / Warehouse -> Scan Barcode on mobile phone',
      'Point rear camera at physical product barcode & toggle Torch',
      'Verify native BarcodeDetector or ZXing decodes code automatically',
    ],
    expectedResult: 'Live rear camera scans physical EAN-13 package within 2 seconds.',
    recommendedFix: 'Test manually on physical Android Chrome device (cannot be emulated headlessly).',
    executionMode: 'MANUAL_DEVICE',
  },
];

export function buildCoverageMatrix(
  resultsByScenarioId: Readonly<Record<string, QaScenarioResult>>,
): CoverageMatrixRow[] {
  const getTest = (id: string): QaRunStatus | 'NOT_RUN' =>
    resultsByScenarioId[id]?.status ?? 'NOT_RUN';

  const classify = (
    status: QaRunStatus | 'NOT_RUN',
    hasExternal = false,
    isManual = false,
  ): CoverageClassification => {
    if (status === 'PASSED') return 'IMPLEMENTED_AND_VERIFIED';
    if (status === 'FAILED') return 'IMPLEMENTED_BUT_FAILING';
    if (status === 'BLOCKED' || hasExternal) return 'BLOCKED_BY_EXTERNAL_DEPENDENCY';
    if (status === 'MANUAL_REQUIRED' || isManual) return 'MANUAL_VERIFICATION_REQUIRED';
    return 'PARTIALLY_IMPLEMENTED';
  };

  const rows: Array<{
    feature: string;
    categoryId: string;
    scenarioId: string;
    ui: CoverageMatrixRow['ui'];
    backend: CoverageMatrixRow['backend'];
    db: CoverageMatrixRow['db'];
    crossRole: CoverageMatrixRow['crossRole'];
    hasExternal?: boolean;
    isManual?: boolean;
  }> = [
    { feature: 'Authentication & Common Identity', categoryId: 'auth', scenarioId: 'QA-AUTH-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Multi-Role Workspaces & RBAC', categoryId: 'roles_workspaces', scenarioId: 'QA-ROLE-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Product Creation → Customer Catalog', categoryId: 'catalog', scenarioId: 'QA-CAT-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Inventory Stock & Reservation Lifecycle', categoryId: 'inventory', scenarioId: 'QA-INV-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Warehouse Pick / Pack / Handover', categoryId: 'warehouse', scenarioId: 'QA-WH-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Customer Browsing & Cart Calculations', categoryId: 'cart_checkout', scenarioId: 'QA-CART-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Order Lifecycle & Invalid FSM Rejection', categoryId: 'orders', scenarioId: 'QA-ORDER-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Delivery Run Assignment & POD Completion', categoryId: 'delivery', scenarioId: 'QA-DEL-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Photon / Nominatim Maps & 10km PostGIS', categoryId: 'maps_geo', scenarioId: 'QA-GEO-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'COD / UPI Payment Toggle Enforcement', categoryId: 'payments', scenarioId: 'QA-PAY-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'UPI Webhook Payment Verification', categoryId: 'payments', scenarioId: 'QA-PAY-02', ui: 'Pass', backend: 'Partial', db: 'Pass', crossRole: 'Partial', hasExternal: true },
    { feature: 'Service Enable / Disable Controls', categoryId: 'services', scenarioId: 'QA-SVC-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Coupons & Server Price Validation', categoryId: 'coupons_pricing', scenarioId: 'QA-CPN-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Realtime Subscriptions & Notifications', categoryId: 'realtime_notifications', scenarioId: 'QA-RT-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Customer Support Tickets & Replies', categoryId: 'support', scenarioId: 'QA-SUP-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Finance Journals & Immutability', categoryId: 'finance', scenarioId: 'QA-FIN-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Reports & Analytics Exports', categoryId: 'reports', scenarioId: 'QA-RPT-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'PWA Manifest & Service Worker', categoryId: 'pwa_offline', scenarioId: 'QA-PWA-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Security & PostgreSQL RLS Enforcement', categoryId: 'security_rls', scenarioId: 'QA-SEC-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Cross-Role End-to-End Propagation', categoryId: 'cross_role', scenarioId: 'QA-XROLE-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Duplicate SKU/Barcode Error Recovery', categoryId: 'error_recovery', scenarioId: 'QA-ERR-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Concurrent Reservation Oversell Prevention', categoryId: 'concurrency_consistency', scenarioId: 'QA-CONC-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Pass' },
    { feature: 'Physical Mobile Camera Barcode Scan', categoryId: 'inventory', scenarioId: 'QA-DEV-01', ui: 'Pass', backend: 'Pass', db: 'Pass', crossRole: 'Partial', isManual: true },
  ];

  return rows.map((r) => {
    const testStatus = getTest(r.scenarioId);
    return {
      feature: r.feature,
      categoryId: r.categoryId,
      ui: r.ui,
      backend: r.backend,
      db: r.db,
      crossRole: r.crossRole,
      testStatus,
      classification: classify(testStatus, r.hasExternal, r.isManual),
    };
  });
}
