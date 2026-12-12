import { getSingletonMemoryRepos } from './memory';
import { createSupabaseRepos } from './supabase';
import { ConfigMissingError, type RepoBundle } from './types';

export * from './types';
export { createMemoryRepos, DEFAULT_MARKETPLACE_ID } from './memory';

/**
 * Repository selector:
 * - Uses Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.
 * - Falls back to in-memory ONLY when NODE_ENV !== 'production'.
 * - Throws ConfigMissingError (503) in production if Supabase credentials are missing.
 */
export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

export function getRepoMode(): 'supabase' | 'memory' {
  if (isDatabaseConfigured()) {
    return 'supabase';
  }
  if (process.env.NODE_ENV === 'production') {
    throw new ConfigMissingError(
      'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production.'
    );
  }
  return 'memory';
}

export function getRepos(): RepoBundle {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (url && key) {
    return createSupabaseRepos(url, key);
  }

  if (process.env.NODE_ENV === 'production') {
    throw new ConfigMissingError(
      'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production.'
    );
  }

  return getSingletonMemoryRepos();
}
