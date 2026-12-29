// Exercises isolated local fixtures. No production credentials or hosted database.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const files = []
function suite(base, names) {
  for (const name of names.split(/\s+/).filter(Boolean)) {
    const path = base + '/' + name + '.test.ts'
    if (!existsSync(join(root, path))) throw new Error('Missing required security suite ' + path)
    files.push(path)
  }
}
suite('apps/desktop/src/main', [
  'auth-service auth-loopback profile-service external-auth-pkce extension-auth-service',
  'provider-access provider-registry-service computer-use-service permission-service approval-gateway',
  'extension-host-manager extension-secrets extension-sandbox extension-sandbox-state',
  'extension-runtime-sandbox extension-workspace-trust code-terminal-service',
  'ipc-payload renderer-security windows-release-asset windows-release-updates windows-update-trust windows-update-config startup-logger app-settings-service'
].join(' '))
suite('packages/shared-contracts/src', 'provider-address app-settings channel-security env-secrets sentinel/approval sentinel/hard-guards sentinel/permission-modes')
suite('packages/computer-use/src', 'desktop-scope injection safety acl policy audit scripting-gates script-safety section47-guards verification-integrity')
suite('packages/secure-storage/src', 'index')
suite('packages/sentinel/src', 'secret-redactor')
suite('apps/renderer/src/components', 'gateway-url')

const tests = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=3', ...files],
  { stdio: 'inherit', cwd: root })
if (tests.error) throw tests.error
if (tests.status !== 0) process.exit(tests.status ?? 1)

if (process.argv.includes('--sql')) {
  const load = createRequire(join(root, '.local/security-sql/package.json'))
  const { PGlite } = load('@electric-sql/pglite')
  const db = new PGlite()
  const read = name => readFileSync(join(root, 'supabase', name + '.sql'), 'utf8')
  const guard = read('tests/account_boundaries')
  async function mustRefuse(message) {
    await assert.rejects(db.exec(guard), message)
    await db.exec('rollback')
  }
  try {
    await db.exec('create role anon; create role authenticated; create role supabase_auth_admin;')
    await db.exec(read('migrations/20261215000100_signup_email_policy'))
    await db.exec(read('tests/signup_email_policy'))
    await db.exec(guard)
    const report = async () => (await db.query(read('tests/release_readiness'))).rows[0]
    const liveChecks = await report()
    assert.equal(liveChecks.invoker_ok, true)
    assert.equal(liveChecks.grants_ok, true)
    assert.equal(Number(liveChecks.signup_cases_passed), 9)
    assert.equal(Number(liveChecks.table_review_count), 0)
    await db.exec('create table public.sxclaw_sample(owner_id uuid)')
    assert.equal(Number((await report()).table_review_count), 1)
    await mustRefuse(/Enable RLS/)
    await db.exec('alter table public.sxclaw_sample enable row level security')
    await db.exec(guard)
    await db.exec('grant insert on public.sxclaw_sample to anon')
    assert.equal(Number((await report()).table_review_count), 1)
    await mustRefuse(/Review table privileges/)
    await db.exec('revoke insert on public.sxclaw_sample from anon; grant truncate on public.sxclaw_sample to authenticated')
    assert.equal(Number((await report()).table_review_count), 1)
    await mustRefuse(/Review table privileges/)
    await db.exec('revoke truncate on public.sxclaw_sample from authenticated')
    await db.exec(guard)
    assert.equal(Number((await report()).table_review_count), 0)
    console.log('PASS local PostgreSQL signup hook, role grants and RLS checks')
  } finally {
    await db.close()
  }
} else {
  console.log('PostgreSQL checks omitted. Use --sql for the isolated local database suite.')
}
