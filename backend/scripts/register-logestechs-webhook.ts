/**
 * Registers (or rotates) the Logestechs shipment-status webhook: PUT {LOGESTECHS_BASE_URL}/secure/integration/webhook with
 * X-API-Key and { webhookUrl, webhookPassword } (provider documentation "Update your webhook URL and token").
 *
 * IMPORTANT: this changes where ALL future webhook calls of this API key's customer are sent, and replaces the previous token
 * (an empty token stops sending one). It is a DRY RUN unless `--apply` is passed. Never run it against production without
 * the release checklist (docs/order-lifecycle/LOGESTECHS_WEBHOOK_SETUP.md).
 *
 *   LOGESTECHS_BASE_URL=... LOGESTECHS_API_KEY=... LOGESTECHS_WEBHOOK_URL=https://<api-host>/api/v1/integrations/logestechs/webhook \
 *   LOGESTECHS_WEBHOOK_TOKEN=<random secret> npx tsx scripts/register-logestechs-webhook.ts [--apply]
 *
 * Secrets are never printed.
 */
import 'dotenv/config';

const read = (key: string) => process.env[key]?.trim() ?? '';

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const baseUrl = read('LOGESTECHS_BASE_URL').replace(/\/$/, '');
  const apiKey = read('LOGESTECHS_API_KEY');
  const webhookUrl = read('LOGESTECHS_WEBHOOK_URL');
  const token = read('LOGESTECHS_WEBHOOK_TOKEN');

  const problems: string[] = [];
  if (!baseUrl) problems.push('LOGESTECHS_BASE_URL is required');
  if (!apiKey) problems.push('LOGESTECHS_API_KEY is required');
  if (!/^https:\/\/[^\s]+\/integrations\/logestechs\/webhook$/.test(webhookUrl)) {
    problems.push('LOGESTECHS_WEBHOOK_URL must be an https URL ending with /integrations/logestechs/webhook');
  }
  if (token.length < 24) problems.push('LOGESTECHS_WEBHOOK_TOKEN must be a random secret of at least 24 characters');
  if (problems.length) {
    console.error(`Refusing to register:\n - ${problems.join('\n - ')}`);
    process.exit(1);
  }

  console.log(`Target: PUT ${baseUrl}/secure/integration/webhook`);
  console.log(`webhookUrl: ${webhookUrl}`);
  console.log(`webhookPassword: [${token.length} characters, not printed]`);
  if (!apply) {
    console.log('DRY RUN: nothing was sent. Re-run with --apply to register (this replaces the current URL and token).');
    return;
  }
  const response = await fetch(`${baseUrl}/secure/integration/webhook`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
    body: JSON.stringify({ webhookUrl, webhookPassword: token }),
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  // Documented answers: 200 "Webhook updated" (no body), 400, 401.
  console.log(`Logestechs answered HTTP ${response.status}`);
  if (response.status !== 200) process.exit(2);
  console.log('Registered. Verify with a sandbox package status change (LOGESTECHS_WEBHOOK_SETUP.md, "Verification").');
}

main().catch((error: unknown) => {
  console.error(`Registration failed: ${error instanceof Error ? error.message : 'unexpected error'}`);
  process.exit(1);
});
