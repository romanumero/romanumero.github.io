// Playwright capture: slide HTML → PNG @2x, then carousel.pdf.
// Uses playwright-core with the system Chrome (no browser download).
import fs from 'node:fs';
import path from 'node:path';
import { CHROME_PATH, SLIDE_SIZES } from '../config.mjs';
import { buildSlideHtml } from './templates.mjs';
import { pngsToPdf } from './pdf.mjs';

let browserPromise;

async function getBrowser() {
	if (!browserPromise) {
		const { chromium } = await import('playwright-core');
		browserPromise = chromium.launch({
			executablePath: CHROME_PATH || undefined,
			args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb', '--hide-scrollbars'],
		});
	}
	return browserPromise;
}

export async function closeBrowser() {
	if (browserPromise) {
		const b = await browserPromise;
		browserPromise = null;
		await b.close().catch(() => {});
	}
}

async function capture(browser, html, { w, h, out }) {
	const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
	const page = await ctx.newPage();
	await page.setContent(html, { waitUntil: 'load' });
	// Let webfonts settle (falls back gracefully if offline).
	await page.waitForTimeout(450);
	await page.screenshot({ path: out, clip: { x: 0, y: 0, width: w, height: h } });
	await ctx.close();
	return out;
}

/** Render slides.json → slides/01.png…NN.png + carousel.pdf. Returns { pngs, pdf }. */
export async function renderPack({ packDir, slidesDoc, theme, xCard, xCardPath }) {
	const browser = await getBrowser();
	const { w, h } = SLIDE_SIZES.vertical;
	const slides = slidesDoc?.slides ?? [];
	const pngs = [];

	if (slides.length) {
		const slidesDir = path.join(packDir, 'slides');
		fs.mkdirSync(slidesDir, { recursive: true });
		for (let i = 0; i < slides.length; i++) {
			const out = path.join(slidesDir, `${String(i + 1).padStart(2, '0')}.png`);
			await capture(browser, buildSlideHtml(slides[i], { theme, w, h }), { w, h, out });
			pngs.push(out);
		}
	}

	let pdf = null;
	if (pngs.length) {
		pdf = path.join(packDir, 'carousel.pdf');
		await pngsToPdf(pngs, { out: pdf, pageW: w, pageH: h });
	}

	if (xCard?.type) {
		const { w: cw, h: ch } = SLIDE_SIZES.xcard;
		const out = xCardPath || path.join(packDir, 'x-card.png');
		await capture(browser, buildSlideHtml(xCard, { theme: 'dark', w: cw, h: ch }), { w: cw, h: ch, out });
		pngs.push(out);
	}

	return { pngs, pdf };
}
