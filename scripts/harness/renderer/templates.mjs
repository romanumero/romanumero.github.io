// Stage 3/6 — Slide & X-card HTML templates (Omarchy Hybrid tokens from src/styles/global.css).
// Deterministic: slide JSON → HTML, never freeform design.
const TOKENS = `
:root {
	--bg: #f4f2ee; --s1: #eae7e0; --s2: #cbc6bc; --s3: #68635b; --s4: #3f3c37;
	--fg: #161614; --on: #f4f2ee; --acc: #ffe14d; --acc-ink: #161614; --mark-solid: #ffe14d;
	--serif: 'Newsreader', Georgia, serif;
	--display: 'Space Grotesk', system-ui, sans-serif;
	--sans: 'IBM Plex Sans', system-ui, sans-serif;
	--mono: 'JetBrains Mono', ui-monospace, monospace;
}
[data-theme='dark'] {
	--bg: #0f1115; --s1: #161920; --s2: #282d38; --s3: #8891a2; --s4: #c4cad6;
	--fg: #eef0f4; --on: #0f1115; --acc: #f5d547; --acc-ink: #0f1115; --mark-solid: rgb(245 213 71 / 0.3);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: var(--vw); height: var(--vh); overflow: hidden; }
body { background: var(--bg); color: var(--fg); font-family: var(--sans); -webkit-font-smoothing: antialiased; }
mark { background: linear-gradient(transparent 56%, var(--mark-solid) 56%, var(--mark-solid) 94%, transparent 94%); color: inherit; padding: 0 0.06em; }
`;

const FONT_LINK =
	'<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
	'<link href="https://fonts.googleapis.com/css2?family=Newsreader:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Space+Grotesk:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">';

const BASE = `
.slide { position: relative; width: 100%; height: 100%; padding: 88px 96px; display: flex; flex-direction: column; }
.slide::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 8px; background: var(--fg); }
.eyebrow { font: 600 21px var(--mono); letter-spacing: 0.12em; text-transform: uppercase; color: var(--s3); display: flex; align-items: center; gap: 16px; }
.eyebrow::before { content: ''; width: 34px; height: 8px; background: var(--acc); }
h2 { font: 600 46px/1.14 var(--display); letter-spacing: -0.01em; margin-bottom: 44px; }

/* cover */
.cover { justify-content: flex-start; }
.cover .eyebrow { margin-top: 220px; }
.cover h1 { font: 500 86px/1.07 var(--serif); letter-spacing: -0.015em; margin-top: 48px; max-width: 880px; }
.cover .byline { position: absolute; bottom: 88px; left: 96px; font: 500 20px var(--mono); color: var(--s3); letter-spacing: 0.06em; }

/* contrast */
.contrast { justify-content: center; }
.c-label { font: 600 22px var(--mono); letter-spacing: 0.12em; text-transform: uppercase; color: var(--s3); margin-bottom: 20px; display: flex; align-items: center; gap: 14px; }
.c-label::before { content: ''; width: 26px; height: 6px; background: var(--s2); }
.c-label.say { color: var(--fg); }
.c-label.say::before { background: var(--acc); }
.c-old { font: 500 42px/1.32 var(--display); color: var(--s3); text-decoration: line-through; text-decoration-thickness: 3px; max-width: 860px; }
.c-gap { height: 72px; }
.c-new { font: 600 52px/1.26 var(--display); border-left: 8px solid var(--acc); padding-left: 38px; max-width: 840px; }

/* table */
.tbl table { width: 100%; border-collapse: collapse; }
.tbl th { font: 600 18px var(--mono); text-transform: uppercase; letter-spacing: 0.08em; color: var(--s3); text-align: left; padding: 0 24px 20px; border-bottom: 2px solid var(--fg); }
.tbl td { font: 400 26px/1.42 var(--sans); padding: 27px 24px; border-bottom: 1px solid var(--s2); vertical-align: top; }
.tbl td:first-child { font-weight: 600; }
.tbl tr:last-child td { border-bottom: none; }

/* steps (arc) */
.steps .step { display: grid; grid-template-columns: 118px 1fr; gap: 28px; padding: 30px 0; border-bottom: 1px solid var(--s2); }
.steps .step:last-child { border-bottom: none; }
.steps .idx { font: 600 38px var(--mono); color: var(--s3); padding-top: 4px; }
.steps .label { font: 600 34px/1.2 var(--display); margin-bottom: 8px; }
.steps .summary { font: 400 24px/1.45 var(--sans); color: var(--s4); }

/* flow */
.flow .node { border: 2px solid var(--fg); border-radius: 4px; padding: 26px 32px; }
.flow .node .t { font: 600 30px/1.2 var(--display); margin-bottom: 8px; }
.flow .node .s { font: 400 22px/1.4 var(--sans); color: var(--s4); }
.flow .arrow { text-align: center; font: 600 34px var(--mono); color: var(--s3); padding: 12px 0; }

/* statement */
.statement { justify-content: center; }
.statement .kicker { font: 600 22px var(--mono); letter-spacing: 0.12em; text-transform: uppercase; color: var(--s3); margin-bottom: 36px; }
.statement p { font: 500 66px/1.2 var(--serif); letter-spacing: -0.01em; max-width: 860px; }

/* checklist */
.checklist .c-title { font: 600 22px var(--mono); letter-spacing: 0.12em; text-transform: uppercase; color: var(--s3); margin-bottom: 44px; display: flex; align-items: center; gap: 14px; }
.checklist .c-title::before { content: ''; width: 26px; height: 6px; background: var(--acc); }
.checklist ol { list-style: none; }
.checklist li { display: grid; grid-template-columns: 68px 1fr; gap: 26px; padding: 28px 0; border-bottom: 1px solid var(--s2); align-items: start; }
.checklist li:last-child { border-bottom: none; }
.checklist .n { font: 600 30px var(--mono); background: var(--acc); color: var(--acc-ink); width: 64px; height: 64px; display: flex; align-items: center; justify-content: center; border-radius: 4px; }
.checklist .txt { font: 500 30px/1.42 var(--sans); padding-top: 10px; }

/* close */
.close { justify-content: center; align-items: center; text-align: center; }
.close .rule { width: 84px; height: 8px; background: var(--acc); margin-bottom: 52px; }
.close .l1 { font: italic 500 56px/1.2 var(--serif); margin-bottom: 30px; }
.close .l2 { font: 500 26px var(--mono); color: var(--s3); letter-spacing: 0.08em; }
`;

