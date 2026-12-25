// Stage 6 — Signal loop: metrics.jsonl + winner promotion (spec §8).
// Lightweight and manual at first: one append-only JSONL file, weekly export.
import fs from 'node:fs';
import path from 'node:path';
import { METRICS_FILE, WINNERS_FILE, WINNER, ensurePrivateDirs } from './config.mjs';

export function addMetric({ date, slug, platform, format, impressions, comments, saves, profile_visits: pv, site_referrals: refs }) {
	if (!slug || !platform) throw new Error('metrics add: --slug and --platform are required');
	ensurePrivateDirs();
	const row = {
		date: date || new Date().toISOString().slice(0, 10),
		slug,
		platform,
		format: format || 'text',
		impressions: Number(impressions || 0),
		comments: Number(comments || 0),
		saves: Number(saves || 0),
		profile_visits: Number(pv || 0),
		site_referrals: Number(refs || 0),
	};
	fs.appendFileSync(METRICS_FILE, JSON.stringify(row) + '\n');
	return row;
}

export function readMetrics() {
	if (!fs.existsSync(METRICS_FILE)) return [];
	return fs
		.readFileSync(METRICS_FILE, 'utf8')
		.split('\n')
		.filter((l) => l.trim())
		.map((l) => JSON.parse(l));
}

function score(row) {
	return WINNER.weights.saves * (row.saves || 0) + WINNER.weights.comments * (row.comments || 0) + WINNER.weights.site_referrals * (row.site_referrals || 0);
}

export function computeWinners() {
	const rows = readMetrics().filter((r) => r.platform === 'linkedin');
	const ranked = rows.map((r) => ({ ...r, score: score(r) })).sort((a, b) => b.score - a.score);
	let threshold;
	let mode;
	if (ranked.length >= WINNER.minRows) {
		threshold = ranked[Math.max(0, Math.ceil(ranked.length * WINNER.topPct) - 1)]?.score ?? WINNER.minScore;
		mode = `top ${Math.round(WINNER.topPct * 100)}% of ${ranked.length} LinkedIn posts`;
	} else {
		threshold = WINNER.minScore;
		mode = `${ranked.length} rows < ${WINNER.minRows}, using minScore ${WINNER.minScore}`;
	}
	const existing = fs.existsSync(WINNERS_FILE) ? JSON.parse(fs.readFileSync(WINNERS_FILE, 'utf8')) : {};
	const winners = { ...existing };
	const today = new Date().toISOString().slice(0, 10);
	let changed = false;
	for (const r of ranked) {
		if (r.score >= threshold && r.score > 0) {
			const prev = winners[r.slug];
			winners[r.slug] = {
				date: today,
				score: r.score,
				rank: ranked.indexOf(r) + 1,
				total: ranked.length,
				mode,
				last_metrics: { impressions: r.impressions, comments: r.comments, saves: r.saves, site_referrals: r.site_referrals, date: r.date },
				...prev,
				promoted: true,
			};
			changed = true;
		}
	}
	if (changed || !fs.existsSync(WINNERS_FILE)) {
		fs.writeFileSync(WINNERS_FILE, JSON.stringify(winners, null, 2) + '\n');
	}
	return { ranked: ranked.slice(0, 20), threshold, mode, winners };
}
