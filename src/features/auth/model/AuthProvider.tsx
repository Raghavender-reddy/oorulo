import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { UserProfileSchema, type UserProfile } from '@/entities/user';
import {
  checkHasPermission,
  computePermissionsFromRoles,
  type OoruLoPermission,
} from '@/shared/lib/permissions';
import {
  isNativeApp,
  listenForAuthRedirect,
  NATIVE_AUTH_REDIRECT,
  openInSystemBrowser,
} from '@/shared/lib/nativeApp';
import { registerNativePush } from '@/shared/lib/nativePush';
import { useToastStore } from '@/shared/ui/toastStore';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

export type WorkspaceMode =
  | 'buyer'
  | 'seller'
  | 'admin'
  | 'qa'
  | 'inventory'
  | 'warehouse'
  | 'delivery'
  | 'support'
  | 'finance';

export type OoruLoRoleCode =
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'OPERATIONS_MANAGER'
  | 'CATALOG_MANAGER'
  | 'INVENTORY_MANAGER'
  | 'WAREHOUSE_MANAGER'
  | 'PICKER_PACKER'
  | 'DELIVERY_SUPERVISOR'
  | 'DELIVERY_PARTNER'
  | 'CUSTOMER_SUPPORT'
  | 'FINANCE_MANAGER'
  | 'CUSTOMER';

export interface VisibleNavPages {
  readonly orders: boolean;
  readonly saved: boolean;
  readonly map: boolean;
  readonly seller: boolean;
  readonly admin: boolean;
}

export interface UserCapabilities {
  readonly isBuyer: boolean;
  readonly isSeller: boolean;
  readonly isAdmin: boolean;
  readonly canAccessInventory: boolean;
  readonly canAccessWarehouse: boolean;
  readonly canAccessDelivery: boolean;
  readonly canAccessSupport: boolean;
  readonly canAccessFinance: boolean;
  readonly roles: readonly OoruLoRoleCode[];
  readonly permissions: readonly OoruLoPermission[];
  readonly authorizedWorkspaces: readonly WorkspaceMode[];
  readonly hasMultipleRoles: boolean;
  readonly adminTownIds: readonly string[];
  readonly ownedShopCount: number;
}

const DEFAULT_CAPABILITIES: UserCapabilities = {
  isBuyer: true,
  isSeller: false,
  isAdmin: false,
  canAccessInventory: false,
  canAccessWarehouse: false,
  canAccessDelivery: false,
  canAccessSupport: false,
  canAccessFinance: false,
  roles: ['CUSTOMER'],
  permissions: ['CATALOG_READ'],
  authorizedWorkspaces: ['buyer'],
  hasMultipleRoles: false,
  adminTownIds: [],
  ownedShopCount: 0,
};

export function computeCapabilitiesFromContext(params: {
  readonly profileRole?: string | null;
  readonly adminTownIds: readonly string[];
  readonly ownedShopCount: number;
  readonly roleCodes: readonly string[];
  readonly dbPermissionCodes?: readonly string[];
}): UserCapabilities {
  const roleSet = new Set<OoruLoRoleCode>(['CUSTOMER']);
  for (const code of params.roleCodes) {
    roleSet.add(code as OoruLoRoleCode);
  }
  if (params.profileRole === 'SUPER_ADMIN') {
    roleSet.add('SUPER_ADMIN');
  }
  if (params.adminTownIds.length > 0) {
    roleSet.add('ADMIN');
  }

  const isSuperOrAdmin = roleSet.has('SUPER_ADMIN') || roleSet.has('ADMIN');
  const isAdmin = isSuperOrAdmin || roleSet.has('OPERATIONS_MANAGER') || params.adminTownIds.length > 0;
  const isSeller = params.profileRole === 'SELLER' || params.ownedShopCount > 0;
  const canAccessInventory =
    isSuperOrAdmin || roleSet.has('INVENTORY_MANAGER') || roleSet.has('CATALOG_MANAGER');
  const canAccessWarehouse =
    isSuperOrAdmin ||
    roleSet.has('WAREHOUSE_MANAGER') ||
    roleSet.has('PICKER_PACKER') ||
    roleSet.has('OPERATIONS_MANAGER');
  const canAccessDelivery =
    isSuperOrAdmin || roleSet.has('DELIVERY_PARTNER') || roleSet.has('DELIVERY_SUPERVISOR');
  const canAccessSupport =
    isSuperOrAdmin || roleSet.has('CUSTOMER_SUPPORT') || roleSet.has('OPERATIONS_MANAGER');
  const canAccessFinance = isSuperOrAdmin || roleSet.has('FINANCE_MANAGER');

  const authorizedWorkspaces: WorkspaceMode[] = ['buyer'];
  if (isAdmin) authorizedWorkspaces.push('admin');
  if (isSuperOrAdmin) authorizedWorkspaces.push('qa');
  if (canAccessInventory) authorizedWorkspaces.push('inventory');
  if (canAccessWarehouse) authorizedWorkspaces.push('warehouse');
  if (canAccessDelivery) authorizedWorkspaces.push('delivery');
  if (canAccessSupport) authorizedWorkspaces.push('support');
  if (canAccessFinance) authorizedWorkspaces.push('finance');
  if (isSeller) authorizedWorkspaces.push('seller');

  const roles = Array.from(roleSet);
  const permissions = computePermissionsFromRoles(roles, params.dbPermissionCodes ?? []);

  return {
    isBuyer: true,
    isSeller,
    isAdmin,
    canAccessInventory,
    canAccessWarehouse,
    canAccessDelivery,
    canAccessSupport,
    canAccessFinance,
    roles,
    permissions,
    authorizedWorkspaces,
    hasMultipleRoles: authorizedWorkspaces.length > 1,
    adminTownIds: params.adminTownIds,
    ownedShopCount: params.ownedShopCount,
  };
}

