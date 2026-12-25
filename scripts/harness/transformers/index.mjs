// Stage 2 — Channel transformers (LLM).
// Each channel: one LLM call with the context pack + atom + a hard format spec,
// returning strict JSON that is written to deterministic markdown artifacts.
// On gate failure, the exact failure list is injected into the next attempt.
import fs from 'node:fs';
import path from 'node:path';
import { getBackend, GEN_THINKING } from '../llm.mjs';
import { UTM } from '../config.mjs';

const CHANNELS = ['linkedin', 'x', 'instagram', 'carousel', 'notes', 'youtube'];

// ---------- prompt building ----------
function entityRule(atom) {
	return atom.entity === 'kortx'
		? 'entity "kortx": connect the operational gap cleanly to the KORTX Agency API offering.'
		: 'entity "damon": write as an operator sharing field notes; KORTX may appear only as lived proof ("At KORTX, we..."), never as a hard pitch.';
}

function systemPrompt(ctx, atom) {
	const ap = ctx.antiPatterns;
	return [
		'You are the distribution transformer for Damon Henry (damonhenry.com), engineer-first agency CEO.',
		'',
		'VOICE — write exactly in this voice:',
		ctx.voice,
		'',
		'HARD GROUNDING RULES (violations are rejected by code):',
		`- The ONLY numbers you may use are atom.verified_numbers_in_source = [${(atom.verified_numbers_in_source || []).join(', ')}] and claims-bank numbers = [${(atom.claims_numbers || []).join(', ')}].`,
		'- Never invent clients, case studies, statistics, or guarantees. Never round or alter a number that is not in those lists.',
		'- Preserve the core thesis. Never weaken it, never exaggerate it.',
		`- ${entityRule(atom)}`,
		'',
		'HARD STYLE RULES (a code linter rejects violations):',
		`- Banned words/phrases: ${ap.banned_phrases.join(', ')}.`,
		`- No emoji at all.`,
		`- No engagement bait. Examples: ${ap.bait_patterns.join('; ')}.`,
		`- Bro-etry: never more than ${ap.max_short_paras} consecutive single-sentence paragraphs separated by blank lines.`,
		'',
		'OUTPUT: Return exactly one JSON object. No markdown fences. No commentary before or after.',
	].join('\n');
}

function compactAtom(atom) {
	const a = {
		slug: atom.slug,
		source_type: atom.source_type,
		track: atom.track,
		entity: atom.entity,
		title: atom.title,
		core_thesis: atom.core_thesis,
		anchor_lines: atom.anchor_lines,
		contrasts: atom.contrasts,
		structured_points: atom.structured_points,
		monday_actions: atom.monday_actions,
		angles: atom.angles,
		cta: atom.cta,
		canonical_url: atom.canonical_url,
		verified_numbers_in_source: atom.verified_numbers_in_source,
	};
	if (atom.tables?.length) {
		a.tables = atom.tables.map((t) => ({ title: t.title, header: t.header, rows: t.rows.slice(0, 5) }));
	}
	if (atom.source_type === 'linkedin') a.original_post = atom.original_post;
	return a;
}

function fewShotBlock(ctx, keys) {
	const blocks = [];
	for (const k of keys) {
		for (const fsx of ctx.fewShots[k] ?? []) {
			blocks.push(`--- example (${k}) ---\n${fsx}`);
		}
	}
	return blocks.length ? `\nGOLD-STANDARD EXAMPLES (your own top posts):\n${blocks.join('\n\n')}\n` : '';
}

function failureBlock(failures) {
	if (!failures?.length) return '';
	return `\nPREVIOUS ATTEMPT FAILED THE GATES. Fix exactly these issues and resubmit the full JSON:\n${failures.map((f) => `- ${f}`).join('\n')}\n`;
}

