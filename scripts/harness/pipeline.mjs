// Pipeline orchestrator: Stage 1 (atom) → Stage 2 (transformers) → Stage 3 (render)
// → Stage 4 (Gate A + Gate B, up to 2 auto-fix retries) → Stage 5 (review.md).
// --compare runs the whole pack per backend under variants/<backend>/.
import fs from 'node:fs';
import path from 'node:path';
import { SOCIAL_DIR, WINNERS_FILE, ensurePrivateDirs } from './config.mjs';
import { loadContext, ensureContext, claimsNumbers } from './context.mjs';
import { resolveSourceFile, buildAtom, sourceKind } from './parsers/atom.mjs';
import { transformChannel, CHANNELS } from './transformers/index.mjs';
import { lintPack, readIfExists, parseSections, publishableText } from './linter.mjs';
import { judgeChannel } from './judge.mjs';
import { renderPack, closeBrowser } from './renderer/render.mjs';
import { writeReview } from './review.mjs';

const MAX_ATTEMPTS = 3; // 1 initial + 2 auto-fix retries

async function runChannel(channel, { atom, ctx, backendName, packDir, theme, judgeBackend }) {
	const report = { channel, attempts: 0, passed: false, gateA: { passed: false, failures: [], warnings: [] }, gateB: null, history: [] };
	let failures = [];

	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		report.attempts = attempt;
		try {
			await transformChannel(channel, { atom, ctx, backendName, failures, packDir, theme });
		} catch (e) {
			report.history.push({ attempt, error: `transform failed: ${e.message}` });
			failures = [`Generator call failed (${e.message}). Produce the JSON per spec; do not repeat the failure mode.`];
			continue;
		}

		const lint = lintPack(packDir, atom, ctx, [channel]);
		report.gateA = lint;
		if (!lint.passed) {
			report.history.push({ attempt, gateA: lint.failures });
			failures = lint.failures.map((f) => `${f.rule}: ${f.detail}`);
			continue;
		}

		// Gate B — judge only text that exists for this channel.
		let text = '';
		let extraSlides = '';
		if (channel === 'linkedin') text = readIfExists(packDir, 'linkedin.md') ?? '';
		else if (channel === 'x') text = readIfExists(packDir, 'x.md') ?? '';
		else if (channel === 'instagram') text = readIfExists(packDir, 'instagram.md') ?? '';
		else if (channel === 'notes') text = readIfExists(packDir, 'substack-notes.md') ?? '';
		else if (channel === 'youtube') text = readIfExists(packDir, 'youtube.md') ?? '';
		else if (channel === 'carousel') {
			const raw = readIfExists(packDir, 'slides.json');
			if (raw) {
				try {
					const doc = JSON.parse(raw);
					extraSlides = (doc.slides ?? [])
						.map((s, i) => `slide ${i + 1} (${s.type}): ${JSON.stringify(s)}`)
						.join('\n');
					text = `Carousel (4:5, ${doc.slides?.length} slides)\n${extraSlides}`;
				} catch {
					/* linter already flagged */
				}
			}
		}
		const judged = await judgeChannel({ ctx, atom, channel, text, backendName: judgeBackend || backendName, extraSlidesText: channel === 'carousel' ? extraSlides : '' });
		report.gateB = judged;
		if (judged.passed) {
			report.passed = true;
			report.history.push({ attempt, gateA: 'pass', gateB: judged });
			return report;
		}
		report.history.push({ attempt, gateB: judged });
		failures = [
			`Rubric judge failed (avg ${judged.avg} < 4.0 or min ${judged.min} < 3). Scores: ${JSON.stringify(judged.scores)}.`,
			judged.notes,
			...(judged.warnings ?? []),
		].filter(Boolean);
	}
	return report;
}

