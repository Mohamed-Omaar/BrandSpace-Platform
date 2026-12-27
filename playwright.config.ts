import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Load `.env.test` into this process.
 *
 * The Control Center is a real database-backed application from Phase 2A
 * onwards, so the served admin app needs the test database's connection details.
 *
 * This does NOT reuse `loadEnvFile` from @brandspace/database, deliberately:
 * Playwright transpiles this config to CommonJS, and loading a module from
 * `tests/` here would register a CommonJS copy of it that then breaks the ESM
 * import of the same module from the spec files. The behaviour is identical —
 * an existing variable is never overwritten, so CI-injected values still win.
 */
function loadTestEnv(): void {
  const file = path.join(__dirname, '.env.test');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    if (key === '' || key in process.env) continue;
    process.env[key] = trimmed.slice(separator + 1).trim();
  }
}

loadTestEnv();

/**
 * Playwright configuration — F-04, extended in Phase 2A.
 *
 * CHROMIUM ONLY, deliberately. The value of cross-browser testing arrives with
 * behaviour that could plausibly differ between engines; more projects are added
 * when there is such behaviour (recorded in docs/DECISIONS.md).
 *
 * No test contacts an external service. The public website and the customer
 * dashboard are statically rendered; the Control Center talks only to the local
 * test database, signing in with a throwaway account that `pnpm e2e:seed`
 * creates seconds earlier. No real credential is involved anywhere.
 */

const PORTS = { web: 3100, dashboard: 3101, admin: 3102, api: 3103, worker: 3104 } as const;

/**
 * The stand-in for Resend's HTTP API — `tests/e2e/fake-resend.ts`.
 *
 * It is a SERVER rather than an in-process stub because the thing under test is
 * that configuration activated in the Control Center changes which adapter a
 * customer signup reaches, in a different process. Substituting anything above
 * the socket would prove only that the substitution happened. Nothing here has
 * or needs a Resend account.
 */
const FAKE_RESEND_PORT = 3105;

/**
 * PR C — the stand-in for the web, `tests/e2e/fake-web.ts`. The dashboard and
 * the API read every https link from it (`WEB_READER_FIXTURE_PORT`, a
 * development double refused in production).
 */
const FAKE_WEB_PORT = 3106;

/**
 * The service token the dashboard presents to the API's internal email route.
 *
 * NOT A SECRET IN ANY MEANINGFUL SENSE — it authorises one capability against a
 * server this suite started seconds ago and tears down at the end. It is
 * written here, from a fixed string, so the suite does not depend on a value in
 * `.env.test` that a developer may not have.
 */
const E2E_SERVICE_TOKEN = 'e2e-only-internal-service-token-0123456789abcdef';

/**
 * Optional override for the Chromium binary.
 *
 * CI installs the exact browser build this Playwright version expects, so it
 * leaves this unset. It exists for sandboxes and developer machines that already
 * have a compatible Chromium and should not re-download one. Setting it never
 * changes what is tested — only which binary runs the tests.
 */
const chromiumExecutable = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'];
const launchOptions = chromiumExecutable ? { executablePath: chromiumExecutable } : {};

const PLACEHOLDER_DATABASE_URL = 'postgresql://placeholder:placeholder@localhost:5432/placeholder';

/**
 * Environment for a served app.
 *
 * THE ABSENCE OF A CREDENTIAL IS PART OF WHAT IS UNDER TEST. Each app gets
 * exactly what its job needs and nothing more (F-07: a tenant-facing process
 * must not be able to open a cross-tenant connection even if it tried).
 *
 *   - web       — a PLACEHOLDER database url. The marketing site is statically
 *                 rendered and touches no database at all.
 *   - dashboard — the real TENANT url and the customer signing key. From Phase
 *                 2B this is a real database-backed application: it
 *                 authenticates customers and reads workspace data through the
 *                 tenant role. It is given NO `DATABASE_PLATFORM_URL` and NO
 *                 `SECRET_VAULT_KEK`, so a cross-tenant read is impossible in
 *                 the served process rather than merely un-attempted.
 *   - admin     — additionally the PLATFORM url and the vault key, because
 *                 signing in, activating configuration and storing a secret are
 *                 the journeys the admin suite exercises.
 *
 * Every value comes from .env.test; none is hard-coded.
 */
