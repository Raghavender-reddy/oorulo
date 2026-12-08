import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { UserProfileSchema, type UserProfile } from '@/entities/user';
import { getSupabaseClient, isSupabaseConfigured } from '@/shared/lib/supabase';

export interface AuthContextValue {
  readonly user: User | null;
  readonly session: Session | null;
  readonly profile: UserProfile | null;
  readonly isLoading: boolean;
  readonly isAuthModalOpen: boolean;
  readonly authModalDefaultMode: 'signin' | 'signup';
  readonly openAuthModal: (mode?: 'signin' | 'signup') => void;
  readonly closeAuthModal: () => void;
  readonly signInWithPassword: (email: string, password: string) => Promise<string | null>;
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
  const [isLoading, setIsLoading] = useState<boolean>(configured);
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);
  const [authModalDefaultMode, setAuthModalDefaultMode] = useState<'signin' | 'signup'>('signin');

  const fetchProfile = useCallback(
    async (userId: string) => {
      const { data, error } = await client
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!error && data) {
        const parsed = UserProfileSchema.safeParse(data);
        if (parsed.success) {
          setProfile(parsed.data);
          return;
        }
      }
      setProfile(null);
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
        await fetchProfile(data.session.user.id);
      }
      if (mounted) {
        setIsLoading(false);
      }
    });

    const { data: sub } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user) {
        void fetchProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [client, configured, fetchProfile]);

  const openAuthModal = useCallback((mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalDefaultMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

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
    await client.auth.signOut();
    setProfile(null);
  }, [client]);

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      await fetchProfile(session.user.id);
    }
  }, [fetchProfile, session]);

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
      isLoading,
      isAuthModalOpen,
      authModalDefaultMode,
      openAuthModal,
      closeAuthModal,
      signInWithPassword,
      signUpWithPassword,
      signOut,
      refreshProfile,
      updatePreferredTown,
    }),
    [
      session,
      profile,
      isLoading,
      isAuthModalOpen,
      authModalDefaultMode,
      openAuthModal,
      closeAuthModal,
      signInWithPassword,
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
