import type { ConsoleCasesFilter } from '@/lib/api-types';
import { authenticateConsole } from '@/server/auth';
import { getMarketplaceNow, refreshCaseOverdue } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { getRepos } from '@/server/repos';

const VALID_FILTERS = new Set<ConsoleCasesFilter>(['stuck', 'overdue', 'resolved']);

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function GET(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);
    const url = new URL(request.url);
    const filterParam = url.searchParams.get('filter')?.trim();

    if (filterParam && !VALID_FILTERS.has(filterParam as ConsoleCasesFilter)) {
      throw new HttpError(
        400,
        'bad_request',
        `Invalid filter "${filterParam}". Expected stuck, overdue, or resolved.`
      );
    }

    const now = getMarketplaceNow(marketplace);
    // Refresh all marketplace cases first so newly overdue cases show under ?filter=overdue
    const allCases = await repos.cases.list({ marketplaceId: marketplace.id });
    await Promise.all(allCases.map((c) => refreshCaseOverdue(repos, marketplace, c, now)));

    const cases = await repos.cases.list({
      marketplaceId: marketplace.id,
      filter: filterParam ? (filterParam as ConsoleCasesFilter) : undefined,
    });

    return Response.json({
      cases,
      total: cases.length,
      serverTime: now.toISOString(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
