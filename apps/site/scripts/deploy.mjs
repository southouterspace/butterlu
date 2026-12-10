// The one way any environment gets deployed: node scripts/deploy.mjs <env>.
// Each run builds, checks, deploys, waits for /api/health, then runs the e2e
// suite against the deployed URL, and prints one JSON summary line.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

function run(cmd, args, extraEnv = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  if (res.status !== 0) fail(`${cmd} ${args.join(' ')} exited ${res.status}`);
}

function fail(reason) {
  console.error(`deploy: ${reason}`);
  process.exit(1);
}

// Missing setup only the owner can do. The session hook relays these lines
// to the agent as "report it, do not work around it".
function setupBlocked(reason) {
  console.error(`deploy-setup-blocked: ${reason}`);
  process.exit(1);
}

// The shared account that hosts Quote Goat. Butterlu must never deploy there.
const FORBIDDEN_ACCOUNTS = new Set(['d85e596fe8902fb82e35f754fac9ffb8']);

// Butterlu deploys only to its own Cloudflare account, pinned in wrangler.jsonc.
// CLOUDFLARE_ACCOUNT_ID overrides the config in wrangler, so a token for any
// other account (the shared one that hosts Quote Goat) must be refused here.
function pinnedAccount() {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const pinned = config.match(/^\s*"account_id":\s*"([0-9a-f]{32})"/m)?.[1];
  if (!pinned) return { blocked: 'wrangler.jsonc pins no account_id; Butterlu needs its own Cloudflare account (apps/site/README.md, one-time setup)' };
  const fromEnv = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (fromEnv && fromEnv !== pinned) return { blocked: `CLOUDFLARE_ACCOUNT_ID is ${fromEnv}, not Butterlu's account ${pinned}` };
  return { pinned };
}

function onCleanSyncedMain() {
  if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') return 'stage deploys only from main';
  if (git('status', '--porcelain')) return 'working tree is dirty';
  git('fetch', '--quiet', 'origin', 'main');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) return 'HEAD is not origin/main';
  return null;
}

// Branch names end in their unique part (claude/<topic>-<id>), so a long
// name keeps a hash of the whole branch instead of being cut at the tail.
function previewName() {
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const slug = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (slug.length <= 40) return slug;
  const hash = createHash('sha1').update(branch).digest('hex').slice(0, 8);
  return `${slug.slice(0, 31).replace(/-+$/, '')}-${hash}`;
}

