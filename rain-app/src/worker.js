// גשם במגן — שרת (Cloudflare Worker + D1)
// כל ההרשאות נאכפות כאן, בצד השרת: צופה יכול רק לקרוא; רק משתמש "עורך" מחובר יכול לכתוב.

import { hebrewYearLabel } from './hebrew.js';
import ASSETS from './assets.generated.js';

const COOKIE = 'rain_s';
const VIEWER_TTL = 365 * 24 * 3600; // צופים: כניסה פעם בשנה למכשיר
const EDITOR_TTL = 30 * 24 * 3600;  // מודד: 30 יום
const MAX_FAILS = 10;               // ניסיונות כושלים לכל כתובת IP...
const FAIL_WINDOW = 15 * 60;        // ...בתוך 15 דקות
const PBKDF2_ITER = 100000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return serveAsset(request, url);
    try {
      const res = await route(request, env, url);
      return withSecurityHeaders(res);
    } catch (err) {
      if (err instanceof HttpError) return withSecurityHeaders(json({ error: err.message }, err.status));
      console.error(err);
      return withSecurityHeaders(json({ error: 'שגיאת שרת' }, 500));
    }
  },
};

// ---------------------------------------------------------------- static files (נארזים ע"י scripts/embed-assets.mjs)
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const decoded = new Map();
function serveAsset(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  let a = ASSETS[p];
  if (!a && !/\.[a-z0-9]+$/i.test(p)) { p = '/index.html'; a = ASSETS[p]; } // ניתוב של אפליקציית עמוד-יחיד
  if (!a) return new Response('Not found', { status: 404 });
  const headers = {
    'Content-Type': a.type, ETag: a.etag,
    // קוד ועיצוב: תמיד בודקים מול השרת (ETag חוסך הורדה חוזרת), כדי שעדכונים יופיעו מיד
    'Cache-Control': /\.(html|js|css|webmanifest)$/.test(p) && !p.startsWith('/vendor/') ? 'no-cache' : 'public, max-age=86400',
    'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  if (request.headers.get('If-None-Match') === a.etag) return new Response(null, { status: 304, headers });
  if (!decoded.has(p)) decoded.set(p, Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0)));
  return new Response(request.method === 'HEAD' ? null : decoded.get(p), { headers });
}

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function route(request, env, url) {
  const p = url.pathname;
  const m = request.method;
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new HttpError(500, 'השרת לא הוגדר: חסר SESSION_SECRET');

  if (m !== 'GET' && m !== 'HEAD') checkSameOrigin(request, url);
  const session = await readSession(request, env);

  if (p === '/api/me' && m === 'GET') {
    return json({ role: session?.r || null, user: session?.r === 'editor' ? session.u : null, needsCode: !!env.VIEW_CODE });
  }
  if (p === '/api/auth/viewer' && m === 'POST') return viewerLogin(request, env);
  if (p === '/api/auth/login' && m === 'POST') return editorLogin(request, env);
  if (p === '/api/auth/logout' && m === 'POST') {
    // יציאה ממצב עורך: נשארים מחוברים כצופה באותו מכשיר
    if (session) return json({ ok: true }, 200, { 'Set-Cookie': cookie(await signSession(env, { r: 'viewer' }, VIEWER_TTL), VIEWER_TTL) });
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }

  // --- קריאה: צופים ועורכים ---
  if (p === '/api/data' && m === 'GET') {
    if (env.VIEW_CODE && !session) throw new HttpError(401, 'נדרש קוד כניסה');
    return json(await loadData(env, session));
  }

  // --- כתיבה: עורך בלבד ---
  const dayMatch = p.match(/^\/api\/daily\/(\d{4}-\d{2}-\d{2})$/);
  if (dayMatch && (m === 'PUT' || m === 'DELETE')) {
    const user = await requireEditor(env, session);
    return m === 'PUT' ? putDaily(request, env, user, dayMatch[1]) : deleteDaily(env, user, dayMatch[1]);
  }
  // "נבדק — לא ירד גשם": מעדכן את תאריך הבדיקה האחרונה בלי להוסיף מדידה
  const chkMatch = p.match(/^\/api\/checked\/(\d{4}-\d{2}-\d{2})$/);
  if (chkMatch && m === 'POST') {
    const user = await requireEditor(env, session);
    const date = chkMatch[1];
    validateDate(date, israelToday());
    await env.DB.batch([
      markReading(env, date),
      env.DB.prepare('INSERT INTO audit_log (username, action, date, old_mm, new_mm) VALUES (?, ?, ?, NULL, 0)').bind(user, 'check', date),
    ]);
    return json({ ok: true, date });
  }
  if (p === '/api/audit' && m === 'GET') {
    await requireEditor(env, session);
    const { results } = await env.DB.prepare('SELECT at, username, action, date, old_mm, new_mm FROM audit_log ORDER BY id DESC LIMIT 100').all();
    return json({ log: results });
  }
  if (p.startsWith('/api/')) throw new HttpError(m === 'GET' ? 404 : 405, 'לא נמצא');
}

