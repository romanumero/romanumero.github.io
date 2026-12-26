import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// The app is ROOT-MOUNTED: `tailscale serve --set-path /harness` strips the
// /harness prefix before forwarding, so the app is built for /.
// Tailnet URL: https://<host>.ts.net/harness  →  upstream /
export default defineConfig({
	root: fileURLToPath(new URL('./web', import.meta.url)),
	base: '/',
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
