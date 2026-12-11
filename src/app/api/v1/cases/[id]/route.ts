import { authenticateMarketplace } from '@/server/auth';
import { loadCaseWithOverdueRefresh } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, HttpError } from '@/server/http';
import { getRepos } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateMarketplace(request, repos);
    const { id } = await context.params;
    const found = await loadCaseWithOverdueRefresh(repos, marketplace, id);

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
