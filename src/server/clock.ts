import type { Case } from '@/lib/api-types';
import { markOverdue } from '@/lib/dueback-engine';
import { ConflictError, type MarketplaceRecord, type RepoBundle } from './repos';

export function getClockOffsetHours(marketplace: MarketplaceRecord): number {
  const raw = marketplace.config?.clockOffsetHours;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
}

export function getMarketplaceNow(marketplace: MarketplaceRecord, realNow: Date = new Date()): Date {
  const offsetHours = getClockOffsetHours(marketplace);
  return new Date(realNow.getTime() + offsetHours * 60 * 60 * 1000);
}

/**
 * Checks whether a case has crossed its demo deadline under the marketplace clock.
 * Runs markOverdue through the deterministic engine and persists with optimistic locking.
 * Idempotent: returns the case unchanged if already overdue, closed, or within deadline.
 */
export async function refreshCaseOverdue(
  repos: RepoBundle,
  marketplace: MarketplaceRecord,
  c: Case,
  now: Date
): Promise<Case> {
  if (c.status === 'resolved' || c.status === 'closed_unresolved') {
    return c;
  }
  if (c.overdue || !c.deadlineAt) {
    return c;
  }

  const deadlineMs = Date.parse(c.deadlineAt);
  if (Number.isNaN(deadlineMs) || now.getTime() < deadlineMs) {
    return c;
  }

  const res = markOverdue(c, {}, now);
  if (!res.ok || res.events.length === 0) {
    return c;
  }

  try {
    const saved = await repos.cases.saveWithVersion(res.case, c.version);
    await repos.events.append(res.events, marketplace.id);
    return saved;
  } catch (err) {
    if (err instanceof ConflictError) {
      const latest = await repos.cases.findById(marketplace.id, c.id);
      if (latest) return latest;
    }
    throw err;
  }
}
