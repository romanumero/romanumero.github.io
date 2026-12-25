// Content harness — central config.
// Public repo holds the engine (this dir); private data lives in the drafts repo:
//   ~/Labs/damonhenry-drafts/harness/context/   context pack (voice, claims, anti-patterns)
//   ~/Labs/damonhenry-drafts/social/<slug>/     generated packs
//   ~/Labs/damonhenry-drafts/harness/metrics.jsonl   performance log
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const HARNESS_DIR = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
export const REPO_ROOT = path.resolve(HARNESS_DIR, '..', '..');
export const ESSAYS_DIR = path.join(REPO_ROOT, 'src', 'content', 'essays');

const home = os.homedir();
export const DRAFTS_DIR = process.env.DRAFTS_DIR || path.join(home, 'Labs', 'damonhenry-drafts');
export const PRIVATE_HARNESS_DIR = path.join(DRAFTS_DIR, 'harness');
export const CONTEXT_PRIVATE = path.join(PRIVATE_HARNESS_DIR, 'context');
export const CONTEXT_PUBLIC = path.join(HARNESS_DIR, 'context'); // starter pack (committed)
export const SOCIAL_DIR = path.join(DRAFTS_DIR, 'social');
export const INBOX_DIR = path.join(SOCIAL_DIR, 'inbox'); // drop raw LinkedIn posts here: <slug>.md
export const METRICS_FILE = path.join(PRIVATE_HARNESS_DIR, 'metrics.jsonl');
export const WINNERS_FILE = path.join(PRIVATE_HARNESS_DIR, 'winner-flags.json');
export const RADAR_DIR = path.join(PRIVATE_HARNESS_DIR, 'radar');
export const RADAR_INBOX_LINKEDIN = path.join(RADAR_DIR, 'inbox-linkedin');

export const SITE = 'https://damonhenry.com';

// LLM backend: any OpenAI-compatible endpoint. Defaults to the local vLLM box.
export const LLM = {
	baseUrl: process.env.HARNESS_LLM_BASE_URL || 'http://localhost:8002/v1',
	model: process.env.HARNESS_LLM_MODEL || 'qwen3.8-27b',
	apiKey: process.env.HARNESS_LLM_API_KEY || '',
	temperature: Number(process.env.HARNESS_LLM_TEMPERATURE || 0.8),
	judgeTemperature: 0.2,
	maxTokens: Number(process.env.HARNESS_LLM_MAX_TOKENS || 16384),
};

// Chrome for the visual renderer (playwright-core uses a system browser; no download).
export const CHROME_PATH =
	process.env.HARNESS_CHROME_PATH ||
	['/usr/bin/google-chrome-stable', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));

// Platform rules (spec §7 Gate A). Hard unless marked soft.
export const LIMITS = {
	linkedin: {
		hookChars: 210, // hard — before "...see more"
		words: [180, 280], // soft
		maxHashtags: 2, // hard
		urlsInBody: false, // hard
	},
	x: {
		singleChars: 260, // hard
		threadPostChars: 280, // hard
		maxHashtags: 0, // hard
		urlInSingle: false, // hard
		urlInThreadPost1: false, // hard
	},
	instagram: {
		captionFoldChars: 125, // hard — first line
		captionWords: [60, 110], // soft
		hashtags: [0, 5], // hard max
		slideWords: 35, // hard per slide
		coverHeadlineWords: 10, // hard
		tableRows: 4, // hard
		slides: [6, 8], // hard
	},
	notes: {
		noteWords: [100, 200], // soft
		maxHashtags: 0, // hard
	},
};

export const UTM = {
	utm_source: (channel) => channel,
	utm_medium: 'social',
	utm_campaign: (slug) => slug,
};

// Weighted winner score: saves + 2×comments + 3×site referrals (not impressions).
export const WINNER = {
	weights: { saves: 1, comments: 2, site_referrals: 3 },
	minRows: 4, // below this, fall back to minScore
	minScore: 100,
	topPct: 0.2,
};

// Slide geometry (px at 1x; rendered at deviceScaleFactor 2).
export const SLIDE_SIZES = {
	vertical: { w: 1080, h: 1350 }, // 4:5 — IG carousel + LinkedIn PDF
	xcard: { w: 1200, h: 675 }, // 16:9 — X single post card
};

let warnedAboutRepo = false;
export function ensurePrivateDirs() {
	for (const dir of [CONTEXT_PRIVATE, SOCIAL_DIR, INBOX_DIR, RADAR_DIR, RADAR_INBOX_LINKEDIN]) {
		fs.mkdirSync(dir, { recursive: true });
	}
	if (!warnedAboutRepo && !fs.existsSync(path.join(DRAFTS_DIR, '.git'))) {
		warnedAboutRepo = true;
		console.error(
			`[harness] note: ${DRAFTS_DIR} is not a git repo yet. ` +
				`Clone romanumero/damonhenry-drafts there so drafts + metrics stay private. ` +
				`For now everything stays on this machine.`,
		);
	}
}
