import type { Order } from '@/lib/api-types';
import { authenticateMarketplace } from '@/server/auth';
import { corsOptionsResponse, handleRouteError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { CreateOrderBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const parsed = await parseJson(request, CreateOrderBodySchema);
    const rawOrder = 'order' in parsed ? parsed.order : parsed;

    const order: Order = {
      ...rawOrder,
      marketplaceId: marketplace.id,
    };

    const saved = await repos.orders.upsert(order);
    return Response.json({ ok: true, order: saved }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