// ---------------------------------------------------------------- data
async function loadData(env, session) {
  const [seasonsR, monthlyR, dailyR, normalsR, settingsR, auditR, checkedR, trackR] = await env.DB.batch([
    env.DB.prepare('SELECT start_year, label, max_day_mm, max_day_date FROM seasons ORDER BY start_year'),
    env.DB.prepare('SELECT start_year, month, mm, rain_days FROM monthly_rain'),
    env.DB.prepare('SELECT date, mm, note, accum_days FROM daily_rain ORDER BY date'),
    env.DB.prepare('SELECT kind, idx, mm FROM normals'),
    env.DB.prepare('SELECT key, value FROM settings'),
    env.DB.prepare('SELECT max(at) AS at FROM audit_log'),
    // ימים שהמודד סימן "לא ירד גשם" (לרשימת הימים שלא דווחו)
    env.DB.prepare("SELECT DISTINCT date FROM audit_log WHERE action = 'check' AND date >= date('now', '-60 days') ORDER BY date"),
    env.DB.prepare('SELECT min(date) AS d FROM audit_log'),
  ]);
  const settings = Object.fromEntries(settingsR.results.map((r) => [r.key, r.value]));
  const today = israelToday();
  const curSeason = seasonOf(today);
  const firstDaily = Number(settings.first_daily_season || curSeason);

  const byYear = new Map();
  for (const s of seasonsR.results) byYear.set(s.start_year, { y: s.start_year, label: s.label, mm: {}, days: {}, maxMm: s.max_day_mm, maxDate: s.max_day_date });
  for (const r of monthlyR.results) { const s = byYear.get(r.start_year); if (s) { s.mm[r.month] = r.mm; s.days[r.month] = r.rain_days; } }
  const labels = {};
  for (let y = firstDaily; y <= curSeason; y++) labels[y] = hebrewYearLabel(y);

  return {
    station: { name: settings.station_name || 'מגן', number: settings.station_number || '' },
    today,
    currentSeason: curSeason,
    firstDailySeason: firstDaily,
    labels,
    seasons: [...byYear.values()],
    // [תאריך, מ"מ, הערה?, ימים מצטברים?]
    daily: dailyR.results.map((d) => (d.accum_days > 1 ? [d.date, d.mm, d.note || '', d.accum_days] : d.note ? [d.date, d.mm, d.note] : [d.date, d.mm])),
    checked: checkedR.results.map((r) => r.date),
    trackFrom: trackR.results[0]?.d || null, // מאז שהמודד התחיל להזין באפליקציה
    lastReading: [settings.last_reading, dailyR.results.at(-1)?.date].filter(Boolean).sort().at(-1) || null,
    lastUpdateAt: auditR.results[0]?.at || null, // UTC, 'YYYY-MM-DD HH:MM:SS'
    normals: {
      dekadCum: normalsR.results.filter((n) => n.kind === 'dekad_cum').sort((a, b) => a.idx - b.idx).map((n) => n.mm),
      month: Object.fromEntries(normalsR.results.filter((n) => n.kind === 'month').map((n) => [n.idx, n.mm])),
    },
    me: { role: session?.r || null, user: session?.r === 'editor' ? session.u : null },
  };
}

