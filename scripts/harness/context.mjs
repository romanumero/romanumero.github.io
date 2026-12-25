// Context pack: version-controlled voice/claims/anti-patterns/few-shots.
// The public repo ships a starter pack (scripts/harness/context/); the private
// drafts repo keeps the real one (~/Labs/damonhenry-drafts/harness/context/).
// First run copies starter → private so the user edits the private copy.
import fs from 'node:fs';
import path from 'node:path';
import { CONTEXT_PRIVATE, CONTEXT_PUBLIC, ensurePrivateDirs } from './config.mjs';

export function ensureContext() {
	ensurePrivateDirs();
	if (!fs.existsSync(path.join(CONTEXT_PRIVATE, 'voice.md')) && fs.existsSync(CONTEXT_PUBLIC)) {
		fs.cpSync(CONTEXT_PUBLIC, CONTEXT_PRIVATE, { recursive: true });
		console.error(`[harness] seeded private context pack from starter → ${CONTEXT_PRIVATE}\n[harness] edit voice.md / claims-bank.json / few-shots/ there; the starter in the repo stays generic.`);
	}
	if (!fs.existsSync(path.join(CONTEXT_PRIVATE, 'voice.md'))) {
		throw new Error(`Missing context pack at ${CONTEXT_PRIVATE}. Copy from ${CONTEXT_PUBLIC} and fill in voice.md.`);
	}
}

export function loadContext() {
	ensureContext();
	const read = (f) => fs.readFileSync(path.join(CONTEXT_PRIVATE, f), 'utf8');
	const readJSON = (f) => JSON.parse(read(f));

	const fewShotsDir = path.join(CONTEXT_PRIVATE, 'few-shots');
	const fewShots = {};
	if (fs.existsSync(fewShotsDir)) {
		for (const f of fs.readdirSync(fewShotsDir)) {
			if (!f.endsWith('.md') || f === 'README.md') continue;
			const key = f.replace(/\.md$/, ''); // linkedin, x-single, x-thread, ig-carousel, substack-note
			const existing = fewShots[key] ?? [];
			existing.push(fs.readFileSync(path.join(fewShotsDir, f), 'utf8').trim());
			fewShots[key] = existing;
		}
	}

	return {
		dir: CONTEXT_PRIVATE,
		voice: read('voice.md'),
		antiPatterns: readJSON('anti-patterns.json'),
		claimsBank: readJSON('claims-bank.json'),
		icpAngles: read('icp-angles.md'),
		fewShots,
	};
}

// Numbers the model may use, from the claims bank (normalized digit strings).
export function claimsNumbers(claimsBank) {
	const nums = new Set();
	for (const c of claimsBank.claims ?? []) {
		for (const n of c.numbers ?? []) nums.add(String(n));
		const found = (c.text ?? '').match(/\d[\d,.]*/g) ?? [];
		for (const n of found) nums.add(normalizeNumber(n));
	}
	return [...nums];
}

export function normalizeNumber(tok) {
	return String(tok).replace(/[$,%\s]/g, '').replace(/,/g, '').replace(/\.$/, '');
}
