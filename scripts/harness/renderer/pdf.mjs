// Minimal PDF writer: PNG slides → JPEG (sharp) → a valid image-only PDF.
// No external PDF dependency; ~150 lines, deterministic byte layout.
import fs from 'node:fs';
import sharp from 'sharp';

class Pdf {
	constructor() {
		this.bufs = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')];
		this.offsets = [];
	}
	get len() {
		return this.bufs.reduce((a, b) => a + b.length, 0);
	}
	add(b) {
		if (typeof b === 'string') b = Buffer.from(b, 'latin1');
		this.bufs.push(b);
	}
	obj(num, body) {
		this.offsets[num] = this.len;
		this.add(`${num} 0 obj\n${body}\nendobj\n`);
	}
	raw(num, head, data, foot) {
		this.offsets[num] = this.len;
		this.add(head);
		this.add(data);
		this.add(foot);
	}
	finish(rootNum) {
		const xrefStart = this.len;
		const n = this.offsets.length;
		let x = `xref\n0 ${n}\n0000000000 65535 f \n`;
		for (let i = 1; i < n; i++) x += `${String(this.offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
		this.add(x);
		this.add(`trailer\n<< /Size ${n} /Root ${rootNum} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);
		return Buffer.concat(this.bufs);
	}
}

/**
 * @param {string[]} pngPaths slide PNGs in order
 * @param {object} opts { out, pageW (px), pageH (px), quality }
 */
export async function pngsToPdf(pngPaths, { out, pageW = 1080, pageH = 1350, quality = 88 }) {
	if (!pngPaths.length) throw new Error('pngsToPdf: no input images');
	const jpegs = [];
	for (const p of pngPaths) jpegs.push(await sharp(fs.readFileSync(p)).jpeg({ quality }).toBuffer());

	const ptW = +((pageW * 72) / 96).toFixed(2);
	const ptH = +((pageH * 72) / 96).toFixed(2);
	const n = jpegs.length;
	const pdf = new Pdf();
	const pageObj = (i) => 3 + i * 3;
	const contentObj = (i) => 4 + i * 3;
	const imgObj = (i) => 5 + i * 3;

	pdf.obj(1, `<< /Type /Catalog /Pages 2 0 R >>`);
	pdf.obj(2, `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>`);

	jpegs.forEach((data, i) => {
		const w = 1080, h = 1350; // native slide resolution
		pdf.obj(pageObj(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im0 ${imgObj(i)} 0 R >> >> /Contents ${contentObj(i)} 0 R >>`);
		const stream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im0 Do\nQ\n`;
		pdf.raw(contentObj(i), `<< /Length ${stream.length} >>\nstream\n`, stream, `\nendstream\nendobj\n`);
		pdf.raw(imgObj(i), `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`, data, `\nendstream\nendobj\n`);
	});

	fs.writeFileSync(out, pdf.finish(1));
	return out;
}
