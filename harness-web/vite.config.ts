import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// The app is built for the /harness/ prefix (absolute asset + API URLs), so
// the browser always requests /harness/... on the ts.net hostname — anything
// else would hit the `/` handler (Open WebUI on :8080). Tailscale serve
// strips the prefix before forwarding upstream, and the Hono server mounts
// the app at both / and /harness.
export default defineConfig({
	root: fileURLToPath(new URL('./web', import.meta.url)),
	base: '/harness/',
	plugins: [react(), tailwindcss()],
	server: {
		port: 5173,
		proxy: {
			'/api': 'http://127.0.0.1:8787',
		},
	},
	build: {
		outDir: 'dist',
		emptyOutDir: true,
	},
});
