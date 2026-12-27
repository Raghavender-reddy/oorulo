import { flattenTree, isDeleteBlock } from './categoryTree';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  BellRing,
  CheckCircle2,
  Cog,
  LifeBuoy,
  FolderTree,
  ImagePlus,
  Package,
  Plus,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
  Truck,
  Users,
  Store,
  Wallet,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { removePlainBackground } from '@/shared/lib/removePlainBackground';
import { storageProvider } from '@/shared/config/container';
import {
  buildDraftFromProduct,
  goLiveCatalogProduct,
  saveCatalogProductEdit,
  type CatalogProductDraft,
} from '@/shared/lib/catalogForm';
import { formatPaiseToInr } from '@/shared/lib/format';
import {
  DEFAULT_PLATFORM_CONFIG,
  formatServiceHoursRange,
  invalidatePlatformConfigCache,
} from '@/shared/lib/platformConfig';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { useOperatingStorefronts } from '@/shared/lib/storefronts';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { confirmDialog } from '@/shared/ui/ConfirmDialog';
import { CatalogProductEditor } from '@/shared/ui/CatalogProductEditor';
import { FeedbackBanner } from '@/shared/ui/FeedbackBanner';
import {
  BTN_ACTION_GOLD,
  BTN_CANCEL,
  BTN_DANGER,
  BTN_SECONDARY,
  BTN_SUBMIT,
  toggleStatusButtonClass,
} from '@/shared/ui/buttonStyles';
import {
  CardListSkeleton,
  LoadingRegion,
  Skeleton,
  StatCardsSkeleton,
} from '@/shared/ui/Skeleton';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';
import { AdminOffersPanel } from '@/features/offers/AdminOffersPanel';
import { IssuesPanel, MoneyPanel } from './admin-rules/OpsPanels';
import { RidersPanel } from './admin-rules/StaffPanels';
import { RestaurantsPanel } from './admin-rules/RestaurantPanels';
import { todayIst } from './admin-rules/ops';
import { HomeVisualsPanel } from './admin-rules/HomeVisualsPanel';
import { RulesPanel } from './admin-rules/RulesPanel';
import { AdminOrderDesk } from './admin-orders/AdminOrderDesk';

type AdminTab =
  | 'overview'
  | 'alerts'
  | 'services'
  | 'catalog'
  | 'orders'
  | 'roles'
  | 'coupons'
  | 'offers'
  | 'rules'
  | 'riders'
  | 'restaurants'
  | 'money'
  | 'issues'
  | 'platform'
  | 'reports'
  | 'audit';

interface AlertRow {
  readonly id: string;
  readonly alert_type: string;
  readonly severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  readonly title: string;
  readonly message: string;
  readonly status: 'OPEN' | 'RESOLVED';
  readonly created_at: string;
  readonly order_id: string | null;
  readonly resolution_note: string | null;
}

interface ReportSummary {
  readonly orders_count?: number;
  readonly sales_paise?: number;
  readonly average_order_paise?: number;
  readonly cancellations?: number;
  readonly failed_deliveries?: number;
  readonly orders_by_status?: Record<string, number>;
  readonly top_products?: Array<{ title: string; qty: number; sales_paise: number }>;
  readonly bottom_products?: Array<{ title: string; qty: number; sales_paise: number }>;
  readonly rider_cash?: {
    expected_paise?: number;
    handed_over_paise?: number;
    shortfall_paise?: number;
  };
  readonly stock_value_paise?: number;
}

interface BannerRow {
  readonly id: string;
  readonly title: string;
  readonly image_url: string;
  readonly link_url: string | null;
  readonly is_active: boolean;
  readonly starts_at: string;
  readonly ends_at: string | null;
}

interface ServiceRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly is_enabled_globally: boolean;
  readonly supports_consolidated_delivery: boolean;
}

interface RoleRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

interface ProfileRow {
  readonly id: string;
  readonly full_name: string | null;
  readonly phone: string | null;
  readonly role: string;
}

interface CouponRow {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly discount_type: string;
  readonly discount_value: number;
  readonly min_order_paise: number;
  readonly is_active: boolean;
}

interface AuditRow {
  readonly id: string;
  readonly action: string;
  readonly entity_type: string;
  readonly entity_id: string | null;
  readonly created_at: string;
}

interface AdminProductRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description?: string | null;
  readonly category_id?: string | null;
  readonly brand_id?: string | null;
  readonly is_active: boolean;
  readonly legacy_listing_id: string | null;
  readonly category?: { id?: string; name?: string } | Array<{ id?: string; name?: string }> | null;
  readonly brand?: { id?: string; name?: string } | Array<{ id?: string; name?: string }> | null;
  readonly images?: ReadonlyArray<{
    readonly id?: string;
    readonly public_url?: string | null;
    readonly is_primary?: boolean | null;
  }> | null;
  readonly variants?: ReadonlyArray<{
    readonly id: string;
    readonly sku: string;
    readonly variant_name?: string | null;
    readonly package_size: string;
    readonly unit_of_measure?: string | null;
    readonly mrp_paise?: number | null;
    readonly selling_price_paise: number;
    readonly tax_bps?: number | null;
    readonly is_active: boolean;
    readonly barcodes?: ReadonlyArray<{
      readonly id?: string;
      readonly barcode?: string | null;
      readonly barcode_format?: string | null;
    }> | null;
    readonly inventory?: ReadonlyArray<{
      readonly id?: string;
      readonly available_qty?: number | null;
    }> | null;
  }>;
}

interface AdminListingRow {
  readonly id: string;
  readonly shop_id?: string | null;
  readonly town_id?: string | null;
  readonly listing_type?: string | null;
  readonly title: string;
  readonly description?: string | null;
  readonly category: string;
  readonly price_paise: number;
  readonly mrp_paise?: number | null;
  readonly unit_label: string;
  readonly stock_qty: number;
  readonly image_url?: string | null;
  readonly is_available: boolean;
  readonly shop?:
    | { readonly id?: string; readonly name?: string; readonly is_hub?: boolean }
    | ReadonlyArray<{ readonly id?: string; readonly name?: string; readonly is_hub?: boolean }>
    | null;
}

function getListingShopMeta(listing: AdminListingRow) {
  return Array.isArray(listing.shop) ? listing.shop[0] : listing.shop;
}

function isListingOffHub(listing: AdminListingRow, currentHubId?: string | null): boolean {
  const shopObj = getListingShopMeta(listing);
  if (shopObj?.is_hub === false) return true;
  return Boolean(currentHubId && listing.shop_id && listing.shop_id !== currentHubId);
}

/**
 * Surfaces why an active catalog product is invisible to customers (missing listing,
 * assigned to a non-hub shop, or paused/zero-stock) instead of only showing "Live".
 */
function getProductStorefrontIssue(params: {
  readonly product: AdminProductRow;
  readonly linkedListing: AdminListingRow | null;
  readonly listingsLoading: boolean;
  readonly currentHubId?: string | null;
}): string | null {
  const { product, linkedListing, listingsLoading, currentHubId } = params;
  if (!product.is_active || listingsLoading) return null;
  if (!linkedListing) return 'Not on storefront';
  if (isListingOffHub(linkedListing, currentHubId)) {
    const shopObj = getListingShopMeta(linkedListing);
    return `Wrong shop (${shopObj?.name ?? 'Non-hub'})`;
  }
  if (!linkedListing.is_available) return `Hidden (Stock: ${linkedListing.stock_qty})`;
  return null;
}

