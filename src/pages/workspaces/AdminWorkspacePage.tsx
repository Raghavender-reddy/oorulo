import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Cog,
  FolderTree,
  Package,
  Plus,
  ShieldCheck,
  Sliders,
  Tag,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { OrderStatus } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type AdminTab = 'overview' | 'services' | 'catalog' | 'orders' | 'roles' | 'coupons' | 'platform' | 'audit';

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

export function AdminWorkspacePage() {
  const { user, capabilities } = useAuth();
  const { activeTown } = useTownContext();
  const client = getSupabaseClient();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponTitle, setCouponTitle] = useState('');
  const [couponValue, setCouponValue] = useState('50');
  const [brandName, setBrandName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [editProdPriceInr, setEditProdPriceInr] = useState('');
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [editListingTitle, setEditListingTitle] = useState('');
  const [editListingCategory, setEditListingCategory] = useState('');
  const [editListingPriceInr, setEditListingPriceInr] = useState('');
  const [serviceRadiusMeters, setServiceRadiusMeters] = useState('10000');

  const ordersQuery = useQuery({
    queryKey: ['admin-ws', 'orders'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'orders'),
    queryFn: async () => {
      const { data, error } = await client
        .from('orders')
        .select('id, order_number, status, payment_method, payment_status, total_paise, created_at')
        .order('created_at', { ascending: false })
        .limit(40);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        order_number: string;
        status: string;
        payment_method: string;
        payment_status: string;
        total_paise: number;
        created_at: string;
      }>;
    },
  });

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
      const { data, error } = await client.from('categories').select('id, name, slug, is_active').order('sort_order');
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string; slug: string; is_active: boolean }>;
    },
  });

  const productsQuery = useQuery({
    queryKey: ['admin-ws', 'products'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client
        .from('products')
        .select(
          'id, name, slug, is_active, legacy_listing_id, category:categories(name), variants:product_variants(id, sku, package_size, selling_price_paise, is_active)',
        )
        .order('created_at', { ascending: false })
        .limit(80);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        name: string;
        slug: string;
        is_active: boolean;
        legacy_listing_id: string | null;
        category?: { name?: string } | Array<{ name?: string }> | null;
        variants?: Array<{
          id: string;
          sku: string;
          package_size: string;
          selling_price_paise: number;
          is_active: boolean;
        }>;
      }>;
    },
  });

  const listingsQuery = useQuery({
    queryKey: ['admin-ws', 'listings'],
    enabled: Boolean(user && capabilities.isAdmin && tab === 'catalog'),
    queryFn: async () => {
      const { data, error } = await client
        .from('listings')
        .select('id, title, category, price_paise, unit_label, stock_qty, is_available, shop:shops(name)')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(120);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        title: string;
        category: string;
        price_paise: number;
        unit_label: string;
        stock_qty: number;
        is_available: boolean;
        shop?: { name?: string } | Array<{ name?: string }> | null;
      }>;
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
        .limit(50);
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
        .select('id, user_id, is_active, role:roles(code, name)')
        .eq('is_active', true)
        .limit(100);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        user_id: string;
        is_active: boolean;
        role?: { code?: string; name?: string } | Array<{ code?: string; name?: string }> | null;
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
        .in('key', ['cod_enabled', 'upi_enabled']);
      const map: Record<string, boolean> = { cod_enabled: true, upi_enabled: true };
      for (const row of (data ?? []) as Array<{ key: string; value: unknown }>) {
        if (typeof row.value === 'boolean') map[row.key] = row.value;
      }
      return map;
    },
  });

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

  if (!user || !capabilities.isAdmin) {
    return <WorkspaceUnauthorized workspaceName="OoruLo Admin Workspace" />;
  }

  const toggleService = async (service: ServiceRow) => {
    setFeedback(null);
    const { error } = await client
      .from('services')
      .update({ is_enabled_globally: !service.is_enabled_globally })
      .eq('id', service.id);
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.rpc('log_audit_event', {
      p_action: service.is_enabled_globally ? 'DISABLE_SERVICE' : 'ENABLE_SERVICE',
      p_entity_type: 'service',
      p_entity_id: service.slug,
      p_town_id: activeTown?.id ?? null,
    });
    setFeedback(`${service.name} ${service.is_enabled_globally ? 'disabled' : 'enabled'}.`);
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
      min_order_paise: 19900,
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

  const createCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) return;
    const slug = categoryName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { error } = await client.from('categories').insert({ name: categoryName.trim(), slug, is_active: true });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setCategoryName('');
    setFeedback('Category added.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'categories'] });
  };

  const toggleCategoryActive = async (id: string, currentlyActive: boolean) => {
    const { error } = await client.from('categories').update({ is_active: !currentlyActive }).eq('id', id);
    setFeedback(error ? error.message : `Category ${currentlyActive ? 'disabled' : 'enabled'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'categories'] });
  };

  const deleteCategory = async (id: string) => {
    const { error } = await client.from('categories').delete().eq('id', id);
    setFeedback(error ? error.message : 'Category deleted.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'categories'] });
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

  const toggleProductActive = async (
    prodId: string,
    currentlyActive: boolean,
    legacyListingId: string | null,
  ) => {
    const next = !currentlyActive;
    const { error } = await client.from('products').update({ is_active: next }).eq('id', prodId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    await client.from('product_variants').update({ is_active: next }).eq('product_id', prodId);
    if (legacyListingId) {
      await client.from('listings').update({ is_available: next }).eq('id', legacyListingId);
    }
    setFeedback(`Product ${next ? 'enabled' : 'disabled'} across catalog & storefront.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'products'] });
  };

  const saveProductEdit = async (
    prodId: string,
    firstVariantId: string | undefined,
    legacyListingId: string | null,
  ) => {
    if (!editProdName.trim()) return;
    const pricePaise = Math.max(0, Math.round(Number(editProdPriceInr) * 100));
    const { error } = await client
      .from('products')
      .update({ name: editProdName.trim() })
      .eq('id', prodId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    if (firstVariantId && Number.isFinite(pricePaise)) {
      await client
        .from('product_variants')
        .update({ selling_price_paise: pricePaise })
        .eq('id', firstVariantId);
    }
    if (legacyListingId) {
      await client
        .from('listings')
        .update({
          title: editProdName.trim(),
          ...(Number.isFinite(pricePaise) ? { price_paise: pricePaise } : {}),
        })
        .eq('id', legacyListingId);
    }
    setEditingProdId(null);
    setFeedback('Product updated across catalog & storefront.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'products'] });
  };

  const deleteProduct = async (prodId: string, legacyListingId: string | null) => {
    if (legacyListingId) {
      await client.from('listings').delete().eq('id', legacyListingId);
    }
    const { error } = await client.from('products').delete().eq('id', prodId);
    setFeedback(error ? error.message : 'Product deleted from catalog.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'products'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
  };

  const toggleListingActive = async (listingId: string, currentlyAvailable: boolean) => {
    const next = !currentlyAvailable;
    const { error } = await client.from('listings').update({ is_available: next }).eq('id', listingId);
    setFeedback(error ? error.message : `Storefront item ${next ? 'enabled' : 'disabled'}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
  };

  const saveListingEdit = async (listingId: string) => {
    if (!editListingTitle.trim()) return;
    const pricePaise = Math.max(0, Math.round(Number(editListingPriceInr) * 100));
    const { error } = await client
      .from('listings')
      .update({
        title: editListingTitle.trim(),
        category: editListingCategory.trim() || 'Grocery Essentials',
        price_paise: pricePaise,
      })
      .eq('id', listingId);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setEditingListingId(null);
    setFeedback('Storefront item updated.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
  };

  const deleteListing = async (listingId: string) => {
    const { error } = await client.from('listings').delete().eq('id', listingId);
    setFeedback(error ? error.message : 'Storefront item deleted.');
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'listings'] });
  };

  const saveRadiusConfig = async (e: FormEvent) => {
    e.preventDefault();
    const radius = Math.max(1000, Number.parseInt(serviceRadiusMeters, 10) || 10000);
    const { error } = await client.from('platform_settings').upsert({
      key: 'default_serviceability_radius_meters',
      value: radius,
      updated_by: user.id,
    });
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

  const transitionAdminOrder = async (orderId: string, toStatus: OrderStatus) => {
    const { error } = await client.rpc('transition_order_status', {
      p_order_id: orderId,
      p_to_status: toStatus,
      p_reason: `Operations workspace moved order to ${toStatus}`,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setFeedback(`Order moved to ${toStatus}.`);
    void queryClient.invalidateQueries({ queryKey: ['admin-ws', 'orders'] });
  };

  const tabs: ReadonlyArray<{ id: AdminTab; label: string; icon: typeof ShieldCheck }> = [
    { id: 'overview', label: 'Overview', icon: ShieldCheck },
    { id: 'services', label: 'Services', icon: Cog },
    { id: 'catalog', label: 'Catalog', icon: FolderTree },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'roles', label: 'Users & Roles', icon: Users },
    { id: 'coupons', label: 'Coupons', icon: Tag },
    { id: 'platform', label: 'Platform Config', icon: Sliders },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
  ];

  const services = servicesQuery.data ?? [];

  return (
    <div className="space-y-4 pb-8">
      <WorkspaceHeader
        title="OoruLo Admin Workspace"
        subtitle="Manage services, RBAC roles, coupons, platform settings & audit trail"
        badgeText="Admin"
      />

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {feedback ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </p>
      ) : null}

      {tab === 'overview' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold text-slate-500">Enabled Services</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {services.filter((s) => s.is_enabled_globally).length} / {services.length}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Independently configurable per service &amp; town.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-bold text-slate-500">Town Moderation &amp; GMV</p>
            <p className="mt-1 text-sm font-bold text-slate-900">
              {activeTown ? activeTown.name : 'All Launched Towns'}
            </p>
            <Link
              to="/town-admin"
              className="mt-2 inline-block text-xs font-bold text-emerald-700 hover:underline"
            >
              Open Town Moderation Console →
            </Link>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:col-span-2">
            <p className="text-xs font-bold text-emerald-800">Quality Assurance &amp; E2E Simulation</p>
            <p className="mt-1 text-xs text-slate-700">
              Execute automated multi-role workflows, DB/RLS integrity checks, geocoding tolerance checks &amp; export QA reports.
            </p>
            <Link
              to="/qa"
              className="mt-2 inline-block rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
            >
              Open Quality Assurance → Workflow Simulation
            </Link>
          </div>
        </div>
      ) : null}

      {tab === 'services' ? (
        <div className="space-y-2.5">
          {services.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900">{s.name}</p>
                <p className="text-[11px] text-slate-500">{s.description}</p>
              </div>
              <button
                type="button"
                onClick={() => void toggleService(s)}
                className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold ${
                  s.is_enabled_globally
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {s.is_enabled_globally ? 'Enabled' : 'Disabled'}
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'catalog' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-extrabold text-slate-900">Categories</h2>
              <p className="text-[11px] text-slate-500">Create, enable/disable, or delete categories.</p>
              <form onSubmit={createCategory} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="New category name"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <button type="submit" className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">
                  Add
                </button>
              </form>
              <div className="space-y-1.5 text-xs">
                {(categoriesQuery.data ?? []).map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-800">{c.name}</p>
                      <p className="text-[10px] text-slate-500">{c.slug}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => void toggleCategoryActive(c.id, c.is_active)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                          c.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {c.is_active ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteCategory(c.id)}
                        className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-extrabold text-slate-900">Brands</h2>
              <p className="text-[11px] text-slate-500">Create, enable/disable, or delete brands.</p>
              <form onSubmit={createBrand} className="flex gap-2">
                <input
                  type="text"
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="New brand name"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
                <button type="submit" className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">
                  Add
                </button>
              </form>
              <div className="space-y-1.5 text-xs">
                {(brandsQuery.data ?? []).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-800">{b.name}</p>
                      <p className="text-[10px] text-slate-500">{b.slug}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => void toggleBrandActive(b.id, b.is_active)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                          b.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {b.is_active ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteBrand(b.id)}
                        className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  All Products &amp; Items ({(productsQuery.data ?? []).length})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Edit name/price, enable or disable storefront visibility, or delete catalog items.
                </p>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search products or SKU..."
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
                />
                <Link
                  to="/inventory"
                  className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  + Add in Inventory
                </Link>
              </div>
            </div>

            <div className="space-y-2">
              {(productsQuery.data ?? [])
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
                  const isEditing = editingProdId === p.id;
                  return (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={editProdName}
                              onChange={(e) => setEditProdName(e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={editProdPriceInr}
                              onChange={(e) => setEditProdPriceInr(e.target.value)}
                              placeholder="Price ₹"
                              className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void saveProductEdit(p.id, firstVar?.id, p.legacy_listing_id)
                              }
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProdId(null)}
                              className="rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <p className="font-extrabold text-slate-900">
                              {p.name}{' '}
                              {firstVar ? (
                                <span className="font-normal text-slate-500">
                                  ({firstVar.package_size} • {firstVar.sku})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {catObj?.name ?? 'Grocery Essentials'} •{' '}
                              {firstVar ? formatPaiseToInr(firstVar.selling_price_paise) : '—'}
                            </p>
                          </>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProdId(p.id);
                            setEditProdName(p.name);
                            setEditProdPriceInr(
                              firstVar ? String((firstVar.selling_price_paise ?? 0) / 100) : '0',
                            );
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void toggleProductActive(p.id, p.is_active, p.legacy_listing_id)
                          }
                          className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                            p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {p.is_active ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteProduct(p.id, p.legacy_listing_id)}
                          className="rounded-lg bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                All Storefront Items ({(listingsQuery.data ?? []).length})
              </h2>
              <p className="text-[11px] text-slate-500">
                All seeded and live grocery/restaurant items visible to customers on OoruLo.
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
                  const shopObj = Array.isArray(l.shop) ? l.shop[0] : l.shop;
                  const isEditing = editingListingId === l.id;
                  return (
                    <div
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={editListingTitle}
                              onChange={(e) => setEditListingTitle(e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={editListingCategory}
                              onChange={(e) => setEditListingCategory(e.target.value)}
                              placeholder="Category"
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={editListingPriceInr}
                              onChange={(e) => setEditListingPriceInr(e.target.value)}
                              className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void saveListingEdit(l.id)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingListingId(null)}
                              className="rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <p className="font-extrabold text-slate-900">
                              {l.title}{' '}
                              <span className="font-normal text-slate-500">({l.unit_label})</span>
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {l.category} • {formatPaiseToInr(l.price_paise)} • Stock: {l.stock_qty}
                              {shopObj?.name ? ` • ${shopObj.name}` : ''}
                            </p>
                          </>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingListingId(l.id);
                            setEditListingTitle(l.title);
                            setEditListingCategory(l.category);
                            setEditListingPriceInr(String((l.price_paise ?? 0) / 100));
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleListingActive(l.id, l.is_available)}
                          className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                            l.is_available ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {l.is_available ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteListing(l.id)}
                          className="rounded-lg bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'orders' ? (
        <div className="space-y-2">
          {(ordersQuery.data ?? []).map((o) => (
            <div
              key={o.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-xs"
            >
              <div>
                <p className="font-extrabold text-slate-900">
                  #{o.order_number} • {formatPaiseToInr(o.total_paise)}
                </p>
                <p className="text-[11px] text-slate-500">
                  {o.payment_method} ({o.payment_status}) • {new Date(o.created_at).toLocaleString('en-IN')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  {o.status}
                </span>
                {o.status === 'PENDING' ? (
                  <button
                    type="button"
                    onClick={() => void transitionAdminOrder(o.id, 'CONFIRMED')}
                    className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white"
                  >
                    Confirm
                  </button>
                ) : null}
                {o.status === 'CONFIRMED' ? (
                  <button
                    type="button"
                    onClick={() => void transitionAdminOrder(o.id, 'PREPARING')}
                    className="rounded-lg bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white"
                  >
                    Prepare
                  </button>
                ) : null}
                {o.status === 'PREPARING' ? (
                  <button
                    type="button"
                    onClick={() => void transitionAdminOrder(o.id, 'OUT_FOR_DELIVERY')}
                    className="rounded-lg bg-sky-600 px-2 py-1 text-[10px] font-bold text-white"
                  >
                    Dispatch
                  </button>
                ) : null}
                {o.status !== 'DELIVERED' && o.status !== 'CANCELLED' ? (
                  <button
                    type="button"
                    onClick={() => void transitionAdminOrder(o.id, 'CANCELLED')}
                    className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700"
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'platform' ? (
        <div className="space-y-3">
          <form onSubmit={saveRadiusConfig} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-extrabold text-slate-900">PostGIS Serviceability &amp; Platform Config</h2>
            <p className="text-[11px] text-slate-500">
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
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs disabled:bg-slate-100"
              />
              <button
                type="submit"
                disabled={!capabilities.roles.includes('SUPER_ADMIN')}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                Save Radius (m)
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
            <h3 className="text-sm font-extrabold text-slate-900">Payment Methods Enable / Disable</h3>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div>
                <p className="text-xs font-bold text-slate-900">Cash on Delivery (COD)</p>
                <p className="text-[11px] text-slate-500">Prevent new COD checkout orders when disabled (existing orders untouched).</p>
              </div>
              <button
                type="button"
                onClick={() => void togglePaymentMethodSetting('cod_enabled')}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                  paymentConfigQuery.data?.cod_enabled !== false
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {paymentConfigQuery.data?.cod_enabled !== false ? 'COD Enabled' : 'COD Disabled'}
              </button>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div>
                <p className="text-xs font-bold text-slate-900">UPI Deep Link &amp; QR Payments</p>
                <p className="text-[11px] text-slate-500">Controls customer UPI intent and QR initiation options.</p>
              </div>
              <button
                type="button"
                onClick={() => void togglePaymentMethodSetting('upi_enabled')}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                  paymentConfigQuery.data?.upi_enabled !== false
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {paymentConfigQuery.data?.upi_enabled !== false ? 'UPI Enabled' : 'UPI Disabled'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'roles' ? (
        <div className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">Assign Staff / Multi-Role Access</h2>
            <form onSubmit={assignRole} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                required
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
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
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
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
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Assign Role
              </button>
            </form>
          </div>

          <div className="space-y-1.5">
            {(assignmentsQuery.data ?? []).map((a) => {
              const roleObj = Array.isArray(a.role) ? a.role[0] : a.role;
              return (
                <div
                  key={a.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">{roleObj?.code ?? 'ROLE'}</p>
                    <p className="text-[11px] text-slate-500">User #{a.user_id.slice(0, 8)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void revokeRole(a.id)}
                    className="rounded-xl bg-rose-50 px-3 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Revoke
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {tab === 'coupons' ? (
        <div className="space-y-3">
          <form
            onSubmit={createCoupon}
            className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-4"
          >
            <input
              type="text"
              required
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="Code (e.g. OORU25)"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs uppercase"
            />
            <input
              type="text"
              required
              value={couponTitle}
              onChange={(e) => setCouponTitle(e.target.value)}
              placeholder="Title"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="1"
              required
              value={couponValue}
              onChange={(e) => setCouponValue(e.target.value)}
              placeholder="Flat ₹"
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
            >
              Create Coupon
            </button>
          </form>
          <div className="space-y-2">
            {(couponsQuery.data ?? []).map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3"
              >
                <div>
                  <p className="text-xs font-extrabold text-slate-900">
                    {c.code} — {c.title}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Min order {formatPaiseToInr(c.min_order_paise)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleCouponActive(c)}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {c.is_active ? 'Active' : 'Inactive'}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'audit' ? (
        <div className="space-y-2">
          {(auditQuery.data ?? []).map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3 text-xs"
            >
              <div>
                <p className="font-bold text-slate-900">{a.action}</p>
                <p className="text-[11px] text-slate-500">
                  {a.entity_type} {a.entity_id ? `• ${a.entity_id}` : ''}
                </p>
              </div>
              <span className="text-[10px] text-slate-400">
                {new Date(a.created_at).toLocaleString('en-IN')}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
