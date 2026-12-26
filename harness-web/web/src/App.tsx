import { useEffect, useState } from 'react';
import type { Health } from '../../shared/types';

const PHASES: [string, string, 'done' | 'current' | 'next'][] = [
	['0', 'Foundation — server, health, tailnet, service', 'current'],
	['1', 'Monitor — packs, metrics, radar (read-only)', 'next'],
	['2', 'Manage — jobs (SSE, queue, cancel), forms, upload', 'next'],
	['3', 'v3 depth — compare viewer, context editors, promote', 'next'],
];

function Dot({ ok, unknown = false }: { ok: boolean; unknown?: boolean }) {
	const cls = unknown ? 'bg-[var(--s3)]' : ok ? 'bg-[var(--acc)]' : 'bg-red-500';
	return <span aria-hidden className={`inline-block size-2 rounded-full ${cls}`} />;
}

export default function App() {
	const [health, setHealth] = useState<Health | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		const load = async () => {
			try {
				const r = await fetch('/harness/api/health', { signal: AbortSignal.timeout(8000) });
				const data = (await r.json()) as Health;
				if (!cancelled) {
					setHealth(data);
					setError(null);
				}
			} catch (e) {
				if (!cancelled) setError(e instanceof Error ? e.message : String(e));
			}
		};
		load();
		const t = setInterval(load, 30000);
		return () => {
			cancelled = true;
			clearInterval(t);
		};
	}, []);

	return (
		<div className="min-h-dvh bg-[var(--bg)] text-[var(--fg)]">
			<header className="border-b border-[var(--s2)] px-6 py-4 sm:px-10">
				<div className="mx-auto flex max-w-4xl items-baseline justify-between gap-4">
					<h1 className="font-mono text-sm tracking-[0.18em] uppercase text-[var(--s3)]">
						<span className="mr-2 inline-block h-3 w-6 translate-y-[-1px] bg-[var(--acc)]" aria-hidden />
						Content Harness
					</h1>
					<span className="font-mono text-xs text-[var(--s3)]">
						{health ? health.tailnet.hostname : '…'}
					</span>
				</div>
			</header>

			<main className="mx-auto grid max-w-4xl gap-6 px-6 py-8 sm:px-10">
				<section aria-labelledby="health-h" className="rounded-[var(--r-lg)] border border-[var(--s2)] bg-[var(--card-bg)] p-5">
					<h2 id="health-h" className="mb-4 font-mono text-xs tracking-[0.18em] uppercase text-[var(--s3)]">
						Health
					</h2>
					{error && <p className="font-mono text-sm text-red-400">health check failed: {error}</p>}
					{health && (
						<dl className="grid gap-2 font-mono text-sm">
							<div className="flex items-center gap-3">
								<dt className="w-32 shrink-0 text-[var(--s3)]">vLLM</dt>
								<dd className="flex items-center gap-2">
									<Dot ok={health.vllm.up} />
									{health.vllm.up ? health.vllm.models.join(', ') : `down — ${health.vllm.error ?? 'no response'}`}
								</dd>
							</div>
							<div className="flex items-center gap-3">
								<dt className="w-32 shrink-0 text-[var(--s3)]">Renderer</dt>
								<dd className="flex items-center gap-2">
									<Dot ok={health.renderer.chromePath !== null} />
									{health.renderer.chromePath ?? 'no Chrome found'}
								</dd>
							</div>
							<div className="flex items-center gap-3">
								<dt className="w-32 shrink-0 text-[var(--s3)]">Drafts repo</dt>
								<dd className="flex items-center gap-2">
									<Dot ok={health.draftsRepo.isGitRepo && health.draftsRepo.uncommitted === 0} unknown={!health.draftsRepo.isGitRepo} />
									{health.draftsRepo.isGitRepo
										? health.draftsRepo.uncommitted === 0
											? 'clean'
											: `${health.draftsRepo.uncommitted} uncommitted`
										: 'not a git repo'}
								</dd>
							</div>
							<div className="flex items-center gap-3">
								<dt className="w-32 shrink-0 text-[var(--s3)]">Job queue</dt>
								<dd>{health.server.queueDepth} running · {health.server.uptimeSec}s uptime</dd>
							</div>
						</dl>
					)}
				</section>

				<section aria-labelledby="build-h" className="rounded-[var(--r-lg)] border border-[var(--s2)] bg-[var(--card-bg)] p-5">
					<h2 id="build-h" className="mb-4 font-mono text-xs tracking-[0.18em] uppercase text-[var(--s3)]">
						Build
					</h2>
					<ol className="grid gap-2 font-mono text-sm">
						{PHASES.map(([n, label, state]) => (
							<li key={n} className="flex items-center gap-3">
								<span
									className={`flex size-6 shrink-0 items-center justify-center rounded-[var(--r-sm)] text-xs ${
										state === 'current' ? 'bg-[var(--acc)] text-[var(--acc-ink)]' : 'border border-[var(--s2)] text-[var(--s3)]'
									}`}
								>
									{n}
								</span>
								<span className={state === 'next' ? 'text-[var(--s3)]' : undefined}>{label}</span>
							</li>
						))}
					</ol>
					<p className="mt-4 text-xs text-[var(--s3)]">
						Full plan: <code className="font-mono">scripts/harness/WEB-PLAN.md</code>
					</p>
				</section>
			</main>
		</div>
		);
}
