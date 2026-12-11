import { getStorageHealth } from '@/lib/server-refunds';

export async function GET(request: Request) {
  // Touch request URL so Next.js 16 evaluates health dynamically per request.
  void request.url;
  const health = await getStorageHealth();
  return Response.json(
    {
      ok: true,
      storage: health.status,
      mode: health.mode,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