// ---------- per-channel specs ----------
const SPECS = {
	linkedin: (atom) =>
		atom.source_type === 'essay'
			? [
					'TASK: LinkedIn pack for an ESSAY (canonical piece = the essay).',
					'Return JSON: {"primary_post": string, "first_comment": string, "follow_ups": [{"offset_days":7,"icp":string,"post":string},{"offset_days":14,"icp":string,"post":string}]}',
					'RULES:',
					'- primary_post: 180–280 words. The first paragraph is the hook and must be ≤210 characters (LinkedIn folds there).',
					'- The hook names a concrete scene from the essay (a channel, a finance close, a broken filter) — not an abstract claim.',
					'- Zero URLs in primary_post. Zero hashtags (at most 2 niche). No emoji. No "agreed?" closers.',
					'- follow_ups: two different ICP angles from atom.angles that the primary post did NOT use. Each 150–260 words, same hard rules, each a standalone post (never "in my previous post...").',
					'- first_comment: exactly one line = the canonical URL with ?utm_source=linkedin&utm_medium=social&utm_campaign=<slug>.',
				].join('\n')
			: [
					'TASK: Follow-up pack for an EXISTING LinkedIn post. The original post stays canonical — do not rewrite it.',
					'Return JSON: {"original_post": "<full original post text, verbatim>", "contrarian_followup": {"icp": string, "post": string}}',
					'RULES:',
					'- contrarian_followup: 150–260 words expanding the sharpest counterargument or secondary angle of the original post (use atom.angles).',
					'- Same hard rules: hook ≤210 chars, no URLs, no emoji, ≤2 hashtags, no bait, ≤4 consecutive single-sentence paragraphs.',
				].join('\n'),
	x: (atom) =>
		[
			'TASK: X pack.',
			'Return JSON: {"single": string, "card": object, "thread": [5 or 6 or 7 strings]}',
			'RULES:',
			'- single: ≤260 characters. Zero preamble. The sharpest anchor line or <Say> contrast from the atom, in the voice.',
			'- card: exactly one of:',
			'  {"type":"contrast","instead":"...","say":"..."} |',
			'  {"type":"table","title":"≤6 words","columns":["","A","B"],"rows":[["k","a","b"],["k","a","b"]]} (max 4 rows) |',
			'  {"type":"steps","title":"≤6 words","steps":[{"label":"Month 1","summary":"≤10 words"}]} (3-4 steps) |',
			'  {"type":"flow","title":"≤6 words","nodes":[{"t":"≤4 words","s":"≤12 words"}]} (3-5 nodes).',
			'- thread[0]: ≤240 chars, a self-contained insight. NO "1/7", NO 🧵, clear curiosity gap.',
			'- thread[1..n-1]: one concrete point per post, each ≤260 chars. No URLs in any post except the last.',
			'- Last thread post: summary takeaway + canonical URL with ?utm_source=x&utm_medium=social&utm_campaign=<slug>.',
			'- No hashtags anywhere. No emoji.',
		].join('\n'),
	carousel: (atom) =>
		[
			'TASK: 4:5 carousel, 7–8 slides, shared by Instagram and the LinkedIn PDF document.',
			'Return JSON: {"theme":"light","slides":[ ...7-8 slide objects... ]}',
			'SLIDE TYPES (each slide = one object):',
			'- {"type":"cover","eyebrow":"<TRACK uppercased>","headline":"≤10 words","mark_phrase":"the 2-3 word punchline inside the headline","byline":"Damon Henry — damonhenry.com"}',
			'- {"type":"contrast","label":"Instead of","instead":"...","say":"..."}  (use atom.contrasts when present)',
			'- {"type":"table","title":"≤6 words","columns":["","A","B"],"rows":[["k","a","b"]]}  max 4 rows, terse cells',
			'- {"type":"steps","title":"≤6 words","steps":[{"label":"Month 1","summary":"≤10 words"}]}  3-4 steps',
			'- {"type":"flow","title":"≤6 words","nodes":[{"t":"≤4 words","s":"≤12 words"}]}  3-5 nodes',
			'- {"type":"statement","kicker":"≤4 words","statement":"≤20 words"}',
			'- {"type":"checklist","title":"What to do Monday","items":["≤10 words","≤10 words","≤10 words"]}  exactly 3 items',
			'- {"type":"close","line1":"Engineering the Modern Agency","line2":"damonhenry.com"}',
			'RULES (hard):',
			'- Order: cover first; 4–5 body slides; checklist; close.',
			'- EVERY slide: total words across all its text fields ≤ 35.',
			'- Cover headline ≤10 words. Table rows ≤4.',
			'- Use the real structure of the source (arc, contrasts, table, Monday actions). No invented numbers.',
			'- theme stays "light" (editorial paper).',
		].join('\n'),
	instagram: () =>
		[
			'TASK: Instagram caption for the carousel.',
			'Return JSON: {"first_line": string, "caption": string}',
			'RULES:',
			'- first_line: the hook shown above the fold. It must be ≤125 characters — a short, concrete sentence. Count before you finish.',
			'- caption: 55–95 words of body (do NOT repeat the first line). Operator register, no teaser language.',
			'- The caption must end with a "Link in bio" line + 3–5 niche hashtags as the final line.',
			'- No URLs inside the caption. No emoji.',
		].join('\n'),
	notes: () =>
		[
			'TASK: Two Substack Notes (native long-form notes, 100–200 words each).',
			'Return JSON: {"note1": string, "note2": string}',
			'RULES:',
			'- note1: the core thesis excerpted cleanly in essay prose. No social-media hooks, no bullet spam, no hashtags.',
			'- note2: a standalone reflection on a <Say> contrast or one specific failure mode, ending with one concrete question that invites operator replies (a real question, not engagement bait).',
			'- No URLs. Numbers only from the atom / claims bank.',
		].join('\n'),
	youtube: (atom) =>
		[
			'TASK: YouTube pack for a validated winner (the LinkedIn post that hit the winner threshold).',
			'Return JSON: {"title_options":[3 strings ≤60 chars],"thumbnail_text":"≤4 words","outline":[{"time":"0:00–0:30","title":"...","script":"...","visual":"..."}],"description": string,"shorts":[{"title":"...","script":"..."},{"title":"...","script":"..."}]}',
			'RULES:',
			'- outline: 5–7 beats covering 0:00–7:00. Cold open (0:00–0:30) states the concrete problem and the P&L/ops stake — no "hey guys".',
			'- 0:30–5:30: screen-share walkthrough of the essay\'s interactive explainer or comparison table, with explicit visual cues ("highlight row 3", "set the slider to 40%").',
			'- 5:30–7:00: the Monday checklist + the honest build-vs-partner fork.',
			'- description: 2–3 sentences + timestamp list + canonical URL with ?utm_source=youtube&utm_medium=social&utm_campaign=<slug>.',
			'- shorts: two 45–60s spoken scripts, 110–140 words each. 0–3s pattern interrupt; 3–45s one operational insight or <Say> contrast with an on-screen diagram cue; 45–60s crisp closing punchline. No begging for likes/subscribes.',
		].join('\n'),
};

