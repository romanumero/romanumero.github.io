// Stage 1 — Canonical atom extraction (deterministic, no LLM).
// Accepts an MDX essay (published or private draft) or a raw LinkedIn post from
// the inbox, and normalizes it into atom.json (spec §3).
import fs from 'node:fs';
import path from 'node:path';
import { ESSAYS_DIR, DRAFTS_DIR, INBOX_DIR, SITE } from '../config.mjs';

// ---------- frontmatter (minimal YAML: key: value) ----------
export function parseFrontmatter(text) {
	const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	if (!m) return { meta: {}, body: text };
	const meta = {};
	for (const line of m[1].split(/\r?\n/)) {
		const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
		if (!kv) continue;
		let v = kv[2].trim();
		if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
		meta[kv[1]] = v;
	}
	return { meta, body: text.slice(m[0].length) };
}

// ---------- number extraction ----------
const WORD_NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000 };

// Normalized digit tokens ("$300M+" → "300", "2.5x" → "2.5", "90 days" → "90").
// Also maps small written-out numbers ("fifty people" → "50") so the linter
// doesn't reject numbers the source itself uses in prose.
export function extractNumbers(text) {
	const out = new Set();
	const re = /(?<![\d.])(\d[\d,]*(?:\.\d+)?)(?![\d.])/g;
	for (const m of text.matchAll(re)) out.add(m[1].replace(/,/g, ''));
	const wre = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/gi;
	for (const m of text.matchAll(wre)) out.add(String(WORD_NUMS[m[1].toLowerCase()]));
	return out;
}

function stripMd(s) {
	return s
		.replace(/\*\*([^*]+)\*\*/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/<mark>|<\/mark>/gi, '')
		.replace(/\s+/g, ' ')
		.trim();
}

// ---------- MDX component extraction ----------
function extractTags(body, tag) {
	const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
	const out = [];
	for (const m of body.matchAll(re)) out.push(m[1].trim());
	return out;
}

function extractSay(body) {
	const re = /<Say\s+instead="([^"]*)">([\s\S]*?)<\/Say>/g;
	const out = [];
	for (const m of body.matchAll(re)) {
		out.push({ instead: m[1].trim(), say: stripMd(m[2]) });
	}
	return out;
}

function extractTables(body) {
	const lines = body.split(/\r?\n/);
	const parseRow = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => stripMd(c.trim()));
	const tables = [];
	let heading = '';
	let i = 0;
	while (i < lines.length) {
		const h = lines[i].match(/^#{2,3}\s+(.*)$/);
		if (h) heading = stripMd(h[1]);
		if (lines[i].trimStart().startsWith('|') && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
			const header = parseRow(lines[i]);
			const rows = [];
			i += 2;
			while (i < lines.length && lines[i].trimStart().startsWith('|')) {
				rows.push(parseRow(lines[i]));
				i++;
			}
			tables.push({ title: heading || 'Comparison', header, rows });
			continue;
		}
		i++;
	}
	return tables;
}

function extractExplainerImports(body) {
	const re = /import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]@components\/explainers\/([\w.-]+)['"]/g;
	const out = [];
	for (const m of body.matchAll(re)) out.push({ type: 'explainer', component: m[1], route: '' });
	return out;
}

// Best-effort "structured points" (timeline arcs): bold-led list items like
// "- **Month 1: The mandate.** text…" → {label, summary}.
function extractStructuredPoints(body) {
	const re = /^[-*]\s+\*\*([^*]{2,60})\*\*\s*[:—–-]?\s*(.{0,400})$/gm;
	const out = [];
	for (const m of body.matchAll(re)) {
		const bold = stripMd(m[1]).replace(/\.$/, '').trim();
		// "Month 1: The mandate." → label "Month 1" (keep short), summary = the prose after the bold.
		const [labelPart] = bold.split(/:/);
		const label = (labelPart ?? bold).trim();
		const words = stripMd(m[2]).split(/\s+/).slice(0, 16).join(' ');
		out.push({ label, summary: words });
		if (out.length >= 6) break;
	}
	return out;
}

function extractMondayActions(body) {
	const blocks = extractTags(body, 'Monday');
	const out = [];
	for (const block of blocks) {
		for (const line of block.split(/\r?\n/)) {
			const li = line.match(/^\s*(?:\d+[.)]|[-*])\s+(.*)$/);
			if (li) out.push(stripMd(li[1]));
		}
	}
	return out;
}

// ---------- ICP angles (deterministic mapping from icp-angles.md) ----------
export function anglesForTrack(track, icpAnglesMd) {
	const rows = [];
	for (const line of icpAnglesMd.split(/\r?\n/)) {
		const m = line.match(/^\|\s*([A-Za-z_]+)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/);
		if (m && m[1] !== 'track' && !m[1].startsWith(':')) rows.push({ track: m[1], icp: m[2], hook_frame: m[3] });
	}
	const picks = rows.filter((r) => r.track === track);
	return (picks.length ? picks : rows.filter((r) => r.track === '_default')).map(({ icp, hook_frame }) => ({ icp, hook_frame }));
}