async function putDaily(request, env, user, date) {
  const body = await readJson(request);
  const today = israelToday();
  validateDate(date, today, env);
  let mm = typeof body.mm === 'string' ? Number(body.mm.replace(',', '.')) : body.mm;
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm < 0 || mm > 300) throw new HttpError(400, 'כמות לא תקינה (0–300 מ"מ)');
  const accum = body.accum_days == null ? 1 : Number(body.accum_days);
  if (!Number.isInteger(accum) || accum < 1 || accum > 14) throw new HttpError(400, 'מספר ימים מצטברים לא תקין (1–14)');
  mm = Math.round(mm * 10) / 10;
  const note = body.note == null ? null : String(body.note).slice(0, 200).trim() || null;
  const old = await env.DB.prepare('SELECT mm FROM daily_rain WHERE date = ?').bind(date).first();
  if (mm === 0) return deleteDaily(env, user, date); // 0 מ"מ = אין יום גשם
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO daily_rain (date, mm, note, accum_days, updated_at, updated_by) VALUES (?1, ?2, ?3, ?5, datetime('now'), ?4)
                    ON CONFLICT(date) DO UPDATE SET mm = excluded.mm, note = excluded.note, accum_days = excluded.accum_days, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(date, mm, note, user, accum),
    markReading(env, date),
    env.DB.prepare('INSERT INTO audit_log (username, action, date, old_mm, new_mm) VALUES (?, ?, ?, ?, ?)').bind(user, old ? 'update' : 'insert', date, old ? old.mm : null, mm),
  ]);
  return json({ ok: true, date, mm, note, accum_days: accum });
}

