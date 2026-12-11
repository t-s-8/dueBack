import { authenticateConsole } from '@/server/auth';
import { getClockOffsetHours, getMarketplaceNow, refreshCaseOverdue } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { ConsoleAdvanceClockBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);
    const body = await parseJson(request, ConsoleAdvanceClockBodySchema);

    const nextOffset = getClockOffsetHours(marketplace) + body.hours;
    const updatedMarketplace = await repos.marketplaces.updateConfig(marketplace.id, {
      clockOffsetHours: nextOffset,
    });

    const now = getMarketplaceNow(updatedMarketplace);
    const allCases = await repos.cases.list({ marketplaceId: updatedMarketplace.id });
    const refreshed = await Promise.all(
      allCases.map((c) => refreshCaseOverdue(repos, updatedMarketplace, c, now))
    );

    const overdueCaseIds = refreshed
      .filter((c) => c.overdue && c.status !== 'resolved' && c.status !== 'closed_unresolved')
      .map((c) => c.id);

    return Response.json({
      advancedHours: body.hours,
      clockOffsetHours: nextOffset,
      serverTime: now.toISOString(),
      overdueCaseIds,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
