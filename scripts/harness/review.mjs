// Stage 5 — review.md: the single human artifact (spec §7).
import fs from 'node:fs';
import path from 'node:path';
import { readIfExists, parseSections } from './linter.mjs';

function copyBlock(md) {
	// Strip the top-level title; keep everything else verbatim for pasting.
	if (!md) return '_(missing)_';
	return md.replace(/^#.*\n/, '').trim();
}

export function writeReview({ packDir, atom, channels, evalReport, theme, backendName, video }) {
	const lines = [];
	lines.push(`# Review — ${atom.slug}`);
	lines.push('');
	lines.push(`- **Source:** ${atom.source_type} · ${path.basename(atom.source_path)}`);
	lines.push(`- **Track / Entity:** ${atom.track} / ${atom.entity}`);
	if (atom.canonical_url) lines.push(`- **Canonical URL:** ${atom.canonical_url}`);
	lines.push(`- **Generated:** ${new Date().toISOString()} · backend: ${backendName} · theme: ${theme}`);
	lines.push('');

	lines.push('## Gate summary');
	lines.push('');
	lines.push('| Channel | Gate A (linter) | Gate B (judge) | Attempts | Status |');
	lines.push('| :--- | :--- | :--- | :--- | :--- |');
	for (const ch of channels) {
		const r = evalReport[ch];
		if (!r) continue;
		const gA = r.gateA.passed ? 'pass' : `FAIL (${r.gateA.failures.length})`;
		const gB = !r.gateB ? '—' : r.gateB.skipped ? '—' : r.gateB.passed ? `pass (${r.gateB.avg})` : `FAIL (${r.gateB.avg}, min ${r.gateB.min})`;
		lines.push(`| ${ch} | ${gA} | ${gB} | ${r.attempts} | ${r.passed ? '✅ ready' : '❌ needs work'} |`);
	}
	lines.push('');

	lines.push('## Approvals');
	lines.push('');
	const checkNames = {
		linkedin: atom.source_type === 'essay' ? 'LinkedIn primary post + first comment + follow-ups' : 'LinkedIn contrarian follow-up',
		x: 'X single post + card / thread',
		instagram: 'Instagram caption',
		carousel: 'Carousel slides (IG + LinkedIn PDF)',
		notes: 'Substack Notes (2)',
		youtube: 'YouTube outline + 2 Shorts',
	};
	for (const ch of channels) {
		if (!evalReport[ch]) continue;
		lines.push(`- [ ] ${checkNames[ch] ?? ch} — approve as is / tweak / cut`);
	}
	if (video) lines.push('- [ ] Video package approved (winner-triggered)');
	lines.push('');

	lines.push('## Copy (ready to paste)');
	for (const ch of channels) {
		const r = evalReport[ch];
		if (!r?.passed) continue;
		const file = { linkedin: 'linkedin.md', x: 'x.md', instagram: 'instagram.md', notes: 'substack-notes.md', youtube: 'youtube.md' }[ch];
		if (!file) continue;
		const md = readIfExists(packDir, file);
		if (md == null) continue;
		lines.push('');
		lines.push(`### ${ch}`);
		lines.push('');
		lines.push('```');
		lines.push(copyBlock(md));
		lines.push('```');
	}

	lines.push('');
	lines.push('## Visuals');
	lines.push('');
	const slidesJson = readIfExists(packDir, 'slides.json');
	if (slidesJson) {
		try {
			const doc = JSON.parse(slidesJson);
			lines.push('| # | Type | Preview |');
			lines.push('| :--- | :--- | :--- |');
			(doc.slides ?? []).forEach((s, i) => {
				lines.push(`| ${i + 1} | ${s.type} | ![](slides/${String(i + 1).padStart(2, '0')}.png) |`);
			});
			lines.push('');
			lines.push('LinkedIn PDF: `carousel.pdf` · IG: upload `slides/*.png` as a carousel');
		} catch {
			/* slides.json unreadable — already flagged by linter */
		}
	}
	const xCard = readIfExists(packDir, 'x-card.png');
	if (fs.existsSync(packDir + '/x-card.png')) lines.push(`\nX card: ![](x-card.png)\n`);

	lines.push('');
	lines.push('## Notes & warnings');
	lines.push('');
	let any = false;
	for (const ch of channels) {
		const r = evalReport[ch];
		if (!r) continue;
		if (r.gateA?.failures?.length) {
			for (const f of r.gateA.failures) {
				lines.push(`- **${ch}** [gate A] ${f.rule}: ${f.detail}`);
				any = true;
			}
		}
		if (r.gateA?.warnings?.length) {
			for (const w of r.gateA.warnings) {
				lines.push(`- **${ch}** [warn] ${w}`);
				any = true;
			}
		}
		if (r.gateB && !r.gateB.skipped) {
			if (r.gateB.notes) lines.push(`- **${ch}** [judge] ${r.gateB.notes}`);
			for (const w of r.gateB.warnings ?? []) {
				lines.push(`- **${ch}** [judge] ${w}`);
				any = true;
			}
		}
	}
	if (!any) lines.push('_Clean pass — no warnings._');
	lines.push('');

	const out = path.join(packDir, 'review.md');
	fs.writeFileSync(out, lines.join('\n'));
	return out;
}
