import { authenticateConsole } from '@/server/auth';
import { corsOptionsResponse, handleRouteError } from '@/server/http';
import { getRepos } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);

    const resetCount = await repos.cases.deleteByMarketplace(marketplace.id);
    await repos.marketplaces.updateConfig(marketplace.id, { clockOffsetHours: 0 });

    return Response.json({
      resetCount,
      clockOffsetHours: 0,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
