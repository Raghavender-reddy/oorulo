import { MultiPlatformUpiPaymentAdapter } from '@/shared/adapters/payment/MultiPlatformUpiPaymentAdapter';
import { FcmNotificationAdapter } from '@/shared/adapters/notifications/FcmNotificationAdapter';
import { SupabaseAnalyticsAdapter } from '@/shared/adapters/supabase/SupabaseAnalyticsAdapter';
import { SupabaseListingRepository } from '@/shared/adapters/supabase/SupabaseListingRepository';
import { SupabaseOrderRepository } from '@/shared/adapters/supabase/SupabaseOrderRepository';
import { SupabaseShopRepository } from '@/shared/adapters/supabase/SupabaseShopRepository';
import { SupabaseStorageAdapter } from '@/shared/adapters/supabase/SupabaseStorageAdapter';
import { SupabaseTownRepository } from '@/shared/adapters/supabase/SupabaseTownRepository';
import { getSupabaseClient } from '@/shared/lib/supabase';
import type { IAnalyticsTracker } from '@/shared/ports/IAnalyticsTracker';
import type { IListingRepository } from '@/shared/ports/IListingRepository';
import type { INotificationProvider } from '@/shared/ports/INotificationProvider';
import type { IOrderRepository } from '@/shared/ports/IOrderRepository';
import type { IPaymentGateway } from '@/shared/ports/IPaymentGateway';
import type { IShopRepository } from '@/shared/ports/IShopRepository';
import type { IStorageProvider } from '@/shared/ports/IStorageProvider';
import type { ITownRepository } from '@/shared/ports/ITownRepository';

const client = getSupabaseClient();

export const townRepository: ITownRepository = new SupabaseTownRepository(client);
export const shopRepository: IShopRepository = new SupabaseShopRepository(client);
export const listingRepository: IListingRepository = new SupabaseListingRepository(client);
export const orderRepository: IOrderRepository = new SupabaseOrderRepository(client);
export const storageProvider: IStorageProvider = new SupabaseStorageAdapter(client);
export const paymentGateway: IPaymentGateway = new MultiPlatformUpiPaymentAdapter();
export const notificationProvider: INotificationProvider = new FcmNotificationAdapter(client);
export const analyticsTracker: IAnalyticsTracker = new SupabaseAnalyticsAdapter(client);
