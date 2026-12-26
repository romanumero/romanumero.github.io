import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// base: '/harness' — the app is served under the /harness prefix by
// `tailscale serve --set-path /harness http://127.0.0.1:8787`.
export default defineConfig({
	root: fileURLToPath(new URL('./web', import.meta.url)),
	base: '/harness',
	plugins: [react(), tailwindcss()],
	server: {
		port: 5173,
		proxy: {
			'/harness/api': 'http://127.0.0.1:8787',
		},
	},
	build: {
		outDir: 'dist',
		emptyOutDir: true,
	},
});