// ---------- assembly ----------
export function atomFromEssay(filePath, icpAnglesMd, ctxClaimsNumbers) {
	const raw = fs.readFileSync(filePath, 'utf8');
	const { meta, body } = parseFrontmatter(raw);
	const slug = path.basename(filePath).replace(/\.(mdx|md)$/, '');
	const track = meta.track || 'ai';
	const entity = meta.entity || 'damon';

	const verified = new Set(extractNumbers(body + ' ' + (meta.description ?? '')));
	// Strip numbers that are part of dates in prose like "2026-12-16"? They're in frontmatter, not body. Keep.

	const tables = extractTables(body);
	const visualAssets = [...extractExplainerImports(body)];
	for (const t of tables) visualAssets.push({ type: 'table', title: t.title });

	const anchorLines = extractTags(body, 'mark').map(stripMd).filter(Boolean);
	if (anchorLines.length === 0) {
		// Fallback: first non-empty prose line.
		const first = body.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('import') && !l.startsWith('<'));
		if (first) anchorLines.push(stripMd(first));
	}

	const monday = extractMondayActions(body);
	const points = extractStructuredPoints(body);

	const atom = {
		slug,
		source_type: 'essay',
		source_path: filePath,
		canonical_url: `${SITE}/essays/${slug}/`,
		track,
		entity,
		title: meta.title ?? slug,
		description: meta.description ?? '',
		part: meta.part || undefined,
		core_thesis: meta.description ?? '',
		anchor_lines: anchorLines.slice(0, 5),
		contrasts: extractSay(body),
		structured_points: points,
		tables,
		monday_actions: monday,
		verified_numbers_in_source: [...verified].sort((a, b) => (a.length - b.length) || a.localeCompare(b)),
		claims_numbers: ctxClaimsNumbers,
		visual_assets: visualAssets,
		angles: anglesForTrack(track, icpAnglesMd),
		cta: {
			primary: 'Read the full essay / subscribe at damonhenry.com',
			secondary: entity === 'kortx' ? 'KORTX Agency API' : undefined,
		},
	};
	return atom;
}

export function atomFromLinkedInFile(filePath, icpAnglesMd, ctxClaimsNumbers) {
	const raw = fs.readFileSync(filePath, 'utf8');
	const { meta, body } = parseFrontmatter(raw);
	const slug = path.basename(filePath).replace(/\.(md|txt)$/, '');
	const track = meta.track || 'ai';
	const entity = meta.entity || 'damon';
	const text = body.trim();
	const lines = text.split(/\r?\n/);
	const hook = lines.find((l) => l.trim()) ?? '';
	const numbers = new Set(extractNumbers(text));

	const atom = {
		slug,
		source_type: 'linkedin',
		source_path: filePath,
		canonical_url: meta.url || '',
		track,
		entity,
		title: meta.title || hook.slice(0, 80),
		description: meta.description || '',
		core_thesis: meta.description || hook,
		original_post: text,
		anchor_lines: [hook, ...lines.filter((l) => extractNumbers(l).size > 0).slice(0, 3).map(stripMd)].slice(0, 5),
		contrasts: [],
		structured_points: [],
		tables: [],
		monday_actions: extractMondayActions(text),
		verified_numbers_in_source: [...numbers].sort((a, b) => (a.length - b.length) || a.localeCompare(b)),
		claims_numbers: ctxClaimsNumbers,
		visual_assets: [],
		angles: anglesForTrack(track, icpAnglesMd),
		cta: { primary: 'damonhenry.com', secondary: entity === 'kortx' ? 'KORTX Agency API' : undefined },
	};
	return atom;
}

// ---------- resolution: slug → source file ----------
export function resolveSourceFile(slugOrFile) {
	const p = slugOrFile;
	if (p.endsWith('.md') || p.endsWith('.mdx') || p.endsWith('.txt')) {
		const abs = path.resolve(p);
		if (!fs.existsSync(abs)) throw new Error(`No such file: ${abs}`);
		return abs;
	}
	const candidates = [
		path.join(ESSAYS_DIR, `${slugOrFile}.mdx`),
		path.join(ESSAYS_DIR, `${slugOrFile}.md`),
		path.join(DRAFTS_DIR, `${slugOrFile}.mdx`),
		path.join(DRAFTS_DIR, `${slugOrFile}.md`),
		path.join(INBOX_DIR, `${slugOrFile}.md`),
		path.join(INBOX_DIR, `${slugOrFile}.txt`),
	];
	const found = candidates.find(fs.existsSync);
	if (!found) throw new Error(`No source for "${slugOrFile}". Looked in essays/, ${DRAFTS_DIR}, ${INBOX_DIR}`);
	return found;
}

export function buildAtom(filePath, icpAnglesMd, claimsNumbers) {
	return sourceKind(filePath) === 'essay'
		? atomFromEssay(filePath, icpAnglesMd, claimsNumbers)
		: atomFromLinkedInFile(filePath, icpAnglesMd, claimsNumbers);
}

// Classification: essays are .mdx (interactive) or .md (plain) in essays/ or the
// drafts repo root; LinkedIn inbox posts are .md/.txt under social/inbox/. A bare
// file is sniffed by frontmatter (essays carry format/date; inbox posts usually don't).
export function sourceKind(filePath) {
	if (filePath.endsWith('.mdx')) return 'essay';
	const norm = filePath.split(path.sep).join('/');
	if (norm.includes('/social/inbox/')) return 'linkedin';
	if (norm.includes('/essays/')) return 'essay';
	if (norm.startsWith(DRAFTS_DIR + '/')) return 'essay'; // drafts repo root holds essays
	try {
		const { meta } = parseFrontmatter(fs.readFileSync(filePath, 'utf8'));
		return meta.format || meta.date ? 'essay' : 'linkedin';
	} catch {
		return 'linkedin';
	}
}
