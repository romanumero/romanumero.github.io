import { useEffect, useRef, useState } from 'react';
import './explainers.css';

// Illustrative weekly revenue, indexed to 100. Media turns on in test markets at week 8.
const CONTROL = [92, 97, 99, 106, 105, 101, 95, 90, 90, 86, 81, 84, 88, 90];
const TEST = [91, 96, 101, 106, 101, 99, 95, 97, 108, 102, 103, 105, 102, 108];
const START = 7; // index of first test week
const TICKS = [80, 90, 100, 110];

export default function LiftTest() {
	const [p, setP] = useState(0); // 0 = pre-period only, 1 = full test shown
	const raf = useRef(0);
	useEffect(() => () => cancelAnimationFrame(raf.current), []);

	const run = () => {
		cancelAnimationFrame(raf.current);
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		if (reduce || document.hidden) return setP(1);
		const t0 = performance.now();
		const step = (t: number) => {
			const k = Math.max(0, Math.min(1, (t - t0) / 1800));
			setP(k);
			if (k < 1) raf.current = requestAnimationFrame(step);
		};
		setP(0);
		raf.current = requestAnimationFrame(step);
	};

	const W = 560, H = 264, L = 38, R = 16, T = 26, B = 32;
	const n = CONTROL.length;
	const X = (i: number) => L + (i / (n - 1)) * (W - L - R);
	const Y = (v: number) => T + ((112 - v) / 36) * (H - T - B);
	const splitX = X(START - 0.5);
	const shown = START - 1 + p * (n - START); // fractional last index shown
	const floor = Math.floor(shown);
	const frac = shown - floor;
	const interp = (arr: number[]) => (frac > 0 && floor + 1 < n ? arr[floor] + (arr[floor + 1] - arr[floor]) * frac : arr[floor]);

	const pts = (arr: number[]) => {
		const out: string[] = [];
		for (let i = 0; i <= floor; i++) out.push(`${X(i)},${Y(arr[i])}`);
		if (frac > 0 && floor + 1 < n) out.push(`${X(shown)},${Y(interp(arr))}`);
		return out.join(' ');
	};

	// gap area between the lines during the test period (smoothly interpolated with the leading tip)
	const gap = () => {
		if (shown <= START - 1) return '';
		const top: string[] = [], bot: string[] = [];
		for (let i = START - 1; i <= floor; i++) {
			top.push(`${X(i)},${Y(TEST[i])}`);
			bot.unshift(`${X(i)},${Y(CONTROL[i])}`);
		}
		if (frac > 0 && floor + 1 < n) {
			top.push(`${X(shown)},${Y(interp(TEST))}`);
			bot.unshift(`${X(shown)},${Y(interp(CONTROL))}`);
		}
		return [...top, ...bot].join(' ');
	};

	const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
	const lift = (avg(TEST.slice(START)) - avg(CONTROL.slice(START))) / avg(CONTROL.slice(START));
	const preMid = (L + splitX) / 2;
	const testMid = (splitX + (W - R)) / 2;

	return (
		<div className="lab">
			<div className="lab-h"><b>Try it</b><span>Illustrative · weekly revenue indexed to 100</span></div>
			<h4>Turn the media on and watch the gap open.</h4>
			<svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Test markets versus control markets, before and during the test">
				<rect
					x={splitX}
					y={T - 6}
					width={W - R - splitX}
					height={H - T - B + 6}
					fill="var(--s2)"
					fillOpacity={p > 0 ? 0.24 : 0.15}
					stroke="var(--s2)"
					strokeOpacity={0.45}
				/>
				{TICKS.map((v) => (
					<g key={v}>
						<line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--s2)" strokeOpacity={v === 100 ? 0.7 : 0.35} strokeDasharray={v === 100 ? '2 3' : undefined} />
						<text x={L - 8} y={Y(v) + 3.5} textAnchor="end" fontSize={10}>{v}</text>
					</g>
				))}
				<line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="var(--s2)" />
				<line x1={splitX} x2={splitX} y1={T - 6} y2={H - B} stroke="var(--s3)" strokeWidth={1.25} strokeDasharray="4 4" />
				<text x={splitX + 6} y={T + 6} fontSize={10} style={{ fill: 'var(--s3)' }}>Media turns on →</text>
				{p === 0 && (
					<text x={testMid} y={T + (H - T - B) / 2 + 4} textAnchor="middle" fontSize={10.5} style={{ fill: 'var(--s3)' }}>
						Click “Turn media on” to run the test
					</text>
				)}
				<text x={preMid} y={H - 10} textAnchor="middle" fontSize={10.5}>Before: matched markets</text>
				<text x={testMid} y={H - 10} textAnchor="middle" fontSize={10.5}>Test period: media on</text>
				{p > 0 && <polygon points={gap()} fill="var(--acc)" fillOpacity={0.38} />}
				<polyline points={pts(CONTROL)} fill="none" stroke="var(--s3)" strokeWidth={2.75} strokeLinejoin="round" />
				<polyline points={pts(TEST)} fill="none" stroke="var(--fg)" strokeWidth={2.75} strokeLinejoin="round" />
				<circle cx={X(shown)} cy={Y(interp(CONTROL))} r={3.5} fill="var(--s3)" />
				<circle cx={X(shown)} cy={Y(interp(TEST))} r={3.5} fill="var(--fg)" />
			</svg>
			<div className="controls">
				<button className="btn-sm" onClick={run}>{p === 0 ? 'Turn media on' : 'Run it again'}</button>
				<div className="legend">
					<span><i style={{ background: 'var(--fg)' }} />Test markets (media on)</span>
					<span><i style={{ background: 'var(--s3)' }} />Control markets (held out)</span>
					<span><i style={{ background: 'var(--acc)', height: 10 }} />Incremental revenue</span>
				</div>
			</div>
			<div className="verdict" aria-live="polite">
				{p < 1
					? <>Before the test, test and control markets track each other. That’s what makes the comparison fair.</>
					: <>The highlighted gap is the <b>incremental revenue</b>: sales that would not have happened without the ads. Here it’s a <b>{Math.round(lift * 100)}% lift</b>.</>}
			</div>
		</div>
	);
}
