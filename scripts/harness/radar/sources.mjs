// Radar sources — pluggable, ToS-safe.
// linkedin-file: you save a profile's "Recent Activity" page from your own browser
//   session into harness/radar/inbox-linkedin/<handle>.html; we parse what you can
//   already see. No scraping, no auth bypass.
// rss / hn / github: public feeds & public APIs.
import fs from 'node:fs';
import path from 'node:path';
import { RADAR_DIR } from '../config.mjs';

const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };

function decodeEntities(s) {
	return String(s ?? '')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#x27;|&apos;/g, "'")
		.replace(/&nbsp;/g, ' ')
		.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

const stripTags = (s) =>
	String(s ?? '')
		.replace(/<[^>]*>/g, ' ')
		.replace(/&nbsp;/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();

// ---------- RSS / Atom ----------
export async function fetchRss(source) {
	const res = await fetch(source.url, { headers: UA });
	if (!res.ok) throw new Error(`rss ${res.status}`);
	const xml = await res.text();
	const items = [];
	const itemRe = /<(?:item|entry)[^>]*>([\s\S]*?)<\/(?:item|entry)>/g;
	for (const m of xml.matchAll(itemRe)) {
		const block = m[1];
		const get = (tag) => {
			const r = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(block);
			return r ? r[1].trim() : '';
		};
		let title = decodeEntities(get('title').replace(/<!\[CDATA\[|\]\]>/g, ''));
		let link = decodeEntities(get('link').replace(/<!\[CDATA\[|\]\]>/g, '') || (block.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '');
		const date = get('pubDate') || get('published') || get('updated') || '';
		let desc = decodeEntities((get('description') || get('summary') || '').replace(/<!\[CDATA\[|\]\]>/g, ''));
		desc = stripTags(desc).slice(0, 500);
		if (!title) continue;
		items.push({ title, link, date, text: desc });
	}
	return items.slice(0, source.limit || 10);
}

// ---------- Hacker News (Algolia, public API) ----------
export async function fetchHn(source) {
	const limit = source.limit || 10;
	const url = source.author
		? `https://hn.algolia.com/api/v1/search_by_date?tags=author,${encodeURIComponent(source.author)}&hitsPerPage=${limit}`
		: `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(source.query || '')}&tags=story&hitsPerPage=${limit}`;
	const res = await fetch(url, { headers: UA });
	if (!res.ok) throw new Error(`hn ${res.status}`);
	const data = await res.json();
	return (data.hits || []).map((h) => ({
		title: h.title || '',
		link: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
		date: (() => {
			const d = new Date((h.created_at || '').replace(' ', 'T') + 'Z');
			return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
		})(),
		text: `${h.points ?? 0} points, ${h.num_comments ?? 0} comments${h.author ? ` by ${h.author}` : ''}`,
	})).filter((i) => i.title);
}

// ---------- GitHub public events ----------
export async function fetchGithub(source) {
	const res = await fetch(`https://api.github.com/users/${source.user}/events/public?per_page=30`, { headers: UA });
	if (!res.ok) throw new Error(`github ${res.status}`);
	const events = await res.json();
	const out = [];
	for (const e of events) {
		if (e.type === 'PushEvent') {
			const msg = e.payload?.commits?.[0]?.message?.split('\n')[0];
			if (msg) out.push({ title: `${e.repo?.name}: ${msg}`, link: `https://github.com/${e.repo?.name}`, date: e.created_at, text: `${e.payload?.commits?.length ?? 1} commits` });
		} else if (e.type === 'ReleaseEvent') {
			out.push({
				title: `${e.repo?.name}: ${e.payload?.release?.tag_name} — ${e.payload?.release?.name ?? ''}`.trim(),
				link: e.payload?.release?.html_url || `https://github.com/${e.repo?.name}`,
				date: e.created_at,
				text: stripTags(e.payload?.release?.body || '').slice(0, 300),
			});
		} else if (e.type === 'CreateEvent' && e.payload?.ref_type === 'repository') {
			out.push({ title: `New repo: ${e.repo?.name}`, link: `https://github.com/${e.repo?.name}`, date: e.created_at, text: '' });
		}
	}
	return out.slice(0, source.limit || 10);
}

// ---------- LinkedIn saved pages (manual export, own session) ----------
function extractLinkedInPosts(html) {
	const posts = [];
	// Each feed item marks its body: data-test-id="feed-oracle-update__body-text"
	// with aria-label="Post text: <full text>".
	const tagRe = /<div[^>]*data-test-id="feed-oracle-update__body-text"[^>]*>/g;
	let m;
	while ((m = tagRe.exec(html)) !== null) {
		const tag = m[0];
		const aria = /aria-label="Post text:\s*([\s\S]*?)"(?=\s+(?:data-|class|id|aria-|style|tabindex|role|lang|title|dir|slot)=)/.exec(tag) || /aria-label="Post text:\s*"([\s\S]*)"/.exec(tag);
		let text = '';
		if (aria) text = decodeEntities(aria[1]);
		if (!text) {
			const close = html.indexOf('</div>', tagRe.lastIndex);
			const inner = close > 0 ? html.slice(tagRe.lastIndex, close) : '';
			text = stripTags(inner);
		}
		text = stripTags(text);
		if (text.length < 20) continue;
		// Nearest preceding post permalink, if present.
		const back = html.slice(Math.max(0, tagRe.lastIndex - 4000), tagRe.lastIndex);
		const urlM = back.match(/href="(https:\/\/www\.linkedin\.com\/posts\/[^"]+)"/g) || back.match(/href="([^"]*urn:li:share:[^"]*)"/g);
		const url = urlM?.[urlM.length - 1]?.match(/"([^"]+)"/)?.[1] || '';
		const dateM = back.match(/datetime="([^"]+)"/);
		posts.push({ text, url, date: dateM?.[1] || new Date().toISOString() });
	}
	return posts;
}

export async function fetchLinkedInFile() {
	const dir = path.join(RADAR_DIR, 'inbox-linkedin');
	const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.html')) : [];
	const out = [];
	for (const f of files) {
		const handle = f.replace(/\.html$/, '');
		const html = fs.readFileSync(path.join(dir, f), 'utf8');
		for (const p of extractLinkedInPosts(html)) {
			out.push({ title: p.text.slice(0, 120), link: p.url || '', date: p.date, text: p.text.slice(0, 1200), handle });
		}
		fs.mkdirSync(path.join(dir, 'processed'), { recursive: true });
		fs.renameSync(path.join(dir, f), path.join(dir, 'processed', `${Date.now()}-${f}`));
	}
	return out;
}

export const SOURCES = {
	'rss': fetchRss,
	'hn': fetchHn,
	'github': fetchGithub,
	'linkedin-file': fetchLinkedInFile,
};