const FEWSHOT_KEYS = {
	linkedin: ['linkedin'],
	x: ['x-single', 'x-thread'],
	carousel: ['ig-carousel'],
	instagram: ['ig-carousel'],
	notes: ['substack-note'],
	youtube: [],
};

// ---------- artifact writers ----------
const H2 = (t) => `\n## ${t}\n\n`;

function writeMarkdown(packDir, name, content) {
	fs.mkdirSync(packDir, { recursive: true });
	const p = path.join(packDir, name);
	fs.writeFileSync(p, content);
	return p;
}

function toMarkdown(channel, json, atom) {
	switch (channel) {
		case 'linkedin': {
			if (atom.source_type === 'linkedin') {
				let md = `# LinkedIn Pack — ${atom.slug}\n`;
				md += H2('Original Post (canonical — publish as written)');
				md += json.original_post.trim() + '\n';
				md += H2(`Contrarian Follow-up (${json.contrarian_followup?.icp ?? ''})`);
				md += json.contrarian_followup?.post.trim() + '\n';
				return md;
			}
			let md = `# LinkedIn Pack — ${atom.slug}\n`;
			md += H2('Primary Post');
			md += json.primary_post.trim() + '\n';
			md += H2('First Comment (paste after publishing)');
			md += json.first_comment.trim() + '\n';
			(json.follow_ups ?? []).forEach((f, i) => {
				md += H2(`Follow-up ${i === 0 ? 'A' : 'B'} (+${f.offset_days}d — ${f.icp})`);
				md += f.post.trim() + '\n';
			});
			return md;
		}
		case 'x': {
			let md = `# X Pack — ${atom.slug}\n`;
			md += H2('Single Post (≤260 chars)');
			md += json.single.trim() + '\n';
			md += `\n**Card:** ${json.card?.type ?? 'n/a'} — rendered to x-card.png (1200×675, dark)\n`;
			md += H2(`Thread (${json.thread?.length ?? 0} posts)`);
			(json.thread ?? []).forEach((t, i) => {
				md += `### Post ${i + 1}\n\n${t.trim()}\n\n`;
			});
			return md;
		}
		case 'instagram':
			return `# Instagram Pack — ${atom.slug}\n${H2('Caption')}${(json.first_line ?? '').trim()}\n\n${json.caption.trim()}\n${H2('Slides')}See slides/ (rendered from slides.json) + carousel.pdf\n`;
		case 'notes':
			return `# Substack Notes — ${atom.slug}\n${H2('Note 1')}${json.note1.trim()}\n${H2('Note 2')}${json.note2.trim()}\n`;
		case 'youtube': {
			let md = `# YouTube Pack — ${atom.slug}\n`;
			md += H2('Title Options');
			md += (json.title_options ?? []).map((t, i) => `${i + 1}. ${t}`).join('\n') + '\n';
			md += H2('Thumbnail Text');
			md += (json.thumbnail_text ?? '').trim() + '\n';
			md += H2('Long-Form Walkthrough (5–8 min)');
			for (const b of json.outline ?? []) {
				md += `### ${b.time} — ${b.title}\n\n${b.script.trim()}\n\n*Visual:* ${b.visual}\n\n`;
			}
			md += H2('Description');
			md += (json.description ?? '').trim() + '\n';
			(json.shorts ?? []).forEach((s, i) => {
				md += H2(`Short ${i + 1} — ${s.title} (45–60s)`);
				md += s.script.trim() + '\n';
			});
			return md;
		}
	}
	throw new Error(`unknown channel ${channel}`);
}