export function AdminWorkspacePage() {
  const { user, capabilities } = useAuth();
  const { activeTown } = useTownContext();
  const { currentStorefront } = useOperatingStorefronts();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponMin, setCouponMin] = useState('199');
  const [couponEdit, setCouponEdit] = useState<{ id: string; title: string; value: string; min: string; flat: boolean } | null>(null);
  const [couponTitle, setCouponTitle] = useState('');
  const [couponValue, setCouponValue] = useState('50');
  const [brandName, setBrandName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [newCategoryParent, setNewCategoryParent] = useState('');
  const [moveFrom, setMoveFrom] = useState<{ id: string; name: string; count: number } | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [uploadingCatImg, setUploadingCatImg] = useState(false);
  const [svcEdit, setSvcEdit] = useState<{ id: string; name: string; description: string } | null>(null);
  const [catEdit, setCatEdit] = useState<{
    id: string;
    name: string;
    image_url: string;
    sort_order: string;
    match_terms: string;
  } | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdDraft, setEditProdDraft] = useState<CatalogProductDraft | null>(null);
  const [savingProdEdit, setSavingProdEdit] = useState(false);
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [editListingTitle, setEditListingTitle] = useState('');
  const [editListingCategory, setEditListingCategory] = useState('');
  const [editListingDescription, setEditListingDescription] = useState('');
  const [editListingUnitLabel, setEditListingUnitLabel] = useState('');
  const [editListingMrpInr, setEditListingMrpInr] = useState('');
  const [editListingPriceInr, setEditListingPriceInr] = useState('');
  const [editListingStockQty, setEditListingStockQty] = useState('0');
  const [editListingImageUrl, setEditListingImageUrl] = useState<string | null>(null);
  const [editListingAvailable, setEditListingAvailable] = useState(true);
  const [uploadingListingImg, setUploadingListingImg] = useState(false);
  const [serviceRadiusMeters, setServiceRadiusMeters] = useState('10000');
  const [serviceStartIst, setServiceStartIst] = useState(DEFAULT_PLATFORM_CONFIG.serviceStartIst);
  const [serviceEndIst, setServiceEndIst] = useState(DEFAULT_PLATFORM_CONFIG.serviceEndIst);
  const [syncHubHours, setSyncHubHours] = useState(true);
  const [savingHours, setSavingHours] = useState(false);
  const [alertNotes, setAlertNotes] = useState<Record<string, string>>({});
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerImage, setBannerImage] = useState('');
  const [bannerLink, setBannerLink] = useState('');
  const [reportFrom, setReportFrom] = useState(() => {
    const to = todayIst();
    return new Date(new Date(`${to}T00:00:00Z`).getTime() - 29 * 86400000)
      .toISOString()
      .slice(0, 10);
  });
  const [reportTo, setReportTo] = useState(() => todayIst());

  const brandsQuery = useQuery({
    queryKey: ['admin-ws', 'brands'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client.from('brands').select('id, name, slug, is_active').order('name');
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string; slug: string; is_active: boolean }>;
    },
  });

  const categoriesQuery = useQuery({
    queryKey: ['admin-ws', 'categories'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client
        .from('categories')
        .select('id, name, slug, is_active, image_url, sort_order, match_terms, parent_id')
        .order('sort_order');
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        name: string;
        slug: string;
        is_active: boolean;
        image_url: string | null;
        sort_order: number;
        match_terms: string[] | null;
        parent_id: string | null;
      }>;
    },
  });

  const categoryCountsQuery = useQuery({
    queryKey: ['admin-ws', 'category-counts'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client.rpc('category_product_counts');
      if (error) return {} as Record<string, number>;
      const out: Record<string, number> = {};
      for (const r of (data ?? []) as Array<{ category_id: string; product_count: number }>) {
        out[r.category_id] = Number(r.product_count);
      }
      return out;
    },
  });

  const productsQuery = useQuery({
    queryKey: ['admin-ws', 'products'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client
        .from('products')
        .select(
          'id, name, slug, description, category_id, brand_id, is_active, legacy_listing_id, category:categories(id, name), brand:brands(id, name), images:product_images(id, public_url, is_primary), variants:product_variants(id, sku, variant_name, package_size, unit_of_measure, mrp_paise, selling_price_paise, tax_bps, is_active, barcodes:product_barcodes(id, barcode, barcode_format), inventory(id, available_qty))',
        )
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as AdminProductRow[];
    },
  });

  const listingsQuery = useQuery({
    queryKey: ['admin-ws', 'listings'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client
        .from('listings')
        .select(
          'id, shop_id, town_id, listing_type, title, description, category, price_paise, mrp_paise, unit_label, stock_qty, image_url, is_available, shop:shops(id, name, is_hub)',
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(250);
      if (error) throw error;
      return (data ?? []) as AdminListingRow[];
    },
  });

  const servicesQuery = useQuery({
    queryKey: ['admin-ws', 'services'],
    enabled: Boolean(user && capabilities.isAdmin),
    queryFn: async () => {
      const { data, error } = await client
        .from('services')
        .select('id, slug, name, description, is_enabled_globally, supports_consolidated_delivery')
        .order('sort_order');
      if (error) throw error;
      return (data ?? []) as ServiceRow[];
    },
  });

  const rolesQuery = useQuery({
    queryKey: ['admin-ws', 'roles'],
    enabled: Boolean(user && capabilities.isAdmin),
    queryFn: async () => {
      const { data, error } = await client.from('roles').select('id, code, name').order('code');
      if (error) throw error;
      return (data ?? []) as RoleRow[];
    },
  });

  const usersQuery = useQuery({
    queryKey: ['admin-ws', 'users'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'roles'),
    queryFn: async () => {
      const { data, error } = await client
        .from('profiles')
        .select('id, full_name, phone, role')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as ProfileRow[];
    },
  });

  const assignmentsQuery = useQuery({
    queryKey: ['admin-ws', 'user-roles'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'roles'),
    queryFn: async () => {
      const { data, error } = await client
        .from('user_roles')
        .select('id, user_id, is_active, role:roles(code, name), profile:profiles(full_name, phone)')
        .eq('is_active', true)
        .limit(200);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        user_id: string;
        is_active: boolean;
        role?: { code?: string; name?: string } | Array<{ code?: string; name?: string }> | null;
        profile?:
          | { full_name?: string | null; phone?: string | null }
          | Array<{ full_name?: string | null; phone?: string | null }>
          | null;
      }>;
    },
  });

  const couponsQuery = useQuery({
    queryKey: ['admin-ws', 'coupons'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'coupons'),
    queryFn: async () => {
      const { data, error } = await client
        .from('coupons')
        .select('id, code, title, discount_type, discount_value, min_order_paise, is_active')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as CouponRow[];
    },
  });

  const paymentConfigQuery = useQuery({
    queryKey: ['admin-ws', 'payment-config'],
    enabled: Boolean(user && capabilities.isAdmin && (tab === 'platform' || tab === 'overview')),
    queryFn: async () => {
      const { data } = await client
        .from('platform_settings')
        .select('key, value')
        .in('key', ['cod_enabled', 'upi_enabled', 'auto_assign_enabled']);
      const map: Record<string, boolean> = {
        cod_enabled: true,
        upi_enabled: true,
        auto_assign_enabled: false,
      };
      for (const row of (data ?? []) as Array<{ key: string; value: unknown }>) {
        if (typeof row.value === 'boolean') map[row.key] = row.value;
      }
      return map;
    },
  });

  const serviceHoursQuery = useQuery({
    queryKey: ['admin-ws', 'service-hours'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'platform'),
    queryFn: async () => {
      const { data, error } = await client
        .from('platform_settings')
        .select('key, value')
        .in('key', [
          'service_start_ist',
          'service_end_ist',
          'service_radius_meters',
          'default_serviceability_radius_meters',
        ]);
      if (error) throw error;
      let start = DEFAULT_PLATFORM_CONFIG.serviceStartIst;
      let end = DEFAULT_PLATFORM_CONFIG.serviceEndIst;
      let radius: number | null = null;
      let fallbackRadius: number | null = null;
      for (const row of (data ?? []) as Array<{ key: string; value: unknown }>) {
        if (row.key === 'service_start_ist' && typeof row.value === 'string' && row.value.trim()) {
          start = row.value.trim().slice(0, 5);
        }
        if (row.key === 'service_end_ist' && typeof row.value === 'string' && row.value.trim()) {
          end = row.value.trim().slice(0, 5);
        }
        if (row.key === 'service_radius_meters') {
          const n = Number(row.value);
          if (Number.isFinite(n) && n > 0) radius = n;
        }
        if (row.key === 'default_serviceability_radius_meters') {
          const n = Number(row.value);
          if (Number.isFinite(n) && n > 0) fallbackRadius = n;
        }
      }
      return {
        start,
        end,
        radius: radius ?? fallbackRadius ?? DEFAULT_PLATFORM_CONFIG.serviceRadiusMeters,
      };
    },
  });

  useEffect(() => {
    if (serviceHoursQuery.data) {
      setServiceStartIst(serviceHoursQuery.data.start);
      setServiceEndIst(serviceHoursQuery.data.end);
      setServiceRadiusMeters(String(serviceHoursQuery.data.radius));
    }
  }, [serviceHoursQuery.data]);

  const auditQuery = useQuery({
    queryKey: ['admin-ws', 'audit'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'audit'),
    queryFn: async () => {
      const { data, error } = await client
        .from('audit_logs')
        .select('id, action, entity_type, entity_id, created_at')
        .order('created_at', { ascending: false })
        .limit(40);
      if (error) throw error;
      return (data ?? []) as AuditRow[];
    },
  });

  const alertsQuery = useQuery({
    queryKey: ['admin-ws', 'alerts', activeTown?.id],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'alerts'),
    queryFn: async () => {
      const { data, error } = await client.rpc('scan_ops_alerts', {
        p_town_id: activeTown?.id ?? null,
      });
      if (error) throw error;
      return (data ?? []) as AlertRow[];
    },
  });

  const reportQuery = useQuery({
    queryKey: ['admin-ws', 'report', reportFrom, reportTo, activeTown?.id],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'reports'),
    queryFn: async () => {
      const { data, error } = await client.rpc('get_business_report', {
        p_from: reportFrom,
        p_to: reportTo,
        p_town_id: activeTown?.id ?? null,
      });
      if (error) throw error;
      return (data ?? {}) as ReportSummary;
    },
  });

  const dailyQuery = useQuery({
    queryKey: ['admin-ws', 'daily', reportFrom, reportTo, activeTown?.id],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'reports'),
    queryFn: async () => {
      const { data, error } = await client.rpc('admin_daily_totals', {
        p_from: reportFrom,
        p_to: reportTo,
        p_town_id: activeTown?.id ?? null,
      });
      if (error) throw error;
      return (data ?? []) as {
        day: string;
        orders_count: number;
        delivered_count: number;
        cancelled_count: number;
        sales_paise: number;
      }[];
    },
  });

  const bannersQuery = useQuery({
    queryKey: ['admin-ws', 'banners', activeTown?.id],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'platform'),
    queryFn: async () => {
      const { data, error } = await client
        .from('banners')
        .select('id, title, image_url, link_url, is_active, starts_at, ends_at')
        .order('sort_order', { ascending: true });
      if (error) throw error;
      return (data ?? []) as BannerRow[];
    },
  });

  if (!user || !capabilities.isAdmin) {
    return <WorkspaceUnauthorized workspaceName="Mana Oori Admin Workspace" />;
  }

  const saveServiceEdit = async () => {
    if (!svcEdit || !svcEdit.name.trim()) return;
    const { error } = await client
      .from('services')
      .update({ name: svcEdit.name.trim(), description: svcEdit.description.trim() || null })
      .eq('id', svcEdit.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setSvcEdit(null);
    setFeedback('Service updated.');
    await queryClient.invalidateQueries({ queryKey: ['admin-ws', 'services'] });
  };

  const toggleService = async (service: ServiceRow) => {
    setFeedback(null);
    const nextEnabled = !service.is_enabled_globally;
    const { error } = await client
      .from('services')
      .update({ is_enabled_globally: nextEnabled })
      .eq('id', service.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    queryClient.setQueryData<ServiceRow[]>(['admin-ws', 'services'], (prev) =>
      (prev ?? []).map((s) =>
        s.id === service.id ? { ...s, is_enabled_globally: nextEnabled } : s,
      ),
    );
    await client.rpc('log_audit_event', {
      p_action: nextEnabled ? 'ENABLE_SERVICE' : 'DISABLE_SERVICE',
      p_entity_type: 'service',
      p_entity_id: service.slug,
      p_town_id: activeTown?.id ?? null,
    });
    setFeedback(`${service.name} ${nextEnabled ? 'enabled' : 'disabled'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'services'] });
  };

  const assignRole = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !selectedRoleId) return;
    setFeedback(null);

    const { data: existing } = await client
      .from('user_roles')
      .select('id')
      .eq('user_id', selectedUserId)
      .eq('role_id', selectedRoleId)
      .is('town_id', null)
      .maybeSingle();

    const { error } = existing?.id
      ? await client
          .from('user_roles')
          .update({ is_active: true, assigned_by: user.id })
          .eq('id', existing.id)
      : await client.from('user_roles').insert({
          user_id: selectedUserId,
          role_id: selectedRoleId,
          town_id: null,
          assigned_by: user.id,
          is_active: true,
        });

    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.rpc('log_audit_event', {
      p_action: 'ASSIGN_USER_ROLE',
      p_entity_type: 'user_role',
      p_entity_id: `${selectedUserId}:${selectedRoleId}`,
    });
    setFeedback('Role assigned and logged.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'user-roles'] });
  };

  const revokeRole = async (assignmentId: string) => {
    setFeedback(null);
    const { error } = await client
      .from('user_roles')
      .update({ is_active: false })
      .eq('id', assignmentId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.rpc('log_audit_event', {
      p_action: 'REVOKE_USER_ROLE',
      p_entity_type: 'user_role',
      p_entity_id: assignmentId,
    });
    setFeedback('Role revoked and logged.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'user-roles'] });
  };

  const createCoupon = async (e: FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim() || !couponTitle.trim()) return;
    setFeedback(null);
    const { error } = await client.from('coupons').insert({
      code: couponCode.trim().toUpperCase(),
      title: couponTitle.trim(),
      discount_type: 'FLAT_PAISE',
      discount_value: Math.max(100, Math.round(Number(couponValue) * 100)),
      min_order_paise: Math.max(0, Math.round(Number(couponMin) * 100)),
      is_active: true,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setCouponCode('');
    setCouponTitle('');
    setFeedback('Coupon created.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'coupons'] });
  };

  const createBrand = async (e: FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) return;
    const slug = brandName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { error } = await client.from('brands').insert({ name: brandName.trim(), slug, is_active: true });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setBrandName('');
    setFeedback('Brand added.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'brands'] });
  };

  const refreshCategories = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'categories'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'category-counts'] });
    void queryClient.invalidateQueries({ queryKey: ['storefront', 'categories'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'categories'] });
  };
  const NO_PERMISSION = 'You do not have permission to change categories. Ask a super admin.';

  const createCategory = async (e: FormEvent) => {
    e.preventDefault();
    const name = categoryName.trim();
    if (!name) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const nextOrder = Math.max(0, ...(categoriesQuery.data ?? []).map((c) => c.sort_order)) + 10;
    const { error } = await client
      .from('categories')
      .insert({
        name,
        slug,
        is_active: true,
        sort_order: nextOrder,
        match_terms: [name.toLowerCase()],
        parent_id: newCategoryParent || null,
      });
    if (error) {
      setFeedback(
        error.code === '23505'
          ? 'A category with this name already exists.'
          : error.code === '42501'
            ? NO_PERMISSION
            : error.message,
      );
      return;
    }
    setCategoryName('');
    setNewCategoryParent('');
    setFeedback('Category added.');
    refreshCategories();
  };

  const saveCategory = async () => {
    if (!catEdit) return;
    const name = catEdit.name.trim();
    if (!name) {
      setFeedback('Category name cannot be empty.');
      return;
    }
    const order = Number.parseInt(catEdit.sort_order, 10);
    const terms = catEdit.match_terms
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const { data, error } = await client
      .from('categories')
      .update({
        name,
        image_url: catEdit.image_url.trim() || null,
        sort_order: Number.isNaN(order) ? 0 : order,
        match_terms: terms,
      })
      .eq('id', catEdit.id)
      .select('id');
    if (error) {
      setFeedback(error.message);
      return;
    }
    if (!data || data.length === 0) {
      setFeedback(NO_PERMISSION);
      return;
    }
    setCatEdit(null);
    setFeedback('Category updated.');
    refreshCategories();
  };

  const toggleCategoryActive = async (id: string, currentlyActive: boolean) => {
    const { data, error } = await client
      .from('categories')
      .update({ is_active: !currentlyActive })
      .eq('id', id)
      .select('id');
    if (error) {
      setFeedback(error.message);
      return;
    }
    if (!data || data.length === 0) {
      setFeedback(NO_PERMISSION);
      return;
    }
    const kids = (categoriesQuery.data ?? []).filter((c) => c.parent_id === id).length;
    setFeedback(
      currentlyActive && kids > 0
        ? `Category disabled. Its ${kids} sub-categories are hidden from customers too.`
        : `Category ${currentlyActive ? 'disabled' : 'enabled'}.`,
    );
    refreshCategories();
  };

  const deleteCategory = async (id: string, name: string) => {
    const ok = await confirmDialog({
      title: `Delete "${name}"?`,
      message: 'Items stay, but this category disappears. Disable it instead to keep it.',
      danger: true,
    });
    if (!ok) return;
    const { data, error } = await client.from('categories').delete().eq('id', id).select('id');
    if (error) {
      const block = isDeleteBlock(error.code, error.message);
      if (block === 'products') {
        setMoveFrom({ id, name, count: categoryCountsQuery.data?.[id] ?? 0 });
        setMoveTo('');
        setFeedback(`"${name}" still has products. Move them to another category first.`);
      } else if (block === 'children') {
        setFeedback(`"${name}" has sub-categories. Move or delete them first.`);
      } else {
        setFeedback(error.message);
      }
      return;
    }
    if (!data || data.length === 0) {
      setFeedback(NO_PERMISSION);
      return;
    }
    setFeedback('Category deleted.');
    refreshCategories();
  };

  const moveProducts = async () => {
    if (!moveFrom || !moveTo) {
      setFeedback('Pick the category to move the products to.');
      return;
    }
    const { data, error } = await client.rpc('move_category_products', {
      p_from: moveFrom.id,
      p_to: moveTo,
    });
    if (error) {
      setFeedback(error.code === '42501' ? NO_PERMISSION : error.message);
      return;
    }
    setFeedback(`Moved ${Number(data ?? 0)} products. You can delete "${moveFrom.name}" now.`);
    setMoveFrom(null);
    setMoveTo('');
    refreshCategories();
  };

  const toggleBrandActive = async (id: string, currentlyActive: boolean) => {
    const { error } = await client.from('brands').update({ is_active: !currentlyActive }).eq('id', id);
    setFeedback(error ? error.message : `Brand ${currentlyActive ? 'disabled' : 'enabled'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'brands'] });
  };

  const deleteBrand = async (id: string) => {
    const { error } = await client.from('brands').delete().eq('id', id);
    setFeedback(error ? error.message : 'Brand deleted.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'brands'] });
  };

  const invalidateAdminCatalog = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'products'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-ws', 'stock'] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
    void queryClient.invalidateQueries({ queryKey: ['storefront-listings'] });
  };

  const resolveProductCategoryId = (p: AdminProductRow): string => {
    const catObj = Array.isArray(p.category) ? p.category[0] : p.category;
    return (
      p.category_id ??
      catObj?.id ??
      (categoriesQuery.data ?? []).find((c) => c.name === catObj?.name)?.id ??
      ''
    );
  };

  const startEditingProduct = (p: AdminProductRow) => {
    const firstVar = p.variants?.[0] ?? null;
    const matchedCategoryId = resolveProductCategoryId(p);
    setEditingProdId(p.id);
    setEditProdDraft(
      buildDraftFromProduct({
        product: {
          ...p,
          category_id: matchedCategoryId || null,
        },
        variant: firstVar,
      }),
    );
  };

  const publishProductRowToStorefront = async (p: AdminProductRow) => {
    const firstVar = p.variants?.[0];
    const catObj = Array.isArray(p.category) ? p.category[0] : p.category;
    const resolvedCategoryId = resolveProductCategoryId(p);
    const primaryImage =
      p.images?.find((img) => img.is_primary)?.public_url ??
      p.images?.[0]?.public_url ??
      null;
    const availableQty = firstVar?.inventory?.[0]?.available_qty ?? null;
    const res = await goLiveCatalogProduct({
      client,
      productId: p.id,
      variantId: firstVar?.id,
      name: p.name,
      description: p.description,
      categoryId: resolvedCategoryId || null,
      categoryName: catObj?.name ?? null,
      sellingPricePaise: firstVar?.selling_price_paise ?? 0,
      mrpPaise: firstVar?.mrp_paise ?? firstVar?.selling_price_paise ?? 0,
      packageSize: firstVar?.package_size,
      unitOfMeasure: firstVar?.unit_of_measure,
      legacyListingId: p.legacy_listing_id,
      imageUrl: primaryImage,
      townId: currentStorefront?.id ?? activeTown?.id ?? null,
      hubId: currentStorefront?.hubId ?? null,
      availableQty,
    });
    if (!res.ok) {
      startEditingProduct(p);
      setFeedback(res.error);
      return;
    }
    setFeedback(res.message);
    invalidateAdminCatalog();
  };

  const toggleProductActive = async (p: AdminProductRow) => {
    const next = !p.is_active;

    if (next) {
      await publishProductRowToStorefront(p);
      return;
    }

    const { error } = await client.from('products').update({ is_active: false }).eq('id', p.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.from('product_variants').update({ is_active: false }).eq('product_id', p.id);
    if (p.legacy_listing_id) {
      await client.from('listings').update({ is_available: false }).eq('id', p.legacy_listing_id);
    }
    setFeedback('Product disabled across catalog & storefront.');
    invalidateAdminCatalog();
  };

  const saveProductEdit = async (p: AdminProductRow) => {
    if (!editProdDraft) return;
    const firstVar = p.variants?.[0];
    const primaryImageId =
      p.images?.find((img) => img.is_primary)?.id ?? p.images?.[0]?.id ?? null;
    const firstBarcodeId = firstVar?.barcodes?.[0]?.id ?? null;
    const availableQty = firstVar?.inventory?.[0]?.available_qty ?? null;

    setSavingProdEdit(true);
    const res = await saveCatalogProductEdit({
      client,
      productId: p.id,
      variantId: firstVar?.id ?? null,
      legacyListingId: p.legacy_listing_id,
      existingImageId: primaryImageId,
      existingBarcodeId: firstBarcodeId,
      townId: currentStorefront?.id ?? activeTown?.id ?? null,
      hubId: currentStorefront?.hubId ?? null,
      availableQty,
      draft: editProdDraft,
      categories: categoriesQuery.data ?? [],
      syncBrand: true,
    });
    setSavingProdEdit(false);

    if (!res.ok) {
      setFeedback(res.error);
      return;
    }

    setEditingProdId(null);
    setEditProdDraft(null);
    setFeedback(res.message);
    invalidateAdminCatalog();
  };

  const moveListingToHub = async (listingId: string, stockQty: number) => {
    if (!currentStorefront?.hubId) return;
    const { error } = await client
      .from('listings')
      .update({
        shop_id: currentStorefront.hubId,
        town_id: currentStorefront.id,
        is_available: stockQty > 0,
      })
      .eq('id', listingId);
    const hubName = currentStorefront.hubName ?? currentStorefront.name;
    setFeedback(
      error
        ? error.message
        : stockQty > 0
          ? `Moved listing to ${hubName}.`
          : `Moved listing to ${hubName}, but Stock is 0 — add stock in Inventory so customers can see it.`,
    );
    invalidateAdminCatalog();
  };

  // Items that were ever ordered stay in order history, so "delete" hides them
  // (soft delete) instead of removing the row.
  const archiveListing = async (listingId: string) =>
    client
      .from('listings')
      .update({ deleted_at: new Date().toISOString(), is_available: false })
      .eq('id', listingId)
      .select('id');

  const deleteProduct = async (prodId: string, legacyListingId: string | null) => {
    if (legacyListingId) {
      const archived = await archiveListing(legacyListingId);
      if (archived.error) {
        setFeedback(archived.error.message);
        return;
      }
    }
    const { error } = await client.from('products').delete().eq('id', prodId);
    if (error) {
      // Still referenced by old orders or stock records: switch it off instead.
      const { error: offError } = await client.from('products').update({ is_active: false }).eq('id', prodId);
      setFeedback(offError ? offError.message : 'Product removed from the store. It is kept for old orders.');
    } else {
      setFeedback('Product deleted from catalog.');
    }
    invalidateAdminCatalog();
  };

  const toggleListingActive = async (listingId: string, currentlyAvailable: boolean) => {
    const next = !currentlyAvailable;
    const { error } = await client.from('listings').update({ is_available: next }).eq('id', listingId);
    setFeedback(error ? error.message : `Storefront item ${next ? 'enabled' : 'disabled'}.`);
    invalidateAdminCatalog();
  };

  const handleCategoryImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCatImg(true);
    const res = await storageProvider.uploadCompressedImage(await removePlainBackground(file), 'catalog');
    setUploadingCatImg(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setCatEdit((current) => (current ? { ...current, image_url: res.value.publicUrl } : current));
  };

  const handleListingImageFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingListingImg(true);
    const res = await storageProvider.uploadCompressedImage(await removePlainBackground(file), 'catalog');
    setUploadingListingImg(false);
    if (!res.ok) {
      setFeedback(res.error.message);
      return;
    }
    setEditListingImageUrl(res.value.publicUrl);
  };

  const saveListingEdit = async (listingId: string) => {
    if (!editListingTitle.trim()) return;
    const pricePaise = Math.max(0, Math.round(Number(editListingPriceInr) * 100));
    const mrpPaise = Math.max(0, Math.round(Number(editListingMrpInr) * 100));
    if (mrpPaise > 0 && pricePaise > mrpPaise) {
      setFeedback('Selling Price cannot be higher than MRP.');
      return;
    }
    const stockQty = Math.max(0, Number.parseInt(editListingStockQty, 10) || 0);
    const { error } = await client
      .from('listings')
      .update({
        title: editListingTitle.trim(),
        category: editListingCategory.trim() || 'General',
        description: editListingDescription.trim() || null,
        unit_label: editListingUnitLabel.trim() || '1 pc',
        mrp_paise: mrpPaise > 0 ? mrpPaise : pricePaise,
        price_paise: pricePaise,
        stock_qty: stockQty,
        image_url: editListingImageUrl?.trim() || null,
        is_available: editListingAvailable,
      })
      .eq('id', listingId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setEditingListingId(null);
    setFeedback('Storefront item updated.');
    invalidateAdminCatalog();
  };

  const deleteListing = async (listingId: string) => {
    const { data, error } = await archiveListing(listingId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(
      !data || data.length === 0
        ? 'You do not have permission to remove this item.'
        : 'Item removed from the store. It is kept for old orders.',
    );
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
    void queryClient.invalidateQueries({ queryKey: ['storefront'] });
  };

  const saveServiceHours = async (e: FormEvent) => {
    e.preventDefault();
    if (serviceStartIst >= serviceEndIst) {
      setFeedback('Opening time must be earlier than closing time.');
      return;
    }
    setSavingHours(true);
    try {
      const { error } = await client.from('platform_settings').upsert([
        { key: 'service_start_ist', value: serviceStartIst, updated_by: user.id },
        { key: 'service_end_ist', value: serviceEndIst, updated_by: user.id },
      ]);
      if (error) {
        setFeedback(error.message);
        return;
      }

      if (syncHubHours) {
        let hubUpdate = client
          .from('shops')
          .update({ opens_at: serviceStartIst, closes_at: serviceEndIst })
          .eq('is_hub', true);
        if (activeTown?.id) {
          hubUpdate = hubUpdate.eq('town_id', activeTown.id);
        }
        const { error: hubErr } = await hubUpdate;
        if (hubErr) {
          setFeedback(`Platform hours saved, but hub hours update failed: ${hubErr.message}`);
          return;
        }
      }

      invalidatePlatformConfigCache();
      await client.rpc('log_audit_event', {
        p_action: 'SERVICE_HOURS_UPDATED',
        p_entity_type: 'platform_setting',
        p_entity_id: `${serviceStartIst}-${serviceEndIst}`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'service-hours'] });
      void queryClient.invalidateQueries({ queryKey: ['hub-shop'] });
      setFeedback(
        `Service hours updated to ${formatServiceHoursRange(serviceStartIst, serviceEndIst)} IST${
          syncHubHours ? (activeTown ? ` (including ${activeTown.name} hub)` : ' (including all hubs)') : ''
        }.`,
      );
    } finally {
      setSavingHours(false);
    }
  };

  const saveRadiusConfig = async (e: FormEvent) => {
    e.preventDefault();
    const radius = Math.max(1000, Number.parseInt(serviceRadiusMeters, 10) || 5000);
    const { error } = await client.from('platform_settings').upsert([
      { key: 'default_serviceability_radius_meters', value: radius, updated_by: user.id },
      { key: 'service_radius_meters', value: radius, updated_by: user.id },
    ]);
    if (!error) {
      invalidatePlatformConfigCache();
      void queryClient.invalidateQueries({ queryKey: ['admin-rules'] });
    }
    setFeedback(error ? error.message : `Default PostGIS serviceability radius updated to ${radius}m.`);
  };

  const togglePaymentMethodSetting = async (key: 'cod_enabled' | 'upi_enabled') => {
    const current = paymentConfigQuery.data?.[key] ?? true;
    const next = !current;
    const { error } = await client.from('platform_settings').upsert({
      key,
      value: next,
      updated_by: user.id,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.rpc('log_audit_event', {
      p_action: `${key.toUpperCase()}_${next ? 'ENABLED' : 'DISABLED'}`,
      p_entity_type: 'platform_setting',
      p_entity_id: key,
    });
    setFeedback(`${key === 'cod_enabled' ? 'Cash on Delivery' : 'UPI Payments'} ${next ? 'enabled' : 'disabled'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'payment-config'] });
  };

  const toggleAutoAssign = async () => {
    const next = !(paymentConfigQuery.data?.auto_assign_enabled ?? false);
    const { error } = await client.from('platform_settings').upsert({
      key: 'auto_assign_enabled',
      value: next,
      updated_by: user.id,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.rpc('log_audit_event', {
      p_action: next ? 'AUTO_ASSIGN_ENABLED' : 'AUTO_ASSIGN_DISABLED',
      p_entity_type: 'platform_setting',
      p_entity_id: 'auto_assign_enabled',
    });
    setFeedback(`Auto-assign ${next ? 'enabled' : 'disabled'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'payment-config'] });
  };

  const resolveAlert = async (alertId: string) => {
    const note = (alertNotes[alertId] ?? '').trim();
    if (note.length < 3) {
      setFeedback('Add a short resolution note before closing the alert.');
      return;
    }
    const { error } = await client.rpc('resolve_ops_alert', {
      p_alert_id: alertId,
      p_note: note,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setAlertNotes((prev) => ({ ...prev, [alertId]: '' }));
    setFeedback('Alert resolved and recorded in the audit log.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'alerts'] });
  };

  const createBanner = async (e: FormEvent) => {
    e.preventDefault();
    const { error } = await client.from('banners').insert({
      town_id: activeTown?.id ?? null,
      title: bannerTitle.trim(),
      image_url: bannerImage.trim(),
      link_url: bannerLink.trim() || null,
      created_by: user.id,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setBannerTitle('');
    setBannerImage('');
    setBannerLink('');
    setFeedback('Banner scheduled.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'banners'] });
  };

  const toggleBanner = async (banner: BannerRow) => {
    const { error } = await client
      .from('banners')
      .update({ is_active: !banner.is_active })
      .eq('id', banner.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'banners'] });
  };

  const removeBanner = async (banner: BannerRow) => {
    const { error } = await client.from('banners').delete().eq('id', banner.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'banners'] });
  };

  const downloadReportCsv = () => {
    const report = reportQuery.data;
    if (!report) {
      return;
    }
    const rows: Array<[string, string | number]> = [
      ['Orders', report.orders_count ?? 0],
      ['Delivered sales (paise)', report.sales_paise ?? 0],
      ['Average order (paise)', report.average_order_paise ?? 0],
      ['Cancellations', report.cancellations ?? 0],
      ['Failed deliveries', report.failed_deliveries ?? 0],
      ['Rider cash expected (paise)', report.rider_cash?.expected_paise ?? 0],
      ['Rider cash handed over (paise)', report.rider_cash?.handed_over_paise ?? 0],
      ['Rider cash shortfall (paise)', report.rider_cash?.shortfall_paise ?? 0],
      ['Stock value (paise)', report.stock_value_paise ?? 0],
    ];
    const csv = ['metric,value', ...rows.map(([k, v]) => `"${k}",${v}`)].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `mana-oori-report-${reportFrom}-to-${reportTo}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const toggleCouponActive = async (coupon: CouponRow) => {
    const next = !coupon.is_active;
    const { error } = await client
      .from('coupons')
      .update({ is_active: next })
      .eq('id', coupon.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(`Coupon ${coupon.code} ${next ? 'activated' : 'deactivated'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'coupons'] });
  };

  const saveCouponEdit = async () => {
    if (!couponEdit) return;
    const patch: Record<string, unknown> = {
      title: couponEdit.title.trim(),
      min_order_paise: Math.max(0, Math.round(Number(couponEdit.min) * 100)),
    };
    if (couponEdit.flat) {
      patch.discount_value = Math.max(100, Math.round(Number(couponEdit.value) * 100));
    }
    const { error } = await client.from('coupons').update(patch).eq('id', couponEdit.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setCouponEdit(null);
    setFeedback('Coupon updated.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'coupons'] });
  };

  const deleteCoupon = async (coupon: CouponRow) => {
    if (!window.confirm(`Delete coupon ${coupon.code}?`)) return;
    const { error } = await client.from('coupons').delete().eq('id', coupon.id);
    if (error) {
      // A coupon already used on orders cannot be removed; switch it off instead.
      await client.from('coupons').update({ is_active: false }).eq('id', coupon.id);
      setFeedback(`${coupon.code} was used on orders, so it was switched off instead of deleted.`);
    } else {
      setFeedback(`Coupon ${coupon.code} deleted.`);
    }
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'coupons'] });
  };

  const tabs: ReadonlyArray<{ id: AdminTab; label: string; icon: typeof ShieldCheck }> = [
    { id: 'overview', label: 'Overview', icon: ShieldCheck },
    { id: 'alerts', label: 'Alerts', icon: BellRing },
    { id: 'services', label: 'Services', icon: Cog },
    { id: 'catalog', label: 'Catalog', icon: FolderTree },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'roles', label: 'Users & Roles', icon: Users },
    { id: 'rules', label: 'Rules & Store', icon: Sliders },
    { id: 'restaurants', label: 'Restaurants', icon: Store },
    { id: 'riders', label: 'Riders', icon: Truck },
    { id: 'money', label: 'Money', icon: Wallet },
    { id: 'issues', label: 'Problems', icon: LifeBuoy },
    { id: 'offers', label: 'Offers', icon: Tag },
    { id: 'coupons', label: 'Coupons', icon: Tag },
    { id: 'platform', label: 'Platform Config', icon: Sliders },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
  ];

  const services = servicesQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="Mana Oori Admin Workspace"
        subtitle="Manage services, RBAC roles, coupons, platform settings & audit trail"
        badgeText="Admin"
      />

      <div className="grid grid-cols-[68px_minmax(0,1fr)] items-start gap-2.5 md:grid-cols-[200px_minmax(0,1fr)] md:gap-4">
        <div
          role="group"
          aria-label="Admin sections"
          className="sticky top-2 flex max-h-[calc(100dvh-1rem)] flex-col gap-1 overflow-y-auto rounded-2xl border border-line bg-white p-1.5"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-[10px] leading-tight font-bold transition md:flex-row md:gap-2.5 md:px-3 md:text-left md:text-xs ${
                  active ? 'bg-cta text-white shadow-xs' : 'text-ink hover:bg-tint'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="min-w-0 break-words">{t.label}</span>
              </button>
            );
          })}
          <Link
            to={`/t/${activeTown?.slug ?? 'makthal'}`}
            className="flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-[10px] leading-tight font-bold text-brand transition hover:bg-tint md:flex-row md:gap-2.5 md:px-3 md:text-left md:text-xs"
          >
            <Store className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">View as a customer</span>
          </Link>
        </div>

        <div className="min-w-0 space-y-4">
      <FeedbackBanner message={feedback} sticky onDismiss={() => setFeedback(null)} />

      {tab === 'overview' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs font-bold text-muted">Enabled Services</p>
            <p className="mt-1 text-2xl font-extrabold text-ink">
              {services.filter((s) => s.is_enabled_globally).length} / {services.length}
            </p>
            <p className="mt-1 text-[11px] text-muted">
              Independently configurable per service &amp; town.
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-4">
            <p className="text-xs font-bold text-muted">Town Moderation &amp; GMV</p>
            <p className="mt-1 text-sm font-bold text-ink">
              {activeTown ? activeTown.name : 'All Launched Towns'}
            </p>
            <Link
              to="/town-admin"
              className="mt-2 inline-block text-xs font-bold text-brand hover:underline"
            >
              Open Town Moderation Console →
            </Link>
          </div>
          <div className="rounded-2xl border border-line bg-tint/70 p-4 sm:col-span-2">
            <p className="text-xs font-bold text-brand">Quality Assurance &amp; E2E Simulation</p>
            <p className="mt-1 text-xs text-ink">
              Execute automated multi-role workflows, DB/RLS integrity checks, geocoding tolerance checks &amp; export QA reports.
            </p>
            <Link
              to="/qa"
              className="mt-2 inline-block rounded-xl bg-cta px-3.5 py-2 text-xs font-bold text-white hover:bg-cta"
            >
              Open Quality Assurance → Workflow Simulation
            </Link>
          </div>
        </div>
      ) : null}

      {tab === 'alerts' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-line bg-white p-3.5">
            <div>
              <h2 className="text-sm font-extrabold text-ink">Operations Alert Centre</h2>
              <p className="text-[11px] text-muted">
                Restaurant SLA breaches, shortages, no-rider legs, failed deliveries, low stock,
                expiring batches and low ratings. Open alerts older than 10 minutes are highlighted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void alertsQuery.refetch()}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${BTN_SECONDARY}`}
            >
              Scan now
            </button>
          </div>

          {alertsQuery.isLoading ? (
            <CardListSkeleton label="Scanning open alerts…" count={3} rows={2} />
          ) : (alertsQuery.data ?? []).length === 0 ? (
            <div className="rounded-2xl border border-line bg-tint/70 p-5 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-brand" />
              <p className="mt-2 text-sm font-bold text-ink">No open alerts</p>
              <p className="text-[11px] text-brand">
                Every restaurant replied, every leg has a rider and stock is healthy.
              </p>
            </div>
          ) : (
            (alertsQuery.data ?? []).map((alert) => {
              const ageMinutes = Math.floor(
                (Date.now() - new Date(alert.created_at).getTime()) / 60000,
              );
              const highlighted = ageMinutes >= 10 && alert.status === 'OPEN';
              const severityClass =
                alert.severity === 'CRITICAL' || alert.severity === 'HIGH'
                  ? 'border-error/30 bg-error-bg/70'
                  : alert.severity === 'MEDIUM'
                    ? 'border-warn-ink/25 bg-warn-bg/70'
                    : 'border-line bg-white';
              return (
                <div
                  key={alert.id}
                  className={`rounded-2xl border p-3.5 space-y-2 ${
                    highlighted ? 'ring-2 ring-error/30' : ''
                  } ${severityClass}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-ink">
                        {alert.severity} • {alert.alert_type.replace(/_/g, ' ')} • {alert.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">{alert.message}</p>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-muted">
                      {ageMinutes < 1 ? 'just now' : `${ageMinutes} min old`}
                    </span>
                  </div>
                  {alert.status === 'OPEN' ? (
                    <div className="flex gap-2">
                      <input
                        value={alertNotes[alert.id] ?? ''}
                        onChange={(e) =>
                          setAlertNotes((prev) => ({ ...prev, [alert.id]: e.target.value }))
                        }
                        placeholder="Resolution note (what did you do?)"
                        className="min-w-0 flex-1 rounded-xl border border-line px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void resolveAlert(alert.id)}
                        className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${BTN_SUBMIT}`}
                      >
                        Resolve
                      </button>
                    </div>
                  ) : (
                    <p className="rounded-lg bg-white/70 px-2.5 py-1.5 text-[11px] text-muted">
                      Resolved: {alert.resolution_note ?? '—'}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : null}

      {tab === 'services' ? (
        <div className="space-y-2.5">
          {servicesQuery.isLoading ? (
            <CardListSkeleton label="Loading services…" count={3} compact />
          ) : null}
          <p className="m-0 text-[11px] text-muted">
            Services are the fixed business lines of the app (grocery, food and so on). You can rename
            them, change the description, or switch them on and off. New services need a code change.
          </p>
          {services.map((s) => (
            <div key={s.id} className="space-y-2 rounded-2xl border border-line bg-white p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-ink">{s.name}</p>
                  <p className="text-[11px] text-muted">{s.description}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSvcEdit({ id: s.id, name: s.name, description: s.description ?? '' })
                    }
                    className="rounded-xl border border-line px-3 py-1.5 text-xs font-bold text-ink"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleService(s)}
                    className={`rounded-xl px-3 py-1.5 text-xs transition ${toggleStatusButtonClass(
                      s.is_enabled_globally,
                    )}`}
                  >
                    {s.is_enabled_globally ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
              {svcEdit?.id === s.id ? (
                <div className="space-y-1.5">
                  <input
                    value={svcEdit.name}
                    onChange={(e) => setSvcEdit({ ...svcEdit, name: e.target.value })}
                    aria-label="Service name"
                    className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                  />
                  <input
                    value={svcEdit.description}
                    onChange={(e) => setSvcEdit({ ...svcEdit, description: e.target.value })}
                    aria-label="Service description"
                    className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void saveServiceEdit()}
                      className="rounded-lg bg-cta px-3 py-1.5 text-xs font-bold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setSvcEdit(null)}
                      className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'catalog' ? (
        <div className="space-y-4">
          {categoriesQuery.isLoading || brandsQuery.isLoading || productsQuery.isLoading || listingsQuery.isLoading ? (
            <LoadingRegion label="Loading catalog…" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {Array.from({ length: 2 }, (_, index) => (
                <div key={index} className="space-y-3 rounded-2xl border border-line bg-white p-4">
                  <Skeleton className="h-4 w-1/3 rounded-full" />
                  <Skeleton className="h-3 w-2/3 rounded-full" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                  <Skeleton className="h-24 w-full rounded-xl" />
                </div>
              ))}
            </LoadingRegion>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-line bg-white p-4">
              <h2 className="text-sm font-extrabold text-ink">Categories</h2>
              <p className="text-[11px] text-muted">Add, edit, enable/disable or delete categories. Changes show in the customer app.</p>
              <form onSubmit={createCategory} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="New category name"
                  className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2 text-xs"
                />
                <select
                  aria-label="Parent category"
                  value={newCategoryParent}
                  onChange={(e) => setNewCategoryParent(e.target.value)}
                  className="max-w-[40%] rounded-xl border border-line px-2 py-2 text-xs"
                >
                  <option value="">Top level</option>
                  {(categoriesQuery.data ?? [])
                    .filter((c) => !c.parent_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        Inside {c.name}
                      </option>
                    ))}
                </select>
                <button type="submit" className={`rounded-xl px-3 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}>
                  Add
                </button>
              </form>
              {moveFrom ? (
                <div role="dialog" aria-label="Move products" className="space-y-2 rounded-xl border border-line bg-white p-3 text-xs">
                  <p className="m-0 font-extrabold text-ink">
                    Move {moveFrom.count} products out of {moveFrom.name}
                  </p>
                  <select
                    aria-label="Move products to"
                    value={moveTo}
                    onChange={(e) => setMoveTo(e.target.value)}
                    className="w-full rounded-lg border border-line px-2.5 py-1.5"
                  >
                    <option value="">Choose a category</option>
                    {(categoriesQuery.data ?? [])
                      .filter((c) => c.id !== moveFrom.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void moveProducts()} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_SUBMIT}`}>
                      Move products
                    </button>
                    <button type="button" onClick={() => setMoveFrom(null)} className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_CANCEL}`}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="space-y-1.5 text-xs">
                {flattenTree(categoriesQuery.data ?? []).map(({ cat: c, depth }) => (
                  <div
                    key={c.id}
                    style={{ marginLeft: depth * 16 }}
                    className="space-y-2 rounded-xl bg-tint px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className={`truncate font-bold ${c.is_active ? 'text-ink' : 'text-muted line-through'}`}>
                          {c.name}
                        </p>
                        <p className="text-[10px] text-muted">
                          {c.slug} · order {c.sort_order} · {categoryCountsQuery.data?.[c.id] ?? 0} products
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setCatEdit(
                              catEdit?.id === c.id
                                ? null
                                : {
                                    id: c.id,
                                    name: c.name,
                                    image_url: c.image_url ?? '',
                                    sort_order: String(c.sort_order),
                                    match_terms: (c.match_terms ?? []).join(', '),
                                  },
                            )
                          }
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${BTN_SECONDARY}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleCategoryActive(c.id, c.is_active)}
                          className={`rounded-lg px-2 py-1 text-[10px] transition ${toggleStatusButtonClass(
                            c.is_active,
                          )}`}
                        >
                          {c.is_active ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteCategory(c.id, c.name)}
                          className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${BTN_DANGER}`}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    {catEdit?.id === c.id ? (
                      <div className="space-y-1.5">
                        <input
                          value={catEdit.name}
                          onChange={(e) => setCatEdit({ ...catEdit, name: e.target.value })}
                          aria-label="Category name"
                          placeholder="Name"
                          className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex items-center gap-2">
                          {catEdit.image_url ? (
                            <img
                              src={catEdit.image_url}
                              alt=""
                              className="h-12 w-12 shrink-0 rounded-lg border border-line bg-white object-cover"
                            />
                          ) : (
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-dashed border-line text-[10px] text-muted">
                              No photo
                            </span>
                          )}
                          <label className="cursor-pointer rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-bold text-brand">
                            {uploadingCatImg ? 'Uploading...' : 'Upload photo'}
                            <input
                              type="file"
                              accept="image/*"
                              aria-label="Category photo"
                              className="hidden"
                              onChange={(e) => void handleCategoryImageFile(e)}
                            />
                          </label>
                          {catEdit.image_url ? (
                            <button
                              type="button"
                              onClick={() => setCatEdit({ ...catEdit, image_url: '' })}
                              className="rounded-lg px-2 py-1.5 text-xs font-bold text-error"
                            >
                              Remove
                            </button>
                          ) : null}
                        </div>
                        <input
                          value={catEdit.sort_order}
                          onChange={(e) => setCatEdit({ ...catEdit, sort_order: e.target.value })}
                          aria-label="Sort order"
                          inputMode="numeric"
                          placeholder="Order (small number shows first)"
                          className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          value={catEdit.match_terms}
                          onChange={(e) => setCatEdit({ ...catEdit, match_terms: e.target.value })}
                          aria-label="Match words"
                          placeholder="Words that put items here: rice, dal, atta"
                          className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void saveCategory()}
                            className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_SUBMIT}`}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setCatEdit(null)}
                            className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_CANCEL}`}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-line bg-white p-4">
              <h2 className="text-sm font-extrabold text-ink">Brands</h2>
              <p className="text-[11px] text-muted">Create, enable/disable, or delete brands.</p>
              <form onSubmit={createBrand} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="New brand name"
                  className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2 text-xs"
                />
                <button type="submit" className={`rounded-xl px-3 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}>
                  Add
                </button>
              </form>
              <div className="space-y-1.5 text-xs">
                {(brandsQuery.data ?? []).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 rounded-xl bg-tint px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-ink">{b.name}</p>
                      <p className="text-[10px] text-muted">{b.slug}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => void toggleBrandActive(b.id, b.is_active)}
                        className={`rounded-lg px-2 py-1 text-[10px] transition ${toggleStatusButtonClass(
                          b.is_active,
                        )}`}
                      >
                        {b.is_active ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteBrand(b.id)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold transition ${BTN_DANGER}`}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-ink">
                  All Products &amp; Items ({(productsQuery.data ?? []).length})
                </h2>
                <p className="text-[11px] text-muted">
                  Edit full product &amp; variant details, go live or pause storefront visibility, or delete catalog items.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search products or SKU..."
                  className="rounded-xl border border-line px-3 py-1.5 text-xs"
                />
                <Link
                  to="/inventory"
                  className="rounded-xl bg-cta px-3 py-1.5 text-xs font-bold text-white"
                >
                  + Add in Inventory
                </Link>
              </div>
            </div>

            <div className="space-y-2">
              {(() => {
                const listingsById = new Map((listingsQuery.data ?? []).map((l) => [l.id, l]));
                return (productsQuery.data ?? [])
                  .filter((p) => {
                    const q = catalogSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.name.toLowerCase().includes(q) ||
                      (p.variants ?? []).some((v) => v.sku.toLowerCase().includes(q))
                    );
                  })
                  .map((p) => {
                    const firstVar = p.variants?.[0];
                    const catObj = Array.isArray(p.category) ? p.category[0] : p.category;
                    const brandObj = Array.isArray(p.brand) ? p.brand[0] : p.brand;
                    const primaryImg =
                      p.images?.find((img) => img.is_primary)?.public_url ??
                      p.images?.[0]?.public_url ??
                      null;
                    const previewUrl = resolveProductImageUrl(
                      p.name,
                      catObj?.name ?? 'General',
                      primaryImg,
                    );
                    const isEditing = editingProdId === p.id && editProdDraft !== null;
                    const linkedListing = p.legacy_listing_id
                      ? (listingsById.get(p.legacy_listing_id) ?? null)
                      : null;
                    const storefrontIssue = getProductStorefrontIssue({
                      product: p,
                      linkedListing,
                      listingsLoading: listingsQuery.isLoading,
                      currentHubId: currentStorefront?.hubId,
                    });
                    return (
                      <div
                        key={p.id}
                        className="space-y-2.5 rounded-xl border border-line bg-tint p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <img
                              src={previewUrl}
                              alt={p.name}
                              className="h-10 w-10 shrink-0 rounded-lg border border-line bg-white object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-extrabold text-ink">
                                  {p.name}{' '}
                                  {firstVar ? (
                                    <span className="font-normal text-muted">
                                      ({firstVar.package_size} • {firstVar.sku})
                                    </span>
                                  ) : null}
                                </p>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    p.is_active ? 'bg-white text-brand' : 'bg-disabled text-muted'
                                  }`}
                                >
                                  {p.is_active ? 'Live' : 'Draft / Disabled'}
                                </span>
                                {storefrontIssue ? (
                                  <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[10px] font-bold text-warn-ink">
                                    {storefrontIssue}
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[11px] text-muted">
                                {catObj?.name ?? 'Uncategorised'}
                                {brandObj?.name ? ` • ${brandObj.name}` : ''} •{' '}
                                {firstVar ? formatPaiseToInr(firstVar.selling_price_paise) : '—'}
                                {(firstVar?.mrp_paise ?? 0) > (firstVar?.selling_price_paise ?? 0)
                                  ? ` (MRP ${formatPaiseToInr(firstVar?.mrp_paise ?? 0)})`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-1.5">
                            {storefrontIssue ? (
                              <button
                                type="button"
                                onClick={() => void publishProductRowToStorefront(p)}
                                className={`rounded-lg px-2.5 py-1 text-[10px] transition ${BTN_ACTION_GOLD}`}
                              >
                                Sync to Storefront
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingProdId(null);
                                  setEditProdDraft(null);
                                } else {
                                  startEditingProduct(p);
                                }
                              }}
                              className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${BTN_SECONDARY}`}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleProductActive(p)}
                              className={`rounded-lg px-2.5 py-1 text-[10px] transition ${toggleStatusButtonClass(
                                p.is_active,
                              )}`}
                            >
                              {p.is_active ? 'Enabled' : 'Disabled'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteProduct(p.id, p.legacy_listing_id)}
                              className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${BTN_DANGER}`}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                        {isEditing && editProdDraft ? (
                          <CatalogProductEditor
                            draft={editProdDraft}
                            onChange={setEditProdDraft}
                            categories={categoriesQuery.data ?? []}
                            brands={brandsQuery.data ?? []}
                            saving={savingProdEdit}
                            onSave={() => void saveProductEdit(p)}
                            onCancel={() => {
                              setEditingProdId(null);
                              setEditProdDraft(null);
                            }}
                          />
                        ) : null}
                      </div>
                    );
                  });
              })()}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-line bg-white p-4">
            <div>
              <h2 className="text-sm font-extrabold text-ink">
                All Storefront Items ({(listingsQuery.data ?? []).length})
              </h2>
              <p className="text-[11px] text-muted">
                All seeded and live grocery/restaurant items visible to customers on Mana Oori.
              </p>
            </div>
            <div className="space-y-2">
              {(listingsQuery.data ?? [])
                .filter((l) => {
                  const q = catalogSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    l.title.toLowerCase().includes(q) ||
                    l.category.toLowerCase().includes(q)
                  );
                })
                .map((l) => {
                  const shopObj = getListingShopMeta(l);
                  const wrongShop =
                    l.listing_type === 'PRODUCT' &&
                    Boolean(currentStorefront?.hubId) &&
                    isListingOffHub(l, currentStorefront?.hubId);
                  const isEditing = editingListingId === l.id;
                  const listingImgPreview = resolveProductImageUrl(
                    l.title,
                    l.category,
                    l.image_url,
                  );
                  const categoryOptions = categoriesQuery.data ?? [];
                  const hasExactCategoryOption = categoryOptions.some(
                    (c) => c.name === editListingCategory,
                  );
                  return (
                    <div
                      key={l.id}
                      className="space-y-2.5 rounded-xl border border-line bg-tint p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <img
                            src={listingImgPreview}
                            alt={l.title}
                            className="h-10 w-10 shrink-0 rounded-lg border border-line bg-white object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-extrabold text-ink">
                                {l.title}{' '}
                                <span className="font-normal text-muted">({l.unit_label})</span>
                              </p>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  l.is_available
                                    ? 'bg-white text-brand'
                                    : 'bg-disabled text-muted'
                                }`}
                              >
                                {l.is_available ? 'Live' : 'Disabled'}
                              </span>
                              {wrongShop ? (
                                <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[10px] font-bold text-warn-ink">
                                  Wrong shop ({shopObj?.name ?? 'Non-hub'})
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-muted">
                              {l.category} • {formatPaiseToInr(l.price_paise)}
                              {(l.mrp_paise ?? 0) > l.price_paise
                                ? ` (MRP ${formatPaiseToInr(l.mrp_paise ?? 0)})`
                                : ''}{' '}
                              • Stock: {l.stock_qty}
                              {shopObj?.name ? ` • ${shopObj.name}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          {wrongShop ? (
                            <button
                              type="button"
                              onClick={() => void moveListingToHub(l.id, l.stock_qty)}
                              className={`rounded-lg px-2.5 py-1 text-[10px] transition ${BTN_ACTION_GOLD}`}
                            >
                              Move to Hub
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingListingId(null);
                              } else {
                                setEditingListingId(l.id);
                                setEditListingTitle(l.title);
                                setEditListingCategory(l.category);
                                setEditListingDescription(l.description ?? '');
                                setEditListingUnitLabel(l.unit_label);
                                setEditListingMrpInr(
                                  String((l.mrp_paise ?? l.price_paise ?? 0) / 100),
                                );
                                setEditListingPriceInr(String((l.price_paise ?? 0) / 100));
                                setEditListingStockQty(String(l.stock_qty ?? 0));
                                setEditListingImageUrl(l.image_url ?? null);
                                setEditListingAvailable(l.is_available);
                              }
                            }}
                            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${BTN_SECONDARY}`}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleListingActive(l.id, l.is_available)}
                            className={`rounded-lg px-2.5 py-1 text-[10px] transition ${toggleStatusButtonClass(
                              l.is_available,
                            )}`}
                          >
                            {l.is_available ? 'Enabled' : 'Disabled'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteListing(l.id)}
                            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${BTN_DANGER}`}
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2.5 rounded-xl border border-brand/30 bg-bg/60 p-3 text-xs">
                          <div className="flex items-center justify-between border-b border-line pb-1.5">
                            <span className="text-[11px] font-extrabold uppercase tracking-wide text-brand">
                              Edit Storefront Item
                            </span>
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-ink">
                              <input
                                type="checkbox"
                                checked={editListingAvailable}
                                onChange={(e) => setEditListingAvailable(e.target.checked)}
                                className="h-3.5 w-3.5 accent-brand"
                              />
                              Available on Storefront
                            </label>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <label className="space-y-1">
                              <span className="block text-[11px] font-bold text-ink">Title</span>
                              <input
                                type="text"
                                value={editListingTitle}
                                onChange={(e) => setEditListingTitle(e.target.value)}
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] font-bold text-ink">Category</span>
                              <select
                                value={editListingCategory}
                                onChange={(e) => setEditListingCategory(e.target.value)}
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-semibold"
                              >
                                {!hasExactCategoryOption && editListingCategory ? (
                                  <option value={editListingCategory}>{editListingCategory}</option>
                                ) : null}
                                {categoryOptions.map((c) => (
                                  <option key={c.id} value={c.name}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] font-bold text-ink">
                                Pack Size / Unit
                              </span>
                              <input
                                type="text"
                                value={editListingUnitLabel}
                                onChange={(e) => setEditListingUnitLabel(e.target.value)}
                                placeholder="e.g. 500 g, 1 L, 1 pc"
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] font-bold text-ink">
                                Stock Qty
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={editListingStockQty}
                                onChange={(e) => setEditListingStockQty(e.target.value)}
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] font-bold text-ink">MRP (₹)</span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={editListingMrpInr}
                                onChange={(e) => setEditListingMrpInr(e.target.value)}
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] font-bold text-ink">
                                Selling Price (₹)
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={editListingPriceInr}
                                onChange={(e) => setEditListingPriceInr(e.target.value)}
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="space-y-1 sm:col-span-2">
                              <span className="block text-[11px] font-bold text-ink">
                                Description
                              </span>
                              <textarea
                                rows={2}
                                value={editListingDescription}
                                onChange={(e) => setEditListingDescription(e.target.value)}
                                placeholder="Item description"
                                className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white p-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-line bg-bg px-2.5 py-1.5 text-[11px] font-semibold text-ink">
                              <ImagePlus className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                              <span>{uploadingListingImg ? 'Uploading...' : 'Upload Photo'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => void handleListingImageFile(e)}
                                className="hidden"
                              />
                            </label>
                            <input
                              type="url"
                              value={editListingImageUrl ?? ''}
                              onChange={(e) => setEditListingImageUrl(e.target.value || null)}
                              placeholder="Or paste image URL"
                              className="min-w-44 flex-1 rounded-lg border border-line px-2.5 py-1.5 text-xs"
                            />
                            {editListingImageUrl ? (
                              <button
                                type="button"
                                onClick={() => setEditListingImageUrl(null)}
                                className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${BTN_DANGER}`}
                              >
                                Remove
                              </button>
                            ) : null}
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void saveListingEdit(l.id)}
                              className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_SUBMIT}`}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingListingId(null)}
                              className={`rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${BTN_CANCEL}`}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'orders' ? <AdminOrderDesk /> : null}

      {tab === 'platform' ? (
        <div className="space-y-3">
          {paymentConfigQuery.isLoading || bannersQuery.isLoading ? (
            <LoadingRegion label="Loading platform settings…" className="space-y-3">
              <Skeleton className="h-44 w-full rounded-2xl" />
              <Skeleton className="h-28 w-full rounded-2xl" />
            </LoadingRegion>
          ) : null}
          <form onSubmit={saveServiceHours} className="space-y-3 rounded-2xl border border-line bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-ink">Storefront &amp; Service Hours (IST)</h2>
                <p className="text-[11px] text-muted">
                  Controls order acceptance window and the hours badge shown across customer screens.
                </p>
              </div>
              <span className="rounded-full bg-gold px-3 py-1 text-xs font-extrabold text-ink">
                Preview: {formatServiceHoursRange(serviceStartIst, serviceEndIst)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Opening time (IST)</span>
                <input
                  type="time"
                  required
                  disabled={(!capabilities.roles.includes('SUPER_ADMIN') && !capabilities.roles.includes('ADMIN')) || savingHours}
                  value={serviceStartIst}
                  onChange={(e) => setServiceStartIst(e.target.value)}
                  className="w-full rounded-xl border border-line px-3 py-2 text-xs disabled:bg-tint"
                />
              </label>
              <label className="space-y-1 text-xs font-bold text-ink">
                <span>Closing time (IST)</span>
                <input
                  type="time"
                  required
                  disabled={(!capabilities.roles.includes('SUPER_ADMIN') && !capabilities.roles.includes('ADMIN')) || savingHours}
                  value={serviceEndIst}
                  onChange={(e) => setServiceEndIst(e.target.value)}
                  className="w-full rounded-xl border border-line px-3 py-2 text-xs disabled:bg-tint"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-ink">
              <input
                type="checkbox"
                checked={syncHubHours}
                onChange={(e) => setSyncHubHours(e.target.checked)}
                disabled={!capabilities.roles.includes('SUPER_ADMIN') && !capabilities.roles.includes('ADMIN')}
              />
              <span>
                Also update {activeTown ? `${activeTown.name} hub` : 'all town hubs'} opening/closing hours
              </span>
            </label>
            <button
              type="submit"
              disabled={(!capabilities.roles.includes('SUPER_ADMIN') && !capabilities.roles.includes('ADMIN')) || savingHours}
              className="rounded-xl bg-cta px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              {savingHours ? 'Saving hours…' : 'Save Service Hours'}
            </button>
          </form>

          <form onSubmit={saveRadiusConfig} className="space-y-3 rounded-2xl border border-line bg-white p-4">
            <h2 className="text-sm font-extrabold text-ink">PostGIS Serviceability &amp; Platform Config</h2>
            <p className="text-[11px] text-muted">
              Configure the default <code>ST_DWithin</code> delivery radius (10 km = 10000 m).{' '}
              {capabilities.roles.includes('SUPER_ADMIN')
                ? 'Super Admin config enabled.'
                : 'System config edits require SUPER_ADMIN role.'}
            </p>
            <div className="flex gap-2">
              <input
                type="number"
                min="1000"
                step="500"
                disabled={!capabilities.roles.includes('SUPER_ADMIN')}
                value={serviceRadiusMeters}
                onChange={(e) => setServiceRadiusMeters(e.target.value)}
                className="rounded-xl border border-line px-3 py-2 text-xs disabled:bg-tint"
              />
              <button
                type="submit"
                disabled={!capabilities.roles.includes('SUPER_ADMIN')}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
              >
                Save Radius (m)
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-line bg-white p-4 space-y-2.5">
            <h3 className="text-sm font-extrabold text-ink">Payment Methods Enable / Disable</h3>
            <div className="flex items-center justify-between rounded-xl border border-line bg-tint p-3">
              <div>
                <p className="text-xs font-bold text-ink">Cash on Delivery (COD)</p>
                <p className="text-[11px] text-muted">Prevent new COD checkout orders when disabled (existing orders untouched).</p>
              </div>
              <button
                type="button"
                onClick={() => void togglePaymentMethodSetting('cod_enabled')}
                className={`rounded-xl px-3 py-1.5 text-xs transition ${toggleStatusButtonClass(
                  paymentConfigQuery.data?.cod_enabled !== false,
                )}`}
              >
                {paymentConfigQuery.data?.cod_enabled !== false ? 'COD Enabled' : 'COD Disabled'}
              </button>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-line bg-tint p-3">
              <div>
                <p className="text-xs font-bold text-ink">UPI Deep Link &amp; QR Payments</p>
                <p className="text-[11px] text-muted">Controls customer UPI intent and QR initiation options.</p>
              </div>
              <button
                type="button"
                onClick={() => void togglePaymentMethodSetting('upi_enabled')}
                className={`rounded-xl px-3 py-1.5 text-xs transition ${toggleStatusButtonClass(
                  paymentConfigQuery.data?.upi_enabled !== false,
                )}`}
              >
                {paymentConfigQuery.data?.upi_enabled !== false ? 'UPI Enabled' : 'UPI Disabled'}
              </button>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-line bg-tint p-3">
              <div>
                <p className="text-xs font-bold text-ink">Automatic Rider Assignment</p>
                <p className="text-[11px] text-muted">
                  When on, ready legs are offered to the free rider with the fewest active deliveries.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void toggleAutoAssign()}
                disabled={!capabilities.roles.includes('SUPER_ADMIN') && !capabilities.roles.includes('ADMIN')}
                className={`rounded-xl px-3 py-1.5 text-xs transition ${toggleStatusButtonClass(
                  Boolean(paymentConfigQuery.data?.auto_assign_enabled),
                )}`}
              >
                {paymentConfigQuery.data?.auto_assign_enabled ? 'Auto-assign On' : 'Auto-assign Off'}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-white p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-ink">Old home banners</h3>
            <p className="text-[11px] text-muted">
              These old banners no longer show to customers. Create banners in the Offers tab instead.
            </p>
            <form onSubmit={createBanner} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                required
                value={bannerTitle}
                onChange={(e) => setBannerTitle(e.target.value)}
                placeholder="Banner title"
                className="rounded-xl border border-line px-3 py-2 text-xs"
              />
              <input
                required
                value={bannerImage}
                onChange={(e) => setBannerImage(e.target.value)}
                placeholder="Image URL"
                className="rounded-xl border border-line px-3 py-2 text-xs"
              />
              <input
                value={bannerLink}
                onChange={(e) => setBannerLink(e.target.value)}
                placeholder="Link (optional)"
                className="rounded-xl border border-line px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
              >
                <ImagePlus className="h-3.5 w-3.5" /> Schedule
              </button>
            </form>
            <div className="space-y-2">
              {(bannersQuery.data ?? []).map((banner) => (
                <div
                  key={banner.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-tint p-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink">{banner.title}</p>
                    <p className="text-[10px] text-muted">
                      {new Date(banner.starts_at).toLocaleDateString('en-IN')} →{' '}
                      {banner.ends_at ? new Date(banner.ends_at).toLocaleDateString('en-IN') : 'open'}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleBanner(banner)}
                      className={`rounded-lg px-2 py-1 text-[10px] transition ${toggleStatusButtonClass(
                        banner.is_active,
                      )}`}
                    >
                      {banner.is_active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeBanner(banner)}
                      aria-label={`Delete ${banner.title}`}
                      className={`rounded-lg p-1 transition ${BTN_DANGER}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'roles' ? (
        <div className="space-y-3">
          {usersQuery.isLoading || rolesQuery.isLoading || assignmentsQuery.isLoading ? (
            <LoadingRegion label="Loading users and roles…" className="space-y-2.5">
              <Skeleton className="h-44 w-full rounded-2xl" />
              <div className="space-y-2">
                {Array.from({ length: 3 }, (_, index) => (
                  <Skeleton key={index} className="h-14 w-full rounded-2xl" />
                ))}
              </div>
            </LoadingRegion>
          ) : null}
          <div className="rounded-2xl border border-line bg-white p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-ink">Assign Staff / Multi-Role Access</h2>
            <form onSubmit={assignRole} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                required
                className="rounded-xl border border-line px-3 py-2 text-xs"
              >
                <option value="">Select User</option>
                {(usersQuery.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name || u.phone || u.id.slice(0, 8)}
                  </option>
                ))}
              </select>
              <select
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                required
                className="rounded-xl border border-line px-3 py-2 text-xs"
              >
                <option value="">Select Role</option>
                {(rolesQuery.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} — {r.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className={`inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
              >
                <Plus className="h-3.5 w-3.5" />
                Assign Role
              </button>
            </form>
          </div>

          <div className="space-y-1.5">
            {(assignmentsQuery.data ?? []).map((a) => {
              const roleObj = Array.isArray(a.role) ? a.role[0] : a.role;
              const profileObj = Array.isArray(a.profile) ? a.profile[0] : a.profile;
              const matchedUser = (usersQuery.data ?? []).find((u) => u.id === a.user_id);
              const userLabel =
                profileObj?.full_name ||
                matchedUser?.full_name ||
                profileObj?.phone ||
                matchedUser?.phone ||
                `User #${a.user_id.slice(0, 8)}`;
              return (
                <div
                  key={a.id}
                  className="flex items-center justify-between rounded-2xl border border-line bg-white px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-ink">{roleObj?.code ?? 'ROLE'}</p>
                    <p className="text-[11px] text-muted">{userLabel}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void revokeRole(a.id)}
                    className={`rounded-xl px-3 py-1 text-[11px] font-bold transition ${BTN_DANGER}`}
                  >
                    Revoke
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {tab === 'restaurants' ? <RestaurantsPanel townId={activeTown?.id ?? null} /> : null}
      {tab === 'riders' ? <RidersPanel townId={activeTown?.id ?? null} /> : null}
      {tab === 'money' ? <MoneyPanel /> : null}
      {tab === 'issues' ? <IssuesPanel /> : null}

      {tab === 'rules' ? (
        <>
          <RulesPanel townId={activeTown?.id ?? null} />
          <HomeVisualsPanel />
        </>
      ) : null}

      {tab === 'offers' ? <AdminOffersPanel townId={activeTown?.id ?? null} /> : null}

      {tab === 'coupons' ? (
        <div className="space-y-3">
          <form
            onSubmit={createCoupon}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-line bg-white p-4 sm:grid-cols-5"
          >
            <input
              type="text"
              required
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Code"
              className="rounded-xl border border-line px-3 py-2 text-xs uppercase"
            />
            <input
              type="text"
              required
              value={couponTitle}
              onChange={(e) => setCouponTitle(e.target.value)}
              placeholder="Title"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="1"
              required
              value={couponValue}
              onChange={(e) => setCouponValue(e.target.value)}
              placeholder="Flat ₹"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              required
              value={couponMin}
              onChange={(e) => setCouponMin(e.target.value)}
              placeholder="Min order ₹"
              className="rounded-xl border border-line px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className={`rounded-xl px-3 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
            >
              Create Coupon
            </button>
          </form>
          <div className="space-y-2">
            {couponsQuery.isLoading ? (
              <CardListSkeleton label="Loading coupons…" count={3} compact />
            ) : null}
            {(couponsQuery.data ?? []).map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between rounded-2xl border border-line bg-white p-3"
              >
                <div>
                  <p className="text-xs font-extrabold text-ink">
                    {c.code} — {c.title}
                  </p>
                  <p className="text-[11px] text-muted">
                    Min order {formatPaiseToInr(c.min_order_paise)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void toggleCouponActive(c)}
                    className={`rounded-full px-2.5 py-1 text-[10px] transition ${toggleStatusButtonClass(
                      c.is_active,
                    )}`}
                  >
                    {c.is_active ? 'Active' : 'Inactive'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCouponEdit({
                        id: c.id,
                        title: c.title,
                        value: String(c.discount_value / 100),
                        min: String(c.min_order_paise / 100),
                        flat: c.discount_type === 'FLAT_PAISE',
                      })
                    }
                    className="rounded-full border border-line px-2.5 py-1 text-[10px] font-bold text-ink"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteCoupon(c)}
                    className="rounded-full border border-error/30 bg-error-bg px-2.5 py-1 text-[10px] font-bold text-error"
                  >
                    Delete
                  </button>
                </div>
                {couponEdit?.id === c.id ? (
                  <div className="mt-2 grid w-full grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-4">
                    <input
                      type="text"
                      value={couponEdit.title}
                      onChange={(e) => setCouponEdit({ ...couponEdit, title: e.target.value })}
                      placeholder="Title"
                      className="rounded-xl border border-line px-3 py-2 text-xs"
                    />
                    {couponEdit.flat ? (
                      <input
                        type="number"
                        min="1"
                        value={couponEdit.value}
                        onChange={(e) => setCouponEdit({ ...couponEdit, value: e.target.value })}
                        placeholder="Flat ₹"
                        className="rounded-xl border border-line px-3 py-2 text-xs"
                      />
                    ) : null}
                    <input
                      type="number"
                      min="0"
                      value={couponEdit.min}
                      onChange={(e) => setCouponEdit({ ...couponEdit, min: e.target.value })}
                      placeholder="Min order ₹"
                      className="rounded-xl border border-line px-3 py-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void saveCouponEdit()}
                        className={`rounded-xl px-3 py-2 text-xs font-bold ${BTN_SUBMIT}`}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setCouponEdit(null)}
                        className="rounded-xl px-3 py-2 text-xs font-bold text-muted"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'reports' ? (
        <div className="space-y-3">
          {reportQuery.isLoading ? (
            <StatCardsSkeleton label="Loading business report…" />
          ) : null}
          <div className="rounded-2xl border border-line bg-white p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-ink">Business Report</h2>
            <div className="flex gap-2">
              {([['Today', 0], ['Last 7 days', 6], ['Last 30 days', 29]] as const).map(([label, back]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    const to = todayIst();
                    setReportTo(to);
                    setReportFrom(new Date(new Date(`${to}T00:00:00Z`).getTime() - back * 86400000).toISOString().slice(0, 10));
                    void reportQuery.refetch();
                    void dailyQuery.refetch();
                  }}
                  className="rounded-lg bg-tint px-3 py-1.5 text-[11px] font-bold text-brand"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[11px] font-bold text-muted">
                From
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className="mt-1 block rounded-xl border border-line px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="text-[11px] font-bold text-muted">
                To
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className="mt-1 block rounded-xl border border-line px-2.5 py-1.5 text-xs"
                />
              </label>
              <button
                type="button"
                onClick={() => void reportQuery.refetch()}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${BTN_SUBMIT}`}
              >
                Run report
              </button>
              <button
                type="button"
                onClick={downloadReportCsv}
                disabled={!reportQuery.data}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${BTN_SECONDARY}`}
              >
                Export CSV
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              ['Orders', String(reportQuery.data?.orders_count ?? 0)],
              ['Delivered sales', formatPaiseToInr(reportQuery.data?.sales_paise ?? 0)],
              ['Avg order', formatPaiseToInr(reportQuery.data?.average_order_paise ?? 0)],
              ['Cancellations', String(reportQuery.data?.cancellations ?? 0)],
              ['Failed deliveries', String(reportQuery.data?.failed_deliveries ?? 0)],
              ['Rider shortfall', formatPaiseToInr(reportQuery.data?.rider_cash?.shortfall_paise ?? 0)],
              ['Stock value', formatPaiseToInr(reportQuery.data?.stock_value_paise ?? 0)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-line bg-white p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</p>
                <p className="mt-1 text-sm font-extrabold text-ink">{value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-line bg-white p-3.5">
            <h3 className="text-xs font-extrabold text-ink">Day by day</h3>
            <table className="mt-2 w-full text-left text-[11px] text-ink">
              <thead>
                <tr className="text-muted">
                  <th className="py-1">Date</th>
                  <th>Orders</th>
                  <th>Delivered</th>
                  <th>Cancelled</th>
                  <th className="text-right">Sales</th>
                </tr>
              </thead>
              <tbody>
                {(dailyQuery.data ?? []).map((d) => (
                  <tr key={d.day} className="border-t border-line">
                    <td className="py-1">{d.day}</td>
                    <td>{d.orders_count}</td>
                    <td>{d.delivered_count}</td>
                    <td>{d.cancelled_count}</td>
                    <td className="text-right font-bold">{formatPaiseToInr(d.sales_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {dailyQuery.error ? <p className="m-0 mt-2 text-[11px] font-bold text-error">Could not load day by day totals. Pick at most 92 days.</p> : null}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-2xl border border-line bg-white p-3.5">
              <h3 className="text-xs font-extrabold text-ink">Top products</h3>
              <ul className="mt-2 space-y-1.5">
                {(reportQuery.data?.top_products ?? []).map((p) => (
                  <li key={p.title} className="flex justify-between text-[11px] text-ink">
                    <span className="truncate">{p.title}</span>
                    <span className="font-bold">{formatPaiseToInr(p.sales_paise)}</span>
                  </li>
                ))}
                {(reportQuery.data?.top_products ?? []).length === 0 ? (
                  <li className="text-[11px] text-muted">No delivered orders in this range.</li>
                ) : null}
              </ul>
            </div>
            <div className="rounded-2xl border border-line bg-white p-3.5">
              <h3 className="text-xs font-extrabold text-ink">Bottom products</h3>
              <ul className="mt-2 space-y-1.5">
                {(reportQuery.data?.bottom_products ?? []).map((p) => (
                  <li key={p.title} className="flex justify-between text-[11px] text-ink">
                    <span className="truncate">{p.title}</span>
                    <span className="font-bold">{formatPaiseToInr(p.sales_paise)}</span>
                  </li>
                ))}
                {(reportQuery.data?.bottom_products ?? []).length === 0 ? (
                  <li className="text-[11px] text-muted">Nothing to show yet.</li>
                ) : null}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'audit' ? (
        <div className="space-y-2">
          {auditQuery.isLoading ? (
            <CardListSkeleton label="Loading audit logs…" count={4} compact />
          ) : null}
          {(auditQuery.data ?? []).map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between rounded-2xl border border-line bg-white p-3 text-xs"
            >
              <div>
                <p className="font-bold text-ink">{a.action}</p>
                <p className="text-[11px] text-muted">
                  {a.entity_type} {a.entity_id ? `• ${a.entity_id}` : ''}
                </p>
              </div>
              <span className="text-[10px] text-muted/60">
                {new Date(a.created_at).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      ) : null}
        </div>
      </div>
    </div>
  );
}
