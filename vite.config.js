import { defineConfig } from 'vite';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Emits sw.js with the list of built files, so the whole app is cached on first visit.
const serviceWorker = {
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    // only latin font subsets are precached; other subsets are cached on first use
    const built = Object.keys(bundle).filter((f) => !f.endsWith('.woff2') || /-latin-(ext-)?wght/.test(f));
    const files = ['./', './index.html', ...readdirSync('public').map((f) => `./${f}`), ...built.filter((f) => f !== 'index.html').map((f) => `./${f}`)];
    const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 10);
    const source = readFileSync('src/sw.js', 'utf8').replace('__PRECACHE__', JSON.stringify(files)).replace('__VERSION__', version);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
};

// Content Security Policy: scripts only from the app itself, network only to the price APIs and the sync server.
const syncUrl = process.env.VITE_SYNC_URL || '';
if (syncUrl && !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(syncUrl)) throw new Error('VITE_SYNC_URL must be https');
const csp = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
  `connect-src 'self' https://api.gold-api.com https://api.frankfurter.dev${syncUrl ? ` ${new URL(syncUrl).origin}` : ''}`,
  "manifest-src 'self'", "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');
const contentSecurityPolicy = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`),
};

export default defineConfig({ base: './', plugins: [serviceWorker, contentSecurityPolicy] });