// ---------- runner ----------
export async function transformChannel(channel, { atom, ctx, backendName = 'vllm', failures = [], packDir, theme = 'light' }) {
	if (!CHANNELS.includes(channel)) throw new Error(`unknown channel ${channel}`);
	const backend = await getBackend(backendName);
	const spec = SPECS[channel](atom);
	const user = [
		`SOURCE ATOM (JSON):\n${JSON.stringify(compactAtom(atom))}`,
		'',
		spec,
		fewShotBlock(ctx, FEWSHOT_KEYS[channel]),
		`If the carousel theme matters to you: requested theme = ${theme}.`,
		failureBlock(failures),
	].join('\n');
	const json = await backend.ask({
		system: systemPrompt(ctx, atom),
		user,
		json: true,
		maxTokens: 16384,
		thinking: GEN_THINKING,
	});
	if (channel === 'carousel') {
		const slides = {
			theme: theme === 'dark' ? 'dark' : 'light',
			size: [1080, 1350],
			slides: json.slides ?? [],
		};
		writeMarkdown(packDir, 'slides.json', JSON.stringify(slides, null, 2) + '\n');
		return { files: ['slides.json'], slides, json };
	}
	if (channel === 'x') {
		writeMarkdown(packDir, 'x.md', toMarkdown(channel, json, atom));
		if (json.card) writeMarkdown(packDir, 'x-card.json', JSON.stringify(json.card, null, 2) + '\n');
		return { files: ['x.md', 'x-card.json'], json };
	}
	const name = { linkedin: 'linkedin.md', instagram: 'instagram.md', notes: 'substack-notes.md', youtube: 'youtube.md' }[channel];
	writeMarkdown(packDir, name, toMarkdown(channel, json, atom));
	return { files: [name], json };
}

export { CHANNELS, systemPrompt, compactAtom, SPECS, FEWSHOT_KEYS, fewShotBlock };
