// Stage 4b — Gate B: LLM-as-judge rubric (spec §7).
// The judge is a separate call from the generator, scored against voice.md +
// the atom (never the generation turn). Pass: average ≥ 4.0 AND min ≥ 3.
import { getBackend } from './llm.mjs';
import { LLM } from './config.mjs';
import { parseSections, publishableText } from './linter.mjs';

export const RUBRIC = {
	passAvg: 4.0,
	passMin: 3,
};

// Channel → what the judge sees (markdown file → text).
function judgeText(md, channel) {
	if (!md) return '';
	if (channel === 'x') {
		const secs = parseSections(md);
		return secs.map((s) => `### ${s.title}\n${s.body}`).join('\n\n');
	}
	if (channel === 'notes') {
		return parseSections(md).map((s) => `### ${s.title}\n${publishableText(s.body)}`).join('\n\n');
	}
	const s = parseSections(md).find((sec) =>
		channel === 'linkedin' ? /Primary Post|Original Post/.test(sec.title) : channel === 'instagram' ? /Caption/.test(sec.title) : true,
	);
	return s ? `${s.title}\n${s.body}` : md;
}

// Platform-native conventions the judge must NOT penalize (spec §7 Gate B: "Platform Native Fit").
const PLATFORM_NOTES = {
	linkedin: 'LinkedIn conventions: addressing the reader in second person is native and expected; a concrete scene opener is the house style. The bar is voice + register + grounding, not closeness to the essay text.',
	x: 'X conventions: second-person and direct address are native. A single-post pack pairs with a rendered visual card; the link lives only in the last thread post.',
	instagram: 'Instagram conventions: 3-5 niche hashtags as the final line and a "link in bio" cue are native and required by spec — do not penalize them. "Swipe" framing is fine for carousels.',
	notes: 'Substack Notes: long-form native notes. A closing question that invites replies is native and required by spec — a specific question is not engagement bait.',
	carousel: 'Carousels: ≤35 words per slide is the spec ceiling; terse fragments are the format, not slop.',
	youtube: 'YouTube scripts are spoken scripts: second person, direct address, and on-screen visual cues are native.',
};

export function judgePrompt(ctx, atom, channel, text, extraSlidesText = '') {
	const dims = [
		['voice', 'Voice Fidelity', '1 = sounds like a generic LinkedIn ghostwriter or ChatGPT', "5 = indistinguishable from Damon Henry's essays: concrete, dry, engineer-first"],
		['icp', 'ICP Specificity', '1 = generic "business leaders" advice', '5 = an agency CEO or VP Ops immediately recognizes their own Monday morning'],
		['platform_fit', 'Platform Native Fit', '1 = copy-pasted text from another platform shrunk to fit', '5 = reads like it was written natively for this platform'],
		['grounding', 'Claim Grounding', '1 = adds invented client stories, stats, or overstated guarantees', '5 = 100% faithful to the source thesis and approved claims'],
	];
	return [
		'You are an editor grading distribution copy for Damon Henry (damonhenry.com). Grade ONLY the copy below. Be strict: a 4 means genuinely shippable.',
		'',
		'VOICE REFERENCE (the voice the copy must match):',
		ctx.voice,
		'',
		'SOURCE ATOM (the only facts the copy may rely on; terms like "task force" or "rotating committee" that appear here are source-approved):',
		JSON.stringify({
			core_thesis: atom.core_thesis,
			anchor_lines: atom.anchor_lines,
			contrasts: atom.contrasts,
			structured_points: atom.structured_points,
			tables: atom.tables?.map((t) => ({ title: t.title, header: t.header, rows: t.rows })),
			monday_actions: atom.monday_actions,
			angles: atom.angles,
			entity: atom.entity,
			entity_rule: atom.entity === 'kortx' ? 'KORTX: connect the gap to the Agency API offering.' : 'damon: KORTX may appear only as lived proof ("At KORTX, we..."), never as a hard pitch.',
			verified_numbers_in_source: atom.verified_numbers_in_source,
		}),
		'',
		'CHANNEL: ' + channel.toUpperCase(),
		'',
		PLATFORM_NOTES[channel] || '',
		'',
		'COPY UNDER REVIEW:',
		'---',
		text,
		extraSlidesText ? `\nSLIDE COPY:\n${extraSlidesText}` : '',
		'---',
		'',
		'RUBRIC (integer 1-5 per dimension):',
		...dims.map(([k, name, lo, hi]) => `- ${k} (${name}): ${lo} | ${hi}`),
		'',
		'Return JSON: {"scores":{"voice":n,"icp":n,"platform_fit":n,"grounding":n},"notes":"one or two sentences on the biggest risk","warnings":["specific fixable issue", ...]}',
	].join('\n');
}

export async function judgeChannel({ ctx, atom, channel, text, backendName = 'vllm', extraSlidesText = '' }) {
	if (!text.trim()) return { skipped: true, avg: 0, min: 0, scores: {}, notes: 'no text to judge', warnings: [] };
	const backend = await getBackend(backendName);
	const out = await backend.ask({
		system: 'You are a demanding copy editor. You never encourage; you find the gap between the copy and the bar.',
		user: judgePrompt(ctx, atom, channel, text, extraSlidesText),
		json: true,
		temperature: LLM.judgeTemperature,
		maxTokens: 4096, // judge output is a small JSON; cap the thinking budget so calls stay fast
		thinking: false, // Gate B is rubric scoring, not drafting; deliberation buys little and costs ~60s
	});
	const scores = out.scores ?? {};
	const vals = Object.values(scores).filter((v) => typeof v === 'number');
	const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
	const min = vals.length ? Math.min(...vals) : 0;
	const passed = avg >= RUBRIC.passAvg && min >= RUBRIC.passMin;
	return {
		passed,
		avg: Math.round(avg * 100) / 100,
		min,
		scores,
		notes: out.notes ?? '',
		warnings: out.warnings ?? [],
	};
}