/** שומר את תאריך הבדיקה האחרונה של המד (רק אם הוא מאוחר מהקיים) */
function markReading(env, date) {
  return env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('last_reading', ?1)
    ON CONFLICT(key) DO UPDATE SET value = CASE WHEN excluded.value > settings.value THEN excluded.value ELSE settings.value END`).bind(date);
}

async function deleteDaily(env, user, date) {
  const old = await env.DB.prepare('SELECT mm FROM daily_rain WHERE date = ?').bind(date).first();
  if (!old) return json({ ok: true, date, deleted: false });
  await env.DB.batch([
    env.DB.prepare('DELETE FROM daily_rain WHERE date = ?').bind(date),
    env.DB.prepare('INSERT INTO audit_log (username, action, date, old_mm, new_mm) VALUES (?, ?, ?, ?, NULL)').bind(user, 'delete', date, old.mm),
  ]);
  return json({ ok: true, date, deleted: true });
}

function validateDate(date, today) {
  const [y, mo, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) throw new HttpError(400, 'תאריך לא תקין');
  if (date > today) throw new HttpError(400, 'אי אפשר להזין תאריך עתידי');
  if (y < 2000) throw new HttpError(400, 'תאריך ישן מדי');
}

// ---------------------------------------------------------------- auth
async function viewerLogin(request, env) {
  if (!env.VIEW_CODE) return json({ ok: true, role: 'viewer' }, 200, { 'Set-Cookie': cookie(await signSession(env, { r: 'viewer' }, VIEWER_TTL), VIEWER_TTL) });
  const ip = clientIp(request);
  await checkRateLimit(env, ip, 'viewer');
  const { code } = await readJson(request);
  const ok = typeof code === 'string' && (await safeEqual(code.trim(), String(env.VIEW_CODE).trim()));
  if (!ok) { await recordFail(env, ip, 'viewer'); throw new HttpError(401, 'קוד שגוי'); }
  const token = await signSession(env, { r: 'viewer' }, VIEWER_TTL);
  return json({ ok: true, role: 'viewer' }, 200, { 'Set-Cookie': cookie(token, VIEWER_TTL) });
}

async function editorLogin(request, env) {
  const ip = clientIp(request);
  await checkRateLimit(env, ip, 'editor');
  const { username, password } = await readJson(request);
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) throw new HttpError(400, 'חסר שם משתמש או סיסמה');
  const row = await env.DB.prepare('SELECT username, password_hash FROM users WHERE username = ?').bind(username.trim().toLowerCase()).first();
  // גם כשהמשתמש לא קיים מחשבים hash — כדי שזמן התגובה לא יסגיר אם שם המשתמש קיים
  const ok = await verifyPassword(password, row?.password_hash || 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  if (!row || !ok) { await recordFail(env, ip, 'editor'); throw new HttpError(401, 'שם משתמש או סיסמה שגויים'); }
  const token = await signSession(env, { r: 'editor', u: row.username }, EDITOR_TTL);
  return json({ ok: true, role: 'editor', user: row.username }, 200, { 'Set-Cookie': cookie(token, EDITOR_TTL) });
}

async function requireEditor(env, session) {
  if (!session || session.r !== 'editor') throw new HttpError(403, 'פעולה זו מותרת רק למודד הגשם');
  // המשתמש חייב עדיין להיות קיים (כך אפשר לבטל גישה ע"י מחיקת משתמש)
  const row = await env.DB.prepare('SELECT username FROM users WHERE username = ?').bind(session.u).first();
  if (!row) throw new HttpError(403, 'המשתמש אינו קיים עוד');
  return row.username;
}

async function checkRateLimit(env, ip, kind) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(now - FAIL_WINDOW).run();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND kind = ?').bind(ip, kind).first();
  if (r.n >= MAX_FAILS) throw new HttpError(429, 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה');
}
async function recordFail(env, ip, kind) {
  await env.DB.prepare('INSERT INTO login_attempts (ip, kind, at) VALUES (?, ?, ?)').bind(ip, kind, Math.floor(Date.now() / 1000)).run();
}

function checkSameOrigin(request, url) {
  // הגנת CSRF: בקשות כתיבה חייבות לבוא מהאתר עצמו, בפורמט JSON
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) throw new HttpError(403, 'מקור לא מורשה');
  if (request.method !== 'DELETE' && !(request.headers.get('Content-Type') || '').includes('application/json')) throw new HttpError(415, 'נדרש JSON');
}

// --- session tokens: base64url(payload).base64url(HMAC-SHA256) ---
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function hmacKey(env) {
  return crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function signSession(env, data, ttl) {
  const payload = b64u(enc.encode(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttl })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(payload));
  return `${payload}.${b64u(sig)}`;
}
async function readSession(request, env) {
  const raw = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split('.');
  if (!payload || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env), unb64u(sig), enc.encode(payload));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    if (data.r !== 'viewer' && data.r !== 'editor') return null;
    return data;
  } catch { return null; }
}
function cookie(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

// --- passwords: pbkdf2$iter$salt$hash (זהה ל-scripts/create-user.mjs) ---
async function verifyPassword(password, stored) {
  const [alg, iterS, saltB64, hashB64] = String(stored).split('$');
  if (alg !== 'pbkdf2') return false;
  const iter = Math.min(Number(iterS), PBKDF2_ITER);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0)), iterations: iter }, key, 256));
  const expected = Uint8Array.from(atob(hashB64), (c) => c.charCodeAt(0));
  return timingSafe(bits, expected);
}
function timingSafe(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function safeEqual(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  return timingSafe(new Uint8Array(x), new Uint8Array(y));
}

// ---------------------------------------------------------------- helpers
function israelToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function seasonOf(isoDate) {
  const y = Number(isoDate.slice(0, 4)), m = Number(isoDate.slice(5, 7));
  return m >= 9 ? y : y - 1;
}
function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || 'local';
}
async function readJson(request) {
  const text = await request.text();
  if (text.length > 4000) throw new HttpError(413, 'בקשה גדולה מדי');
  try { return JSON.parse(text || '{}') || {}; } catch { throw new HttpError(400, 'JSON לא תקין'); }
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}
function withSecurityHeaders(res) {
  const h = new Headers(res.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, headers: h });
}
