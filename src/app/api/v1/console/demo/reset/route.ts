import { authenticateConsole } from '@/server/auth';
import { corsOptionsResponse, handleRouteError } from '@/server/http';
import { getRepos } from '@/server/repos';
import { seedMarketplaceTrustData } from '@/server/trust/seed-data';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);

    const resetCount = await repos.cases.deleteByMarketplace(marketplace.id);
    const resetMarketplace = await repos.marketplaces.updateConfig(marketplace.id, {
      clockOffsetHours: 0,
    });

    const seeded = await seedMarketplaceTrustData(repos, resetMarketplace, new Date());

    return Response.json({
      resetCount,
      clockOffsetHours: 0,
      seededOrders: seeded.ordersCount,
      seededCases: seeded.casesCount,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
