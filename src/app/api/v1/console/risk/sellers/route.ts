import type { RiskTier } from '@/lib/api-types';
import { authenticateConsole } from '@/server/auth';
import { getMarketplaceNow } from '@/server/clock';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { getRepos } from '@/server/repos';
import { computeSellerRisk } from '@/server/trust';

const VALID_TIERS = new Set<RiskTier>([
  'TRUSTED',
  'WATCH',
  'REVIEW_REQUIRED',
  'INSUFFICIENT_HISTORY',
]);

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function GET(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);
    const url = new URL(request.url);
    const tierParam = url.searchParams.get('tier')?.trim();

    if (tierParam && !VALID_TIERS.has(tierParam as RiskTier)) {
      throw new HttpError(
        400,
        'bad_request',
        `Invalid tier "${tierParam}". Expected TRUSTED, WATCH, REVIEW_REQUIRED, or INSUFFICIENT_HISTORY.`
      );
    }

    const [orders, cases, products] = await Promise.all([
      repos.orders.listByMarketplace(marketplace.id),
      repos.cases.list({ marketplaceId: marketplace.id }),
      repos.products.listByMarketplace(marketplace.id),
    ]);

    const now = getMarketplaceNow(marketplace);
    let rows = computeSellerRisk(orders, cases, products, marketplace, now);
    if (tierParam) {
      rows = rows.filter((r) => r.tier === tierParam);
    }

    return Response.json({ rows });
  } catch (err) {
    return handleRouteError(err);
  }
}
