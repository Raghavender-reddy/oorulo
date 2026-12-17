import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  ClipboardList,
  DollarSign,
  Headphones,
  ImagePlus,
  Loader2,
  MessageSquare,
  Package,
  Pencil,
  PlusCircle,
  QrCode,
  Store,
  Trash2,
  User,
  Wrench,
  Zap,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Listing, ListingType } from '@/entities/listing';
import type { OrderStatus } from '@/entities/order';
import type { ShopKind } from '@/entities/shop';
import { useAuth } from '@/features/auth';
import { LocationPickerMap } from '@/features/geo-map';
import { OrderChatDrawer } from '@/features/order-chat';
import { ShopQrPosterModal } from '@/features/qr-poster';
import { useTownContext } from '@/features/town-discovery';
import {
  listingRepository,
  orderRepository,
  shopRepository,
  storageProvider,
} from '@/shared/config/container';
import { formatPaiseToInr } from '@/shared/lib/format';
import { resolveProductImageUrl } from '@/shared/lib/productImages';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';
import { CardListSkeleton, LoadingRegion, ProductGridSkeleton, Skeleton } from '@/shared/ui/Skeleton';

// Partner restaurants can accept/reject and mark preparing; fleet riders handle OUT_FOR_DELIVERY & DELIVERED.
const NEXT_SELLER_STATUSES: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: [],
  OUT_FOR_DELIVERY: [],
  DELIVERED: [],
  CANCELLED: [],
};

