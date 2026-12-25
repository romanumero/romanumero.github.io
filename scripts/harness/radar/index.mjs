// Content radar — monitor select people/sources, turn new items into idea cards.
// ToS-safe by design: LinkedIn works on pages you export from your own session;
// everything else uses public feeds/APIs. Ideas land in harness/radar/ideas.jsonl
// and a digest.md; angles are suggested by the LLM against icp-angles.md.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RADAR_DIR, CONTEXT_PRIVATE, ensurePrivateDirs } from '../config.mjs';
import { loadContext } from '../context.mjs';
import { getBackend, GEN_THINKING } from '../llm.mjs';
import { SOURCES } from './sources.mjs';

const seenFile = () => path.join(RADAR_DIR, 'seen.json');
const ideasFile = () => path.join(RADAR_DIR, 'ideas.jsonl');
const digestFile = () => path.join(RADAR_DIR, 'digest.md');

export function loadRadarConfig() {
	const p = path.join(CONTEXT_PRIVATE, 'radar.json');
	if (!fs.existsSync(p)) throw new Error(`Missing radar config: ${p}`);
	return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function hash16(s) {
	return crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
}

async function suggestAngles(ctx, items, backendName = 'vllm') {
	if (!items.length) return [];
	const backend = await getBackend(backendName);
	const out = await backend.ask({
		system: [
			'You are a content strategist for Damon Henry (damonhenry.com), engineer-first agency CEO.',
			'You receive recent posts/articles from people and feeds the author follows. For each item, decide whether it offers a genuine content angle for agency operators (CEO, VP Ops/Delivery, head of analytics, PE operating partners).',
			'',
			'ICP ANGLE LIBRARY:',
			ctx.icpAngles,
			'',
			'Return JSON: {"items":[{"id":"<same id>","keep":true|false,"angle":"one sentence: the post/essay angle this unlocks","icp":"<ICP from the library>","why":"one sentence: why this specific item triggers it"}]}',
			'Keep=false when the item is generic industry news, vendor hype, or irrelevant to agency operations. When in doubt, keep=false.',
		].join('\n'),
		user: 'ITEMS (JSON):\n' + JSON.stringify(items.map((i) => ({ id: i.id, handle: i.handle, title: i.title, text: (i.text || '').slice(0, 400) })), null, 2),
		json: true,
		maxTokens: 16384,
		thinking: GEN_THINKING,
	});
	return out.items ?? out ?? [];
}

export async function radarRun({ sourceId = null, skipLlm = false, backendName = 'vllm' } = {}) {
	ensurePrivateDirs();
	const ctx = loadContext();
	const cfg = loadRadarConfig();
	const sources = cfg.sources.filter((s) => s.enabled !== false && (!sourceId || s.id === sourceId));
	if (!sources.length) {
		console.error('[radar] no enabled sources match. Enable some in context/radar.json (or use `harness radar add`).');
		return { newItems: 0 };
	}

	const seen = new Set(JSON.parse(fs.existsSync(seenFile()) ? fs.readFileSync(seenFile(), 'utf8') : '[]'));
	const fresh = [];
	for (const s of sources) {
		const fn = SOURCES[s.type];
		if (!fn) {
			console.error(`[radar] unknown source type ${s.type} (${s.id})`);
			continue;
		}
		try {
			const items = await fn(s);
			for (const it of items) {
				const id = hash16(`${s.id}|${it.handle || ''}|${it.title}|${(it.text || '').slice(0, 200)}`);
				if (seen.has(id)) continue;
				seen.add(id);
				fresh.push({ id, date: it.date || new Date().toISOString(), source: s.type, sourceId: s.id, sourceName: s.name, handle: it.handle || s.handle || s.name, title: it.title, text: it.text || '', url: it.link || it.url || '' });
			}
			console.error(`[radar] ${s.id}: ${items.length} items fetched`);
		} catch (e) {
			console.error(`[radar] ${s.id} failed: ${e.message}`);
		}
	}
	fs.writeFileSync(seenFile(), JSON.stringify([...seen].slice(-8000)));

	let kept = 0;
	if (fresh.length) {
		let angleMap = new Map();
		if (!skipLlm) {
			try {
				const angles = await suggestAngles(ctx, fresh, backendName);
				for (const a of angles) if (a?.id) angleMap.set(a.id, a);
			} catch (e) {
				console.error(`[radar] angle suggestion failed (${e.message}); storing items without angles.`);
			}
		}
		const rows = [];
		for (const it of fresh) {
			const a = angleMap.get(it.id);
			const keep = skipLlm ? true : a ? a.keep !== false : true; // no LLM → keep everything
			rows.push({
				...it,
				angle: a?.angle || null,
				icp: a?.icp || null,
				why: a?.why || null,
				kept: keep,
				status: 'new',
				added: new Date().toISOString(),
			});
		}
		const keepRows = rows.filter((r) => r.kept);
		kept = keepRows.length;
		fs.appendFileSync(ideasFile(), keepRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
	}

	writeDigest();
	return { fetched: fresh.length, kept, digest: digestFile() };
}

function writeDigest() {
	const rows = fs.existsSync(ideasFile())
		? fs.readFileSync(ideasFile(), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
		: [];
	const bySource = new Map();
	for (const r of [...rows].reverse().slice(0, 80)) {
		const arr = bySource.get(r.sourceId) ?? [];
		arr.push(r);
		bySource.set(r.sourceId, arr);
	}
	const lines = [
		'# Content radar — digest',
		'',
		`Generated ${new Date().toISOString()} · ${rows.length} ideas on file · source config: context/radar.json`,
		'',
		'> Ideas are triggers, not topics: pair one with a source essay or a raw insight, then run the harness on it.',
		'',
	];
	for (const [sid, items] of bySource) {
		lines.push(`## ${sid}`);
		lines.push('');
		for (const r of items) {
			const angle = r.angle ? ` — ${r.angle}` : '';
			const icp = r.icp ? ` _(ICP: ${r.icp})_` : '';
			const url = r.url ? ` [↗](${r.url})` : '';
			lines.push(`- **${r.handle}**: ${r.title}${url}${angle}${icp}`);
			if (r.why) lines.push(`  - why: ${r.why}`);
		}
		lines.push('');
	}
	if (!bySource.size) lines.push('_No ideas yet — run `npm run harness:radar -- run`._', '');
	fs.writeFileSync(digestFile(), lines.join('\n'));
}

export function radarDigest() {
	writeDigest();
	return digestFile();
}

export function radarAddSource({ id, type, name, spec = {} }) {
	const cfg = loadRadarConfig();
	if (cfg.sources.some((s) => s.id === id)) throw new Error(`source ${id} already exists`);
	const source = { id, type, name: name || id, ...spec };
	cfg.sources.push(source);
	fs.writeFileSync(path.join(CONTEXT_PRIVATE, 'radar.json'), JSON.stringify(cfg, null, 2) + '\n');
	return source;
}
