import { handleRouteError } from '@/server/http';
import { getRepoMode, getRepos, isDatabaseConfigured } from '@/server/repos';

export async function GET(request: Request) {
  // Touch request URL so Next.js 16 evaluates health dynamically per request.
  void request.url;
  try {
    const mode = getRepoMode();
    if (isDatabaseConfigured()) {
      const repos = getRepos();
      try {
        await repos.marketplaces.findById('bazaarnorth');
      } catch {
        return Response.json(
          {
            ok: false,
            storage: 'supabase: error',
            mode,
          },
          { status: 503, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return Response.json(
        {
          ok: true,
          storage: 'supabase: connected',
          mode,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return Response.json(
      {
        ok: true,
        storage: 'memory fallback',
        mode,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
