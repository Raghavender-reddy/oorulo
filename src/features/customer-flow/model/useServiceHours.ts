import { useQuery } from '@tanstack/react-query';
import {
  DEFAULT_PLATFORM_CONFIG,
  fetchPlatformConfig,
  isWithinServiceHoursIst,
  type PlatformConfig,
} from '@/shared/lib/platformConfig';
import { isSupabaseConfigured } from '@/shared/lib/supabase';

export interface ServiceHours {
  readonly open: boolean;
  readonly config: PlatformConfig;
  /** For example "7:00 AM". */
  readonly opensAtLabel: string;
  readonly closesAtLabel: string;
}

function toLabel(hm: string): string {
  const [h = '0', m = '00'] = hm.split(':');
  const hour = Number(h);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}:${m.padStart(2, '0')} ${suffix}`;
}

/** Open or closed comes from the service hours in platform_settings (IST). */
export function useServiceHours(): ServiceHours {
  const query = useQuery({
    queryKey: ['platform-config'],
    staleTime: 1000 * 20,
    refetchInterval: 1000 * 30,
    enabled: isSupabaseConfigured(),
    queryFn: fetchPlatformConfig,
  });
  const config = query.data ?? DEFAULT_PLATFORM_CONFIG;
  return {
    open: isWithinServiceHoursIst(config),
    config,
    opensAtLabel: toLabel(config.serviceStartIst),
    closesAtLabel: toLabel(config.serviceEndIst),
  };
}
