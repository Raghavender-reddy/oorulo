import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  BellRing,
  CheckCircle2,
  Cog,
  FolderTree,
  ImagePlus,
  Package,
  Plus,
  ShieldCheck,
  Sliders,
  Tag,
  Trash2,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { OrderStatus } from '@/entities/order';
import { useAuth } from '@/features/auth';
import { useTownContext } from '@/features/town-discovery';
import { formatPaiseToInr } from '@/shared/lib/format';
import { getSupabaseClient } from '@/shared/lib/supabase';
import {
  CardListSkeleton,
  LoadingRegion,
  Skeleton,
  StatCardsSkeleton,
} from '@/shared/ui/Skeleton';
import { WorkspaceHeader, WorkspaceUnauthorized } from '@/shared/ui/WorkspaceHeader';

type AdminTab =
  | 'overview'
  | 'alerts'
  | 'services'
  | 'catalog'
  | 'orders'
  | 'roles'
  | 'coupons'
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
  const [alertNotes, setAlertNotes] = useState<Record<string, string>>({});
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerImage, setBannerImage] = useState('');
  const [bannerLink, setBannerLink] = useState('');
  const [reportFrom, setReportFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [reportTo, setReportTo] = useState(() => new Date().toISOString().slice(0, 10));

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
    anchor.download = `oorulo-report-${reportFrom}-to-${reportTo}.csv`;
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
    { id: 'alerts', label: 'Alerts', icon: BellRing },
    { id: 'services', label: 'Services', icon: Cog },
    { id: 'catalog', label: 'Catalog', icon: FolderTree },
    { id: 'orders', label: 'Orders', icon: Package },
    { id: 'roles', label: 'Users & Roles', icon: Users },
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

      <div
        role="group"
        aria-label="Admin sections"
        className="flex gap-1.5 overflow-x-auto pb-1"
      >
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

      {tab === 'alerts' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3.5">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Operations Alert Centre</h2>
              <p className="text-[11px] text-slate-500">
                Restaurant SLA breaches, shortages, no-rider legs, failed deliveries, low stock,
                expiring batches and low ratings. Open alerts older than 10 minutes are highlighted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void alertsQuery.refetch()}
              className="shrink-0 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700"
            >
              Scan now
            </button>
          </div>

          {alertsQuery.isLoading ? (
            <CardListSkeleton label="Scanning open alerts…" count={3} rows={2} />
          ) : (alertsQuery.data ?? []).length === 0 ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
              <p className="mt-2 text-sm font-bold text-emerald-900">No open alerts</p>
              <p className="text-[11px] text-emerald-800">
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
                  ? 'border-red-200 bg-red-50/70'
                  : alert.severity === 'MEDIUM'
                    ? 'border-amber-200 bg-amber-50/70'
                    : 'border-slate-200 bg-white';
              return (
                <div
                  key={alert.id}
                  className={`rounded-2xl border p-3.5 space-y-2 ${
                    highlighted ? 'ring-2 ring-red-300' : ''
                  } ${severityClass}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900">
                        {alert.severity} • {alert.alert_type.replace(/_/g, ' ')} • {alert.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600">{alert.message}</p>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-slate-500">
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
                        className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void resolveAlert(alert.id)}
                        className="shrink-0 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Resolve
                      </button>
                    </div>
                  ) : (
                    <p className="rounded-lg bg-white/70 px-2.5 py-1.5 text-[11px] text-slate-600">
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
          {categoriesQuery.isLoading || brandsQuery.isLoading || productsQuery.isLoading || listingsQuery.isLoading ? (
            <LoadingRegion label="Loading catalog…" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {Array.from({ length: 2 }, (_, index) => (
                <div key={index} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <Skeleton className="h-4 w-1/3 rounded-full" />
                  <Skeleton className="h-3 w-2/3 rounded-full" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                  <Skeleton className="h-24 w-full rounded-xl" />
                </div>
              ))}
            </LoadingRegion>
          ) : null}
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
          {ordersQuery.isLoading ? (
            <CardListSkeleton label="Loading orders…" count={3} compact />
          ) : null}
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
          {paymentConfigQuery.isLoading || bannersQuery.isLoading ? (
            <LoadingRegion label="Loading platform settings…" className="space-y-3">
              <Skeleton className="h-44 w-full rounded-2xl" />
              <Skeleton className="h-28 w-full rounded-2xl" />
            </LoadingRegion>
          ) : null}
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
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 p-3">
              <div>
                <p className="text-xs font-bold text-slate-900">Automatic Rider Assignment</p>
                <p className="text-[11px] text-slate-500">
                  When on, ready legs are offered to the free rider with the fewest active deliveries.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void toggleAutoAssign()}
                disabled={!capabilities.roles.includes('SUPER_ADMIN') && !capabilities.roles.includes('ADMIN')}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${
                  paymentConfigQuery.data?.auto_assign_enabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {paymentConfigQuery.data?.auto_assign_enabled ? 'Auto-assign On' : 'Auto-assign Off'}
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">Home Banners (start / end dates)</h3>
            <form onSubmit={createBanner} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                required
                value={bannerTitle}
                onChange={(e) => setBannerTitle(e.target.value)}
                placeholder="Banner title"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                required
                value={bannerImage}
                onChange={(e) => setBannerImage(e.target.value)}
                placeholder="Image URL"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <input
                value={bannerLink}
                onChange={(e) => setBannerLink(e.target.value)}
                placeholder="Link (optional)"
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
              >
                <ImagePlus className="h-3.5 w-3.5" /> Schedule
              </button>
            </form>
            <div className="space-y-2">
              {(bannersQuery.data ?? []).map((banner) => (
                <div
                  key={banner.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-slate-900">{banner.title}</p>
                    <p className="text-[10px] text-slate-500">
                      {new Date(banner.starts_at).toLocaleDateString('en-IN')} →{' '}
                      {banner.ends_at ? new Date(banner.ends_at).toLocaleDateString('en-IN') : 'open'}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleBanner(banner)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                        banner.is_active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {banner.is_active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeBanner(banner)}
                      aria-label={`Delete ${banner.title}`}
                      className="rounded-lg border border-red-200 bg-red-50 p-1 text-red-700"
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
            {couponsQuery.isLoading ? (
              <CardListSkeleton label="Loading coupons…" count={3} compact />
            ) : null}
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

      {tab === 'reports' ? (
        <div className="space-y-3">
          {reportQuery.isLoading ? (
            <StatCardsSkeleton label="Loading business report…" />
          ) : null}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">Business Report</h2>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-[11px] font-bold text-slate-600">
                From
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className="mt-1 block rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="text-[11px] font-bold text-slate-600">
                To
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className="mt-1 block rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </label>
              <button
                type="button"
                onClick={() => void reportQuery.refetch()}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white"
              >
                Run report
              </button>
              <button
                type="button"
                onClick={downloadReportCsv}
                disabled={!reportQuery.data}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-50"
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
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-1 text-sm font-extrabold text-slate-900">{value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <h3 className="text-xs font-extrabold text-slate-900">Top products</h3>
              <ul className="mt-2 space-y-1.5">
                {(reportQuery.data?.top_products ?? []).map((p) => (
                  <li key={p.title} className="flex justify-between text-[11px] text-slate-700">
                    <span className="truncate">{p.title}</span>
                    <span className="font-bold">{formatPaiseToInr(p.sales_paise)}</span>
                  </li>
                ))}
                {(reportQuery.data?.top_products ?? []).length === 0 ? (
                  <li className="text-[11px] text-slate-500">No delivered orders in this range.</li>
                ) : null}
              </ul>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <h3 className="text-xs font-extrabold text-slate-900">Bottom products</h3>
              <ul className="mt-2 space-y-1.5">
                {(reportQuery.data?.bottom_products ?? []).map((p) => (
                  <li key={p.title} className="flex justify-between text-[11px] text-slate-700">
                    <span className="truncate">{p.title}</span>
                    <span className="font-bold">{formatPaiseToInr(p.sales_paise)}</span>
                  </li>
                ))}
                {(reportQuery.data?.bottom_products ?? []).length === 0 ? (
                  <li className="text-[11px] text-slate-500">Nothing to show yet.</li>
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