// Compact variants for the 1200×675 X card (dark by default).
const XCARD = `
.slide { padding: 56px 64px 56px; }
.slide::before { height: 6px; }
.xcard-foot { position: absolute; bottom: 26px; right: 64px; font: 500 16px var(--mono); color: var(--s3); letter-spacing: 0.06em; display: flex; align-items: center; gap: 10px; }
.xcard-foot::before { content: ''; width: 12px; height: 12px; background: var(--acc); }
h2 { font-size: 34px; margin-bottom: 26px; }
.cover .eyebrow { margin-top: 0; font-size: 17px; }
.cover h1 { font-size: 54px; margin-top: 24px; max-width: 1000px; }
.cover .byline { position: absolute; bottom: 26px; left: 64px; font-size: 15px; }
.contrast { justify-content: center; }
.c-label { font-size: 17px; margin-bottom: 12px; }
.c-old { font-size: 29px; line-height: 1.3; max-width: 1000px; }
.c-gap { height: 34px; }
.c-new { font-size: 37px; line-height: 1.25; border-left-width: 6px; padding-left: 24px; max-width: 1000px; }
.tbl th { font-size: 14px; padding: 0 18px 12px; }
.tbl td { font-size: 19px; padding: 13px 18px; }
.steps .step { grid-template-columns: 64px 1fr; gap: 16px; padding: 12px 0; }
.steps .idx { font-size: 25px; padding-top: 2px; }
.steps .label { font-size: 23px; margin-bottom: 2px; }
.steps .summary { font-size: 17px; line-height: 1.35; }
.flow .node { padding: 13px 18px; }
.flow .node .t { font-size: 20px; margin-bottom: 3px; }
.flow .node .s { font-size: 15px; line-height: 1.3; }
.flow .arrow { font-size: 24px; padding: 6px 0; }
.flow .flow-row { display: flex; align-items: stretch; gap: 12px; }
.flow .flow-row .arrow { flex: 0 0 auto; display: flex; align-items: center; transform: rotate(90deg); }
.flow .flow-row .node { flex: 1 1 0; }
.flow .flow-stack { display: flex; flex-direction: column; gap: 0; }
.statement .kicker { font-size: 17px; margin-bottom: 20px; }
.statement p { font-size: 44px; line-height: 1.2; max-width: 1000px; }
.checklist .c-title { font-size: 17px; margin-bottom: 22px; }
.checklist li { grid-template-columns: 44px 1fr; gap: 16px; padding: 12px 0; }
.checklist .n { width: 42px; height: 42px; font-size: 20px; }
.checklist .txt { font-size: 21px; line-height: 1.35; padding-top: 5px; }
.close .rule { width: 60px; height: 6px; margin-bottom: 30px; }
.close .l1 { font-size: 40px; margin-bottom: 18px; }
.close .l2 { font-size: 19px; }
`;

