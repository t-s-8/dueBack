import { verifyWidgetToken } from '@/server/auth';
import { ingestEmbedEvidence } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError, parseJson } from '@/server/http';
import { getRepos, NotFoundError } from '@/server/repos';
import { EmbedEvidenceBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(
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

    const found = await repos.cases.findById(marketplace.id, id);
    if (!found) {
      throw new NotFoundError(`Case ${id} not found.`);
    }
    if (found.customerId !== claims.customerId) {
      throw new HttpError(403, 'forbidden', 'Widget token customer mismatch.');
    }

    const body = await parseJson(request, EmbedEvidenceBodySchema);
    const result = await ingestEmbedEvidence(repos, marketplace, id, body);

    return Response.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
