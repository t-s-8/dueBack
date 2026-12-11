import { authenticateMarketplace } from '@/server/auth';
import { corsOptionsResponse, handleRouteError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { ProductSyncSchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const products = await parseJson(request, ProductSyncSchema);

    const synced = await repos.products.upsertMany(marketplace.id, products);
    return Response.json({
      syncedCount: synced.length,
      productIds: synced.map((p) => p.id),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
