import { authenticateMarketplace, signWidgetToken } from '@/server/auth';
import { loadCaseWithOverdueRefresh } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { WidgetTokenBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const body = await parseJson(request, WidgetTokenBodySchema);

    const found = await loadCaseWithOverdueRefresh(repos, marketplace, body.caseId);
    if (body.customerId && found.customerId !== body.customerId) {
      throw new HttpError(
        403,
        'forbidden',
        'customerId does not match the customer on this case.'
      );
    }

    const { token, expiresAt } = await signWidgetToken({
      caseId: found.id,
      customerId: found.customerId,
      marketplaceId: marketplace.id,
    });

    return Response.json(
      {
        token,
        expiresAt,
        embedUrl: `/embed?token=${encodeURIComponent(token)}`,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
