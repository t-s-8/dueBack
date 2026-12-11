import { authenticateConsole } from '@/server/auth';
import { getRiskRows } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError } from '@/server/http';
import { getRepos } from '@/server/repos';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function GET(request: Request) {
  try {
    const repos = getRepos();
    await authenticateConsole(request, repos);
    return Response.json({ rows: getRiskRows('customer') });
  } catch (err) {
    return handleRouteError(err);
  }
}