function serverEnv(app: keyof typeof PORTS): Record<string, string> {
  if (app === 'web') {
    return { DATABASE_URL: PLACEHOLDER_DATABASE_URL };
  }

  const env: Record<string, string> = {
    DATABASE_URL: process.env['DATABASE_URL'] ?? PLACEHOLDER_DATABASE_URL,
    APP_ENV: 'development',
    /*
     * ONE OBJECT STORE FOR EVERY PROCESS IN THE SUITE. The dashboard accepts the
     * upload and the worker reads the bytes back, so a per-process store makes
     * every queued ingestion fail on a file that "does not exist". Pinning the
     * directory here also keeps the run self-contained rather than depending on
     * both processes computing the same temporary path.
     */
    BRANDSPACE_OBJECT_STORE_DIR:
      process.env['BRANDSPACE_OBJECT_STORE_DIR'] ??
      path.join(os.tmpdir(), 'brandspace-e2e-objects'),
  };

  // The design showcase is opt-in and refused in production. The suite enables
  // it for the dashboard only, which is also the assertion that the gate works:
  // the admin app never sets it, so a showcase route there stays a 404.
  // PR C — every https link the suite reads comes from the stand-in web site.
  if (app === 'dashboard' || app === 'api') {
    env['WEB_READER_FIXTURE_PORT'] = String(FAKE_WEB_PORT);
  }
  if (app === 'dashboard') {
    env['BRANDSPACE_DESIGN_SHOWCASE'] = '1';
    // So the upload DISPATCHES to the worker — since Phase 2C-4 the only
    // process that parses a document, in every environment.
    env['REDIS_URL'] = process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379/1';
    // Brand Brain chat is proxied to the API service. Without this the proxy
    // answers an honest 503 and the chat suite would be testing the fallback.
    env['BRANDSPACE_API_URL'] = `http://127.0.0.1:${PORTS.api}`;
    /*
     * SO THE DASHBOARD CAN ASK THE API TO SEND MAIL (F-07). It holds this and
     * not `SECRET_VAULT_KEK`, which is exactly the boundary the email suite
     * proves: real provider-backed delivery, originated here, with no
     * credential in this process that could perform it.
     */
    env['INTERNAL_SERVICE_TOKEN'] = E2E_SERVICE_TOKEN;
    /*
     * THE ORIGIN ITS EMAIL LINKS ARE BUILT FROM — set here, from `PORTS`, for
     * the same reason `BRANDSPACE_API_URL` is: the value in `.env.test` names a
     * developer's local ports, not this suite's. A verification link addressed
     * to port 3001 while the suite serves 3101 is a link that cannot be
     * followed, and until the email journey asserted on the SENT message
     * nothing would have noticed.
     */
    env['PUBLIC_DASHBOARD_BASE_URL'] = `http://127.0.0.1:${PORTS.dashboard}`;
  }

  if (app === 'api') {
    /*
     * Phase 6 — the OAuth callback is built from this at request time, so the
     * end-to-end API must advertise the port the end-to-end API is actually on.
     * Set HERE, from `PORTS`, rather than copied from the environment for the
     * same reason `BRANDSPACE_API_URL` is: a value in `.env.test` names a
     * developer's local port, not this suite's.
     */
    env['PUBLIC_API_BASE_URL'] = `http://127.0.0.1:${PORTS.api}`;
    /*
     * AND WHERE THE CALLBACK SENDS THE BROWSER BACK TO (P6-R1). The API has no
     * UI: a completed OAuth redirect ends at the dashboard, and this is the only
     * thing that tells the API where the dashboard is. Unset, the callback fails
     * closed rather than guessing an origin — which would be an open redirect
     * with extra steps.
     */
    env['PUBLIC_DASHBOARD_BASE_URL'] = `http://127.0.0.1:${PORTS.dashboard}`;
    // The verifying end of the same token.
    env['INTERNAL_SERVICE_TOKEN'] = E2E_SERVICE_TOKEN;
    /*
     * AND THE ONLY SUBSTITUTION IN THE EMAIL CHAIN. The registry, the
     * configuration read, the decryption and `ResendEmailProvider` are all the
     * real ones; this names the host its request lands on.
     * `apps/api/src/email-provider.ts` ignores it outright when
     * `APP_ENV=production`.
     */
    env['BRANDSPACE_RESEND_BASE_URL'] = `http://127.0.0.1:${FAKE_RESEND_PORT}`;
  }

  if (app === 'worker') {
    /*
     * THE WORKER IS PART OF THE SUITE NOW, and that is the point.
     *
     * Uploads no longer process inside the server action: the dashboard writes
     * the row and dispatches, and this process does the parsing. Without it
     * running here the end-to-end suite would exercise only the non-production
     * inline fallback and prove nothing about the path production takes.
     */
    env['REDIS_URL'] = process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379/1';
  }

  if (app === 'admin') {
    /*
     * TEST CONNECTION MUST REACH THE SAME FAKE THE DELIVERY PATH REACHES.
     * The Control Center constructs its own `ResendEmailProvider` to verify a
     * key; without this it would call the real vendor while the API called the
     * stand-in, and the journey would be verifying two different things.
     */
    env['BRANDSPACE_RESEND_BASE_URL'] = `http://127.0.0.1:${FAKE_RESEND_PORT}`;
  }

  const keys =
    app === 'admin'
      ? ['DATABASE_PLATFORM_URL', 'SECRET_VAULT_KEK', 'PLATFORM_SESSION_SECRET']
      : app === 'api'
        ? // The API is the platform surface for customer-initiated AI and for
          // the OAuth exchange: it resolves a CUSTOMER session on the tenant
          // pool and runs the gateway and the social-app credential lookup on
          // the platform one, so it needs both credentials.
          //
          // Phase 6 adds the SOCIAL token key and the public base URL the OAuth
          // callback is built from — neither of which the dashboard or the
          // worker gets from here, because each reads its own.
          //
          // Phase 9 adds the DEVELOPMENT billing signing secret — not a payment
          // credential, and there is none in this repository to be one (D-204) —
          // and the customer MFA key, because the API enrols a second factor.
          [
            'DATABASE_PLATFORM_URL',
            'CUSTOMER_SESSION_SECRET',
            'SECRET_VAULT_KEK',
            'SOCIAL_TOKEN_VAULT_KEK',
            'CUSTOMER_MFA_VAULT_KEK',
            'BILLING_DEV_WEBHOOK_SECRET',
          ]
        : app === 'worker'
          ? // Phase 6: the publish worker decrypts a CUSTOMER token and nothing
            // else. It gets the SOCIAL key and NOT `SECRET_VAULT_KEK` — the
            // separation D-136 exists for, enforced here as well as in code.
            ['CUSTOMER_SESSION_SECRET', 'SOCIAL_TOKEN_VAULT_KEK']
          : /*
             * THE DASHBOARD HOLDS EXACTLY ONE KEY, AND ONLY FROM PHASE 9.
             *
             * It used to hold none, deliberately: reading a connection never
             * decrypts anything, and every path that did ran in apps/api or the
             * worker. Customer MFA changes that and could not avoid it — the
             * second factor is presented at SIGN-IN, which is a dashboard server
             * action, so whatever key seals an authenticator seed has to be
             * reachable from the login surface (D-206).
             *
             * WHAT IT STILL DOES NOT HOLD is the whole point: no
             * `DATABASE_PLATFORM_URL`, no `SECRET_VAULT_KEK`, no
             * `SOCIAL_TOKEN_VAULT_KEK`. The customer MFA domain is separate
             * precisely so that granting it here grants nothing else — one key,
             * one blast radius, and that radius is authenticator seeds.
             */
            ['CUSTOMER_SESSION_SECRET', 'CUSTOMER_MFA_VAULT_KEK'];

  /*
   * COPIED ONLY IF THIS FUNCTION HAS NOT ALREADY SET IT.
   *
   * The guard matters, and its absence cost a debugging session. `env` above
   * sets `BRANDSPACE_API_URL` and `PUBLIC_API_BASE_URL` from `PORTS` — the
   * ports THIS SUITE runs on. A plain copy afterwards let the same names in
   * `.env.test`, which point at a developer's local ports, win: the dashboard
   * proxied to a port with nothing on it, and the Brand Brain and Content
   * Studio suites timed out with no clue as to why.
   *
   * It is the identical "later assignment wins" defect the cross-phase audit
   * corrected twice in query builders (F-11, and §26.1 before it), showing up
   * in a config file. One guard removes the whole class here.
   */
  for (const key of keys) {
    const value = process.env[key];
    if (value && !(key in env)) env[key] = value;
  }
  return env;
}