export async function runHarness({ slugOrFile, channels, theme = 'light', noRender = false, video = false, force = false, backends = ['vllm'] }) {
	ensurePrivateDirs();
	ensureContext();
	const ctx = loadContext();
	const claimsNums = claimsNumbers(ctx.claimsBank);

	// Stage 1 — atom (deterministic)
	const sourceFile = resolveSourceFile(slugOrFile);
	const atom = buildAtom(sourceFile, ctx.icpAngles, claimsNums);
	const kind = sourceKind(sourceFile);
	const packDir = path.join(SOCIAL_DIR, atom.slug);
	fs.mkdirSync(packDir, { recursive: true });
	fs.writeFileSync(path.join(packDir, 'atom.json'), JSON.stringify(atom, null, 2) + '\n');
	console.error(`[harness] atom: ${atom.slug} (${kind}, track=${atom.track}, entity=${atom.entity}, ${atom.verified_numbers_in_source.length} verified numbers)`);

	let finalChannels = [...channels];
	if (video) {
		const winners = fs.existsSync(WINNERS_FILE) ? JSON.parse(fs.readFileSync(WINNERS_FILE, 'utf8')) : {};
		const isWinner = winners[atom.slug]?.promoted;
		if (!isWinner && !force) {
			console.error(`[harness] --video requires a winner flag for "${atom.slug}" (see \`harness metrics winners\`) or --force.`);
			process.exitCode = 1;
			return { atom, packDir, skipped: true };
		}
		if (!finalChannels.includes('youtube')) finalChannels.push('youtube');
		console.error(`[harness] video: ${isWinner ? 'winner-triggered' : 'forced'}`);
	}

	const results = {}; // backend → { packDir, report: {channel: report} }
	const multi = backends.length > 1;

	for (const backendName of backends) {
		const vdir = multi ? path.join(packDir, 'variants', backendName) : packDir;
		fs.mkdirSync(vdir, { recursive: true });
		console.error(`[harness] backend ${backendName} → ${vdir}`);
		const report = {};
		for (const ch of finalChannels) {
			console.error(`[harness]   → ${ch}…`);
			const r = await runChannel(ch, { atom, ctx, backendName, packDir: vdir, theme });
			report[ch] = r;
			const gB = !r.gateB ? '—' : r.gateB.skipped ? '—' : `${r.gateB.avg}/min ${r.gateB.min}`;
			console.error(`[harness]     ${ch}: ${r.passed ? 'PASS' : 'FAIL'} (gate A ${r.gateA.passed ? 'pass' : 'FAIL'}, gate B ${gB}, attempts ${r.attempts})`);
			if (!r.passed) {
				const last = r.history[r.history.length - 1];
				if (last?.error) console.error(`[harness]       last error: ${last.error}`);
				if (last?.gateA) for (const f of last.gateA.slice(0, 6)) console.error(`[harness]       A: ${f.rule}: ${f.detail}`);
				if (last?.gateB && !last.gateB.passed) console.error(`[harness]       B: scores ${JSON.stringify(last.gateB.scores)} — ${last.gateB.notes}`);
			}
		}
		// Stage 3 — visual render (after text gates; render failures shouldn't kill the pack)
		let renderInfo = { ok: true, pngs: 0, pdf: null };
		if (!noRender) {
			try {
				const slidesDoc = readIfExists(vdir, 'slides.json');
				const xCardRaw = readIfExists(vdir, 'x-card.json');
				const info = await renderPack({
					packDir: vdir,
					slidesDoc: slidesDoc ? JSON.parse(slidesDoc) : null,
					theme,
					xCard: xCardRaw ? JSON.parse(xCardRaw) : null,
				});
				renderInfo = { ok: true, pngs: info.pngs.length, pdf: info.pdf };
			} catch (e) {
				renderInfo = { ok: false, error: e.message };
				console.error(`[harness]   ! render failed: ${e.message} (text pack is still usable)`);
			}
		}
		// Persistent per-pack eval report: merge this run's channels with earlier ones
		// (a subset re-run shouldn't erase the rest of the pack's state).
		const reportPath = path.join(vdir, 'eval-report.json');
		const prevReport = readIfExists(vdir, 'eval-report.json');
		const merged = { ...(prevReport ? JSON.parse(prevReport) : {}), ...report };
		fs.writeFileSync(reportPath, JSON.stringify(merged, null, 2) + '\n');
		const allChannels = [...new Set([...Object.keys(merged), ...finalChannels])];
		// Stage 5 — review artifact
		const reviewFile = writeReview({ packDir: vdir, atom, channels: allChannels, evalReport: merged, theme, backendName, video });
		results[backendName] = { packDir: vdir, report, renderInfo, reviewFile };
	}

	await closeBrowser();

	// Compare summary
	if (multi) {
		const lines = [`# Model comparison — ${atom.slug}`, '', `Generated ${new Date().toISOString()} · channels: ${finalChannels.join(', ')} · theme: ${theme}`, ''];
		lines.push('| Channel | ' + backends.map((b) => b).join(' | ') + ' |');
		lines.push('| :--- | ' + backends.map(() => ':---').join(' | ') + ' |');
		for (const ch of finalChannels) {
			const cells = backends.map((b) => {
				const r = results[b]?.report?.[ch];
				if (!r) return '—';
				const gA = r.gateA?.passed ? 'A✓' : 'A✗';
				const gB = !r.gateB ? 'B—' : r.gateB.skipped ? 'B—' : r.gateB.passed ? `B${r.gateB.avg}` : `B✗${r.gateB.avg}`;
				return r.passed ? `${gA} ${gB}` : `${gA} ${gB} (try ${r.attempts})`;
			});
			lines.push(`| ${ch} | ${cells.join(' | ')} |`);
		}
		lines.push('');
		for (const b of backends) {
			lines.push(`- ${b}: ${results[b].reviewFile}`);
		}
		lines.push('', 'Judge each variant in its review.md, then pick the pack to publish. Promoted winners feed the quarterly few-shot refresh.');
		const cmp = path.join(packDir, 'compare.md');
		fs.writeFileSync(cmp, lines.join('\n'));
		console.error(`[harness] comparison → ${cmp}`);
	}

	const primary = results[backends[0]];
	console.error(`[harness] done. Review: ${primary.reviewFile}`);
	return { atom, packDir, results };
}
