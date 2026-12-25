#!/usr/bin/env node
// Content harness CLI (spec §1, §9).
//
//   npm run harness <slug|file> [flags]         build a distribution pack
//   npm run harness:metrics add <slug> …        append a metric row
//   npm run harness:metrics winners             recompute top-20% winners
//   npm run harness:radar run|digest|add …      content radar
//
// Flags (pack):
//   --channel linkedin,x,instagram,carousel,notes   (default: all four text channels)
//   --theme light|dark        carousel theme (default light; X card always dark)
//   --backend vllm|claude|agy generator backend (default vllm)
//   --compare vllm,claude,agy build the pack with each backend → variants/<b>/ + compare.md
//   --no-render               skip PNG/PDF rendering
//   --video                   generate youtube.md (winner-flag required, or --force)
//   --force                   override winner check / re-use existing pack
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import { runHarness } from './pipeline.mjs';
import { addMetric, computeWinners, readMetrics } from './metrics.mjs';
import { radarRun, radarDigest, radarAddSource, loadRadarConfig } from './radar/index.mjs';
import { CHANNELS } from './transformers/index.mjs';
import { ensurePrivateDirs, WINNERS_FILE } from './config.mjs';

function fail(msg) {
	console.error(msg);
	process.exit(1);
}

async function main() {
	const argv = process.argv.slice(2);
	const cmd = argv[0];

	// ---------- pack ----------
	if (!cmd || !(cmd.startsWith('metrics') || cmd.startsWith('radar'))) {
		const { values, positionals } = parseArgs({
			args: argv,
			allowPositionals: true,
			options: {
				channel: { type: 'string', default: 'linkedin,x,instagram,carousel,notes' },
				theme: { type: 'string', default: 'light' },
				backend: { type: 'string', default: 'vllm' },
				compare: { type: 'string' },
				'no-render': { type: 'boolean', default: false },
				video: { type: 'boolean', default: false },
				force: { type: 'boolean', default: false },
				help: { type: 'boolean', default: false },
			},
		});
		if (values.help || !positionals.length) {
			console.log(`Usage: npm run harness <slug|file> [flags]
  --channel linkedin,x,instagram,carousel,notes   default: all except youtube
  --theme light|dark            carousel theme (default light)
  --backend vllm|claude|agy     generator (default vllm)
  --compare vllm,claude,agy     build pack per backend → variants/ + compare.md
  --no-render                   skip PNG/PDF
  --video                       youtube.md (winner-flag or --force)
  --force                       override winner check`);
			return;
		}
		const channels = values.channel.split(',').map((s) => s.trim()).filter(Boolean);
		for (const c of channels) if (!CHANNELS.includes(c)) fail(`unknown channel "${c}". Options: ${CHANNELS.join(', ')}`);
		const backends = values.compare ? values.compare.split(',').map((s) => s.trim()).filter(Boolean) : [values.backend];
		await runHarness({
			slugOrFile: positionals.join(' '),
			channels,
			theme: values.theme,
			noRender: values['no-render'],
			video: values.video,
			force: values.force,
			backends,
		});
		return;
	}

	// ---------- metrics ----------
	if (cmd === 'metrics') {
		const sub = argv[1];
		if (sub === 'add') {
			const { values: v, positionals } = parseArgs({
				args: argv.slice(2),
				allowPositionals: true,
				options: {
					platform: { type: 'string', default: 'linkedin' },
					format: { type: 'string', default: 'text' },
					date: { type: 'string' },
					impressions: { type: 'string' },
					comments: { type: 'string' },
					saves: { type: 'string' },
					'profile-visits': { type: 'string' },
					referrals: { type: 'string' },
				},
			});
			const row = addMetric({ date: v.date, slug: positionals[0], platform: v.platform, format: v.format, impressions: v.impressions, comments: v.comments, saves: v.saves, profile_visits: v['profile-visits'], site_referrals: v.referrals });
			console.log(`Added metric row: ${JSON.stringify(row)}`);
			return;
		}
		if (sub === 'winners' || !sub) {
			const { ranked, threshold, mode, winners } = computeWinners();
			console.log(`Winner rule: score = 1×saves + 2×comments + 3×site_referrals · ${mode} · threshold ${threshold}`);
			for (const r of ranked) {
				const star = winners[r.slug]?.promoted ? '★ WINNER' : '   ';
				console.log(`  ${r.score.toString().padStart(5)}  ${r.slug}  (saves ${r.saves}, comments ${r.comments}, referrals ${r.site_referrals})  ${star}`);
			}
			console.log(`Winner flags: ${WINNERS_FILE}`);
			return;
		}
		if (sub === 'list') {
			const rows = readMetrics();
			for (const r of rows) console.log(JSON.stringify(r));
			return;
		}
		fail('metrics subcommands: add <slug> [--platform …], winners, list');
	}

	// ---------- radar ----------
	if (cmd === 'radar') {
		const sub = argv[1] || 'run';
		if (sub === 'run') {
			const { values: v } = parseArgs({ args: argv.slice(2), options: { source: { type: 'string' }, 'skip-llm': { type: 'boolean', default: false }, backend: { type: 'string', default: 'vllm' } } });
			const res = await radarRun({ sourceId: v.source, skipLlm: v['skip-llm'], backendName: v.backend });
			console.log(`Radar: ${res.fetched} new items fetched, ${res.kept} kept as ideas.`);
			if (res.digest) console.log(`Digest: ${res.digest}`);
			return;
		}
		if (sub === 'digest') {
			console.log(`Digest: ${radarDigest()}`);
			return;
		}
		if (sub === 'add') {
			const [id, type, name, specJson] = argv.slice(2);
			if (!id || !type) fail('Usage: harness:radar add <id> <rss|hn|github|linkedin-file> <name> [spec-json]\n  e.g. harness:radar add li:pete linkedin-file "Pete (saved pages)" \'{"handle":"pete"}\'');
			const source = radarAddSource({ id, type, name, spec: specJson ? JSON.parse(specJson) : {} });
			console.log(`Added source: ${JSON.stringify(source)}`);
			return;
		}
		if (sub === 'sources') {
			const cfg = loadRadarConfig();
			for (const s of cfg.sources) console.log(`${s.enabled === false ? 'off' : 'on '}  ${s.id}  (${s.type})  ${s.name}`);
			return;
		}
		fail('radar subcommands: run [--source id], digest, add <id> <type> <name> [spec-json], sources');
	}

	fail(`unknown command: ${cmd}. Use: <slug|file>, metrics, radar`);
}

ensurePrivateDirs();
main().catch((e) => fail(`\n[harness] error: ${e.stack || e.message}`));