const DEFAULT_VISIBLE_PAGES: VisibleNavPages = {
  orders: true,
  saved: true,
  map: true,
  seller: false,
  admin: false,
};

interface StoredWorkspacePrefs {
  readonly mode: WorkspaceMode;
  readonly pages: VisibleNavPages;
}

function getPrefsStorageKey(userId: string): string {
  return `oorulo-workspace-prefs-${userId}`;
}

function readStoredPrefs(userId: string): StoredWorkspacePrefs | null {
  try {
    const raw = localStorage.getItem(getPrefsStorageKey(userId));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredWorkspacePrefs>;
    if (!parsed.mode || !parsed.pages) {
      return null;
    }
    return {
      mode: parsed.mode,
      pages: {
        orders: parsed.pages.orders ?? true,
        saved: parsed.pages.saved ?? true,
        map: parsed.pages.map ?? true,
        seller: parsed.pages.seller ?? false,
        admin: parsed.pages.admin ?? false,
      },
    };
  } catch {
    return null;
  }
}

export function computeDefaultVisiblePages(
  caps: Pick<
    UserCapabilities,
    'isBuyer' | 'isSeller' | 'isAdmin' | 'hasMultipleRoles' | 'adminTownIds' | 'ownedShopCount'
  >,
): VisibleNavPages {
  return {
    orders: true,
    saved: true,
    map: true,
    seller: caps.isSeller,
    admin: caps.isAdmin,
  };
}

