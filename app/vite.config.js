import { defineConfig, loadEnv } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** fonts and the API connection start together with the page; the service worker gets the list of files of this build */
function shell(api) {
  let files = [], out = '';
  return {
    name: 'nt-shell',
    configResolved(c) { out = resolve(c.root, c.build.outDir); },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const fonts = Object.keys(ctx.bundle).filter(f => /\.woff2$/.test(f));
        const tags = fonts.map(f => ({ tag: 'link', injectTo: 'head-prepend', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: './' + f, crossorigin: true } }));
        if (api) tags.push({ tag: 'link', injectTo: 'head-prepend', attrs: { rel: 'preconnect', href: new URL(api).origin, crossorigin: true } });
        return { html, tags };
      }
    },
    generateBundle(_, bundle) { files = Object.keys(bundle).filter(f => /^assets\//.test(f) && !/demo-/.test(f)).sort(); },
    closeBundle() {
      const f = resolve(out, 'sw.js'), v = createHash('sha256').update(files.join() + readFileSync(resolve(out, 'index.html'))).digest('hex').slice(0, 10);
      writeFileSync(f, readFileSync(f, 'utf8').replace('__VERSION__', v).replace('/*__FILES__*/', files.map(x => `'./${x}'`).join(', ')));
    }
  };
}

// Relative base so the build works on GitHub Pages under any repo path.
export default defineConfig(({ mode }) => ({
  base: './',
  build: { outDir: 'dist', target: 'es2020' },
  plugins: [shell(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL)]
}));
