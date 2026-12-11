import { verifyWidgetToken } from '@/server/auth';
import { loadCaseWithOverdueRefresh } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { getRepos, NotFoundError } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const repos = getRepos();
    const { id } = await context.params;
    const claims = await verifyWidgetToken(request, id);

    const marketplace = await repos.marketplaces.findById(claims.marketplaceId);
    if (!marketplace) {
      throw new NotFoundError(`Marketplace ${claims.marketplaceId} not found.`);
    }

    const found = await loadCaseWithOverdueRefresh(repos, marketplace, id);
    if (found.customerId !== claims.customerId) {
      throw new HttpError(403, 'forbidden', 'Widget token customer mismatch.');
    }

    const sinceRaw = new URL(request.url).searchParams.get('since');
    if (sinceRaw !== null && sinceRaw.trim() !== '') {
      const sinceVersion = Number(sinceRaw);
      if (!Number.isInteger(sinceVersion) || sinceVersion < 0) {
        throw new HttpError(400, 'bad_request', 'since must be a non-negative integer version.');
      }
      if (found.version <= sinceVersion) {
        return new Response(null, { status: 304 });
      }
    }

    return Response.json({ case: found });
  } catch (err) {
    return handleRouteError(err);
  }
}