export interface AuthContextValue {
  readonly user: User | null;
  readonly session: Session | null;
  readonly profile: UserProfile | null;
  readonly capabilities: UserCapabilities;
  readonly hasPermission?: (perm: OoruLoPermission) => boolean;
  readonly activeWorkspace: WorkspaceMode;
  readonly visibleNavPages: VisibleNavPages;
  readonly isWorkspaceModalOpen: boolean;
  readonly isLoading: boolean;
  readonly isAuthModalOpen: boolean;
  readonly authModalDefaultMode: 'signin' | 'signup';
  readonly openAuthModal: (mode?: 'signin' | 'signup') => void;
  readonly closeAuthModal: () => void;
  readonly openWorkspaceModal: () => void;
  readonly closeWorkspaceModal: () => void;
  readonly applyWorkspacePreferences: (mode: WorkspaceMode, pages: VisibleNavPages) => void;
  readonly signInWithPassword: (email: string, password: string) => Promise<string | null>;
  readonly signInWithGoogle: () => Promise<string | null>;
  readonly signUpWithPassword: (params: {
    readonly email: string;
    readonly password: string;
    readonly fullName: string;
    readonly phone: string;
    readonly accountType: 'BUYER' | 'SELLER';
  }) => Promise<{ readonly error: string | null; readonly needsConfirmation: boolean }>;
  readonly signOut: () => Promise<void>;
  readonly refreshProfile: () => Promise<void>;
  readonly updatePreferredTown: (townId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const configured = isSupabaseConfigured();
  const client = getSupabaseClient();

  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [capabilities, setCapabilities] = useState<UserCapabilities>(DEFAULT_CAPABILITIES);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceMode>('buyer');
  const [visibleNavPages, setVisibleNavPages] = useState<VisibleNavPages>(DEFAULT_VISIBLE_PAGES);
  const [isWorkspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState<boolean>(configured);
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);
  const [authModalDefaultMode, setAuthModalDefaultMode] = useState<'signin' | 'signup'>('signin');

  // The user id we already had a session for; a different id appearing means a fresh sign in.
  const knownUserRef = useRef<string | null>(null);

  const fetchUserContext = useCallback(
    async (userId: string, freshLogin = false) => {
      const [profileRes, adminRes, shopsRes, userRolesRes] = await Promise.all([
        client.from('profiles').select('*').eq('id', userId).maybeSingle(),
        client.from('town_admins').select('town_id').eq('user_id', userId),
        client
          .from('shops')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', userId)
          .is('deleted_at', null),
        client
          .from('user_roles')
          .select('role:roles(code, role_permissions(permission:permissions(code)))')
          .eq('user_id', userId)
          .eq('is_active', true),
      ]);

      let nextProfile: UserProfile | null = null;
      if (!profileRes.error && profileRes.data) {
        const parsed = UserProfileSchema.safeParse(profileRes.data);
        if (parsed.success) {
          nextProfile = parsed.data;
        }
      }
      setProfile(nextProfile);

      const adminTownIds = !adminRes.error && adminRes.data
        ? (adminRes.data as Array<{ readonly town_id: string }>).map((row) => row.town_id)
        : [];
      const ownedShopCount = !shopsRes.error ? (shopsRes.count ?? 0) : 0;
      const roleCodes: string[] = [];
      const dbPermissionCodes: string[] = [];
      if (!userRolesRes.error && Array.isArray(userRolesRes.data)) {
        type RoleJoinRow = {
          code?: string;
          role_permissions?: Array<{
            permission?: { code?: string } | Array<{ code?: string }> | null;
          }>;
        };
        for (const row of userRolesRes.data as Array<{
          role?: RoleJoinRow | RoleJoinRow[] | null;
        }>) {
          const rolesArr = Array.isArray(row.role) ? row.role : row.role ? [row.role] : [];
          for (const r of rolesArr) {
            if (r?.code) roleCodes.push(r.code);
            for (const rp of r?.role_permissions ?? []) {
              const permsArr = Array.isArray(rp.permission)
                ? rp.permission
                : rp.permission
                  ? [rp.permission]
                  : [];
              for (const p of permsArr) {
                if (p?.code) dbPermissionCodes.push(p.code);
              }
            }
          }
        }
      }

      const nextCaps = computeCapabilitiesFromContext({
        profileRole: nextProfile?.role ?? null,
        adminTownIds,
        ownedShopCount,
        roleCodes,
        dbPermissionCodes,
      });
      setCapabilities(nextCaps);

      const saved = readStoredPrefs(userId);
      if (saved) {
        setActiveWorkspace(saved.mode);
        setVisibleNavPages(saved.pages);
      } else {
        setActiveWorkspace('buyer');
        setVisibleNavPages(computeDefaultVisiblePages(nextCaps));
        if (freshLogin && nextCaps.hasMultipleRoles) {
          setWorkspaceModalOpen(true);
        }
      }
    },
    [client],
  );

  useEffect(() => {
    if (!configured) {
      setIsLoading(false);
      return;
    }

    let mounted = true;
    void client.auth.getSession().then(async ({ data }) => {
      if (!mounted) {
        return;
      }
      setSession(data.session);
      if (data.session?.user) {
        knownUserRef.current = data.session.user.id;
        await fetchUserContext(data.session.user.id);
      }
      if (mounted) {
        setIsLoading(false);
      }
    });

    const { data: sub } = client.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        const freshLogin =
          event === 'SIGNED_IN' && knownUserRef.current !== nextSession.user.id;
        knownUserRef.current = nextSession.user.id;
        void fetchUserContext(nextSession.user.id, freshLogin);
      } else {
        knownUserRef.current = null;
        setProfile(null);
        setCapabilities(DEFAULT_CAPABILITIES);
        setActiveWorkspace('buyer');
        setVisibleNavPages(DEFAULT_VISIBLE_PAGES);
        setWorkspaceModalOpen(false);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [client, configured, fetchUserContext]);

  // Android app: Google sends the person back through a link carrying the session tokens.
  useEffect(() => {
    if (!configured || !isNativeApp()) {
      return undefined;
    }
    let stop: (() => void) | undefined;
    let cancelled = false;
    void listenForAuthRedirect(({ accessToken, refreshToken, type }) => {
      void client.auth
        .setSession({ access_token: accessToken, refresh_token: refreshToken })
        .then(({ error }) => {
          // A "forgot password" link: show the set-new-password screen inside the app.
          if (!error && type === 'recovery') {
            window.dispatchEvent(new Event('password-recovery-link'));
          }
        });
    }).then((remove) => {
      if (cancelled) {
        remove();
      } else {
        stop = remove;
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [client, configured]);

  // Android app: register this phone for real push alerts once someone is signed in.
  const signedInUserId = session?.user?.id ?? null;
  useEffect(() => {
    if (!configured || !isNativeApp() || !signedInUserId) {
      return undefined;
    }
    let stop: (() => void) | undefined;
    let cancelled = false;
    void registerNativePush(
      async (token) => {
        await client.rpc('save_native_push_token', { p_token: token });
      },
      (url) => {
        window.location.assign(url);
      },
      (title, body) => {
        useToastStore.getState().pushToast(body ? `${title}: ${body}` : title, 'success');
      },
    ).then((remove) => {
      if (cancelled) {
        remove();
      } else {
        stop = remove;
      }
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [client, configured, signedInUserId]);

  const openAuthModal = useCallback((mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalDefaultMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const openWorkspaceModal = useCallback(() => {
    setWorkspaceModalOpen(true);
  }, []);

  const closeWorkspaceModal = useCallback(() => {
    setWorkspaceModalOpen(false);
  }, []);

  const applyWorkspacePreferences = useCallback(
    (mode: WorkspaceMode, pages: VisibleNavPages) => {
      setActiveWorkspace(mode);
      setVisibleNavPages(pages);
      setWorkspaceModalOpen(false);
      if (session?.user) {
        try {
          localStorage.setItem(
            getPrefsStorageKey(session.user.id),
            JSON.stringify({ mode, pages }),
          );
        } catch {
          // Ignore storage quota issues
        }
      }
    },
    [session],
  );

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      const { error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        return error.message;
      }
      setAuthModalOpen(false);
      return null;
    },
    [client],
  );

  const signInWithGoogle = useCallback(async (): Promise<string | null> => {
    if (isNativeApp()) {
      const { data, error: nativeError } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: NATIVE_AUTH_REDIRECT, skipBrowserRedirect: true },
      });
      if (nativeError) return nativeError.message;
      if (!data?.url) return 'Could not start Google sign-in. Please try again.';
      const opened = await openInSystemBrowser(data.url);
      return opened ? null : 'Could not open the Google sign-in page.';
    }
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: typeof window !== 'undefined' ? window.location.href : undefined,
      },
    });
    if (error) {
      return error.message;
    }
    return null;
  }, [client]);

  const signUpWithPassword = useCallback(
    async (params: {
      readonly email: string;
      readonly password: string;
      readonly fullName: string;
      readonly phone: string;
      readonly accountType: 'BUYER' | 'SELLER';
    }) => {
      const { data, error } = await client.auth.signUp({
        email: params.email.trim(),
        password: params.password,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          data: {
            full_name: params.fullName.trim(),
            phone: params.phone.trim(),
            role: params.accountType,
          },
        },
      });
      if (error) {
        return { error: error.message, needsConfirmation: false };
      }
      const needsConfirmation = data.session === null;
      if (!needsConfirmation) {
        setAuthModalOpen(false);
      }
      return { error: null, needsConfirmation };
    },
    [client],
  );

  const signOut = useCallback(async () => {
    knownUserRef.current = null;
    setSession(null);
    setProfile(null);
    setCapabilities(DEFAULT_CAPABILITIES);
    setActiveWorkspace('buyer');
    setVisibleNavPages(DEFAULT_VISIBLE_PAGES);
    setWorkspaceModalOpen(false);
    try {
      localStorage.removeItem('oorulo-cart-storage');
      localStorage.removeItem('oorulo-saved-items');
    } catch {
      // ignore storage errors
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('manaoori:signout'));
    }
    await client.auth.signOut();
  }, [client]);

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await fetchUserContext(session.user.id);
    }
  }, [fetchUserContext, session]);

  const updatePreferredTown = useCallback(
    async (townId: string) => {
      if (!configured || !session?.user) {
        return;
      }
      const { error } = await client
        .from('profiles')
        .update({ preferred_town_id: townId })
        .eq('id', session.user.id);
      if (!error) {
        setProfile((prev) => (prev ? { ...prev, preferred_town_id: townId } : prev));
      }
    },
    [client, configured, session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      profile,
      capabilities,
      hasPermission: (perm: OoruLoPermission) => checkHasPermission(capabilities.permissions, perm),
      activeWorkspace,
      visibleNavPages,
      isWorkspaceModalOpen,
      isLoading,
      isAuthModalOpen,
      authModalDefaultMode,
      openAuthModal,
      closeAuthModal,
      openWorkspaceModal,
      closeWorkspaceModal,
      applyWorkspacePreferences,
      signInWithPassword,
      signInWithGoogle,
      signUpWithPassword,
      signOut,
      refreshProfile,
      updatePreferredTown,
    }),
    [
      session,
      profile,
      capabilities,
      activeWorkspace,
      visibleNavPages,
      isWorkspaceModalOpen,
      isLoading,
      isAuthModalOpen,
      authModalDefaultMode,
      openAuthModal,
      closeAuthModal,
      openWorkspaceModal,
      closeWorkspaceModal,
      applyWorkspacePreferences,
      signInWithPassword,
      signInWithGoogle,
      signUpWithPassword,
      signOut,
      refreshProfile,
      updatePreferredTown,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
