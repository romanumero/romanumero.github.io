// Content harness web server — Hono on Node.
//
// Phase 0: health endpoint + static serving of the built web app.
// Routes are ROOT-MOUNTED: `tailscale serve --set-path /harness` STRIPS the
// /harness prefix before forwarding, so the app must serve at /. The tailnet
// URL stays https://<host>.ts.net/harness (→ upstream /).
//
// Bind: 127.0.0.1 only (Tailscale serve is the sole entry point; the box is
// public and vLLM runs on :8002 — never expose 0.0.0.0).
import { Hono } from 'hono';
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

const app = new Hono();

app.get('/api/health', async (c) => {
	const [vllm, drafts] = await Promise.all([vllmHealth(), Promise.resolve(draftsRepoHealth())]);
	const health: Health = {
		server: { uptimeSec: Math.round(process.uptime()), queueDepth: 0 },
		vllm,
		renderer: { chromePath: CHROME_CANDIDATES.find((p) => fs.existsSync(p)) ?? null },
		draftsRepo: drafts,
		tailnet: { hostname: TAILNET_HOSTNAME, appUrl: APP_URL },
	};
	return c.json(health);
});

// ---------- static: built web app at / ----------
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

app.get('*', (c) => {
	if (c.req.path.startsWith('/api/')) return c.notFound();
	const rel = c.req.path === '/' ? 'index.html' : c.req.path.replace(/^\//, '');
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
		return c.text(`harness-web: web app not built yet. Run: cd harness-web && npm run build:web`, 503);
	}
	return c.body(new Uint8Array(fs.readFileSync(index)), 200, { 'content-type': MIME['.html'] });
});

serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (info) => {
	console.log(`[harness-web] listening on http://${HOST}:${info.port} (root-mounted; tailscale serve --set-path /harness strips the prefix)`);
	console.log(`[harness-web] tailnet: ${APP_URL}`);
});
