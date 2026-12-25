// LLM backends for the harness.
//
// Two kinds of backends:
//   1. HTTP — any OpenAI-compatible /chat/completions endpoint (default: local vLLM).
//   2. CLI  — headless agent CLIs (claude, agy) wrapped with --output-format json.
//
// Backends are selected by name; config comes from env or HARNESS_BACKENDS.
//   HARNESS_LLM_BASE_URL / HARNESS_LLM_MODEL      → "vllm" backend
//   HARNESS_BACKENDS=vllm,claude,agy              → which backends are enabled
//
// Usage:
//   const llm = await getBackend('vllm');
//   const text = await llm.ask({ system, user, json: true });
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { LLM } from './config.mjs';

function sleep(ms) {
	return new Promise((r) => setTimeout(r, ms));
}

// ---------- HTTP (OpenAI-compatible) ----------
async function httpAsk({ baseUrl, model, apiKey }, { system, user, temperature, maxTokens, json, thinking }, attempt) {
	const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
		body: JSON.stringify({
			model,
			temperature,
			max_tokens: maxTokens,
			messages: [
				...(system ? [{ role: 'system', content: system }] : []),
				{ role: 'user', content: user },
			],
			...(json ? { response_format: { type: 'json_object' } } : {}),
			// vLLM/Qwen3: disable the thinking budget for generation calls (4x faster, full JSON
			// completes). Judge calls keep thinking on for deliberation.
			...(thinking === false ? { chat_template_kwargs: { enable_thinking: false } } : {}),
		}),
	});
	if (res.status === 429 || res.status >= 500) {
		if (attempt >= 3) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
		await sleep(1500 * attempt);
		return httpAsk({ baseUrl, model, apiKey }, { system, user, temperature, maxTokens, json, thinking }, attempt + 1);
	}
	if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
	const data = await res.json();
	const text = data.choices?.[0]?.message?.content ?? '';
	if (!text.trim()) throw new Error('LLM returned an empty completion');
	return text;
}

// ---------- CLI adapters ----------
function runCli(args, { input, timeoutMs = 600_000 }) {
	return new Promise((resolve, reject) => {
		const [cmd, ...rest] = args;
		const child = execFile(cmd, rest, { maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
			if (err && err.code !== 0 && !stdout.trim()) reject(new Error(`${cmd}: ${stderr.slice(0, 400) || err.message}`));
			else resolve(stdout);
		});
		if (input != null) {
			child.stdin.on('error', () => {});
			child.stdin.write(input);
			child.stdin.end();
		}
	});
}

// claude -p "prompt" --output-format json → {"result": "...", "total_cost_usd": ...}
function makeClaudeAdapter() {
	const ask = async ({ system, user, json }) => {
		const prompt = system
			? `SYSTEM INSTRUCTIONS (follow exactly):\n${system}\n\nUSER REQUEST:\n${user}`
			: user;
		const out = await runCli(['claude', '-p', prompt, '--output-format', 'json', '--dangerously-skip-permissions'], {
			timeoutMs: 600_000,
		});
		const data = JSON.parse(out.slice(out.indexOf('{')));
		const text = data.result ?? '';
		if (!text.trim()) throw new Error('claude backend returned empty result');
		return json ? extractJSON(text) : text;
	};
	return { name: 'claude', ask, kind: 'cli' };
}

// agy -p "prompt" --output-format json  (Antigravity CLI)
// agy also supports --json-schema to enforce a JSON schema on the final result.
function makeAgyAdapter() {
	const ask = async ({ system, user, json }) => {
		const prompt = system
			? `SYSTEM INSTRUCTIONS (follow exactly):\n${system}\n\nUSER REQUEST:\n${user}`
			: user;
		const out = await runCli(['agy', '-p', prompt, '--output-format', 'json'], { timeoutMs: 600_000 });
		const data = JSON.parse(out.slice(out.indexOf('{')));
		const text = data.response ?? data.result ?? data.content ?? data.message ?? '';
		if (!text.trim()) throw new Error('agy backend returned empty result');
		return json ? extractJSON(text) : text;
	};
	return { name: 'agy', ask, kind: 'cli' };
}

// ---------- JSON extraction (shared) ----------
export function extractJSON(text) {
	let t = text.trim();
	// Strip code fences if present.
	t = t.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/, '');
	const start = t.indexOf('{');
	const end = t.lastIndexOf('}');
	if (start === -1 || end === -1 || end <= start) throw new Error(`No JSON object in LLM output: ${text.slice(0, 200)}`);
	return JSON.parse(t.slice(start, end + 1));
}

// vLLM + Qwen3 note: with thinking ON, the model spends ~4k tokens deliberating
// before the JSON, which truncates packs at small budgets. Generation calls run
// thinking OFF by default (HARNESS_LLM_THINKING=on overrides); judge calls run ON.
export const GEN_THINKING = (process.env.HARNESS_LLM_THINKING ?? 'off') === 'on';

// ---------- Backend registry ----------
const enabled = (process.env.HARNESS_BACKENDS || 'vllm,claude,agy')
	.split(',')
	.map((s) => s.trim())
	.filter(Boolean);

const backends = {};

export function listBackends() {
	return enabled;
}

export async function getBackend(name = 'vllm') {
	if (backends[name]) return backends[name];
	if (name === 'vllm') {
		const cfg = { baseUrl: LLM.baseUrl, model: LLM.model, apiKey: LLM.apiKey };
		backends[name] = {
			name,
			kind: 'http',
			async ask({ system, user, json = false, temperature = LLM.temperature, maxTokens = LLM.maxTokens, thinking }) {
				// JSON calls retry on empty/truncated completions (intermittent server budget cuts).
				let lastErr;
				for (let i = 0; i < 3; i++) {
					try {
						const text = await httpAsk(cfg, { system, user, temperature, maxTokens, json, thinking }, 0);
						return json ? extractJSON(text) : text;
					} catch (e) {
						lastErr = e;
						if (!json || !(e.message.startsWith('No JSON') || e.message.includes('empty completion'))) break;
						await sleep(2000 * (i + 1));
					}
				}
				throw lastErr;
			},
		};
		return backends[name];
	}
	if (name === 'claude') {
		if (!which('claude')) throw new Error('claude CLI not found on PATH');
		backends[name] = makeClaudeAdapter();
		return backends[name];
	}
	if (name === 'agy') {
		backends[name] = makeAgyAdapter();
		return backends[name];
	}
	throw new Error(`Unknown backend "${name}". Enabled: ${enabled.join(', ')}`);
}

function which(cmd) {
	const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
	return dirs.map((d) => path.join(d, cmd)).find((p) => fs.existsSync(p));
}

// Convenience: ask N backends in parallel (used by --compare).
export async function askAll(names, opts) {
	const out = {};
	await Promise.all(
		names.map(async (n) => {
			try {
				out[n] = await (await getBackend(n)).ask(opts);
			} catch (e) {
				out[n] = { __error: String(e.message || e) };
			}
		}),
	);
	return out;
}
