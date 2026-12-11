import { authenticateConsole, signWidgetToken } from '@/server/auth';
import { loadCaseWithOverdueRefresh } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { ConsoleWidgetTokenBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(request: Request) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);
    const body = await parseJson(request, ConsoleWidgetTokenBodySchema);

    const found = await loadCaseWithOverdueRefresh(repos, marketplace, body.caseId);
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
