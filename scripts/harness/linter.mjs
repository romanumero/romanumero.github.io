// Stage 4a — Gate A: deterministic code checks (hard fail).
// Parses the generated markdown artifacts + slides.json and enforces spec §7.
import fs from 'node:fs';
import path from 'node:path';
import { LIMITS } from './config.mjs';
import { normalizeNumber } from './context.mjs';

// ---------- markdown helpers ----------
export function readIfExists(packDir, name) {
	const p = path.join(packDir, name);
	return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

export function parseSections(md) {
	const sections = [];
	let cur = null;
	for (const line of md.split(/\r?\n/)) {
		const h2 = line.match(/^##\s+(.*)$/);
		if (h2 && !line.startsWith('###')) {
			cur = { title: h2[1].trim(), lines: [] };
			sections.push(cur);
			continue;
		}
		if (cur) cur.lines.push(line);
	}
	for (const s of sections) s.body = s.lines.join('\n').trim();
	return sections;
}

export function firstParagraph(text) {
	const p = text.split(/\r?\n\s*\r?\n/).map((s) => s.trim()).find((s) => s);
	return p ?? '';
}

export function wordCount(text) {
	return text.split(/\s+/).filter(Boolean).length;
}

// Text a human would actually publish: strip markdown structure lines.
export function publishableText(body) {
	return body
		.split(/\r?\n/)
		.filter((l) => !/^#{1,6}\s/.test(l) && !/^\*\*Card:\*\*/.test(l) && !/^\*Visual:\*/.test(l) && !/^\|/.test(l))
		.join('\n')
		.replace(/```[\s\S]*?```/g, '');
}

const URL_RE = /https?:\/\/[^\s)\]>,]+/g;

export function maskUrls(text) {
	return text.replace(URL_RE, ' ');
}

// ---------- checks ----------
function checkNumbers(text, channel, allowed, out) {
	const masked = maskUrls(maskUrls(text).replace(/\b\d{1,2}:\d{2}(?:[–-]\d{1,2}:\d{2})?/g, ' ')); // timecodes
	const re = /(?<![\d.])(\d[\d,]*(?:\.\d+)?)(?![\d.])/g;
	const seen = new Set();
	for (const m of masked.matchAll(re)) {
		const n = normalizeNumber(m[1]);
		if (seen.has(n)) continue;
		seen.add(n);
		if (!allowed.has(n)) out.failures.push({ channel, rule: 'number-grounding', detail: `Number "${m[0]}" is not in the source's verified numbers or the claims bank.` });
	}
}

function checkStyle(text, channel, ap, out) {
	const norm = text.toLowerCase().replace(/['\u2019]/g, "'").replace(/\s+/g, ' ');
	for (const phrase of ap.banned_phrases) {
		const p = phrase.toLowerCase().replace(/['\u2019]/g, "'");
		const re = new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\w*`, 'i');
		if (re.test(norm)) out.failures.push({ channel, rule: 'anti-slop', detail: `Banned phrase: "${phrase}".` });
	}
	for (const e of ap.bait_patterns) {
		if (norm.includes(e.toLowerCase())) out.failures.push({ channel, rule: 'anti-slop', detail: `Engagement bait: "${e}".` });
	}
	for (const emoji of ap.banned_emoji) if (text.includes(emoji)) out.failures.push({ channel, rule: 'anti-slop', detail: `Banned emoji: ${emoji}.` });
	// bro-etry: more than max_short_paras consecutive single-sentence paragraphs
	const paras = text.split(/\r?\n\s*\r?\n/).map((s) => s.trim()).filter(Boolean);
	let run = 0;
	let maxRun = 0;
	for (const p of paras) {
		const flat = p.replace(/\n/g, ' ');
		const sentences = flat.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0);
		if (sentences.length === 1 && sentences[0].match(/[.!?]$/)) run++;
		else run = 0;
		maxRun = Math.max(maxRun, run);
	}
	if (maxRun > ap.max_short_paras) out.failures.push({ channel, rule: 'anti-slop', detail: `Bro-etry: ${maxRun} consecutive single-sentence paragraphs (max ${ap.max_short_paras}).` });
}

// A hashtag is #word where the word starts with a letter and is not followed by
// a hyphen or further word chars — so Slack channel names like `#ai-wins` (which
// appear verbatim in the source essays) are not counted as hashtags.
const HASHTAG_RE = /(?<!\S)#[A-Za-z][A-Za-z0-9_]*(?![\w-])/g;

function countHashtags(text) {
	return (text.match(HASHTAG_RE) ?? []).length;
}

function checkUrls(text, channel, out, { allow = true } = {}) {
	for (const url of text.match(URL_RE) ?? []) {
		if (!allow) {
			out.failures.push({ channel, rule: 'link-hygiene', detail: `URL not allowed here: ${url}` });
			continue;
		}
		const q = url.split('?')[1] ?? '';
		for (const p of ['utm_source', 'utm_medium', 'utm_campaign']) {
			if (!q.includes(`${p}=`)) out.failures.push({ channel, rule: 'utm-hygiene', detail: `Missing ${p} in URL: ${url}` });
		}
	}
}

// ---------- slide checks ----------
function slideWords(slide) {
	const n = (v) => (typeof v === 'string' ? wordCount(v) : 0);
	let total = 0;
	for (const k of Object.keys(slide)) {
		const v = slide[k];
		if (typeof v === 'string') total += n(v);
		else if (Array.isArray(v)) for (const item of v) total += typeof item === 'string' ? n(item) : sumWords(item);
	}
	return total;
}
function sumWords(obj) {
	let total = 0;
	for (const v of Object.values(obj ?? {})) total += typeof v === 'string' ? wordCount(v) : 0;
	return total;
}

function checkSlides(slidesDoc, out) {
	const slides = slidesDoc?.slides ?? [];
	const [minSlides, maxSlides] = LIMITS.instagram.slides;
	if (slides.length < minSlides || slides.length > maxSlides) {
		out.failures.push({ channel: 'carousel', rule: 'slide-count', detail: `${slides.length} slides; need ${minSlides}–${maxSlides}.` });
	}
	slides.forEach((s, i) => {
		const w = slideWords(s);
		if (w > LIMITS.instagram.slideWords) out.failures.push({ channel: 'carousel', rule: 'slide-density', detail: `Slide ${i + 1} (${s.type}): ${w} words > ${LIMITS.instagram.slideWords}.` });
		if (s.type === 'cover' && wordCount(s.headline ?? '') > LIMITS.instagram.coverHeadlineWords) {
			out.failures.push({ channel: 'carousel', rule: 'cover-headline', detail: `Cover headline ${wordCount(s.headline)} words > ${LIMITS.instagram.coverHeadlineWords}.` });
		}
		if (s.type === 'table' && (s.rows?.length ?? 0) > LIMITS.instagram.tableRows) {
			out.failures.push({ channel: 'carousel', rule: 'table-rows', detail: `Table slide ${i + 1}: ${s.rows.length} rows > ${LIMITS.instagram.tableRows}.` });
		}
		if (s.type === 'checklist' && (s.items?.length ?? 0) !== 3) {
			out.warnings.push(`checklist slide ${i + 1} has ${s.items?.length} items (expected 3 crisp actions).`);
		}
	});
	if (slides.length && slides[0]?.type !== 'cover') out.failures.push({ channel: 'carousel', rule: 'slide-order', detail: 'First slide must be cover.' });
	if (slides.length && slides[slides.length - 1]?.type !== 'close') out.failures.push({ channel: 'carousel', rule: 'slide-order', detail: 'Last slide must be close (book sign-off).' });
}

// ---------- main ----------
export function lintPack(packDir, atom, ctx, channels) {
	const out = { passed: true, failures: [], warnings: [] };
	const ap = ctx.antiPatterns;
	const allowed = new Set([...(atom.verified_numbers_in_source ?? []), ...(atom.claims_numbers ?? [])].map(normalizeNumber));
	const push = (r) => {
		out.failures.push(r);
		out.passed = false;
	};

	const sectionBody = (md, titleRe) => {
		const s = parseSections(md).find((s) => new RegExp(titleRe).test(s.title));
		return s?.body ?? '';
	};

	if (channels.includes('linkedin')) {
		const md = readIfExists(packDir, 'linkedin.md');
		if (md == null) push({ channel: 'linkedin', rule: 'missing', detail: 'linkedin.md not found.' });
		else {
			const isEssay = atom.source_type === 'essay';
			const primary = sectionBody(md, isEssay ? 'Primary Post' : 'Original Post');
			if (isEssay) {
				const hook = firstParagraph(primary);
				if (hook.length > LIMITS.linkedin.hookChars)
					push({ channel: 'linkedin', rule: 'hook-fold', detail: `Hook is ${hook.length} chars before the fold (max ${LIMITS.linkedin.hookChars}).` });
				const wc = wordCount(publishableText(primary));
				if (wc < LIMITS.linkedin.words[0] || wc > LIMITS.linkedin.words[1])
					out.warnings.push(`LinkedIn primary post is ${wc} words (target ${LIMITS.linkedin.words[0]}–${LIMITS.linkedin.words[1]}).`);
				checkUrls(primary, 'linkedin', out, { allow: false });
				checkNumbers(primary, 'linkedin', allowed, out);
				checkStyle(primary, 'linkedin', ap, out);
			}
			for (const s of parseSections(md)) {
				if (/Follow-up/.test(s.title) || /Contrarian/.test(s.title)) {
					checkNumbers(s.body, 'linkedin', allowed, out);
					checkStyle(s.body, 'linkedin', ap, out);
					checkUrls(s.body, 'linkedin', out, { allow: false });
				}
			}
			const hashtags = countHashtags(md);
			if (hashtags > LIMITS.linkedin.maxHashtags)
				push({ channel: 'linkedin', rule: 'hashtags', detail: `${hashtags} hashtags > ${LIMITS.linkedin.maxHashtags} on LinkedIn.` });
			const fc = sectionBody(md, 'First Comment');
			if (isEssay && fc) checkUrls(fc, 'linkedin', out);
		}
	}

	if (channels.includes('x')) {
		const md = readIfExists(packDir, 'x.md');
		if (md == null) push({ channel: 'x', rule: 'missing', detail: 'x.md not found.' });
		else {
			const single = sectionBody(md, 'Single Post');
			const singleText = publishableText(single);
			if (singleText.trim().length > LIMITS.x.singleChars)
				push({ channel: 'x', rule: 'single-length', detail: `Single post is ${singleText.trim().length} chars (max ${LIMITS.x.singleChars}).` });
			checkUrls(singleText, 'x', out, { allow: false });
			checkNumbers(singleText, 'x', allowed, out);
			checkStyle(singleText, 'x', ap, out);

			const threadSec = parseSections(md).find((s) => /^Thread/.test(s.title));
			if (threadSec) {
				const posts = [];
				let cur = null;
				for (const line of threadSec.body.split(/\r?\n/)) {
					const h3 = line.match(/^###\s+Post\s+(\d+)/);
					if (h3) {
						if (cur) posts.push(cur);
						cur = { n: Number(h3[1]), lines: [] };
					} else if (cur) cur.lines.push(line);
				}
				if (cur) posts.push(cur);
				posts.forEach((p) => {
					const t = p.lines.join('\n').trim();
					if (t.length > LIMITS.x.threadPostChars)
						push({ channel: 'x', rule: 'thread-length', detail: `Thread post ${p.n} is ${t.length} chars (max ${LIMITS.x.threadPostChars}).` });
					checkNumbers(t, 'x', allowed, out);
					checkStyle(t, 'x', ap, out);
					if (p.n === 1) checkUrls(t, 'x', out, { allow: false });
					else checkUrls(t, 'x', out);
				});
			}
			const hashtags = countHashtags(md);
			if (hashtags > LIMITS.x.maxHashtags) push({ channel: 'x', rule: 'hashtags', detail: `${hashtags} hashtags on X (max 0).` });
		}
	}

	if (channels.includes('carousel')) {
		const raw = readIfExists(packDir, 'slides.json');
		if (raw == null) push({ channel: 'carousel', rule: 'missing', detail: 'slides.json not found.' });
		else {
			let doc;
			try {
				doc = JSON.parse(raw);
			} catch (e) {
				push({ channel: 'carousel', rule: 'slides-json', detail: `slides.json is not valid JSON: ${e.message}` });
			}
			if (doc) {
				checkSlides(doc, out);
				// Numbers & style across all slide copy (string values only, skip type flags).
				const slideText = (doc.slides ?? [])
					.map((s) =>
						Object.entries(s)
							.filter(([k, v]) => k !== 'type' && typeof v === 'string')
							.map(([, v]) => v)
							.concat((s.rows ?? []).flat().map((c) => (typeof c === 'string' ? c : '')))
							.concat((s.steps ?? []).map((st) => `${st.label ?? ''} ${st.summary ?? ''}`))
							.concat((s.nodes ?? []).map((nd) => `${nd.t ?? ''} ${nd.s ?? ''}`))
							.join(' ')
					)
					.join('\n');
				checkNumbers(slideText, 'carousel', allowed, out);
				checkStyle(slideText, 'carousel', ap, out);
			}
		}
	}

	if (channels.includes('instagram')) {
		const md = readIfExists(packDir, 'instagram.md');
		if (md == null) push({ channel: 'instagram', rule: 'missing', detail: 'instagram.md not found.' });
		else {
			const cap = sectionBody(md, 'Caption');
			const lines = cap.split(/\r?\n/).filter((l) => l.trim());
			const first = lines[0] ?? '';
			if (first.length > LIMITS.instagram.captionFoldChars)
				push({ channel: 'instagram', rule: 'caption-fold', detail: `Caption first line is ${first.length} chars (max ${LIMITS.instagram.captionFoldChars}).` });
			const wc = wordCount(publishableText(cap));
			if (wc < LIMITS.instagram.captionWords[0] || wc > LIMITS.instagram.captionWords[1])
				out.warnings.push(`IG caption is ${wc} words (target ${LIMITS.instagram.captionWords[0]}–${LIMITS.instagram.captionWords[1]}).`);
			const tags = countHashtags(cap);
			if (tags > LIMITS.instagram.hashtags[1]) push({ channel: 'instagram', rule: 'hashtags', detail: `${tags} hashtags > ${LIMITS.instagram.hashtags[1]} on IG.` });
			checkNumbers(publishableText(cap), 'instagram', allowed, out);
			checkStyle(publishableText(cap), 'instagram', ap, out);
			checkUrls(cap, 'instagram', out, { allow: false });
		}
	}

	if (channels.includes('notes')) {
		const md = readIfExists(packDir, 'substack-notes.md');
		if (md == null) push({ channel: 'notes', rule: 'missing', detail: 'substack-notes.md not found.' });
		else {
			for (const s of parseSections(md)) {
				const wc = wordCount(publishableText(s.body));
				if (wc < LIMITS.notes.noteWords[0] || wc > LIMITS.notes.noteWords[1])
					out.warnings.push(`Note "${s.title}" is ${wc} words (target ${LIMITS.notes.noteWords[0]}–${LIMITS.notes.noteWords[1]}).`);
				checkNumbers(publishableText(s.body), 'notes', allowed, out);
				checkStyle(publishableText(s.body), 'notes', ap, out);
				checkUrls(s.body, 'notes', out);
			}
			const hashtags = countHashtags(md);
			if (hashtags > LIMITS.notes.maxHashtags) push({ channel: 'notes', rule: 'hashtags', detail: `${hashtags} hashtags on Substack Notes (max 0).` });
		}
	}

	if (channels.includes('youtube')) {
		const md = readIfExists(packDir, 'youtube.md');
		if (md == null) push({ channel: 'youtube', rule: 'missing', detail: 'youtube.md not found.' });
		else {
			for (const s of parseSections(md)) {
				if (/Short \d/.test(s.title)) {
					const t = publishableText(s.body);
					const wc = wordCount(t);
					if (wc < 110 || wc > 140) out.warnings.push(`"${s.title}" script is ${wc} spoken words (target 110–140).`);
					checkStyle(t, 'youtube', ap, out);
					checkNumbers(t, 'youtube', allowed, out);
				}
				if (/Title Options/.test(s.title)) {
					for (const line of s.body.split(/\r?\n/)) {
						const m = line.match(/^\d+\.\s+(.*)$/);
						if (m && m[1].length > 60) out.warnings.push(`YouTube title too long (>60 chars): "${m[1].slice(0, 70)}"`);
					}
				}
			}
			const desc = sectionBody(md, 'Description');
			if (desc) checkUrls(desc, 'youtube', out);
		}
	}

	return out;
}
