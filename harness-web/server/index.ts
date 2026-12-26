// Content harness web server — Hono on Node.
//
// Phase 0: health endpoint + static serving of the built web app.
//
// Path model (verified against this tailnet):
// - Tailscale serve is configured with `--set-path /harness` and STRIPS the
//   /harness prefix before forwarding: browser /harness → upstream /,
//   browser /harness/assets/x → upstream /assets/x.
// - The browser, however, requests absolute URLs. Anything that doesn't start
//   with /harness/ on the ts.net hostname goes to the `/` handler (Open WebUI
//   on :8080) → 404. So the built app MUST use /harness/ absolute URLs
//   (Vite base '/harness/', fetches to /harness/api/...).
// - Therefore this app is mounted at BOTH / (what serve forwards after
//   stripping) and /harness (direct/local access, e.g. 127.0.0.1:8787/harness/).
//
// Bind: 127.0.0.1 only (Tailscale serve is the sole entry point; the box is
// public and vLLM runs on :8002 — never expose 0.0.0.0).
import { Hono, type Context } from 'hono';
import { serve } from '@hono/node-server';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Health } from '../shared/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// dev:  <root>/server/index.ts      → ../web/dist
// prod: <root>/dist/server/index.js → ../../web/dist
const WEB_DIST =
	[path.resolve(here, '../web/dist'), path.resolve(here, '../../web/dist')].find((p) => fs.existsSync(p)) ??
	path.resolve(here, '../web/dist');
const HOST = process.env.HARNESS_WEB_HOST || '127.0.0.1';
const PORT = Number(process.env.HARNESS_WEB_PORT || 8787);
const VLLM_BASE_URL = process.env.HARNESS_LLM_BASE_URL || 'http://localhost:8002/v1';

// The harness's config.mjs owns these paths; mirror them here until Phase 1's
// store layer imports them properly (no cross-package imports in Phase 0).
const home = process.env.HOME || '/root';
const DRAFTS_DIR = process.env.DRAFTS_DIR || path.join(home, 'Labs', 'damonhenry-drafts');
const CHROME_CANDIDATES = [
	'/usr/bin/google-chrome-stable',
	'/usr/bin/google-chrome',
	'/usr/bin/chromium',
	'/usr/bin/chromium-browser',
];

const TAILNET_HOSTNAME = process.env.HARNESS_WEB_TAILNET_HOSTNAME || 'romanumero-lambda.tail61d873.ts.net';
const APP_URL = `https://${TAILNET_HOSTNAME}/harness`; // tailnet path (serve strips it upstream)

async function vllmHealth() {
	const models: string[] = [];
	try {
		const r = await fetch(`${VLLM_BASE_URL}/models`, { signal: AbortSignal.timeout(3000) });
		if (!r.ok) throw new Error(`HTTP ${r.status}`);
		const data = (await r.json()) as { data?: { id?: string }[] };
		for (const m of data.data ?? []) if (m.id) models.push(m.id);
		return { up: true, baseUrl: VLLM_BASE_URL, models };
	} catch (e) {
		return { up: false, baseUrl: VLLM_BASE_URL, models, error: e instanceof Error ? e.message : String(e) };
	}
}

function draftsRepoHealth() {
	const isGitRepo = fs.existsSync(path.join(DRAFTS_DIR, '.git'));
	let uncommitted = -1;
	if (isGitRepo) {
		try {
			const out = execFileSync('git', ['-C', DRAFTS_DIR, 'status', '--porcelain'], { encoding: 'utf8', timeout: 5000 });
			uncommitted = out.split('\n').filter((l) => l.trim().length > 0).length;
		} catch {
			uncommitted = -1;
		}
	}
	return { path: DRAFTS_DIR, isGitRepo, uncommitted };
}

// ---------- inner app: static only (mounted at / and /harness below) ----------
const inner = new Hono();

// static: built web app at the mount root
const MIME: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.png': 'image/png',
	'.pdf': 'application/pdf',
	'.svg': 'image/svg+xml',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.map': 'application/json',
};

inner.get('*', (c) => {
	// The app is mounted at both / and /harness. Requests can arrive via the /
	// mount with the /harness prefix still in the path (the / mount's wildcard
	// wins the route conflict) — normalize before looking anything up.
	let p = c.req.path;
	if (p === '/harness') p = '/';
	else if (p.startsWith('/harness/')) p = p.slice('/harness'.length);
	if (p.startsWith('/api/')) return c.notFound();
	const rel = p === '/' ? 'index.html' : p.replace(/^\//, '');
	// traversal guard: resolve and confirm we stay inside WEB_DIST
	const file = path.resolve(WEB_DIST, rel);
	if (file !== WEB_DIST && !file.startsWith(WEB_DIST + path.sep)) return c.notFound();
	if (fs.existsSync(file) && fs.statSync(file).isFile()) {
		const body = fs.readFileSync(file);
		return c.body(new Uint8Array(body), 200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
	}
	// SPA fallback
	const index = path.join(WEB_DIST, 'index.html');
	if (!fs.existsSync(index)) {
		return c.text('harness-web: web app not built yet. Run: cd harness-web && npm run build:web', 503);
	}
	return c.body(new Uint8Array(fs.readFileSync(index)), 200, { 'content-type': MIME['.html'] });
});

// ---------- outer app: exact API routes at both prefixes, then static mounts ----------
const app = new Hono();
const healthHandler = async (c: Context) => {
	const [vllm, drafts] = await Promise.all([vllmHealth(), Promise.resolve(draftsRepoHealth())]);
	const health: Health = {
		server: { uptimeSec: Math.round(process.uptime()), queueDepth: 0 },
		vllm,
		renderer: { chromePath: CHROME_CANDIDATES.find((p) => fs.existsSync(p)) ?? null },
		draftsRepo: drafts,
		tailnet: { hostname: TAILNET_HOSTNAME, appUrl: APP_URL },
	};
	return c.json(health);
};
app.get('/api/health', healthHandler);
app.get('/harness/api/health', healthHandler);
app.route('/', inner);
app.route('/harness', inner);

serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
	console.log(`[harness-web] listening on http://${HOST}:${info.port} (mounted at / and /harness)`);
	console.log(`[harness-web] tailnet: ${APP_URL} (serve --set-path /harness strips the prefix upstream)`);
});