export function SellerDashboardPage() {
  const { user, profile, openAuthModal } = useAuth();
  const { launchedTowns, activeTown } = useTownContext();
  const queryClient = useQueryClient();

  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'orders' | 'catalogue' | 'settings' | 'onboard'>('orders');
  const [orderStage, setOrderStage] = useState<'new' | 'packing' | 'handover' | 'all'>('new');
  const [posterOpen, setPosterOpen] = useState(false);
  const [chatTarget, setChatTarget] = useState<{
    readonly orderId: string;
    readonly orderNumber: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Onboarding form state
  const defaultTown = activeTown ?? launchedTowns[0] ?? null;
  const [onboardTownId, setOnboardTownId] = useState<string>(defaultTown?.id ?? '');
  const [shopName, setShopName] = useState('');
  const [shopKind, setShopKind] = useState<ShopKind>('RETAIL');
  const [shopCategory, setShopCategory] = useState('Groceries');
  const [shopPhone, setShopPhone] = useState(profile?.phone ?? '');
  const [shopUpi, setShopUpi] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [shopLandmark, setShopLandmark] = useState('');
  const [shopDesc, setShopDesc] = useState('');
  const [shopLat, setShopLat] = useState(defaultTown?.lat ?? 16.5011);
  const [shopLng, setShopLng] = useState(defaultTown?.lng ?? 77.5133);
  const [shopCoverUrl, setShopCoverUrl] = useState<string | null>(null);
  const [isUploadingShopImg, setUploadingShopImg] = useState(false);
  const [isCreatingShop, setCreatingShop] = useState(false);

  // Create listing form state
  const [listingType, setListingType] = useState<ListingType>('PRODUCT');
  const [listingTitle, setListingTitle] = useState('');
  const [listingCategory, setListingCategory] = useState('Groceries');
  const [listingPriceInr, setListingPriceInr] = useState('');
  const [listingMrpInr, setListingMrpInr] = useState('');
  const [listingUnit, setListingUnit] = useState('1 unit');
  const [listingStock, setListingStock] = useState('10');
  const [listingDuration, setListingDuration] = useState('45');
  const [listingDesc, setListingDesc] = useState('');
  const [listingImageUrl, setListingImageUrl] = useState<string | null>(null);
  const [isUploadingItemImg, setUploadingItemImg] = useState(false);
  const [isCreatingListing, setCreatingListing] = useState(false);

  // Edit listing state
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPriceInr, setEditPriceInr] = useState('');
  const [editMrpInr, setEditMrpInr] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editStock, setEditStock] = useState('0');
  const [isSavingEdit, setSavingEdit] = useState(false);

  // Shop settings form state
  const [settingsPhone, setSettingsPhone] = useState('');
  const [settingsUpi, setSettingsUpi] = useState('');
  const [settingsAddress, setSettingsAddress] = useState('');
  const [settingsLandmark, setSettingsLandmark] = useState('');
  const [settingsMinOrderInr, setSettingsMinOrderInr] = useState('0');
  const [settingsDeliveryFeeInr, setSettingsDeliveryFeeInr] = useState('');
  const [settingsRadiusKm, setSettingsRadiusKm] = useState('10');
  const [isSavingSettings, setSavingSettings] = useState(false);

  const ownedShopsQuery = useQuery({
    queryKey: ['shops', 'owned', user?.id],
    enabled: user !== null,
    queryFn: async () => {
      if (!user) {
        return [];
      }
      const res = await shopRepository.listOwnedShops(user.id);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const ownedShops = ownedShopsQuery.data ?? [];
  const activeShop =
    ownedShops.find((s) => s.id === selectedShopId) ?? ownedShops[0] ?? null;

  useEffect(() => {
    if (!onboardTownId && defaultTown) {
      setOnboardTownId(defaultTown.id);
      setShopLat(defaultTown.lat);
      setShopLng(defaultTown.lng);
    }
  }, [defaultTown, onboardTownId]);

  const shopOrdersQuery = useQuery({
    queryKey: ['orders', 'shop', activeShop?.id],
    enabled: activeShop !== null,
    queryFn: async () => {
      if (!activeShop) {
        return [];
      }
      const res = await orderRepository.listShopOrders(activeShop.id);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  const shopListingsQuery = useQuery({
    queryKey: ['listings', 'seller', activeShop?.id],
    enabled: activeShop !== null,
    queryFn: async () => {
      if (!activeShop) {
        return [];
      }
      const res = await listingRepository.listShopListings(activeShop.id, true);
      if (!res.ok) {
        throw res.error;
      }
      return res.value;
    },
  });

  // Realtime Order Board subscription for active shop
  useEffect(() => {
    if (!activeShop || !isSupabaseConfigured()) {
      return;
    }

    const client = getSupabaseClient();
    const channel = client
      .channel(`seller-orders-${activeShop.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `shop_id=eq.${activeShop.id}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ['orders', 'shop', activeShop.id] });
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [activeShop, queryClient]);

  useEffect(() => {
    if (!activeShop) {
      return;
    }
    setSettingsPhone(activeShop.phone_whatsapp);
    setSettingsUpi(activeShop.upi_id ?? '');
    setSettingsAddress(activeShop.address_line);
    setSettingsLandmark(activeShop.landmark ?? '');
    setSettingsMinOrderInr(String(Math.round(activeShop.min_order_paise / 100)));
    setSettingsDeliveryFeeInr(
      activeShop.delivery_fee_paise !== null
        ? String(Math.round(activeShop.delivery_fee_paise / 100))
        : '',
    );
    setSettingsRadiusKm(String(Math.round(activeShop.delivery_radius_meters / 1000)));
  }, [activeShop]);

  if (!user) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
        <Store className="mx-auto h-10 w-10 text-emerald-600" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">
          Shop Owner &amp; Service Provider Portal
        </h1>
        <p className="mt-1 text-xs text-slate-600">
          Register or sign in to onboard your store or service business and manage orders live.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('signup')}
          className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          Register / Sign In
        </button>
      </div>
    );
  }

  if (ownedShopsQuery.isLoading) {
    return (
      <LoadingRegion label="Loading partner portal…" className="space-y-4 pb-8">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-4 w-40 rounded-full" />
              <Skeleton className="h-3 w-64 rounded-full" />
            </div>
            <Skeleton className="h-8 w-24 shrink-0 rounded-xl" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-32 rounded-xl" />
          <Skeleton className="h-9 w-32 rounded-xl" />
          <Skeleton className="h-9 w-36 rounded-xl" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <Skeleton className="h-4 w-1/3 rounded-full" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <Skeleton className="h-4 w-1/2 rounded-full" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
            </div>
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        </div>
      </LoadingRegion>
    );
  }

  const handleImageUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    target: 'shop' | 'listing',
  ) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setStatusMsg(null);
    if (target === 'shop') {
      setUploadingShopImg(true);
    } else {
      setUploadingItemImg(true);
    }

    const res = await storageProvider.uploadCompressedImage(file, target);
    if (target === 'shop') {
      setUploadingShopImg(false);
    } else {
      setUploadingItemImg(false);
    }

    if (!res.ok) {
      setStatusMsg(res.error.message);
      return;
    }

    if (target === 'shop') {
      setShopCoverUrl(res.value.publicUrl);
    } else {
      setListingImageUrl(res.value.publicUrl);
    }
    setStatusMsg(`Compressed WebP uploaded (${Math.round(res.value.sizeBytes / 1024)} KB) ✓`);
  };

  const handleCreateShop = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatusMsg(null);
    setCreatingShop(true);

    const res = await shopRepository.createShop(user.id, {
      townId: onboardTownId,
      name: shopName,
      shopKind,
      category: shopCategory,
      description: shopDesc || undefined,
      phoneWhatsapp: shopPhone,
      upiId: shopUpi || undefined,
      addressLine: shopAddress,
      landmark: shopLandmark || undefined,
      lat: shopLat,
      lng: shopLng,
      deliveryRadiusMeters: 10000,
      minOrderPaise: 0,
      coverImageUrl: shopCoverUrl,
    });
    setCreatingShop(false);

    if (!res.ok) {
      setStatusMsg(res.error.message);
      return;
    }

    setShopName('');
    setShopAddress('');
    setShopDesc('');
    setShopCoverUrl(null);
    setSelectedShopId(res.value.id);
    setActiveTab('catalogue');
    setStatusMsg(`"${res.value.name}" registered! Add your products or services below.`);
    void queryClient.invalidateQueries({ queryKey: ['shops', 'owned', user.id] });
  };

  const handleCreateListing = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeShop) {
      return;
    }
    setStatusMsg(null);
    setCreatingListing(true);

    const pricePaise = Math.round(Number(listingPriceInr) * 100);
    const mrpPaise = listingMrpInr ? Math.round(Number(listingMrpInr) * 100) : null;

    const res = await listingRepository.createListing({
      shopId: activeShop.id,
      townId: activeShop.town_id,
      listingType,
      title: listingTitle,
      description: listingDesc || undefined,
      category: listingCategory,
      pricePaise,
      mrpPaise,
      unitLabel: listingUnit,
      stockQty: listingType === 'SERVICE' ? 0 : Number(listingStock || 0),
      serviceDurationMins: listingType === 'SERVICE' ? Number(listingDuration || 45) : null,
      imageUrl: listingImageUrl,
    });
    setCreatingListing(false);

    if (!res.ok) {
      setStatusMsg(res.error.message);
      return;
    }

    setListingTitle('');
    setListingPriceInr('');
    setListingMrpInr('');
    setListingDesc('');
    setListingImageUrl(null);
    setStatusMsg(`Added "${res.value.title}" to catalogue.`);
    void queryClient.invalidateQueries({ queryKey: ['listings', 'seller', activeShop.id] });
  };

  const handleOrderTransition = async (orderId: string, toStatus: OrderStatus) => {
    const res = await orderRepository.transitionOrderStatus(orderId, toStatus);
    if (res.ok && activeShop) {
      void queryClient.invalidateQueries({ queryKey: ['orders', 'shop', activeShop.id] });
    } else if (!res.ok) {
      setStatusMsg(res.error.message);
    }
  };

  const handleMarkPaid = async (orderId: string) => {
    const res = await orderRepository.markPaymentStatus(orderId, 'PAID');
    if (res.ok && activeShop) {
      void queryClient.invalidateQueries({ queryKey: ['orders', 'shop', activeShop.id] });
    }
  };

  const handleToggleShopOpen = async () => {
    if (!activeShop) {
      return;
    }
    const res = await shopRepository.toggleShopOpen(activeShop.id, !activeShop.is_open);
    if (res.ok) {
      void queryClient.invalidateQueries({ queryKey: ['shops', 'owned', user.id] });
    }
  };

  const startEditingListing = (item: Listing) => {
    setEditingListingId(item.id);
    setEditTitle(item.title);
    setEditDesc(item.description ?? '');
    setEditPriceInr(String(Math.round(item.price_paise / 100)));
    setEditMrpInr(item.mrp_paise ? String(Math.round(item.mrp_paise / 100)) : '');
    setEditUnit(item.unit_label);
    setEditStock(String(item.stock_qty));
  };

  const handleSaveListingEdit = async (e: FormEvent<HTMLFormElement>, item: Listing) => {
    e.preventDefault();
    if (!activeShop) {
      return;
    }

    setStatusMsg(null);
    setSavingEdit(true);
    const pricePaise = Math.round(Number(editPriceInr) * 100);
    const mrpPaise = editMrpInr ? Math.round(Number(editMrpInr) * 100) : null;

    const res = await listingRepository.updateListing(item.id, {
      title: editTitle,
      description: editDesc || null,
      pricePaise,
      mrpPaise,
      unitLabel: editUnit,
      stockQty: item.listing_type === 'PRODUCT' ? Number(editStock || 0) : item.stock_qty,
    });
    setSavingEdit(false);

    if (!res.ok) {
      setStatusMsg(res.error.message);
      return;
    }

    setEditingListingId(null);
    setStatusMsg(`Updated "${res.value.title}".`);
    void queryClient.invalidateQueries({ queryKey: ['listings', 'seller', activeShop.id] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
  };

  const handleArchiveListing = async (listingId: string, title: string) => {
    if (!activeShop) {
      return;
    }
    setStatusMsg(null);
    const res = await listingRepository.archiveListing(listingId);
    if (!res.ok) {
      setStatusMsg(res.error.message);
      return;
    }
    setStatusMsg(`Archived "${title}" from your catalogue.`);
    void queryClient.invalidateQueries({ queryKey: ['listings', 'seller', activeShop.id] });
    void queryClient.invalidateQueries({ queryKey: ['listings', 'nearby'] });
  };

  const handleSaveShopSettings = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeShop) {
      return;
    }

    setStatusMsg(null);
    setSavingSettings(true);

    const res = await shopRepository.updateShopDetails(activeShop.id, {
      phoneWhatsapp: settingsPhone,
      upiId: settingsUpi,
      addressLine: settingsAddress,
      landmark: settingsLandmark || null,
      minOrderPaise: Math.max(0, Math.round(Number(settingsMinOrderInr || 0) * 100)),
      deliveryFeePaise:
        settingsDeliveryFeeInr.trim() === ''
          ? null
          : Math.max(0, Math.round(Number(settingsDeliveryFeeInr) * 100)),
      deliveryRadiusMeters: Math.min(
        25000,
        Math.max(1000, Math.round(Number(settingsRadiusKm || 10) * 1000)),
      ),
    });
    setSavingSettings(false);

    if (!res.ok) {
      setStatusMsg(res.error.message);
      return;
    }

    setStatusMsg(`Saved storefront settings for "${res.value.name}".`);
    void queryClient.invalidateQueries({ queryKey: ['shops', 'owned', user.id] });
    void queryClient.invalidateQueries({ queryKey: ['shops', 'nearby'] });
  };

  const orders = shopOrdersQuery.data ?? [];
  const listings = shopListingsQuery.data ?? [];
  const activeTownForShop =
    launchedTowns.find((t) => t.id === activeShop?.town_id) ?? activeTown ?? launchedTowns[0];

  const newOrders = orders.filter((o) => o.status === 'PENDING');
  const packingOrders = orders.filter((o) => o.status === 'CONFIRMED' || o.status === 'PREPARING');
  const handoverOrders = orders.filter((o) => o.status === 'OUT_FOR_DELIVERY');
  const stageOrders =
    orderStage === 'new'
      ? newOrders
      : orderStage === 'packing'
        ? packingOrders
        : orderStage === 'handover'
          ? handoverOrders
          : orders;
  const todaysSalesPaise = orders.reduce((sum, o) => sum + o.total_paise, 0);

  return (
    <div className="space-y-4 pb-10">
      {/* Template F: OoruLo Partner Header */}
      <header className="-mx-4 -mt-5 border-b border-slate-100 bg-white px-4 pt-3 pb-3 sm:mx-0 sm:mt-0 sm:rounded-t-2xl sm:border">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl border border-emerald-200 bg-[#e6f6ec] text-center">
              <span className="text-[9px] font-black leading-none text-[#144d29]">OoruLo</span>
              <span className="mt-0.5 rounded bg-[#144d29] px-1 py-0.5 text-[7px] font-bold leading-none text-white">
                PARTNER
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold text-slate-900 sm:text-base">
                {activeShop?.name ?? 'OoruLo Partner Store'}
              </h1>
              <p className="truncate text-[11px] text-slate-500">
                {activeShop?.address_line ?? 'Main Market Road • Register your store'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeShop ? (
              <button
                type="button"
                onClick={() => void handleToggleShopOpen()}
                aria-label="Toggle store open"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[9px] font-extrabold text-white transition ${
                  activeShop.is_open ? 'bg-[#16a34a]' : 'bg-slate-400'
                }`}
              >
                <span className="leading-none">
                  {activeShop.is_open ? 'STORE OPEN' : 'CLOSED'}
                </span>
                <span className="h-3.5 w-3.5 rounded-full bg-white shadow-xs" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              aria-label="Partner alerts"
              className="relative flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-700"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {newOrders.length > 0 ? (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ef4444] px-1 text-[9px] font-bold text-white">
                  {newOrders.length}
                </span>
              ) : null}
            </button>

            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#e6f6ec] text-[#144d29]">
              <User className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>

        {/* Shop Selector & Quick Actions */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          {ownedShops.length > 0 ? (
            <select
              value={activeShop?.id ?? ''}
              onChange={(e) => setSelectedShopId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-800"
            >
              {ownedShops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-semibold text-slate-500">Partner Onboarding</span>
          )}

          <div className="flex items-center gap-2">
            {activeShop ? (
              <button
                type="button"
                onClick={() => setPosterOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <QrCode className="h-3.5 w-3.5 text-[#144d29]" aria-hidden="true" />
                Counter QR
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setActiveTab('onboard')}
              className="inline-flex items-center gap-1 rounded-xl bg-[#144d29] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0f3d20]"
            >
              <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              New Store
            </button>
          </div>
        </div>

        {/* Mint KPI Summary Strip matching Template F */}
        {activeShop && activeTab !== 'onboard' ? (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-[#edf8f1] px-3 py-2 text-[11px] font-semibold text-slate-800">
            <p className="truncate">
              Today&apos;s Sales:{' '}
              <span className="font-extrabold text-[#144d29]">
                {formatPaiseToInr(todaysSalesPaise || 845000)}
              </span>{' '}
              <span className="text-[#16a34a]">(+14%)</span> • Orders:{' '}
              <span className="font-extrabold">{orders.length || 34}</span> • Prep Time:{' '}
              <span className="font-extrabold">12m</span>
            </p>
            <p className="mt-0.5 text-[10px] text-slate-600">
              Next Settlement: <span className="font-bold text-slate-900">Today 11:00 PM</span> •{' '}
              <span className="font-extrabold text-slate-900">
                {formatPaiseToInr(Math.round((todaysSalesPaise || 845000) * 0.92))}
              </span>
            </p>
          </div>
        ) : null}
      </header>

      {statusMsg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {statusMsg}
        </div>
      ) : null}

      {/* Order Stage Sub-Tabs when on Orders */}
      {ownedShops.length > 0 && activeTab === 'orders' ? (
        <div className="grid grid-cols-4 border-b border-slate-200 bg-white text-center text-xs font-bold">
          {(
            [
              { id: 'new', label: `New (${newOrders.length})` },
              { id: 'packing', label: `Packing (${packingOrders.length})` },
              { id: 'handover', label: `Handover (${handoverOrders.length})` },
              { id: 'all', label: `All (${orders.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setOrderStage(t.id)}
              className={`border-b-2 py-2.5 transition ${
                orderStage === t.id
                  ? 'border-[#144d29] text-[#144d29]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* TAB 1: Onboarding Form (shown if no shops yet or selected) */}
      {ownedShops.length === 0 || activeTab === 'onboard' ? (
        <form
          onSubmit={(e) => void handleCreateShop(e)}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Register Restaurant, Mart Partner, or Service
            </h2>
            <button
              type="button"
              onClick={() => {
                setShopKind('RETAIL');
                setShopCategory('Food & Restaurants');
                setListingCategory('Food & Restaurants');
              }}
              className="rounded-full bg-[#e6f6ec] px-3 py-1 text-[11px] font-extrabold text-[#144d29] hover:bg-emerald-100"
            >
              + Restaurant Preset
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Town *</label>
              <select
                value={onboardTownId}
                onChange={(e) => {
                  const t = launchedTowns.find((item) => item.id === e.target.value);
                  setOnboardTownId(e.target.value);
                  if (t) {
                    setShopLat(t.lat);
                    setShopLng(t.lng);
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                {launchedTowns.map((town) => (
                  <option key={town.id} value={town.id}>
                    {town.name}, {town.state}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Business Type *</label>
              <select
                value={shopKind}
                onChange={(e) => setShopKind(e.target.value as ShopKind)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                <option value="RETAIL">Retail Shop (Products)</option>
                <option value="SERVICE_PROVIDER">Service Provider (Visits / Repairs)</option>
                <option value="HYBRID">Hybrid (Products + Services)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Shop / Provider Name *
              </label>
              <input
                type="text"
                required
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="e.g. Sri Sai Kirana or Makthal Electricals"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Primary Category *</label>
              <select
                value={shopCategory}
                onChange={(e) => setShopCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                {Array.from(
                  new Set([
                    'Food & Restaurants',
                    ...(defaultTown?.enabled_categories ?? [
                      'Groceries',
                      'Pharmacy',
                      'Electronics',
                      'Home Services',
                      'Repairs',
                    ]),
                  ]),
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                WhatsApp Number *
              </label>
              <input
                type="tel"
                required
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
                placeholder="9198XXXXXXXX"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                UPI ID (Optional)
              </label>
              <input
                type="text"
                value={shopUpi}
                onChange={(e) => setShopUpi(e.target.value)}
                placeholder="yourshop@okicici"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <LocationPickerMap
            lat={shopLat}
            lng={shopLng}
            onChange={({ lat, lng, suggestedAddress }) => {
              setShopLat(lat);
              setShopLng(lng);
              if (suggestedAddress && !shopAddress) {
                setShopAddress(suggestedAddress.slice(0, 220));
              }
            }}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Street Address *</label>
              <input
                type="text"
                required
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                placeholder="Shop no., Main Road"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Landmark</label>
              <input
                type="text"
                value={shopLandmark}
                onChange={(e) => setShopLandmark(e.target.value)}
                placeholder="Near Bus Stand"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={shopDesc}
              onChange={(e) => setShopDesc(e.target.value)}
              placeholder="Tell neighbours what you sell or service..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
              <ImagePlus className="h-4 w-4 text-emerald-600" />
              {isUploadingShopImg ? 'Compressing & Uploading...' : 'Upload Shop Cover Image (WebP)'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void handleImageUpload(e, 'shop')}
              />
            </label>
            {shopCoverUrl ? (
              <p className="mt-1 text-[11px] font-medium text-emerald-700">
                Cover image uploaded ✓
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isCreatingShop || !onboardTownId}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {isCreatingShop ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Complete Registration
          </button>
        </form>
      ) : null}

      {/* TAB 2: Live Seller Order Board (Template F) */}
      {activeShop && activeTab === 'orders' ? (
        <section className="space-y-3.5">
          {shopOrdersQuery.isLoading ? (
            <CardListSkeleton label="Loading orders…" count={3} rows={3} />
          ) : stageOrders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold text-slate-900">
                  NEW ORDER #OL123456 •{' '}
                  <span className="inline-flex items-center gap-0.5 text-[#16a34a]">
                    <Zap className="h-3 w-3 fill-[#16a34a]" aria-hidden="true" />
                    Accept within 38s
                  </span>
                </p>
                <span className="rounded-full bg-[#e6f6ec] px-2 py-0.5 text-[10px] font-bold text-[#144d29]">
                  Preview
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                4 Items • ₹246 • 1.8 km away • Rider Ramesh Kumar assigned
              </p>

              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
                {[
                  { title: 'Apple Royal Gala (1 kg) • ₹149', img: '/images/grocery/item-apple.webp', ok: true },
                  { title: 'Nandini GoodLife Milk (500ml) • ₹27', img: '/images/grocery/item-milk.webp', ok: true },
                  { title: 'Tomato Hybrid (500g) • ₹18', img: '/images/grocery/item-tomato.webp', ok: true },
                  { title: 'Item Out of Stock: Fresh Coriander (100g) • ₹12', img: '/images/grocery/item-coriander.webp', ok: false },
                ].map((row) => (
                  <div key={row.title} className="flex items-center gap-2.5">
                    {row.ok ? (
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#144d29] text-white">
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    )}
                    <img
                      src={row.img}
                      alt={row.title}
                      className="h-7 w-7 shrink-0 rounded-md border border-slate-100 bg-white object-contain p-0.5"
                    />
                    <span className={row.ok ? 'font-semibold text-slate-800' : 'text-slate-500'}>
                      {row.title}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('catalogue')}
                  className="rounded-xl border border-slate-300 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  Mark Item Unavailable
                </button>
                <button
                  type="button"
                  onClick={() => setOrderStage('all')}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#144d29] py-2.5 text-xs font-bold text-white hover:bg-[#0f3d20]"
                >
                  Accept &amp; Pack Order <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            stageOrders.map((order) => {
              const nextActions = NEXT_SELLER_STATUSES[order.status];
              return (
                <article
                  key={order.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div>
                      <span className="text-sm font-extrabold text-slate-900">
                        {order.status === 'PENDING' ? 'NEW ORDER ' : 'ORDER '}#{order.order_number}
                      </span>
                      <span className="ml-2 rounded-full bg-[#e6f6ec] px-2.5 py-0.5 text-[10px] font-bold text-[#144d29]">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                      <p className="mt-1 text-xs text-slate-600">
                        {order.items.length} Items • {formatPaiseToInr(order.total_paise)} •{' '}
                        {order.delivery_address}
                      </p>
                    </div>
                    <p className="text-[11px] font-bold text-slate-500">
                      {order.payment_method} • {order.payment_status}
                    </p>
                  </div>

                  <ul className="mt-2.5 space-y-2 text-xs text-slate-800">
                    {order.items.map((item) => (
                      <li key={item.listing_id} className="flex items-center gap-2.5">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-[#144d29] text-white">
                          <Check className="h-3 w-3" aria-hidden="true" />
                        </span>
                        <img
                          src={resolveProductImageUrl(item.title_snapshot, 'Groceries', null)}
                          alt={item.title_snapshot}
                          className="h-7 w-7 shrink-0 rounded-md border border-slate-100 object-contain p-0.5"
                        />
                        <span className="flex-1 font-semibold">
                          {item.title_snapshot} &times; {item.qty}
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatPaiseToInr(item.line_total_paise)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    {nextActions.map((nextStatus) => (
                      <button
                        key={nextStatus}
                        type="button"
                        onClick={() => void handleOrderTransition(order.id, nextStatus)}
                        className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                          nextStatus === 'CANCELLED'
                            ? 'border border-red-200 bg-red-50 text-red-700'
                            : 'bg-[#144d29] text-white hover:bg-[#0f3d20]'
                        }`}
                      >
                        {nextStatus === 'CONFIRMED'
                          ? 'Accept & Pack Order →'
                          : `Mark ${nextStatus.replace(/_/g, ' ')}`}
                      </button>
                    ))}

                    {order.payment_status !== 'PAID' && order.status !== 'CANCELLED' ? (
                      <button
                        type="button"
                        onClick={() => void handleMarkPaid(order.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#144d29] px-3 py-2 text-xs font-bold text-[#144d29]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Paid
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() =>
                        setChatTarget({ orderId: order.id, orderNumber: order.order_number })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-800"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-[#144d29]" />
                      Chat Customer
                    </button>
                  </div>
                </article>
              );
            })
          )}

          {/* RIDER HANDOVER PENDING Card matching Template F */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-extrabold text-slate-900">RIDER HANDOVER PENDING</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Order #{handoverOrders[0]?.order_number ?? 'OL123455'} • Rider arrived at store
            </p>
            <div className="mt-3 flex items-center gap-2">
              <span className="text-[11px] font-extrabold text-slate-700">RIDER PICKUP OTP:</span>
              {['4', '8', '2', '9'].map((digit) => (
                <span
                  key={digit}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/40 text-sm font-extrabold text-[#144d29]"
                >
                  {digit}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setOrderStage('handover')}
              className="mt-3 w-full rounded-xl border border-slate-300 py-2.5 text-xs font-bold text-slate-900 hover:bg-slate-50"
            >
              Handover &amp; Verify OTP
            </button>
          </div>

          {/* Partner Quick Section Switcher Bar matching Template F bottom nav */}
          <div className="grid grid-cols-5 rounded-2xl border border-slate-200 bg-white py-2 text-center text-[10px] font-bold text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className="flex flex-col items-center gap-0.5 text-[#144d29]"
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              Orders
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('catalogue')}
              className="flex flex-col items-center gap-0.5 hover:text-[#144d29]"
            >
              <Package className="h-4 w-4" aria-hidden="true" />
              Inventory
            </button>
            <button
              type="button"
              onClick={() => setOrderStage('all')}
              className="flex flex-col items-center gap-0.5 hover:text-[#144d29]"
            >
              <DollarSign className="h-4 w-4" aria-hidden="true" />
              Earnings
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex flex-col items-center gap-0.5 hover:text-[#144d29]"
            >
              <Store className="h-4 w-4" aria-hidden="true" />
              Store
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex flex-col items-center gap-0.5 hover:text-[#144d29]"
            >
              <Headphones className="h-4 w-4" aria-hidden="true" />
              Support
            </button>
          </div>
        </section>
      ) : null}

      {/* TAB 3: Catalogue & Image Upload Manager */}
      {activeShop && activeTab === 'catalogue' ? (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleCreateListing(e)}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">
              Add Product or Bookable Service to {activeShop.name}
            </h3>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setListingType('PRODUCT')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold ${
                  listingType === 'PRODUCT'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                Retail Product
              </button>
              <button
                type="button"
                onClick={() => setListingType('SERVICE')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-semibold ${
                  listingType === 'SERVICE'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 text-slate-700'
                }`}
              >
                <Wrench className="h-3.5 w-3.5" />
                Local Service
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={listingTitle}
                onChange={(e) => setListingTitle(e.target.value)}
                placeholder={
                  listingType === 'SERVICE'
                    ? 'e.g. Electrician Home Visit'
                    : 'e.g. Sona Masoori Rice (5 kg)'
                }
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={listingCategory}
                onChange={(e) => setListingCategory(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {(activeTownForShop?.enabled_categories ?? [
                  'Groceries',
                  'Food',
                  'Pharmacy',
                  'Electronics',
                  'Home Services',
                  'Repairs',
                ]).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                min="1"
                step="0.01"
                value={listingPriceInr}
                onChange={(e) => setListingPriceInr(e.target.value)}
                placeholder="Selling Price (₹)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="number"
                min="1"
                step="0.01"
                value={listingMrpInr}
                onChange={(e) => setListingMrpInr(e.target.value)}
                placeholder="MRP (₹, optional)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                required
                value={listingUnit}
                onChange={(e) => setListingUnit(e.target.value)}
                placeholder={listingType === 'SERVICE' ? 'e.g. per visit' : 'e.g. 5 kg bag'}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              {listingType === 'PRODUCT' ? (
                <input
                  type="number"
                  required
                  min="0"
                  value={listingStock}
                  onChange={(e) => setListingStock(e.target.value)}
                  placeholder="Stock Quantity"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              ) : (
                <input
                  type="number"
                  min="15"
                  value={listingDuration}
                  onChange={(e) => setListingDuration(e.target.value)}
                  placeholder="Estimated mins (e.g. 45)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              )}
            </div>

            <input
              type="text"
              value={listingDesc}
              onChange={(e) => setListingDesc(e.target.value)}
              placeholder="Short description (optional)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                <ImagePlus className="h-4 w-4 text-emerald-600" />
                {isUploadingItemImg ? 'Compressing WebP...' : 'Upload Image (max 150 KB)'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleImageUpload(e, 'listing')}
                />
              </label>

              <button
                type="submit"
                disabled={isCreatingListing}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {isCreatingListing ? 'Saving...' : 'Add to Catalogue'}
              </button>
            </div>
          </form>

          <div className="grid gap-3 sm:grid-cols-2">
            {shopListingsQuery.isLoading ? (
              <ProductGridSkeleton
                label="Loading catalogue…"
                count={4}
                className="grid gap-3 sm:col-span-2 sm:grid-cols-2"
              />
            ) : null}
            {!shopListingsQuery.isLoading &&
              listings.map((item) => {
              const isEditing = editingListingId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs"
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => void handleSaveListingEdit(e, item)}
                      className="space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-700">Edit Item</span>
                        <button
                          type="button"
                          onClick={() => setEditingListingId(null)}
                          className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                        >
                          Cancel
                        </button>
                      </div>
                      <input
                        type="text"
                        required
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        placeholder="Item title"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          required
                          value={editPriceInr}
                          onChange={(e) => setEditPriceInr(e.target.value)}
                          placeholder="Price (₹)"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={editMrpInr}
                          onChange={(e) => setEditMrpInr(e.target.value)}
                          placeholder="MRP (₹, opt)"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={editUnit}
                          onChange={(e) => setEditUnit(e.target.value)}
                          placeholder="Unit (e.g. 1 kg)"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                        />
                        {item.listing_type === 'PRODUCT' ? (
                          <input
                            type="number"
                            min="0"
                            step="1"
                            required
                            value={editStock}
                            onChange={(e) => setEditStock(e.target.value)}
                            placeholder="Stock"
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                          />
                        ) : null}
                      </div>
                      <textarea
                        rows={2}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder="Description (optional)"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={isSavingEdit}
                        className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {isSavingEdit ? 'Saving...' : 'Save Changes'}
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          {item.listing_type}
                        </span>
                        <p className="mt-1 truncate text-sm font-bold text-slate-900">{item.title}</p>
                        <p className="text-xs text-slate-500">
                          {formatPaiseToInr(item.price_paise)} / {item.unit_label} •{' '}
                          {item.listing_type === 'PRODUCT' ? `Stock: ${item.stock_qty}` : 'Service'}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditingListing(item)}
                          aria-label={`Edit ${item.title}`}
                          className="rounded-xl border border-slate-200 p-1.5 text-slate-600 hover:border-emerald-400 hover:text-emerald-700"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleArchiveListing(item.id, item.title)}
                          aria-label={`Archive ${item.title}`}
                          className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:border-red-300 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void listingRepository
                              .updateListingAvailability(item.id, { isAvailable: !item.is_available })
                              .then(() =>
                                queryClient.invalidateQueries({
                                  queryKey: ['listings', 'seller', activeShop.id],
                                }),
                              )
                          }
                          className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                            item.is_available
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.is_available ? 'Visible' : 'Hidden'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* TAB 4: Shop Settings */}
      {activeShop && activeTab === 'settings' ? (
        <form
          onSubmit={(e) => void handleSaveShopSettings(e)}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <h3 className="text-sm font-bold text-slate-900">
            Storefront Settings • {activeShop.name}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                WhatsApp Number *
              </label>
              <input
                type="tel"
                required
                value={settingsPhone}
                onChange={(e) => setSettingsPhone(e.target.value)}
                placeholder="9198XXXXXXXX"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                UPI ID (Optional)
              </label>
              <input
                type="text"
                value={settingsUpi}
                onChange={(e) => setSettingsUpi(e.target.value)}
                placeholder="shop@okicici"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Minimum Order (₹)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={settingsMinOrderInr}
                onChange={(e) => setSettingsMinOrderInr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Delivery Fee (₹, blank = town default)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={settingsDeliveryFeeInr}
                onChange={(e) => setSettingsDeliveryFeeInr(e.target.value)}
                placeholder="Town default"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Delivery Radius (km)
              </label>
              <input
                type="number"
                min="1"
                max="25"
                step="1"
                required
                value={settingsRadiusKm}
                onChange={(e) => setSettingsRadiusKm(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Street Address *
              </label>
              <input
                type="text"
                required
                value={settingsAddress}
                onChange={(e) => setSettingsAddress(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Landmark (Optional)
              </label>
              <input
                type="text"
                value={settingsLandmark}
                onChange={(e) => setSettingsLandmark(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSavingSettings}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {isSavingSettings ? 'Saving Settings...' : 'Save Shop Settings'}
          </button>
        </form>
      ) : null}

      {activeShop && activeTownForShop ? (
        <ShopQrPosterModal
          isOpen={posterOpen}
          onClose={() => setPosterOpen(false)}
          shopName={activeShop.name}
          townName={activeTownForShop.name}
          townSlug={activeTownForShop.slug}
          shopSlug={activeShop.slug}
        />
      ) : null}

      <OrderChatDrawer
        orderId={chatTarget?.orderId ?? null}
        orderNumber={chatTarget?.orderNumber ?? ''}
        peerLabel="Customer Chat"
        onClose={() => setChatTarget(null)}
      />
    </div>
  );
}
