import fs from 'node:fs';
import path from 'node:path';
import { createSupabaseRepos } from '../src/server/repos/supabase';
import { seedMarketplaceTrustData } from '../src/server/trust/seed-data';

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[k]) process.env[k] = v;
  }
}

async function main() {
  loadEnvLocal();

  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const apiKey = (process.env.DEMO_API_KEY || process.env.REFUNDOS_SECRET)?.trim();

  if (!url || !serviceKey) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
    process.exit(1);
  }
  if (!apiKey) {
    console.error('Missing DEMO_API_KEY.');
    process.exit(1);
  }

  const repos = createSupabaseRepos(url, serviceKey);

  const marketplace = await repos.marketplaces.upsert({
    id: 'bazaarnorth',
    name: 'BazaarNorth',
    apiKey,
    config: { clockOffsetHours: 0 },
  });

  // Reset bazaarnorth cases/events cleanly before seeding 15 customers, 8 sellers, ~220 orders, 60 cases
  const deleted = await repos.cases.deleteByMarketplace(marketplace.id);
  const seeded = await seedMarketplaceTrustData(repos, marketplace, new Date());

  console.log(
    `Seeded marketplace="${marketplace.id}" (cleared ${deleted} prior cases): ` +
      `${seeded.productsCount} products, ${seeded.ordersCount} orders, ${seeded.casesCount} cases.`
  );
}

main().catch((err) => {
  console.error('seed:trust failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