const esc = (s) =>
	String(s ?? '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');

function withMark(headline, markPhrase) {
	const h = esc(headline);
	if (!markPhrase) return h;
	const re = new RegExp(`(${esc(markPhrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i');
	return h.replace(re, '<mark>$1</mark>');
}

function slideBody(slide) {
	switch (slide.type) {
		case 'cover':
			return `<div class="slide cover">
	<div class="eyebrow">${esc(slide.eyebrow)}</div>
	<h1>${withMark(slide.headline, slide.mark_phrase)}</h1>
	<div class="byline">${esc(slide.byline || 'Damon Henry — damonhenry.com')}</div>
</div>`;
		case 'contrast':
			return `<div class="slide contrast">
	<div class="c-label">${esc(slide.label || 'Instead of')}</div>
	<div class="c-old">${esc(slide.instead)}</div>
	<div class="c-gap"></div>
	<div class="c-label say">Say</div>
	<div class="c-new">${esc(slide.say)}</div>
</div>`;
		case 'table': {
			const cols = slide.columns ?? [];
			const rows = (slide.rows ?? []).slice(0, 4);
			const head = cols.map((c) => `<th>${esc(c)}</th>`).join('');
			const body = rows.map((r) => `<tr>${cols.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('');
			return `<div class="slide tbl"><h2>${esc(slide.title)}</h2><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
		}
		case 'steps': {
			const steps = (slide.steps ?? []).slice(0, 4);
			const body = steps
				.map((st, i) => `<div class="step"><div class="idx">${String(i + 1).padStart(2, '0')}</div><div><div class="label">${esc(st.label)}</div><div class="summary">${esc(st.summary)}</div></div></div>`)
				.join('');
			return `<div class="slide steps"><h2>${esc(slide.title)}</h2>${body}</div>`;
		}
		case 'flow': {
			const nodes = (slide.nodes ?? []).slice(0, 5);
			const isXcard = typeof slide.__xcard !== 'undefined';
			if (isXcard) {
				// rows of up to 3 nodes with arrows, to fit 16:9
				const rows = [];
				for (let i = 0; i < nodes.length; i += 3) rows.push(nodes.slice(i, i + 3));
				const html = rows
					.map(
						(row, ri) =>
							`<div class="flow-row">${row
								.map((n) => `<div class="node"><div class="t">${esc(n.t)}</div><div class="s">${esc(n.s)}</div></div>`)
								.join('<div class="arrow">→</div>')}</div>${ri < rows.length - 1 ? '<div class="arrow">↓</div>' : ''}`,
					)
					.join('');
				return `<div class="slide flow"><h2>${esc(slide.title)}</h2><div class="flow-stack">${html}</div></div>`;
			}
			const html = nodes
				.map((n, i) => `<div class="node"><div class="t">${esc(n.t)}</div><div class="s">${esc(n.s)}</div></div>${i < nodes.length - 1 ? '<div class="arrow">↓</div>' : ''}`)
				.join('');
			return `<div class="slide flow"><h2>${esc(slide.title)}</h2>${html}</div>`;
		}
		case 'statement':
			return `<div class="slide statement"><div class="kicker">${esc(slide.kicker)}</div><p>${esc(slide.statement)}</p></div>`;
		case 'checklist': {
			const items = (slide.items ?? []).slice(0, 3);
			const body = items.map((it, i) => `<li><div class="n">${i + 1}</div><div class="txt">${esc(it)}</div></li>`).join('');
			return `<div class="slide checklist"><div class="c-title">${esc(slide.title || 'What to do Monday')}</div><ol>${body}</ol></div>`;
		}
		case 'close':
			return `<div class="slide close"><div class="rule"></div><div class="l1">${esc(slide.line1 || 'Engineering the Modern Agency')}</div><div class="l2">${esc(slide.line2 || 'damonhenry.com')}</div></div>`;
		default:
			throw new Error(`unknown slide type: ${slide.type}`);
	}
}

export function buildSlideHtml(slide, { theme = 'light', w = 1080, h = 1350 }) {
	const xcard = w === 1200;
	const s = { ...slide, ...(xcard ? { __xcard: true } : {}) };
	const css = [TOKENS, BASE, ...(xcard ? [XCARD] : [])].join('\n');
	return `<!doctype html>
<html><head><meta charset="utf-8">
${FONT_LINK}
<style>:root { --vw: ${w}px; --vh: ${h}px; } ${css}</style>
</head>
<body data-theme="${theme}">
${slideBody(s)}
${xcard ? '<div class="xcard-foot">damonhenry.com</div>' : ''}
</body></html>`;
}