/** Build once, then serve — production output is what CI and users actually get. */
function server(app: keyof typeof PORTS) {
  if (app === 'worker') {
    // A queue consumer, not an HTTP service: its readiness probe is the small
    // liveness endpoint it serves for exactly this purpose.
    return {
      command: `pnpm --filter @brandspace/worker start`,
      url: `http://127.0.0.1:${PORTS.worker}/`,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
      env: { ...serverEnv('worker'), WORKER_PORT: String(PORTS.worker) },
    };
  }
  if (app === 'api') {
    // Fastify, not Next: it takes its port from the environment and its
    // readiness probe is the public liveness endpoint rather than a locale root.
    return {
      command: `pnpm --filter @brandspace/api start`,
      url: `http://127.0.0.1:${PORTS.api}/health/live`,
      reuseExistingServer: !process.env['CI'],
      timeout: 120_000,
      env: { ...serverEnv('api'), PORT: String(PORTS.api) },
    };
  }
  return {
    command: `pnpm --filter @brandspace/${app} start --port ${PORTS[app]}`,
    // The admin root redirects to /en/login when signed out, which is a 307 and
    // a perfectly good readiness signal.
    url: `http://127.0.0.1:${PORTS[app]}/en`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: serverEnv(app),
  };
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  // Under exactOptionalPropertyTypes an explicit `undefined` is not assignable,
  // so the key is omitted entirely to fall back to Playwright's default.
  ...(process.env['CI'] ? { workers: 2 } : {}),
  // 'dot' keeps CI logs short; the HTML report is uploaded only on failure.
  // The JSON report is per-test execution evidence, uploaded on EVERY CI run.
  // It has its own directory: the HTML reporter clears `playwright-report/`
  // and failure handling writes into `test-results/`, and neither may take a
  // passing run's evidence with it.
  reporter: process.env['CI']
    ? [
        ['dot'],
        /*
         * NAMES IN THE LOG (D-454). The dot reporter prints a symbol per test and
         * names failures only in its end-of-run summary, which a run cancelled
         * by the job's ceiling never reaches. `list` prints each test's name,
         * status and duration as it finishes, so a cancelled run still says
         * which tests timed out or failed. Output only: no test, retry, worker
         * or timeout changes.
         */
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report' }],
        ['json', { outputFile: 'playwright-json/results.json' }],
      ]
    : [['list']],
  /*
   * 45 SECONDS PER TEST, NOT 30 (D-456). On a slower runner every test took
   * about 1.5–1.8x as long, and tests that normally take 20–28 s timed out at
   * 31–36 s. Sharding (D-455) shortens the run, not a test. Retries, the
   * `expect` timeout and every assertion are unchanged; a test with its own
   * `test.setTimeout` keeps it.
   */
  timeout: 45_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: {
      /*
       * TIGHT ON PURPOSE. A generous threshold turns a visual test into a
       * formality: the Phase 5A orb differed from the approved demo in its
       * container, its centre, its nodes and its chat placement, and a 20%
       * allowance would have called that a match.
       *
       * `maxDiffPixelRatio` at 1% absorbs font rasterisation between machines
       * without absorbing a moved element; `threshold` is per-pixel colour
       * tolerance, kept low for the same reason.
       */
      maxDiffPixelRatio: 0.01,
      /*
       * PER-PIXEL COLOUR TOLERANCE, and it has to be TIGHT.
       *
       * This started at 0.15 and a planted defect proved the number wrong: a
       * pale lavender container behind the orb — the exact Phase 5A defect —
       * sat inside that tolerance and the comparison called it a match. 0.05
       * still absorbs antialiasing, and refuses a pale fill that is not there
       * in the baseline.
       */
      threshold: 0.05,
      animations: 'disabled',
      caret: 'hide',
      scale: 'device',
    },
  },

  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },

  projects: [
    // Three suites sign in and mutate shared state, so none may run twice
    // concurrently against one database: the Control Center activates
    // configuration and stores secrets, the Phase 3 suite edits the plan and
    // flag drafts, and the customer suite accepts a single-use invitation and
    // edits workspace settings. Each runs in a serial project and is excluded
    // from the two viewport projects.
    //
    // `plans-entitlements` and `secrets-pagination` share the `admin-console`
    // project rather than getting their own: all three drive the same signed-in
    // Control Center against the same configuration drafts and the same secret
    // table, and two serial projects would still run in parallel WITH EACH
    // OTHER — which is exactly the interleaving the serial mode exists to
    // prevent. `secrets-pagination` in particular seeds sixty records and
    // asserts a total; a concurrent suite storing a secret would break it.
    {
      name: 'chromium-desktop',
      testIgnore: [
        /(admin-console|plans-entitlements|secrets-pagination|customer-app|brand-brain-visual|brand-brain|brand-context|design-system|demo-reference|assets|content-studio|content-calendar|approvals|viewer-read-only|social-publishing|analytics-copilot|phase8-journey|phase8-creative-adaptation|phase8-flow|phase10-platform|production-email|phase4-security-settings|owner-simple-mode|look-and-feel|pr-d-rail-persists)\.(spec|screenshots\.spec)\.ts/,
        // EVERY capture run, not a list of them: a screenshots spec writes
        // files for review and belongs only to `visual-review` (F-33). The
        // Phase 6 set ran here because its name was not on the list above.
        /\.screenshots\.spec\.ts$/,
        // §8.2 (Phase 2B-2b item 10): the finger drag belongs to the phone.
        /calendar-touch\.spec\.ts$/,
      ],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      name: 'chromium-mobile',
      testIgnore: [
        /(admin-console|plans-entitlements|secrets-pagination|customer-app|brand-brain-visual|brand-brain|brand-context|design-system|demo-reference|assets|content-studio|content-calendar|approvals|viewer-read-only|social-publishing|analytics-copilot|phase8-journey|phase8-creative-adaptation|phase8-flow|phase10-platform|production-email|phase4-security-settings|owner-simple-mode|look-and-feel|pr-d-rail-persists)\.(spec|screenshots\.spec)\.ts/,
        // EVERY capture run, not a list of them: a screenshots spec writes
        // files for review and belongs only to `visual-review` (F-33). The
        // Phase 6 set ran here because its name was not on the list above.
        /\.screenshots\.spec\.ts$/,
        // §8.2 (Phase 2B-2b item 10): the mouse drag on the month belongs to
        // the desktop; this project runs the REAL touch drag instead.
        /calendar-mouse\.spec\.ts$/,
      ],
      use: { ...devices['Pixel 5'], launchOptions },
    },
    {
      /*
       * THE RAIL'S 20 ms (owner, 2026-12-27). This spec measures milliseconds,
       * so it runs with nothing beside it: in CI it is a shard of its own. It
       * is a desktop test; on the phone project it only ever skipped itself.
       */
      name: 'rail-timing',
      testMatch: /pr-d-rail-persists\.spec\.ts$/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      name: 'admin-console',
      testMatch: /(admin-console|plans-entitlements|secrets-pagination)\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * THE OWNER'S SIMPLE AND ADVANCED MODES (D-307 … D-314).
       *
       * SERIAL AND AFTER `admin-console`, because it drives the same signed-in
       * Control Center and ACTIVATES configuration — a feature's access, the AI
       * profile — that the Phase 3 suites in that project also draft. Ordering
       * by `dependencies` is the mechanism that actually separates them; it
       * restores what it changes before it finishes.
       */
      name: 'owner-simple-mode',
      // LF: Look & feel shares the signed-in Control Center, so it runs here too.
      testMatch: /(owner-simple-mode|look-and-feel)\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['admin-console'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    /*
     * VISUAL-REVIEW EVIDENCE — OPT-IN, and now actually opt-in.
     *
     * This project writes PNGs into `docs/visual-review/`; it asserts almost
     * nothing. The comment here has always said "not run by default", but
     * Playwright runs every project in this array unless `--project` is given,
     * so it ran in `pnpm test:e2e` — including in CI, where the files it
     * produces are discarded when the runner is torn down.
     *
     * That was merely wasteful at eight captures. At fifty-five, several of
     * them full-page shots of a document twelve thousand pixels tall, it turned
     * a CI step that then took about three minutes into one that did not
     * finish. The intent is now implemented rather than described:
     * `pnpm e2e:screenshots` sets the flag, and nothing else runs it.
     */
    /*
     * B1/B2 — PERFORMANCE MEASUREMENTS, run by hand and never in CI (like the
     * visual review above): `BRANDSPACE_PERF=1 PERF_OUT=out.jsonl playwright
     * test --project=perf`. One worker, so nothing else touches the database
     * while statements are counted.
     */
    ...(process.env['BRANDSPACE_PERF'] === '1'
      ? [
          {
            name: 'perf',
            testDir: './tests/perf',
            testMatch: /\.perf\.ts$/,
            fullyParallel: false,
            use: { ...devices['Desktop Chrome'], launchOptions },
          },
        ]
      : []),
    ...(process.env['BRANDSPACE_VISUAL_REVIEW'] === '1'
      ? [
          {
            name: 'visual-review',
            testMatch: /\.screenshots\.spec\.ts$/,
            fullyParallel: false,
            use: {
              ...devices['Desktop Chrome'],
              viewport: { width: 1440, height: 900 },
              launchOptions,
            },
          },
        ]
      : []),
    {
      // The design system's own suite: the shell, the showcase, responsive
      // behaviour and accessibility. It signs in for the shell journeys, so it
      // is serial for the same reason the other two are.
      name: 'design-system',
      testMatch: /design-system\.spec\.ts$/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      name: 'customer-app',
      testMatch: /customer-app\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * Brand Brain gets its own project for the same reason the customer app
       * does: it signs in, mutates real workspace state and asserts against it.
       * Running it in parallel with itself would have two browsers creating a
       * brand in the same workspace and each asserting on the other's rows.
       */
      name: 'brand-brain',
      testMatch: /brand-brain\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * The Asset Library gets its own project for the same reason Brand Brain
       * does: it signs in, uploads real files into a real workspace and asserts
       * against what comes back. Two browsers running it in parallel would each
       * be asserting on the other's rows — and an upload is not idempotent
       * across runs, so a shared workspace has to be driven serially.
       */
      name: 'assets',
      testMatch: /assets\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * The Content Calendar gets its own SERIAL project, for the same reason
       * the Studio does: it schedules real slots into a shared workspace and
       * asserts on what comes back, and a slot is not idempotent across runs.
       * It also shares that workspace WITH the Studio suite, so the two must
       * not run at once either — separate serial projects is how Playwright
       * expresses that.
       */
      name: 'content-calendar',
      testMatch: /content-calendar\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * PHASE 8 — the global Brand Context and Brand Profile.
       *
       * ITS OWN SERIAL PROJECT, for the reason approvals has one: it edits a
       * brand's profile and puts it back, and two workers doing that at once
       * would each see the other's intermediate state. It also changes the
       * stored brand SELECTION, which is a cookie every other authenticated
       * suite in the same browser context would then inherit.
       */
      name: 'brand-context',
      testMatch: /brand-context\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * Approvals gets its own SERIAL project, for the reason the calendar and
       * the Studio already have one — and one more besides.
       *
       * THE SUITE DRIVES A WORKFLOW, NOT A LAYOUT. Its journey submits the
       * shared fixture draft for review, meets the self-approval refusal,
       * changes the brand policy and approves; every step is the precondition of
       * the next. Run in the two VIEWPORT projects it would run twice at once
       * against one database, and the second browser would find the draft
       * already `IN_REVIEW` with no submit button to press — which is exactly
       * what happened before this project existed.
       *
       * The responsive and accessibility assertions do not need the viewport
       * projects either: the suite sets its own phone viewport for the one test
       * that measures overflow, which is more honest than inferring layout from
       * which project happened to run.
       */
      name: 'approvals',
      testMatch: /(approvals|viewer-read-only)\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * PHASE 7 — its own SERIAL project, for the same reasons again and one
       * more.
       *
       * IT READS A SEEDED ANALYTICS FIXTURE AND ASSERTS ON TOTALS. Two browsers
       * running it at once against one database would each be summing rows the
       * other had just replaced, and the seed RESETS its observations rather
       * than appending — which is what keeps the figures on the screen the same
       * on the tenth run as on the first, and what makes running it twice
       * concurrently meaningless.
       *
       * IT ALSO CREATES AN AUTOMATION RULE, which is not idempotent across
       * runs: a rule name is unique per brand, so a second browser creating the
       * same rule would meet a conflict that has nothing to do with what is
       * under test.
       *
       * The responsive and accessibility assertions do not need the viewport
       * projects: the suite sets its own phone viewport for the one test that
       * measures overflow, and runs axe in both directions itself.
       */
      name: 'analytics-copilot',
      testMatch: /analytics-copilot\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * PHASE 6 — its own SERIAL project, for the same reason the approvals and
       * calendar suites have one: it reads a seeded connection and a seeded
       * publish job out of a SHARED workspace and asserts on what is rendered.
       * Two browsers running it in parallel would each be asserting on rows the
       * other had just changed.
       */
      name: 'social-publishing',
      testMatch: /social-publishing\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * PHASE 8 — the whole-product exit journey, in its own SERIAL project.
       *
       * It signs in and walks thirteen screens in the SHARED customer
       * workspace, and it fixes the stored brand SELECTION to do it. Run in the
       * two viewport projects it would walk that workspace twice at once while
       * every other suite is mutating it, and the brand cookie it sets is one
       * any concurrent authenticated suite in the same browser context would
       * inherit — the same reason `brand-context` has its own project.
       *
       * It sets its own phone viewport for the one test that measures overflow
       * and runs axe in both directions itself, so the viewport projects would
       * add nothing but interference.
       */
      name: 'phase8-journey',
      testMatch: /phase8-journey\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * PHASE 8 — the FUNCTIONAL journey, and the adaptation regression.
       *
       * SERIAL, AND SEPARATE FROM THE REACHABILITY SUITE, for two reasons. They
       * spend real credits from the shared development grant and write real
       * campaigns, drafts, assets, approvals, slots and publish jobs into the
       * shared workspace, so two browsers running them at once would each be
       * asserting on the other's rows. And keeping them out of `phase8-journey`
       * means a failure there still says "a screen is unreachable" while a
       * failure here says "the flow broke", which are different reports.
       *
       * Both set their own viewport where they need one and neither is a
       * layout test, so the two viewport projects would add only interference.
       */
      name: 'phase8-flow',
      testMatch: /(phase8-flow|phase8-creative-adaptation)\.spec\.ts/,
      fullyParallel: false,
      /*
       * AFTER `brand-brain` (D-457). Step 14 proposes a learning from Marketing
       * Intelligence and expects a candidate in the Brand Brain queue; it passes
       * only once `brand-brain` has written its knowledge into the shared
       * workspace. That was an accident of both projects running in one job;
       * the E2E shards made it visible. Declared here so the order is real. That
       * step creating its own candidate is on the final-review list.
       */
      dependencies: ['brand-brain'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * The AI Content Studio gets its own SERIAL project, for the reason Brand
       * Brain and the Asset Library already have one: it signs in, creates a
       * brand, writes approved knowledge and generates real drafts into a shared
       * workspace, and then asserts on what comes back. Two browsers running it
       * in parallel would each be asserting on the other's rows — and a
       * generation is not idempotent across runs.
       */
      name: 'content-studio',
      testMatch: /content-studio\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * PHASE 10 — the PLATFORM OWNER journey, in its own SERIAL project.
       *
       * IT MUTATES THE CONFIGURATION THE WHOLE SUITE READS. Activating and
       * disabling an integration creates and activates a configuration version
       * for the environment every other signed-in suite is reading, so two
       * browsers doing it at once would each be asserting on the other's
       * intermediate state — and the admin console suite would see drafts it
       * did not create.
       *
       * IT ALSO DRIVES THE SAME CONTROL CENTER SESSION as `admin-console`,
       * against the same configuration drafts. Those two must not overlap, and
       * separate serial projects is how Playwright expresses that while still
       * letting each run at its own pace.
       *
       * The viewport projects would add only interference: the suite sets its
       * own phone viewport for the one test that measures overflow and runs axe
       * in both directions itself.
       */
      name: 'phase10-platform',
      testMatch: /phase10-platform\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * THE EMAIL CHAIN, END TO END — the production-adapters pass, section D.
       *
       * ITS OWN PROJECT AND SERIAL, because it ACTIVATES a provider in shared
       * configuration. Two workers racing on `integrations.email` would have
       * one journey activate Resend while the other disables it, and the
       * failure would look like a product bug rather than a suite that shares
       * mutable state with itself.
       *
       * It leaves the environment as it found it, which is why the journey's
       * last step is a disable rather than an assertion.
       *
       * `fullyParallel: false` WAS NOT ENOUGH, AND THE COMMENT ABOVE USED TO
       * CLAIM IT WAS — Phase 5. It serialises the tests INSIDE this project and
       * does nothing about other PROJECTS, which Playwright is free to run at
       * the same time on another worker. `phase10-platform` drives
       * `/console/integrations/email/outbox` and clicks the same activate and
       * disable controls, so the two could and did overlap: the full local suite
       * failed this journey while passing it in isolation, which is the exact
       * signature of shared mutable state rather than a product fault.
       *
       * `dependencies` is the mechanism that actually orders projects. Naming
       * `phase10-platform` here makes this project start only once that one has
       * finished, so the two never hold `integrations.email` at the same time —
       * without serialising the twenty other projects that have no interest in
       * it.
       *
       * IT IS AN ORDERING FIX, NOT A MASK. The product defect underneath the
       * original CI failure — a provider cache that ignored the activated
       * configuration — is fixed in `apps/api/src/email-provider.ts` and proven
       * against real PostgreSQL (D-257). This is the separate, genuine harness
       * defect that fix exposed (D-258).
       */
      name: 'production-email',
      testMatch: /production-email\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['phase10-platform'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * THE CUSTOMER'S OWN SECURITY SETTINGS — Phase 4 §2.
       *
       * Its own project and SERIAL, because the journey enrols a second factor,
       * signs out, signs back in through the challenge and spends a recovery
       * code — a sequence that has to happen in order on one account. It creates
       * its own customer and workspace, so it shares no state with any other
       * suite and needs no seed.
       */
      name: 'phase4-security',
      testMatch: /phase4-security-settings\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions,
      },
    },
    {
      /*
       * VISUAL PARITY against the pinned demo — docs/UI-FIDELITY-CONTRACT.md §5.
       *
       * Its own project because it needs settings the functional suites must
       * not have: reduced motion (so the orb draws one static frame rather than
       * a different one every millisecond), a fixed device scale factor, and a
       * comparison threshold tight enough that a moved element fails.
       *
       * It signs in as the VISUAL FIXTURE — a workspace whose Brand Brain is
       * reset to a fixed state by `pnpm e2e:seed` — so the page it photographs
       * is the same on every run. Serial, because it drives one workspace.
       */
      name: 'brand-brain-visual',
      testMatch: /brand-brain-visual\.spec\.ts/,
      fullyParallel: false,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        // A fixed scale, so a baseline taken on one machine is comparable on
        // another. Without it a retina runner produces images twice the size.
        deviceScaleFactor: 1,
        reducedMotion: 'reduce',
        launchOptions,
      },
    },
  ],

  webServer: [
    {
      command: 'pnpm exec tsx tests/e2e/fake-resend.ts',
      url: `http://127.0.0.1:${FAKE_RESEND_PORT}/__recorded`,
      reuseExistingServer: !process.env['CI'],
      timeout: 60_000,
      env: { FAKE_RESEND_PORT: String(FAKE_RESEND_PORT) },
    },
    {
      command: 'pnpm exec tsx tests/e2e/fake-web.ts',
      url: `http://127.0.0.1:${FAKE_WEB_PORT}/__health`,
      reuseExistingServer: !process.env['CI'],
      timeout: 60_000,
      env: { FAKE_WEB_PORT: String(FAKE_WEB_PORT) },
    },
    server('web'),
    server('dashboard'),
    server('admin'),
    server('api'),
    server('worker'),
  ],
});
