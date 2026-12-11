import { authenticateConsole } from '@/server/auth';
import { confirmCreditWithEngine, mutateCase } from '@/server/case-service';
import { corsOptionsResponse, handleRouteError, parseJson } from '@/server/http';
import { getRepos } from '@/server/repos';
import { ConsoleConfirmCreditBodySchema } from '@/server/schemas';

export async function OPTIONS(request: Request) {
  return corsOptionsResponse(request);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const repos = getRepos();
    const marketplace = await authenticateConsole(request, repos);
    const { id } = await context.params;
    const body = await parseJson(request, ConsoleConfirmCreditBodySchema);

    const saved = await mutateCase(repos, marketplace, id, body.expectedVersion, (cur, now) =>
      confirmCreditWithEngine(cur, body.utr, now)
    );

    return Response.json({ case: saved });
  } catch (err) {
    return handleRouteError(err);
  }
}
