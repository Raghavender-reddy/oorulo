import { SupabaseTownRepository } from '@/shared/adapters/supabase/SupabaseTownRepository';
import { getSupabaseClient } from '@/shared/lib/supabase';
import type { ITownRepository } from '@/shared/ports/ITownRepository';

export const townRepository: ITownRepository = new SupabaseTownRepository(getSupabaseClient());
