#!/usr/bin/env node
// אורז את קבצי האתר (public/) לתוך קובץ JS שהשרת מגיש בעצמו.
// כך העלאה לאוויר היא פקודה אחת (wrangler deploy) בלי העלאת קבצים נפרדת.
// רץ אוטומטית לפני npm run deploy / npm run dev.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pub = path.join(root, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
const files = {};
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (fs.statSync(full).isDirectory()) { walk(full); continue; }
    const rel = '/' + path.relative(pub, full).split(path.sep).join('/');
    const type = TYPES[path.extname(f).toLowerCase()];
    if (!type) continue; // _headers וכו' — הכותרות מוגדרות בשרת
    const buf = fs.readFileSync(full);
    files[rel] = { type, etag: '"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"', b64: buf.toString('base64') };
  }
})(pub);
const out = path.join(root, 'src', 'assets.generated.js');
fs.writeFileSync(out, '// נוצר אוטומטית ע"י scripts/embed-assets.mjs — לא לערוך ידנית\nexport default ' + JSON.stringify(files) + ';\n');
console.log(`embedded ${Object.keys(files).length} files → src/assets.generated.js`);