// Wrangler records each deploy as one ND-JSON entry in this file. Reading it
// avoids parsing the human output, which mixes progress lines into --json.
function wrangler(args, type) {
  const out = join(mkdtempSync(join(tmpdir(), 'wrangler-')), 'out.ndjson');
  run('bunx', ['wrangler', ...args, '--message', git('rev-parse', '--short', 'HEAD')], {
    WRANGLER_OUTPUT_FILE_PATH: out,
  });
  return readFileSync(out, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .find((e) => e.type === type);
}

// Wrangler prefixes https:// only on workers.dev targets; routes come bare.
function workersDev(urls = []) {
  const url = urls.find((u) => u.includes('workers.dev')) ?? urls[0];
  return url && !url.startsWith('http') ? `https://${url}` : url;
}

// A secret or setting changed in the Cloudflare dashboard marks the Worker as
// "last deployed from the dashboard". Wrangler then diffs against the dashboard
// before deploying, and the diff needs reads the Worker-scoped stage token lacks,
// so every later deploy fails ("Unable to fetch bindings, routes, or services
// metadata"). Re-saving one setting through the API, unchanged, clears the mark.
async function clearDashboardMark(workerName) {
  const api = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/workers`;
  const headers = { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` };
  const getJson = (path) => fetch(`${api}${path}`, { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const lastFrom = async () => (await getJson(`/services/${workerName}`))?.result?.default_environment?.script?.last_deployed_from;
  const before = await lastFrom();
  if (before === undefined) return console.log(`deploy: could not read how ${workerName} was last changed; deploying as is`);
  if (before !== 'dash') return;
  const settings = await getJson(`/scripts/${workerName}/settings`);
  if (typeof settings?.result?.logpush !== 'boolean') fail(`${workerName} was last changed in the dashboard and its settings could not be read; re-save any setting through the API, then deploy again`);
  const form = new FormData();
  form.append('settings', new Blob([JSON.stringify({ logpush: settings.result.logpush })], { type: 'application/json' }));
  const res = await fetch(`${api}/scripts/${workerName}/settings`, { method: 'PATCH', headers, body: form }).catch(() => null);
  if (!res?.ok || (await lastFrom()) === 'dash') fail(`${workerName} was last changed in the dashboard and re-saving its settings did not clear that (HTTP ${res?.status ?? 'none'})`);
  console.log(`deploy: ${workerName} was last changed in the dashboard; re-saved its settings through the API so wrangler can deploy`);
}

const ENVIRONMENTS = {
  preview: {
    precondition: () => {
      if (git('rev-parse', '--abbrev-ref', 'HEAD') === 'main') return 'preview a branch, not main';
      return git('status', '--porcelain', '--', '.') ? 'apps/site has uncommitted changes; the Preview must match a commit' : null;
    },
    check: 'build',
    placeholders: true,
    deploy: () => workersDev(wrangler(['preview', '--name', previewName()], 'preview')?.preview_urls),
  },
  stage: {
    precondition: onCleanSyncedMain,
    check: 'validate',
    placeholders: true,
    mustReach: true,
    before: () => clearDashboardMark('butterlu-site-stage'),
    deploy: () => workersDev(wrangler(['deploy', '--env='], 'deploy')?.targets),
  },
  production: {
    precondition: () =>
      process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_EVENT_NAME === 'release'
        ? null
        : 'production deploys only from .github/workflows/release.yml on a published release',
    check: 'validate',
    mustReach: true,
    deploy: () => workersDev(wrangler(['deploy', '--env=production'], 'deploy')?.targets),
  },
};

// "unreachable" means no HTTP response at all: the Claude sandbox blocks
// *.workers.dev unless the environment's network policy allows it.
async function healthy(url) {
  let answered = false;
  for (let i = 0; i < 15; i++) {
    try {
      const res = await fetch(new URL('/api/health', url), { signal: AbortSignal.timeout(5000) });
      answered = true;
      if (res.ok) return 'ok';
    } catch {}
    await new Promise((r) => setTimeout(r, 2000));
  }
  return answered ? 'unhealthy' : 'unreachable';
}

const name = process.argv[2];
const env = ENVIRONMENTS[name];
if (!env) fail(`usage: node scripts/deploy.mjs <${Object.keys(ENVIRONMENTS).join('|')}>`);
if (!process.env.CLOUDFLARE_API_TOKEN) setupBlocked('CLOUDFLARE_API_TOKEN is not set (see apps/site/README.md, one-time setup)');
const account = pinnedAccount();
if (account.blocked) setupBlocked(account.blocked);
if (FORBIDDEN_ACCOUNTS.has(account.pinned)) setupBlocked(`account ${account.pinned} belongs to another project; Butterlu needs its own`);
process.env.CLOUDFLARE_ACCOUNT_ID = account.pinned;
const blocked = env.precondition();
if (blocked) fail(blocked);

// Empty photo slots show placeholders on stage and previews only (src/lib/placeholders.ts).
// Set on process.env so the build, its checks and the e2e run against the deployed URL agree.
if (env.placeholders) process.env.BUTTERLU_PLACEHOLDERS = '1';
else delete process.env.BUTTERLU_PLACEHOLDERS;
// Feature flags are on per environment (src/lib/flags.ts); the build and the e2e run read this.
process.env.BUTTERLU_ENV = name;
run('bun', ['run', env.check]);
await env.before?.();
const url = env.deploy();
if (!url) fail('wrangler reported no URL');

const health = await healthy(url);
let e2e = 'skipped';
if (health === 'ok') {
  const res = spawnSync('bunx', ['e2e', 'run'], { stdio: 'inherit', env: { ...process.env, E2E_BASE_URL: url, E2E_ENVIRONMENT: name } });
  e2e = res.status === 0 ? 'passed' : 'failed';
}

const summary = { env: name, url, commit: git('rev-parse', '--short', 'HEAD'), health, e2e };
console.log(`deploy-summary ${JSON.stringify(summary)}`);
if (health === 'unhealthy' || e2e === 'failed' || (env.mustReach && health !== 'ok')) process.exit(1);
