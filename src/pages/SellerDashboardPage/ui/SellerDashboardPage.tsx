import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  MessageSquare,
  Pencil,
  PlusCircle,
  Power,
  QrCode,
  Settings,
  Store,
  Trash2,
  Wrench,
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
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

const NEXT_SELLER_STATUSES: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function SellerDashboardPage() {
  const { user, profile, openAuthModal } = useAuth();
  const { launchedTowns, activeTown } = useTownContext();
  const queryClient = useQueryClient();

  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'orders' | 'catalogue' | 'settings' | 'onboard'>('orders');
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

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Seller &amp; Service Provider Studio
          </h1>
          <p className="text-xs text-slate-500">
            Manage store availability, products/services, compressed images, and live orders
          </p>
        </div>

        <div className="flex items-center gap-2">
          {ownedShops.length > 0 ? (
            <select
              value={activeShop?.id ?? ''}
              onChange={(e) => setSelectedShopId(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {ownedShops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => setActiveTab('onboard')}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            New Shop / Service
          </button>
        </div>
      </div>

      {statusMsg ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {statusMsg}
        </div>
      ) : null}

      {activeShop && activeTab !== 'onboard' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">{activeShop.name}</h2>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  activeShop.is_open
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {activeShop.is_open ? 'ACCEPTING ORDERS' : 'CLOSED'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {activeShop.shop_kind.replace('_', ' ')} • {activeShop.address_line}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleToggleShopOpen()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Power className="h-3.5 w-3.5 text-emerald-600" />
              {activeShop.is_open ? 'Go Offline' : 'Go Online'}
            </button>
            <button
              type="button"
              onClick={() => setPosterOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <QrCode className="h-3.5 w-3.5 text-emerald-600" />
              Counter QR
            </button>
          </div>
        </div>
      ) : null}

      {ownedShops.length > 0 ? (
        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'orders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Live Orders ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('catalogue')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'catalogue' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Catalogue ({listings.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-1 rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'settings' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            Shop Settings
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('onboard')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'onboard' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Register Store / Service
          </button>
        </div>
      ) : null}

      {/* TAB 1: Onboarding Form (shown if no shops yet or selected) */}
      {ownedShops.length === 0 || activeTab === 'onboard' ? (
        <form
          onSubmit={(e) => void handleCreateShop(e)}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <h2 className="text-base font-bold text-slate-900">
            Register Retail Shop or Service Provider
          </h2>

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
                {(defaultTown?.enabled_categories ?? [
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

      {/* TAB 2: Live Seller Order Board */}
      {activeShop && activeTab === 'orders' ? (
        <section className="space-y-3">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              No orders yet for {activeShop.name}. New orders appear here in real time.
            </div>
          ) : (
            orders.map((order) => {
              const nextActions = NEXT_SELLER_STATUSES[order.status];
              return (
                <article
                  key={order.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div>
                      <span className="text-sm font-extrabold text-slate-900">
                        {order.order_number}
                      </span>
                      <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-800">
                        {order.status.replace(/_/g, ' ')}
                      </span>
                      <p className="mt-1 text-xs text-slate-600">
                        {order.delivery_address} • {order.buyer_phone}
                      </p>
                      {order.service_slot ? (
                        <p className="mt-0.5 text-xs font-semibold text-emerald-700">
                          Service Slot: {order.service_slot}
                        </p>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-extrabold text-emerald-700">
                        {formatPaiseToInr(order.total_paise)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {order.payment_method} • {order.payment_status}
                      </p>
                    </div>
                  </div>

                  <ul className="mt-2.5 space-y-1 text-xs text-slate-700">
                    {order.items.map((item) => (
                      <li key={item.listing_id}>
                        {item.title_snapshot} &times; {item.qty} (
                        {formatPaiseToInr(item.line_total_paise)})
                      </li>
                    ))}
                  </ul>

                  <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    {nextActions.map((nextStatus) => (
                      <button
                        key={nextStatus}
                        type="button"
                        onClick={() => void handleOrderTransition(order.id, nextStatus)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          nextStatus === 'CANCELLED'
                            ? 'border border-red-200 bg-red-50 text-red-700'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                        }`}
                      >
                        Mark {nextStatus.replace(/_/g, ' ')}
                      </button>
                    ))}

                    {order.payment_status !== 'PAID' && order.status !== 'CANCELLED' ? (
                      <button
                        type="button"
                        onClick={() => void handleMarkPaid(order.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-emerald-600 px-3 py-1.5 text-xs font-semibold text-emerald-700"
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
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                      Chat Customer
                    </button>
                  </div>
                </article>
              );
            })
          )}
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
            {listings.map((item) => {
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
