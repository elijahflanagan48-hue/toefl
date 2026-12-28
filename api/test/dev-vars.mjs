// Writes api/.dev.vars for local runs and CI: PUSH_DEV=1 lets tests use a fake push service on http://127.0.0.1.
// The VAPID keys come from D1 exactly as in production. Never used in production.
import fs from 'node:fs';
fs.writeFileSync(new URL('../.dev.vars', import.meta.url), 'PUSH_DEV=1\nRESEND_API_KEY=test-key\nRESEND_URL=http://127.0.0.1:8899\n');
console.log('.dev.vars written');
