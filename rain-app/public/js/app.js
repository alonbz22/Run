// גשם במגן — ממשק המשתמש
import { answer, SUGGESTIONS } from './search.js?v=55';
import { quantile, buildModel, summary, facts, trend, seasonCategory, normalSeries, dailyStats, BUCKETS, idxOfDate, SEASON_MONTHS, RAIN_MONTHS, MONTH_NAMES, MONTH_SHORT, MSTART, monthEndIdx, idxToMonthDay, SIGNIFICANT_MM, seasonOf } from './model.js?v=55';

const $ = (id) => document.getElementById(id);
const state = { M: null, me: { role: null }, charts: {}, tab: 'home', compareYear: null, showLast: null, showNormal: false, rendered: new Set() };

// ---------------------------------------------------------------- format
const nf1 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
const nf0 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 0 });
const fmt = (n) => (n == null || Number.isNaN(n) ? '—' : nf1.format(Math.round(n * 10) / 10));
const fmt0 = (n) => (n == null ? '—' : nf0.format(n));
const signed = (n, f = fmt) => (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n));
const dateFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateFmtShort = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const wdFmt = new Intl.DateTimeFormat('he-IL', { weekday: 'short', timeZone: 'UTC' });
const fDate = (iso, year = true) => (iso ? (year ? dateFmt : dateFmtShort).format(new Date(iso + 'T12:00:00Z')) : '—');
const relDays = (n) => (n === 0 ? 'היום' : n === 1 ? 'אתמול' : n === 2 ? 'שלשום' : `לפני ${n} ימים`);
const dayW = (n) => (n === 1 ? 'יום אחד' : `${n} ימים`);
const rainDaysW = (n) => (n === 1 ? 'יום גשם אחד' : `${fmt0(n)} ימי גשם`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const mmU = 'מ"מ';
// שם עונה עברי + השנים הלועזיות
const heb = (s) => `${esc(s.label)} (<bdi>${s.years}</bdi>)`;
const hebT = (s) => `${s.label} (${s.years})`;

// ---------------------------------------------------------------- api
async function api(path, opts = {}) {
  let res;
  try { res = await fetch(path, { credentials: 'same-origin', ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } }); }
  catch { const e = new Error('אין חיבור לאינטרנט. הפעולה לא בוצעה, נסו שוב כשיש קליטה.'); e.status = 0; throw e; }
  let body = null;
  try { body = await res.json(); } catch { /* ignore */ }
  if (!res.ok) { const e = new Error(body?.error || (res.status >= 500 ? 'תקלה זמנית בשרת. נסו שוב בעוד דקה.' : `שגיאה ${res.status}`)); e.status = res.status; throw e; }
  if (res.headers.get('x-from-cache')) state.offline = true;
  return body;
}

// ---------------------------------------------------------------- boot
async function boot() {
  try {
    state.me = await api('/api/me');
    if (state.me.needsCode && !state.me.role) return showGate();
    await loadData();
  } catch (e) {
    $('loading').textContent = 'לא ניתן לטעון את הנתונים כרגע. נסו לרענן את הדף.';
    console.error(e);
  }
}

function showGate() {
  $('loading').hidden = true; $('main').hidden = true; $('gate').hidden = false;
  setTimeout(() => $('gateCode').focus(), 50);
}

async function loadData() {
  let raw;
  try { raw = await api('/api/data'); } catch (e) { if (e.status === 401) return showGate(); throw e; }
  state.me = { ...state.me, ...raw.me };
  state.M = buildModel(raw);
  $('gate').hidden = true; $('loading').hidden = true; $('main').hidden = false;
  renderAuth();
  renderAll();
  if (state.wantEdit && state.me.role === 'editor') { state.wantEdit = false; selectTab('edit'); }
}

// The rain-gauge reader has a separate address: /mudad. It opens the login window right away.
// The address bar is then switched to the public address, so a link copied from the browser is always the public one.
const MUDAD_URL = /^\/mudad\/?$/.test(location.pathname);
const MUDAD = MUDAD_URL;
{
  // Old links with ?mudad no longer do anything; the marker is just removed from the address bar.
  const u = new URL(location.href);
  const oldMark = u.searchParams.has('mudad') || /(^#|&)mudad\b/.test(u.hash);
  if (MUDAD_URL || oldMark) {
    u.searchParams.delete('mudad');
    const h = u.hash.replace(/(^#|&)mudad\b/, '$1').replace(/^#&/, '#');
    history.replaceState(history.state, '', '/' + u.search + (h === '#' ? '' : h));
  }
}

function renderAuth() {
  const editor = state.me.role === 'editor';
  $('editTabBtn').hidden = !editor;
  // The login link is shown only on the reader's address (/mudad), never on the public address.
  $('loginBtn').hidden = editor || !MUDAD;
  if (MUDAD_URL && !editor && !state.askedLogin) { state.askedLogin = true; $('loginErr').textContent = ''; $('loginDialog').showModal(); }
  $('logoutBtn').hidden = !editor;
  $('who').hidden = !editor;
  $('who').textContent = editor ? `מודד: ${state.me.user}` : '';
  if (!editor && state.tab === 'edit') selectTab('home');
}

function renderAll() {
  const M = state.M;
  const c = M.current;
  $('seasonTitle').textContent = `עונת הגשם הנוכחית: ${c.label} (${c.years})`;
  state.rendered.clear();
  for (const ch of Object.values(state.charts)) ch.destroy();
  state.charts = {};
  renderAbout();
  renderKpis();
  renderRecent();
  renderFooter();
  renderPhotos();
  renderTab(state.tab);
}

// ---------------------------------------------------------------- tabs
function selectTab(tab, push = true) {
  if (tab === 'edit' && state.me.role !== 'editor') tab = 'home';
  state.tab = tab;
  for (const b of document.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const p of document.querySelectorAll('[role=tabpanel]')) p.hidden = p.id !== `tab-${tab}`;
  if (push && location.hash !== `#${tab}`) history.replaceState(null, '', tab === 'home' ? location.pathname : `#${tab}`);
  if (state.M) renderTab(tab);
  window.scrollTo({ top: 0 });
}
function renderTab(tab) {
  if (state.rendered.has(tab)) return;
  state.rendered.add(tab);
  if (tab === 'home') renderCum();
  if (tab === 'charts') { renderMonthChart(); renderCalendar(); renderSeasons(); }
  if (tab === 'facts') renderFacts();
  if (tab === 'table') renderTable();
  if (tab === 'edit') renderEditor();
}

// ---------------------------------------------------------------- photos
// תמונות מימי גשם בקיבוץ. credit = שם הצלם (כשידוע)
const PHOTOS = [
  { f: 'kindergarten-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'חצר גן הילדים מוצפת מים' },
  { f: 'barn-1995', d: '1995-01-01', yearOnly: true, alt: 'מים מתחת לסככה החקלאית' },
  { f: 'rainbow-2022', d: '2022-12-06', credit: 'רועי גרוס', alt: 'קשת בענן מעל שלולית גדולה' },
  { f: 'flood-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים בין העצים והכלים החקלאיים' },
  { f: 'yard-1964', d: '1964-01-01', yearOnly: true, alt: 'החצר המשקית מוצפת, 1964' },
  { f: 'pond-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'אגם מים ליד הבתים' },
  { f: 'park-2023', d: '2023-02-08', alt: 'שלולית גדולה על המדשאה' },
  { f: 'cows-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'פרות ברפת הבוצית' },
  { f: 'square-2012', d: '2012-01-01', yearOnly: true, credit: 'אסף בבלי', alt: 'רכב נוסע בכביש רטוב בקיבוץ' },
  { f: 'tree-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'עץ שנפל בסערה ליד בית' },
  { f: 'cowshed-1963', d: '1963-01-01', yearOnly: true, alt: 'הרפת בבוץ, 1963' },
  { f: 'palms-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'עצי דקל עומדים במים' },
  { f: 'tractor-1964', d: '1964-01-01', yearOnly: true, alt: 'טרקטור ועגלה בשטח בוצי, 1964' },
  { f: 'houses-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים בין הבתים' },
  { f: 'kindergarten2-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'חצר גן הילדים מוצפת, מזווית אחרת' },
  { f: 'field-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'שלולית גדולה בשטח החולי' },
  { f: 'openfield-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים בשטח הפתוח בקצה הקיבוץ' },
  { f: 'bushes-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים עומדים ליד השיחים' },
  { f: 'lawn-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים על המדשאה ליד המבנים' },
  { f: 'garden-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים בגינה בין העצים' },
  { f: 'mud-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים ובוץ בין העצים' },
  { f: 'roof-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מפנים עץ שנפל על גג רעפים' },
  { f: 'dusk-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'שטח מוצף תחת שמיים אפורים' },
  { f: 'orchard-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'מים בין שורות הפרדס' },
  { f: 'gardenpond-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'שלולית גדולה ליד הגינה' },
  { f: 'vegbeds-2013', d: '2013-12-12', credit: 'נדב רוט', alt: 'ערוגות ומים ליד הפרדס' },
  { f: 'path-2021', d: '2021-02-18', credit: 'אהוד רייכמן', alt: 'שביל מוצף בין הבתים' },
  { f: 'building-2021', d: '2021-02-18', credit: 'אהוד רייכמן', alt: 'מבנה משתקף בשלולית' },
  { f: 'puddle-2023', d: '2023-05-19', credit: 'רועי גרוס', alt: 'שמיים משתקפים בשלולית' },
];
const photoById = (f) => PHOTOS.find((p) => p.f === f);
function photoCaption(p, extra = '', short = false) {
  const M = state.M, s = p.yearOnly || short ? null : M.byYear.get(seasonOf(p.d));
  const season = s ? ` · עונת ${heb(s)}, ${fmt(s.total)} ${mmU}${s.isCurrent ? ' עד כה' : ''}` : '';
  return `${p.yearOnly ? `<bdi>${p.d.slice(0, 4)}</bdi>` : fDate(p.d)}${season}${extra ? `. ${extra}` : ''}${p.credit ? `<span class="credit">צילום: ${esc(p.credit)}</span>` : ''}`;
}
function photoHTML(p, extra = '', short = false) {
  return `<button type="button" class="ph" data-photo="${p.f}" aria-label="הגדלת התמונה: ${esc(p.alt)}"><img src="/photos/${p.f}.jpg" alt="${esc(p.alt)}" loading="lazy" decoding="async"></button><figcaption>${photoCaption(p, extra, short)}</figcaption>`;
}
function openPhoto(f) {
  const p = photoById(f); if (!p) return;
  $('photoBig').src = `/photos/${p.f}.jpg`; $('photoBig').alt = p.alt;
  $('photoCap').innerHTML = photoCaption(p);
  $('photoDialog').showModal();
}
function renderPhotos() {
  // תמונות שמשולבות בטקסט במקום אחר לא חוזרות באלבום
  const inline = new Set(['yard-1964', 'barn-1995', 'pond-2013']);
  $('gallery').innerHTML = PHOTOS.filter((x) => !inline.has(x.f)).map((x) => `<figure>${photoHTML(x, '', true)}</figure>`).join('');
  const dec = photoById('yard-1964');
  $('decPhoto').innerHTML = photoHTML(dec);
}

// ---------------------------------------------------------------- about the data
function renderAbout() {
  const M = state.M, D0 = M.seasons.find((s) => s.daily);
  const first = M.complete[0], last = M.complete.at(-1);
  $('aboutText').innerHTML = `
    <p>הנתונים מגיעים ממד הגשם של הקיבוץ. במשך שנים רבות אסף ותיעד אותם אורי יעקבי, ולפני מספר שנים הוא העביר את המקל לבנו, עמית.</p>
    <ul>
      <li><b>מתי מודדים:</b> המדידה היומית מתייחסת לגשם שירד מ-8 בבוקר ועד 8 בבוקר שלמחרת. הכמות נרשמת בתאריך של היום שבו התחילה המדידה. למשל, גשם שנמדד ביום שלישי ב-8 בבוקר נרשם ביום שני.</li>
      <li><b>מ-${first.y} יש סיכום לכל חודש</b> (כמה גשם ירד וכמה ימי גשם היו). לכן ההשוואות לפי עונה וחודש (ממוצע, שיאים, עשורים) מתחילות ב-${first.y}.</li>
      <li><b>מעונת <bdi>${D0?.years}</bdi> יש מדידה לכל יום.</b> לפני כן נשמר רק הסיכום החודשי. לכן כל מה שנוגע לימים בודדים (היום הגשום ביותר, לוח הגשם, רצף ימים יבשים, מה ירד בתאריך מסוים) מתחיל רק ב-<bdi>${D0?.years}</bdi>.</li>
      <li><b>הממוצע</b> מחושב מכל ${M.complete.length} העונות שהסתיימו, מעונת <bdi>${first.years}</bdi> ועד <bdi>${last.years}</bdi>, כולל השנים האחרונות. העונות ${M.seasons.filter((x) => x.incomplete).map((x) => `<bdi>${x.years}</bdi>`).join(' ו-')} לא נכללות, כי חסרים בהן חודשי חורף.</li>
      <li><b>עונת גשם</b> מתחילה ב-1 בספטמבר ונגמרת ב-31 באוגוסט, ולכן היא נקראת בשם של שנתיים (למשל <bdi>${M.current.years}</bdi>).</li>
    </ul>`;
}

// ---------------------------------------------------------------- KPIs
// הפרש קטן מזה (מ"מ) מוצג כ"כמעט זהה" בצבע ניטרלי
const SMALL = 5;
const updFmt = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function renderKpis() {
  const M = state.M, S = summary(M), F = facts(M);
  const up = S.diffToDate >= 0;
  // המשפט המרכזי: לפי אחוזון (כמה עונות היו יבשות יותר עד התאריך הזה) — לא מושפע משנים חריגות
  let verdict = '', vcls = '';
  if (S.avgToDate < 15) verdict = 'עונת הגשמים רק מתחילה, ועוד מוקדם לקבוע';
  else if (S.percentile != null) {
    const p = S.percentile;
    const word = p >= 80 ? 'גשומה מאוד' : p >= 60 ? 'גשומה' : p > 40 ? 'רגילה' : p > 20 ? 'שחונה' : 'שחונה מאוד';
    vcls = p >= 60 ? 'wet' : p <= 40 ? 'dry' : '';
    verdict = `עד עכשיו זו עונה <b>${word}</b>: ירד יותר גשם מאשר ב-${p}% מהשנים עד התאריך הזה`;
  }
  const ly = F.lastYear;
  const lyD = ly ? ly.now - ly.toDate : 0;
  $('kpis').innerHTML = `
    <div class="kpi hero gauge" id="gauge"></div>
    <div class="kpi">
      <span class="k-label">הגשם האחרון</span>
      ${S.last
        ? `<span class="k-value">${fmt(S.last.mm)}<small>${mmU}</small></span><span class="k-sub">${S.last.accum > 1 ? `מצטבר של ${S.last.accum} ימים, נמדד ` : ''}${fDate(S.last.date, false)} (${relDays(S.daysSinceLast)})</span>`
        : `<span class="k-value">—</span><span class="k-sub">עוד לא ירד גשם בעונה הנוכחית</span>`}
    </div>
    <div class="kpi">
      <span class="k-label">ימי גשם בעונה הנוכחית</span>
      <span class="k-value">${fmt0(S.rainDays)}<small>${S.rainDays === 1 ? 'יום' : 'ימים'}</small></span>
      <span class="k-sub">בממוצע עד היום: ${Math.round(S.avgDaysToDate) === 1 ? 'יום אחד' : `${fmt0(S.avgDaysToDate)} ימים`}</span>
    </div>
    ${(() => {
      const t = M.todayIdx, m = idxToMonthDay(t).m, c = M.current;
      const avgMtd = M.avgCum[t] - (MSTART[m] > 0 ? M.avgCum[MSTART[m] - 1] : 0);
      const v = c.mm[m] || 0, dd = c.days[m] || 0;
      return `<div class="kpi wide-m month">
      <span class="k-label">מתחילת ${MONTH_NAMES[m]}</span>
      <span class="k-value">${fmt(v)}<small>${mmU}${dd ? ` · ${rainDaysW(dd)}` : ''}</small></span>
      <span class="k-sub">ממוצע לאורך השנים עד ${fDate(M.today, false)}: ${fmt(avgMtd)} ${mmU}.<br>בכל חודש ${MONTH_NAMES[m]}: ${fmt(M.avgMonth[m])} ${mmU}.</span>
    </div>`;
    })()}
    ${ly ? `<div class="kpi wide-m ly">
      <span class="k-label">לעומת השנה שעברה באותו תאריך</span>
      <span class="k-value">${Math.abs(lyD) < SMALL ? `<span class="delta">כמעט זהה</span><small>(${lyD > 0 ? '+' : lyD < 0 ? '−' : ''}${fmt(Math.abs(lyD))} ${mmU})</small>` : `<span class="delta ${lyD >= 0 ? 'up' : 'down'}">${fmt(Math.abs(lyD))}</span><small>${mmU} ${lyD > 0 ? 'יותר' : 'פחות'}</small>`}</span>
      <span class="k-sub">בשנה שעברה עד היום: ${ly.estimated ? 'בערך ' : ''}${fmt(ly.toDate)} ${mmU}. בכל העונה שעברה: ${fmt(ly.total)} ${mmU}.</span>
    </div>` : ''}`;
  renderGauge(S, verdict, vcls);
  const lr = M.lastReading;
  // שורת "עודכן לאחרונה" הוסרה; השורה מוצגת רק כשאין חיבור
  $('updated').textContent = state.offline ? 'אין חיבור: מוצגים הנתונים מהביקור הקודם' : '';
  $('updated').classList.toggle('off', !!state.offline);
}

// ---------------------------------------------------------------- אייקונים בקו דק (סט אחיד)
const ICO = {
  drop: '<path d="M12 3c3.6 5 6.5 8.3 6.5 11.7a6.5 6.5 0 0 1-13 0C5.5 11.3 8.4 8 12 3z"/>',
  cloud: '<path d="M7 16h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 8.5 3.8 3.8 0 0 0 7 16z"/><path d="M9 19l-1 2M13 19l-1 2M17 19l-1 2"/>',
  umbrella: '<path d="M12 3v1M3 12a9 9 0 0 1 18 0zM12 12v7a2 2 0 0 0 4 0"/>',
  tube: '<path d="M9 3h6M10 3v15a2 2 0 0 0 4 0V3"/><path d="M10 12h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  camera: '<path d="M4 8h3l2-2h6l2 2h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
};
window.ico = (k) => `<svg class="lic" viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg>`;

// ---------------------------------------------------------------- כרטיס ראשי: המספרים ולצדם מבחנת מד גשם
function renderGauge(S, verdict, vcls) {
  const M = state.M;
  const top = Math.ceil(Math.max(M.avgTotal * 1.12, S.total * 1.1) / 50) * 50;
  const pct = (v) => `${Math.min(100, (100 * (v || 0)) / top)}%`;
  $('gauge').innerHTML = `
    <div class="g-top">
      <div class="g-tube" role="img" aria-label="${fmt(S.total)} מ&quot;מ מתוך ממוצע עונה שלמה של ${fmt0(M.avgTotal)} מ&quot;מ">
        <div class="g-funnel"></div>
        <div class="g-glass">
          <div class="g-water" style="height:${pct(S.total)}"></div>
          <div class="g-mark full" style="bottom:${pct(M.avgTotal)}"><span>${fmt0(M.avgTotal)}<small>עונה שלמה</small></span></div>
          <div class="g-mark avg" style="bottom:${pct(S.avgToDate)}"><span><b>${fmt0(S.avgToDate)}</b><small>ממוצע לאורך</small><small>השנים עד</small><small>${fDate(M.today, false)}</small></span></div>
        </div>
      </div>
      <div class="g-main">
        <span class="k-label">סך הגשם בעונה הנוכחית</span>
        <span class="k-value">${fmt(S.total)}<small>${mmU}</small></span>
        ${verdict ? `<span class="k-verdict ${vcls}">${verdict}</span>` : ''}
        <span class="k-sub">${Math.abs(S.diffToDate) < SMALL ? `כמעט כמו הממוצע לאורך השנים עד ${fDate(M.today, false)}` : `${fmt0(Math.abs(S.diffToDate))} ${mmU} ${S.diffToDate > 0 ? 'יותר' : 'פחות'} מהממוצע לאורך השנים עד ${fDate(M.today, false)}`}</span>
      </div>
    </div>
    <details class="radar"><summary class="radar-btn"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/></svg>מכ"ם גשם עכשיו<span class="radar-caret" aria-hidden="true">▾</span></summary>
      <div class="radar-menu">
        <a href="https://www.weather2day.co.il/%D7%9E%D7%9B%D7%9D-%D7%92%D7%A9%D7%9D" target="_blank" rel="noopener">מכ"ם השירות המטאורולוגי<span aria-hidden="true">↗</span></a>
        <a href="https://www.weather1.live/radar/" target="_blank" rel="noopener">מכ"ם על מפת גוגל<span aria-hidden="true">↗</span></a>
      </div></details>`;
}

function renderRecent() {
  const c = state.M.current;
  const list = [...(c.daily || [])].reverse();
  if (!list.length) { $('recentList').innerHTML = '<p class="hint">עוד לא נרשמו ימי גשם בעונה הנוכחית.</p>'; return; }
  const max = Math.max(...list.map((d) => d.mm));
  let html = '', month = null;
  const shown = state.recentAll ? list : list.slice(0, 5);
  for (const d of shown) {
    const m = Number(d.date.slice(5, 7));
    if (m !== month) { month = m; const isNow = m === idxToMonthDay(state.M.todayIdx).m; html += `<div class="month-h"><span>${MONTH_NAMES[m]}</span>${isNow ? '' : `<span class="num">סה"כ ${fmt(c.mm[m])} ${mmU} · ${rainDaysW(c.days[m])}</span>`}</div>`; }
    html += `<div class="day-row"><span class="d">${wdFmt.format(new Date(d.date + 'T12:00:00Z'))}, ${fDate(d.date, false)}</span><span class="v">${fmt(d.mm)} ${mmU}${d.accum > 1 ? ` <small>(${d.accum} ימים)</small>` : ''}</span>
      <span class="bar"><i style="width:${Math.max(2, (100 * d.mm) / max)}%"></i></span>${d.note ? `<span class="n">${esc(d.note)}</span>` : ''}</div>`;
  }
  if (list.length > 5) html += `<button type="button" class="btn small wide" id="recentMore">${state.recentAll ? 'הצגת פחות' : `כל ימי הגשם בעונה (${list.length})`}</button>`;
  $('recentList').innerHTML = html;
  $('recentMore')?.addEventListener('click', () => { state.recentAll = !state.recentAll; renderRecent(); });
}

function renderFooter() {
  const M = state.M;
  $('foot').innerHTML = 'התמונות מארכיון הקיבוץ; שם הצלם מופיע ליד כל תמונה כשהוא ידוע.';
  const ios = /iphone|ipad/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches;
  $('installHint').textContent = standalone ? '' : ios ? 'טיפ: בספארי לוחצים על כפתור השיתוף ואז "הוספה למסך הבית", והאתר יופיע כמו אפליקציה.' : 'טיפ: בתפריט הדפדפן בוחרים "הוספה למסך הבית", והאתר יופיע כמו אפליקציה.';
}

// ---------------------------------------------------------------- charts: common
const narrow = () => window.innerWidth < 560;
function chartBase() {
  const C = window.Chart;
  C.defaults.font.family = css('--font') || 'system-ui';
  C.defaults.font.size = 13;
  C.defaults.color = css('--ink-2');
  C.defaults.borderColor = css('--grid');
  return C;
}
const tooltipBase = () => ({ rtl: true, textDirection: 'rtl', backgroundColor: css('--surface-2') || css('--surface'), titleColor: css('--ink'), bodyColor: css('--ink'), borderColor: css('--ink-2'), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true, titleFont: { size: 14 }, bodyFont: { size: 13 } });
const legendBase = () => ({ rtl: true, textDirection: 'rtl', position: 'top', align: 'start', labels: { usePointStyle: true, pointStyle: 'line', boxWidth: 18, padding: 12 } });
const idxDate = (i) => { const { m, d } = idxToMonthDay(i); return `${d} ב${MONTH_NAMES[m]}`; };
const avgName = () => `ממוצע השנים הקודמות (מאז ${state.M.complete[0]?.y ?? ''})`;

// ---------------------------------------------------------------- cumulative chart
function renderCum() {
  const M = state.M;
  const C = chartBase();
  if (!C) return;
  const fullIdx = Math.max(monthEndIdx(5), M.todayIdx);
  // תצוגה מוגדלת: מספטמבר ועד כחודש אחרי היום, כדי שהעונה הנוכחית לא תידחס לפינה
  const zoomIdx = Math.min(fullIdx, Math.max(M.todayIdx + 30, MSTART[11] + 29));
  if (state.cumZoom == null) state.cumZoom = zoomIdx < fullIdx - 20;
  // תצוגת "החודש הנוכחי": רק החודש הזה, והמצטבר מתחיל מאפס ב-1 לחודש
  const curM = idxToMonthDay(M.todayIdx).m;
  const MON = !!state.cumMonth;
  const off = MON ? MSTART[curM] : 0;
  const lastIdx = MON ? monthEndIdx(curM) : state.cumZoom ? zoomIdx : fullIdx;
  const base = (arr) => (MON && off > 0 ? arr[off - 1] || 0 : 0);
  const labels = Array.from({ length: lastIdx - off + 1 }, (_, i) => i + off);
  const cut = (arr) => { const b = base(arr); return arr.slice(off, lastIdx + 1).map((v) => (v == null ? null : Math.round((v - b) * 10) / 10)); };
  // טווח (אחוזון 25–75) של המצטבר בתוך החודש
  const monBand = (p) => { const out = new Array(off).fill(0); for (let i = off; i <= lastIdx; i++) out.push(quantile(M.complete.map((x) => (x.cum[i] ?? 0) - (off > 0 ? x.cum[off - 1] ?? 0 : 0)), p)); return out; };
  const P25 = MON ? monBand(0.25) : M.p25Cum, P75 = MON ? monBand(0.75) : M.p75Cum;
  const AVG = M.avgCum;
  const prev = M.byYear.get(M.cur - 1);
  const S = summary(M);
  if (state.showLast == null) state.showLast = !narrow();

  // controls
  const options = [...M.complete].reverse();
  const wettest = [...M.complete].sort((a, b) => b.total - a.total)[0];
  const driest = [...M.complete].sort((a, b) => a.total - b.total)[0];
  const check = '<svg class="ck" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7"/></svg>';
  $('cumControls').innerHTML = `
    ${zoomIdx < fullIdx - 20 ? `<button class="chip" type="button" id="tZoom" aria-pressed="${!MON && !state.cumZoom}">${check}כל העונה</button>` : ''}
    <button class="chip" type="button" id="tMonth" aria-pressed="${MON}">${check}רק חודש ${MONTH_NAMES[curM]}</button>
    ${prev ? `<button class="chip" type="button" id="tLast" aria-pressed="${state.showLast}">${check}<span class="sw" style="background:${css('--s-last')}"></span>שנה שעברה: ${esc(hebT(prev))}</button>` : ''}
    <label class="chip"><span class="sw" style="background:${css('--s-compare')}"></span><select id="cmpSel" aria-label="שנה להשוואה">
      <option value="">השוואה לשנה אחרת…</option>
      <option value="${wettest.y}">הגשומה ביותר: ${esc(hebT(wettest))}</option>
      <option value="${driest.y}">השחונה ביותר: ${esc(hebT(driest))}</option>
      ${options.map((s) => `<option value="${s.y}">${esc(s.label)} ${s.years} (${fmt0(s.total)})</option>`).join('')}
    </select></label>`;
  if (state.compareYear) $('cmpSel').value = String(state.compareYear);

  const SHORT = { cur: 'העונה', avg: 'ממוצע', last: 'שנה שעברה' };
  const avgC = css('--s-avg');
  const ds = [];
  // טווח (אחוזון 25 עד 75) — שני קווים שקופים והשטח ביניהם
  ds.push({ key: 'p25', label: 'p25', data: MON ? cut(P25.map((v) => v)) : cut(M.p25Cum), borderWidth: 0, backgroundColor: 'transparent', fill: false, order: 9, band: true });
  ds.push({ key: 'p75', label: 'הטווח בשנים הקודמות', data: MON ? cut(P75.map((v) => v)) : cut(M.p75Cum), borderWidth: 0, backgroundColor: hexAlpha(avgC, 0.2), fill: '-1', order: 9, band: true });
  ds.push({ key: 'cur', label: `העונה הנוכחית: ${hebT(M.current)}`, data: cut(M.current.cum), borderColor: css('--s-current'), backgroundColor: css('--s-current'), borderWidth: 3.5, order: 0 });
  ds.push({ key: 'avg', label: avgName(), data: cut(M.avgCum), borderColor: avgC, backgroundColor: avgC, borderWidth: 2, borderDash: [6, 4], order: 3 });
  if (prev) ds.push({ key: 'last', label: `שנה שעברה: ${hebT(prev)}`, data: cut(prev.cum), borderColor: css('--s-last'), backgroundColor: css('--s-last'), borderWidth: 2, hidden: !state.showLast, order: 1 });
  const cmp = state.compareYear ? M.byYear.get(state.compareYear) : null;
  ds.push({ key: 'cmp', label: cmp ? `${cmp.label} (${cmp.years})` : 'השוואה', data: cmp ? cut(cmp.cum) : [], borderColor: css('--s-compare'), backgroundColor: css('--s-compare'), borderWidth: 2, hidden: !cmp, order: 2 });
  for (const d of ds) Object.assign(d, { pointRadius: 0, pointHoverRadius: d.band ? 0 : 5, pointHitRadius: d.band ? 0 : 8, tension: 0, spanGaps: false, fill: d.fill ?? false });

  const monthMid = new Map(SEASON_MONTHS.map((m) => [MSTART[m] + 14, m]));
  const monthStart = new Set(SEASON_MONTHS.map((m) => MSTART[m]));
  // קו "היום" ותוויות ישירות על הקווים (במקום מקרא)
  const todayLine = {
    id: 'today',
    afterDatasetsDraw(chart) {
      const x = chart.scales.x.getPixelForValue(M.todayIdx - off), y = chart.scales.y;
      const { top, bottom, left, right } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save(); ctx.strokeStyle = css('--ink-2'); ctx.globalAlpha = 0.5; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = css('--ink-2'); ctx.font = `600 12px ${css('--font')}`; ctx.textAlign = 'center';
      ctx.fillText('היום', x, top - 6);
      // תוויות: ערך העונה וערך הממוצע בנקודת "היום"
      const labs = [];
      const curV = M.current.cum[M.todayIdx] == null ? null : M.current.cum[M.todayIdx] - base(M.current.cum), avgV = M.avgCum[M.todayIdx] - base(M.avgCum);
      if (curV != null) labs.push({ v: curV, t: `${MON ? `${MONTH_NAMES[curM]} השנה` : 'העונה הנוכחית'}: ${MON ? fmt(curV) : fmt0(curV)} מ"מ`, c: css('--s-current') });
      labs.push({ v: avgV, t: `ממוצע השנים הקודמות: ${MON ? fmt(avgV) : fmt0(avgV)} מ"מ`, c: css('--ink-2') });
      labs.sort((a, b) => b.v - a.v);
      let lastY = -Infinity;
      ctx.font = `700 13px ${css('--font')}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (const l of labs) {
        let py = Math.max(y.getPixelForValue(l.v), lastY + 16);
        py = Math.min(py, bottom - 8);
        lastY = py;
        const tx = Math.max(left + ctx.measureText(l.t).width + 4, x - 8);
        ctx.fillStyle = css('--surface'); ctx.globalAlpha = 0.85;
        const w = ctx.measureText(l.t).width;
        ctx.fillRect(tx - w - 3, py - 9, w + 6, 18);
        ctx.globalAlpha = 1; ctx.fillStyle = l.c; ctx.fillText(l.t, tx, py);
      }
      ctx.restore();
    },
  };
  $('cumChart').setAttribute('aria-label', `גרף גשם מצטבר: עד ${fDate(M.today, false)} ירדו העונה ${fmt(S.total)} מ"מ, הממוצע לתאריך ${fmt(S.avgToDate)} מ"מ`);
  state.charts.cum = new C($('cumChart'), {
    type: 'line',
    data: { labels, datasets: ds },
    plugins: [todayLine],
    options: {
      maintainAspectRatio: false, animation: false, layout: { padding: { top: 22, left: 6 } },
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { type: 'category', reverse: true, ticks: { autoSkip: false, maxRotation: 0, callback: (v, i) => (MON ? ([0, 4, 9, 14, 19, 24, 29].includes(i) ? String(i + 1) : '') : monthMid.has(i) ? MONTH_SHORT[monthMid.get(i)] : '') }, grid: { drawTicks: false, color: (c) => (MON ? ([0, 9, 19, 29].includes(c.index) ? css('--grid') : 'transparent') : monthStart.has(c.index) ? css('--grid') : 'transparent') } },
        y: { beginAtZero: true, position: 'right', title: { display: true, text: mmU }, grid: { color: css('--grid') } },
      },
      plugins: {
        legend: { ...legendBase(), display: !narrow(), labels: { ...legendBase().labels, filter: (item, data) => { const d = data.datasets[item.datasetIndex]; return !d.hidden && d.key !== 'p25'; } } },
        tooltip: { ...tooltipBase(), filter: (i) => i.raw != null && !i.dataset.band, itemSort: (a, b) => b.raw - a.raw,
          ...(narrow() ? { padding: 6, bodyFont: { size: 12 }, titleFont: { size: 12 }, caretSize: 4, yAlign: 'bottom' } : {}),
          callbacks: {
            title: (items) => idxDate(items[0].dataIndex + off),
            label: (i) => ` ${narrow() ? SHORT[i.dataset.key] || i.dataset.label : i.dataset.label}: ${fmt(i.raw)} ${mmU}`,
            afterBody: (items) => { if (narrow()) return ''; const k = items[0]?.dataIndex; return k == null ? '' : `הטווח בשנים הקודמות: ${fmt0(P25[k + off])} עד ${fmt0(P75[k + off])} ${mmU}`; },
          } },
      },
    },
  });

  const tog = (key, on) => { const d = state.charts.cum.data.datasets.find((x) => x.key === key); d.hidden = !on; state.charts.cum.update(); };
  $('tZoom')?.addEventListener('click', () => { if (state.cumMonth) { state.cumMonth = false; state.cumZoom = false; } else state.cumZoom = !state.cumZoom; state.charts.cum?.destroy(); renderCum(); });
  $('tMonth').addEventListener('click', () => { state.cumMonth = !state.cumMonth; state.charts.cum?.destroy(); renderCum(); });
  $('tLast')?.addEventListener('click', (e) => { state.showLast = !state.showLast; e.currentTarget.setAttribute('aria-pressed', state.showLast); tog('last', state.showLast); });
  $('cmpSel').addEventListener('change', (e) => {
    state.compareYear = e.target.value ? Number(e.target.value) : null;
    const s = state.compareYear ? M.byYear.get(state.compareYear) : null;
    const d = state.charts.cum.data.datasets.find((x) => x.key === 'cmp');
    d.data = s ? cut(s.cum) : []; d.label = s ? `${s.label} (${s.years})` : 'השוואה'; d.hidden = !s;
    state.charts.cum.update();
  });
  const fd = M.seasons.find((s) => s.daily);
  $('cumNote').textContent = '';
  $('cumNote').hidden = true;
  const p75 = P75[M.todayIdx], p25 = P25[M.todayIdx];
  const nowV = MON ? (M.current.cum[M.todayIdx] ?? 0) - base(M.current.cum) : S.total;
  const per = MON ? `חודש ${MONTH_NAMES[curM]} גשום` : 'עונה גשומה', perD = MON ? `חודש ${MONTH_NAMES[curM]} שחון` : 'עונה שחונה', perN = MON ? `חודש ${MONTH_NAMES[curM]} רגיל` : 'עונה רגילה';
  const where = nowV > p75 ? `מעל הטווח, כלומר ${per} במיוחד עד עכשיו` : nowV < p25 ? `מתחת לטווח, כלומר ${perD} עד עכשיו` : `בתוך הטווח, כלומר ${perN} עד עכשיו`;
  $('cumHint').textContent = `כחול: כמה גשם הצטבר מ-1 ב${MON ? MONTH_NAMES[curM] : 'ספטמבר'} ועד היום. מקווקו: הממוצע של השנים הקודמות. אפור: הטווח שבו היו חצי מהשנים.`;
  $('cumBottom').innerHTML = MON ? `הקו הכחול נמצא ${where}.` : '';
  $('cumBottom').hidden = !MON;
}

// ---------------------------------------------------------------- month chart
function renderMonthChart() {
  const M = state.M, C = chartBase();
  const c = M.current, prev = M.byYear.get(M.cur - 1);
  const months = RAIN_MONTHS;
  const curMonthOrder = SEASON_MONTHS.indexOf(idxToMonthDay(M.todayIdx).m);
  const avgC = css('--s-avg');
  const common = { borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom' };
  const ds = [
    // הממוצע כפס רחב ובהיר ברקע, כך שנשארים רק שני עמודים לכל חודש
    { label: avgName(), data: months.map((m) => Math.round(M.avgMonth[m] * 10) / 10), backgroundColor: hexAlpha(avgC, 0.28), grouped: false, categoryPercentage: 0.92, barPercentage: 1, order: 9, ...common },
    { label: `העונה הנוכחית: ${hebT(c)}`, data: months.map((m) => (SEASON_MONTHS.indexOf(m) <= curMonthOrder ? c.mm[m] : null)), backgroundColor: css('--s-current'), categoryPercentage: 0.7, barPercentage: 0.9, order: 1, ...common },
    prev && { label: `שנה שעברה: ${hebT(prev)}`, data: months.map((m) => prev.mm[m]), backgroundColor: css('--s-last'), categoryPercentage: 0.7, barPercentage: 0.9, order: 2, ...common },
  ].filter(Boolean);
  const cm = idxToMonthDay(M.todayIdx).m;
  const wetMonths = months.filter((m) => SEASON_MONTHS.indexOf(m) < curMonthOrder);
  const above = wetMonths.filter((m) => c.mm[m] > M.avgMonth[m]);
  const cmTxt = c.mm[cm] >= M.avgMonth[cm] ? `ב${MONTH_NAMES[cm]} ירדו כבר ${fmt(c.mm[cm])} ${mmU}, יותר מהממוצע לחודש שלם (${fmt0(M.avgMonth[cm])} ${mmU}), למרות שהחודש עוד לא נגמר.` : `ב${MONTH_NAMES[cm]} ירדו עד עכשיו ${fmt(c.mm[cm])} ${mmU}. בממוצע יורדים בחודש הזה ${fmt0(M.avgMonth[cm])} ${mmU}, והחודש עוד לא נגמר.`;
  const wettestM = [...RAIN_MONTHS].sort((a, b) => M.avgMonth[b] - M.avgMonth[a])[0];
  $('monthBottom').innerHTML = `${cmTxt} ${wetMonths.length ? `מבין החודשים שכבר עברו, ${above.length ? above.map((m) => MONTH_NAMES[m]).join(' ו') + (above.length > 1 ? ' היו גשומים מהממוצע' : ' היה גשום מהממוצע') : 'אף אחד לא היה גשום מהממוצע'}.` : ''}`;
  $('monthChart').setAttribute('aria-label', `השוואת חודשים: ב${MONTH_NAMES[cm]} ירדו עד עכשיו ${fmt(c.mm[cm])} מ"מ, הממוצע לחודש ${fmt(M.avgMonth[cm])} מ"מ`);
  state.charts.month = new C($('monthChart'), {
    type: 'bar',
    data: { labels: months.map((m) => MONTH_SHORT[m]), datasets: ds },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: { x: { reverse: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false } }, y: { beginAtZero: true, position: 'right', title: { display: true, text: mmU } } },
      plugins: {
        legend: { ...legendBase(), labels: { ...legendBase().labels, pointStyle: 'rectRounded' } },
        tooltip: { ...tooltipBase(), callbacks: { title: (it) => MONTH_NAMES[months[it[0].dataIndex]], label: (i) => ` ${i.dataset.label}: ${i.raw == null ? '—' : fmt(i.raw) + ' ' + mmU}` } },
      },
    },
  });
}

// ---------------------------------------------------------------- seasons (bars)
const BL = (t) => t;
const decLabel = (d, M) => (d + 9 >= M.cur ? `${d} עד היום` : `${d} עד ${d + 9}`);
function seasonRow(M, s, max, sub = '') {
  const v = s.total, avg = M.avgTotal;
  const col = s.isCurrent ? css('--s-current') : v >= avg ? css('--wet') : css('--dry');
  return `<div class="b${s.isCurrent ? ' me' : ''}"><span>${esc(s.label)} <small class="hint">${s.years}</small>${sub}</span>
    <span class="track"><i style="width:${(100 * v) / max}%;background:${col}${s.isCurrent ? ';opacity:.55' : ''}"></i><b style="inset-inline-start:${(100 * avg) / max}%"></b></span>
    <span class="val">${fmt0(v)} ${mmU}</span></div>`;
}
function renderSeasons() {
  const M = state.M, T = trend(M);
  const all = [...M.complete, M.current];
  const max = Math.max(...all.map((s) => s.total)) * 1.02;
  const sort = state.trendSort || 'year';
  const list = sort === 'year' ? [...all].reverse() : [...M.complete].sort((a, b) => b.total - a.total);
  const n = state.trendAll ? list.length : 15;
  $('seasonBars').innerHTML = list.slice(0, n).map((s) => seasonRow(M, s, max, s.isCurrent ? ' <small class="hint">(עד כה)</small>' : '')).join('');
  $('trendMore').textContent = state.trendAll ? 'הצגת פחות עונות' : sort === 'year' ? `הצגת כל ${M.complete.length} העונות והעונה הנוכחית` : `הצגת כל ${M.complete.length} העונות`;
  for (const b of document.querySelectorAll('#trendSort .chip')) b.setAttribute('aria-pressed', String(b.dataset.sort === sort));
  $('trendTitle').innerHTML = window.ico('tube') + `כמה גשם ירד בכל עונה (${M.complete.length} עונות שהסתיימו)`;
  const last10 = M.complete.slice(-10), avg10 = last10.reduce((a, s) => a + s.total, 0) / last10.length;
  const diff = avg10 - M.avgTotal;
  const wt = [...M.complete].sort((a, b) => b.total - a.total)[0], dr = [...M.complete].sort((a, b) => a.total - b.total)[0];
  const trendWord = Math.abs(diff) < SMALL ? `כמעט כמו הממוצע של כל השנים (${fmt0(M.avgTotal)} ${mmU})` : `${fmt0(Math.abs(diff))} ${mmU} ${diff < 0 ? 'מתחת' : 'מעל'} לממוצע של כל השנים (${fmt0(M.avgTotal)} ${mmU})`;
  $('trendBottom').innerHTML = BL(`בעשר העונות האחרונות ירדו בממוצע ${fmt0(avg10)} ${mmU} בעונה, ${trendWord}. ההבדלים בין שנה לשנה גדולים מאוד: מ-${fmt0(dr.total)} ${mmU} בעונת ${heb(dr)} ועד ${fmt0(wt.total)} ${mmU} בעונת ${heb(wt)}.`);

  // עשורים
  const wet = css('--wet'), dry = css('--dry');
  const maxDec = Math.max(...T.decades.map((d) => d.avg), M.avgTotal) * 1.08;
  $('decades').innerHTML = T.decades.map((d) => `
    <div class="b" title="${d.n} עונות"><span>${decLabel(d.decade, M)}</span>
      <span class="track"><i style="width:${(100 * d.avg) / maxDec}%;background:${d.avg >= M.avgTotal ? wet : dry}"></i><b style="inset-inline-start:${(100 * M.avgTotal) / maxDec}%"></b></span>
      <span class="val">${fmt0(d.avg)} ${mmU}</span></div>`).join('');
  const full = T.decades.filter((d) => d.n >= 8);
  const wd = [...full].sort((a, b) => b.avg - a.avg)[0], dd = [...full].sort((a, b) => a.avg - b.avg)[0];
  const lastD = T.decades.at(-1);
  $('decBottom').innerHTML = BL(`העשור הגשום ביותר היה ${decLabel(wd.decade, M)} (בממוצע ${fmt0(wd.avg)} ${mmU} בעונה), והשחון ביותר ${decLabel(dd.decade, M)} (${fmt0(dd.avg)} ${mmU}).${lastD.n < 8 ? ` העשור האחרון (${decLabel(lastD.decade, M)}) כולל רק ${lastD.n} עונות, אז עוד מוקדם לשפוט אותו.` : ''}`);

  const F = facts(M);
}
function hexAlpha(hex, a) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

// ---------------------------------------------------------------- facts
function renderFacts() {
  const M = state.M, F = facts(M), c = M.current, D = dailyStats(M), S = summary(M);
  const cards = [];
  const card = (ico, title, bottom, body, extra = '') => `<article class="card fact${extra}">${title ? `<h3>${ico ? window.ico(ico) : ''}${title}</h3>` : ''}${bottom ? `<p class="bottom">${BL(bottom)}</p>` : ''}${body}</article>`;

  // 1. שיאים
  const wt = F.wettest[0], dr = F.driest[0], wm = F.wettestMonth, md = F.mostDays;
  cards.push(card('', '', '', `
    <ol class="rank">
      <li><span class="grow">העונה הגשומה ביותר: ${esc(wt.label)} <span class="hint">${wt.years}</span></span><span class="mm">${fmt(wt.total)} ${mmU}</span></li>
      <li><span class="grow">העונה השחונה ביותר: ${esc(dr.label)} <span class="hint">${dr.years}</span></span><span class="mm">${fmt(dr.total)} ${mmU}</span></li>
      <li><span class="grow">החודש הגשום ביותר: ${MONTH_NAMES[wm.m]} ${wm.m >= 9 ? wm.s.y : wm.s.y + 1}</span><span class="mm">${fmt(wm.mm)} ${mmU}</span></li>
      <li><span class="grow">היום הגשום ביותר: ${fDate(F.recordDay.date)}</span><span class="mm">${fmt(F.recordDay.mm)} ${mmU}</span></li>
      <li><span class="grow">הכי הרבה ימי גשם: ${esc(md.label)} <span class="hint">${md.years}</span></span><span class="mm">${md.rainDays} ימים</span></li>
    </ol>
    <figure class="inline-photo">${photoHTML(photoById('barn-1995'), 'בעונה הגשומה ביותר שנמדדה')}</figure>
`));

  // חודשי החורף: ממוצע, השנה הגשומה והשחונה בכל חודש
  {
    const yr = (s, m) => (m >= 9 ? s.y : s.y + 1);
    const maxAvg = Math.max(...RAIN_MONTHS.map((m) => M.avgMonth[m]));
    const rows = RAIN_MONTHS.map((m) => {
      const byMm = [...M.complete].sort((a, b) => b.mm[m] - a.mm[m]);
      const top = byMm[0];
      return `<div class="trow"><span class="tl">${MONTH_NAMES[m]}</span><span class="tv">${fmt(M.avgMonth[m])} ${mmU}</span>
        <span class="tb"><i style="width:${(100 * M.avgMonth[m]) / maxAvg}%;background:${css('--s-current')}"></i></span>
        <span class="ts">הכי הרבה: <b>${fmt(top.mm[m])} ${mmU}</b> ב-${yr(top, m)}</span></div>`;
    }).join('');
    cards.push(card('cal', 'כמה גשם יורד בכל חודש', '', `<p class="est" style="margin-top:0">המספר ליד כל חודש הוא הממוצע לאורך השנים (מאז ${M.complete[0].y}). מתחת: השנה שבה נמדד הכי הרבה גשם באותו חודש.</p>${rows}`));
  }

  // 2. היום הגשום ביותר
  if (F.recordDay) {
    // השיא הגבוה ביותר מלפני השיא הנוכחי (מהשיאים העונתיים שהמודד רשם מאז 1951)
    const prevRec = M.complete.filter((x) => x.maxMm != null && x.y < F.recordDay.y).sort((a, b) => b.maxMm - a.maxMm)[0];
    cards.push(card('cloud', 'היום הגשום ביותר', '', `
      <div class="vs one">
        <div><div class="t">היום הגשום ביותר מאז ${M.complete[0].y}</div><div class="big">${fmt(F.recordDay.mm)}<small> ${mmU}</small></div><div class="s">${fDate(F.recordDay.date)}</div>${prevRec ? `<div class="s">השיא הקודם: ${fmt(prevRec.maxMm)} ${mmU}, בעונת ${heb(prevRec)}</div>` : ''}</div>
      </div>
      ${D ? `<p style="margin-top:12px"><b>5 הימים הגשומים ביותר מאז <bdi>${D.from.years}</bdi>:</b></p><ol class="rank">${D.topDays.map((d) => `<li class="${d.s.isCurrent ? 'me' : ''}"><span class="grow">${fDate(d.date)}${d.s.isCurrent ? ' · בעונה הנוכחית' : ''}</span><span class="mm">${fmt(d.mm)} ${mmU}</span></li>`).join('')}</ol>
` : ''}
      <figure class="inline-photo">${photoHTML(photoById('pond-2013'), 'יום אחרי היום הגשום ביותר שנמדד')}</figure>`));
  }

  // גשם בקיץ (מאי עד אוגוסט)
  {
    const past = M.seasons.filter((x) => !x.isCurrent && !x.incomplete);
    const may = past.filter((x) => x.mm[5] > 0);
    const mayMax = [...may].sort((a, b) => b.mm[5] - a.mm[5])[0];
    const summer = [];
    for (const x of past) for (const m of [6, 7, 8]) if (x.mm[m] > 0) summer.push({ s: x, m });
    const yr = (x, m) => (m >= 9 ? x.y : x.y + 1);
    const daysOf = (x, m) => (x.daily || []).filter((d) => Number(d.date.slice(5, 7)) === m).map((d) => Number(d.date.slice(8, 10)));
    const small = may.filter((x) => x.mm[5] < 2).length;
    const dTxt = (x, m) => { const dd = daysOf(x, m); return dd.length ? (dd.length === 1 ? `ב-${dd[0]} ב${MONTH_NAMES[m]}` : `ב-${dd.slice(0, -1).join(', ')} וב-${dd.at(-1)} ב${MONTH_NAMES[m]}`) : ''; };
    const hl = summer.length === 0
      ? `<b>אף פעם</b><span>ב-${past.length} שנות מדידה לא ירד גשם ביוני, ביולי או באוגוסט.</span>`
      : summer.length === 1
        ? `<b>רק פעם אחת</b><span>ב-${past.length} שנות מדידה ירד גשם בחודשי הקיץ (יוני–אוגוסט):</span><span class="sum-once">ב${MONTH_NAMES[summer[0].m]} ${yr(summer[0].s, summer[0].m)} ירדו <strong>${fmt(summer[0].s.mm[summer[0].m])} ${mmU}</strong>${dTxt(summer[0].s, summer[0].m) ? `, ${dTxt(summer[0].s, summer[0].m)}` : ''}.</span>`
        : `<b>${summer.length} פעמים</b><span>ב-${past.length} שנות מדידה ירד גשם ביוני–אוגוסט: ${summer.map(({ s: x, m }) => `${fmt(x.mm[m])} ${mmU} ב${MONTH_NAMES[m]} ${yr(x, m)}`).join(', ')}.</span>`;
    cards.push(card('sun', 'האם ירד גשם בקיץ?', '', `<div class="sum-hl"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg><div>${hl}</div></div>
      <div class="sum-may"><span class="k">ומה עם מאי?</span><p>ב-<b>${may.length} מתוך ${past.length}</b> השנים ירד גשם במאי. ברוב השנים האלה (${small} מתוך ${may.length}) ירדו פחות מ-2 ${mmU} בכל החודש. הכי הרבה: <b>${fmt(mayMax.mm[5])} ${mmU}</b> במאי ${yr(mayMax, 5)}.</p></div>`));
  }

  // 5. ההפסקה הארוכה ביותר בגשמים
  if (D) {
    const g = D.recordGap;
    const dl = g.s.daily || [];
    const lastRain = [...dl].reverse().find((d) => d.date < g.gap.from)?.date;
    const nextRain = dl.find((d) => d.date > g.gap.to)?.date;
    const dropI = '<svg class="gdrop" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3.5 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.4 6-11z"/></svg>';
    cards.push(card('umbrella', 'ההפסקה הארוכה ביותר בגשמים', '', `<div class="gap-big"><span class="n">${g.gap.len}</span><span>ימים רצופים בלי טיפת גשם באמצע החורף, בעונת ${heb(g.s)}</span></div>
      <div class="gap-bar"><span class="ge">${dropI}<span><b>${fDate(lastRain || g.gap.from, false)}</b><small>גשם אחרון</small></span></span><span class="ge"><span><b>${nextRain ? fDate(nextRain, false) : fDate(g.gap.to, false)}</b><small>${nextRain ? 'הגשם חזר' : 'סוף החורף'}</small></span>${dropI}</span></div>
      <p class="hint">בחורף ממוצע ההפסקה הארוכה ביותר היא כ-${fmt0(D.avgGap)} ימים.</p>`));
  }

  // 7. שנים דומות
  {
    const need = Math.max(0, M.avgTotal - c.total);
    const pctAbove = S.similar ? Math.round((100 * S.similarAbove) / S.similar) : 0;
    const runTxt = F.run.len >= 2 ? `<p>לפני העונה הנוכחית היו <b>${F.run.len} עונות ברצף ${F.run.below ? 'מתחת' : 'מעל'} לממוצע</b>.</p>` : '';
    const t = M.todayIdx, today = fDate(M.today, false);
    const sims = M.complete.filter((x) => x.cum[t] >= c.total - 1e-9).sort((x, y) => y.y - x.y);
    const top = Math.max(M.avgTotal, ...sims.map((x) => x.total)) * 1.08;
    const h = (v) => `${(100 * v) / top}%`;
    const col = (x, cur) => `<div class="st-col${cur ? ' cur' : ''}"><div class="st-tube" title="${esc(x.label)}">
        ${cur ? '' : `<i class="st-full" style="height:${h(x.total)}"><b>${fmt0(x.total)}</b></i>`}<i class="st-now" style="height:${h(cur ? c.total : x.cum[t])}">${cur ? `<b>${fmt0(c.total)}</b>` : ''}</i></div>
        <span class="st-y">${cur ? 'השנה' : `${String(x.y).slice(2)}-${String(x.y + 1).slice(2)}`}</span></div>`;
    const chart = sims.length ? `<div class="st-chart" role="img" aria-label="גרף העונות שהתחילו כמו העונה הנוכחית">
        <div class="st-avg" style="bottom:calc(var(--st-lab) + var(--st-h) * ${(M.avgTotal / top).toFixed(4)})"></div>
        ${col(c, true)}${sims.map((x) => col(x, false)).join('')}</div>
      <div class="st-leg"><span><i class="now"></i>עד ${today}</span><span><i class="full"></i>כל העונה</span><span><i class="avg"></i>ממוצע עונה שלמה (${fmt0(M.avgTotal)})</span></div>` : '';
    cards.push(card('chart', 'מה קרה בשנים שהתחילו כמו העונה הנוכחית', S.similar ? `${S.similarAbove === S.similar ? `בעבר, ${S.similar === 1 ? 'העונה היחידה' : `כל ${S.similar} העונות`} שהתחילו גשומות כמו העונה הנוכחית ${S.similar === 1 ? 'הסתיימה' : 'הסתיימו'} מעל הממוצע` : S.similarAbove === 0 ? `בעבר, אף אחת מ-${S.similar} העונות שהתחילו כמו העונה הנוכחית לא הסתיימה מעל הממוצע` : `בעבר, ${pctAbove >= 70 ? 'רוב' : pctAbove >= 40 ? 'חלק' : 'מיעוט'} העונות שהתחילו כמו העונה הנוכחית (${S.similarAbove} מתוך ${S.similar}) הסתיימו מעל הממוצע`}.` : '', `${chart}
      ${runTxt}`));
  }


  $('facts').innerHTML = cards.join('');
}

// ---------------------------------------------------------------- rain calendar
function renderCalendar() {
  const M = state.M;
  const list = M.seasons.filter((s) => s.daily && s.daily.length).reverse();
  if (!list.length) { $('calCard').hidden = true; return; }
  const sel = $('calSeason');
  if (!sel.options.length) {
    sel.innerHTML = list.map((s) => `<option value="${s.y}">עונת ${esc(s.label)} ${s.years}${s.isCurrent ? ' (הנוכחית)' : ''}: ${fmt0(s.total)} ${mmU}</option>`).join('');
    sel.addEventListener('change', drawCalendar);
  }
  drawCalendar();
}
function drawCalendar() {
  const M = state.M, s = M.byYear.get(Number($('calSeason').value)) || M.current;
  const by = new Map(s.daily.map((d) => [d.date, d]));
  const curMi = SEASON_MONTHS.indexOf(idxToMonthDay(M.todayIdx).m);
  const months = RAIN_MONTHS.concat(s.mm[6] > 0 ? [6] : []).filter((m) => !s.isCurrent || SEASON_MONTHS.indexOf(m) <= curMi);
  const lvl = (mm) => (mm <= 0 ? 0 : mm < 1 ? 1 : mm < 5 ? 2 : mm < 10 ? 3 : mm < 20 ? 4 : mm < 40 ? 5 : 6);
  const ym = months.map((m) => { const y = m >= 9 ? s.y : s.y + 1; return { m, y, n: new Date(Date.UTC(y, m, 0)).getUTCDate() }; });
  // עמודה לכל חודש (מימין לשמאל: ספטמבר ← מאי), שורה לכל יום
  let html = `<div class="cal" style="--cols:${months.length}"><span></span>${ym.map(({ m }) => `<span class="cal-h">${MONTH_SHORT[m]}</span>`).join('')}`;
  for (let d = 1; d <= 31; d++) {
    html += `<span class="cal-n">${d}</span>`;
    for (const { m, y, n } of ym) {
      if (d > n) { html += '<span class="cal-x"></span>'; continue; }
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const e = by.get(iso), future = s.isCurrent && iso > M.today;
      html += future ? '<span class="cal-d fut"></span>' : `<button type="button" tabindex="-1" class="cal-d l${e ? lvl(e.mm) : 0}" data-d="${iso}" aria-label="${fDate(iso)}: ${e ? fmt(e.mm) + ' מ״מ' : 'בלי גשם'}"></button>`;
    }
  }
  const curM = SEASON_MONTHS.indexOf(idxToMonthDay(M.todayIdx).m);
  html += `<span class="cal-n">סה"כ<br>מ"מ</span>${ym.map(({ m }) => `<span class="cal-t">${s.isCurrent && SEASON_MONTHS.indexOf(m) > curM ? '–' : fmt0(s.mm[m])}</span>`).join('')}</div>`;
  $('calGrid').innerHTML = html;
  $('calInfo').textContent = '';
  const wd = s.daily.filter((d) => d.accum === 1).sort((a, b) => b.mm - a.mm)[0];
  $('calBottom').innerHTML = s.isCurrent ? (wd ? BL(`היום הגשום ביותר בעונה: ${fDate(wd.date, false)}, ${fmt(wd.mm)} ${mmU}.`) : '') : BL(`בעונת ${heb(s)}${s.isCurrent ? ', העונה הנוכחית,' : ''} ירדו${s.isCurrent ? ' עד היום' : ''} ${fmt(s.total)} ${mmU} ב${s.rainDays === 1 ? 'יום גשם אחד' : `-${s.rainDays} ימי גשם`}.${wd ? ` היום הגשום ביותר בה היה ${fDate(wd.date, false)}, עם ${fmt(wd.mm)} ${mmU}.` : ''}`);
}

// ---------------------------------------------------------------- table & export
function tableMonths() {
  const M = state.M;
  return SEASON_MONTHS.filter((m) => RAIN_MONTHS.includes(m) || M.seasons.some((s) => s.mm[m] > 0));
}
function renderTable() {
  const M = state.M, v = state.tblView || 'total';
  for (const b of document.querySelectorAll('#tblView .chip')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
  $('fullWrap').hidden = v !== 'full';
  $('tblOut').hidden = v === 'full';
  const filters = $('tblFilters'), out = $('tblOut'), bottom = $('tblBottom'), note = $('tableNote');
  const row = (label, val, frac, opts = {}) => `<div class="trow${opts.me ? ' me' : ''}"><span class="tl">${label}</span><span class="tv">${val}</span>${frac != null ? `<span class="tb"><i style="width:${Math.max(1, frac * 100)}%;background:${opts.color || css('--s-current')}"></i>${opts.mark != null ? `<b style="inset-inline-start:${opts.mark * 100}%"></b>` : ''}</span>` : ''}${opts.sub ? `<span class="ts">${opts.sub}</span>` : ''}</div>`;
  const col = (x, avg) => (x >= avg ? css('--wet') : css('--dry'));
  note.textContent = '';
  if (v === 'total') {
    const decs = [...new Set(M.seasons.map((s) => Math.floor(s.y / 10) * 10))].reverse();
    filters.innerHTML = `<label class="field inline"><span>עשור</span><select id="fDec"><option value="">כל העשורים</option>${decs.map((d) => `<option value="${d}"${String(d) === state.fDec ? ' selected' : ''}>${decLabel(d, M)}</option>`).join('')}</select></label>
      <label class="field inline"><span>סדר</span><select id="fSort"><option value="year">מהחדשה לישנה</option><option value="wet"${state.fSort === 'wet' ? ' selected' : ''}>מהגשומה לשחונה</option><option value="dry"${state.fSort === 'dry' ? ' selected' : ''}>מהשחונה לגשומה</option></select></label>`;
    let list = M.seasons.filter((s) => !state.fDec || Math.floor(s.y / 10) * 10 === Number(state.fDec));
    if (state.fSort === 'wet') list = list.filter((s) => s.complete).sort((a, b) => b.total - a.total);
    else if (state.fSort === 'dry') list = list.filter((s) => s.complete).sort((a, b) => a.total - b.total);
    else list = [...list].reverse();
    const max = Math.max(...M.seasons.map((s) => s.total));
    const total = list.length;
    if (!state.tblAll && total > 20) list = list.slice(0, 20);
    out.innerHTML = list.map((s) => row(`${esc(s.label)} <small>${s.years}</small>`, `${fmt(s.total)} ${mmU}`, s.total / max, { me: s.isCurrent, color: s.isCurrent ? css('--s-current') : col(s.total, M.avgTotal), mark: M.avgTotal / max,
      sub: s.isCurrent ? 'העונה הנוכחית, עד היום' : s.incomplete ? 'חסרים נתונים לחלק מהחודשים' : `${seasonCategory(M, s.total).name} · ${rainDaysW(s.rainDays)}` })).join('')
      + (total > 20 ? `<button type="button" class="btn small wide" id="tblMore" style="margin-top:10px">${state.tblAll ? 'הצגת פחות' : 'הצגת כל העונות'}</button>` : '');
    bottom.innerHTML = BL(`בממוצע יורדים ${fmt0(M.avgTotal)} ${mmU} בעונה (הקו הדק). כחול = עונה גשומה מהממוצע, אדום = שחונה מהממוצע.`);
    const inc = M.seasons.filter((x) => x.incomplete);
    if (inc.length) note.innerHTML = `${M.complete.length} עונות הסתיימו עם נתונים מלאים, ועליהן מחושבים הממוצע והשיאים. בטבלה מופיעות גם העונות ${inc.map((x) => `<bdi>${x.years}</bdi>`).join(' ו-')}, שחסרים בהן חודשי חורף, והעונה הנוכחית.`;
  } else if (v === 'month') {
    const m = Number(state.fMonth || idxToMonthDay(M.todayIdx).m);
    filters.innerHTML = `<label class="field inline"><span>חודש</span><select id="fMonth">${RAIN_MONTHS.map((x) => `<option value="${x}"${x === m ? ' selected' : ''}>${MONTH_NAMES[x]}</option>`).join('')}</select></label>
      <label class="field inline"><span>סדר</span><select id="fSort"><option value="year">מהחדשה לישנה</option><option value="wet"${state.fSort === 'wet' ? ' selected' : ''}>מהגשום לשחון</option><option value="dry"${state.fSort === 'dry' ? ' selected' : ''}>מהשחון לגשום</option></select></label>`;
    let list = M.seasons.filter((s) => !s.incomplete);
    if (state.fSort === 'wet') list = [...list].sort((a, b) => b.mm[m] - a.mm[m]);
    else if (state.fSort === 'dry') list = [...list].sort((a, b) => a.mm[m] - b.mm[m]);
    else list = [...list].reverse();
    const max = Math.max(...list.map((s) => s.mm[m]), 1), avg = M.avgMonth[m];
    out.innerHTML = list.map((s) => row(`${MONTH_NAMES[m]} ${m >= 9 ? s.y : s.y + 1} <small>${heb(s)}</small>`, `${fmt(s.mm[m])} ${mmU}`, s.mm[m] / max, { me: s.isCurrent, color: col(s.mm[m], avg), mark: avg / max, sub: s.days[m] ? rainDaysW(s.days[m]) : 'לא ירד גשם' })).join('');
    const top = [...M.complete].sort((a, b) => b.mm[m] - a.mm[m])[0];
    const zero = M.complete.filter((s) => s.mm[m] === 0).length;
    bottom.innerHTML = BL(`ב${MONTH_NAMES[m]} יורדים בממוצע ${fmt(avg)} ${mmU}. הכי הרבה ירד ב${MONTH_NAMES[m]} ${m >= 9 ? top.y : top.y + 1} (${fmt(top.mm[m])} ${mmU}).${zero ? ` ב-${zero} שנים לא ירד בו גשם בכלל.` : ''}`);
  } else if (v === 'decade') {
    filters.innerHTML = '';
    const T = trend(M);
    const max = Math.max(...T.decades.map((d) => d.avg));
    out.innerHTML = [...T.decades].reverse().map((d) => {
      const ss = M.complete.filter((s) => Math.floor(s.y / 10) * 10 === d.decade);
      const w = [...ss].sort((a, b) => b.total - a.total)[0], dr = [...ss].sort((a, b) => a.total - b.total)[0];
      return row(decLabel(d.decade, M), `${fmt0(d.avg)} ${mmU}`, d.avg / max, { color: col(d.avg, M.avgTotal), mark: M.avgTotal / max, sub: `${d.n} עונות · הגשומה: ${heb(w)}, ${fmt0(w.total)} ${mmU} · השחונה: ${heb(dr)}, ${fmt0(dr.total)} ${mmU}` });
    }).join('');
    bottom.innerHTML = BL(`הממוצע לעונה בכל עשור. הקו הדק הוא הממוצע של כל השנים (${fmt0(M.avgTotal)} ${mmU}).`);
  } else if (v === 'season') {
    const y = Number(state.fSeason || M.cur);
    filters.innerHTML = `<label class="field inline"><span>עונה</span><select id="fSeason">${[...M.seasons].reverse().map((s) => `<option value="${s.y}"${s.y === y ? ' selected' : ''}>${esc(s.label)} ${s.years}${s.isCurrent ? ' (הנוכחית)' : ''}</option>`).join('')}</select></label>`;
    const s = M.byYear.get(y);
    const months = SEASON_MONTHS.filter((m) => RAIN_MONTHS.includes(m) || s.mm[m] > 0);
    const max = Math.max(...months.map((m) => Math.max(s.mm[m], M.avgMonth[m])), 1);
    const curM = SEASON_MONTHS.indexOf(idxToMonthDay(M.todayIdx).m);
    out.innerHTML = months.map((m) => s.isCurrent && SEASON_MONTHS.indexOf(m) > curM ? row(MONTH_NAMES[m], 'עוד לא הגיע', null, { sub: `ממוצע לחודש: ${fmt0(M.avgMonth[m])} ${mmU}` }) : row(MONTH_NAMES[m], `${fmt(s.mm[m])} ${mmU}`, s.mm[m] / max, { color: col(s.mm[m], M.avgMonth[m]), mark: M.avgMonth[m] / max, sub: `${rainDaysW(s.days[m])} · ממוצע לחודש: ${fmt0(M.avgMonth[m])} ${mmU}` })).join('')
      + row('<b>סך הכול</b>', `<b>${fmt(s.total)} ${mmU}</b>`, null, { sub: `${rainDaysW(s.rainDays)}${s.maxMm != null ? ` · היום הגשום ביותר: ${fmt(s.maxMm)} ${mmU}${s.maxDate ? ` (${fDate(s.maxDate, false)})` : ''}` : ''}` });
    bottom.innerHTML = BL(s.isCurrent ? `העונה הנוכחית עדיין נמשכת. עד היום ירדו ${fmt(s.total)} ${mmU}.` : s.incomplete ? 'בעונה הזו חסרים נתונים לחלק מחודשי החורף.' : `עונת ${heb(s)} הייתה עונה ${seasonCategory(M, s.total).name}: ירדו בה ${fmt(s.total)} ${mmU}, ${fmt0((100 * s.total) / M.avgTotal)}% מהממוצע.`);
    note.textContent = 'הקו הדק בכל שורה הוא הממוצע לאותו חודש.';
  } else {
    filters.innerHTML = '';
    bottom.innerHTML = BL('כל הנתונים בטבלה אחת. מתאים בעיקר למחשב; בטלפון גוללים הצידה.');
    renderFullTable();
  }
}
function renderFullTable() {
  const M = state.M;
  const months = tableMonths();
  const rows = [...M.seasons].reverse();
  const maxMonth = Math.max(...M.seasons.flatMap((s) => months.map((m) => s.mm[m])));
  const cell = (v) => (v > 0 ? `<td><span class="heat" style="background:${hexAlpha(css('--s-current'), Math.min(0.85, (v / maxMonth) * 0.9 + 0.05))};${v / maxMonth > 0.5 ? 'color:#fff' : ''}">${fmt(v)}</span></td>` : '<td class="zero">0</td>');
  $('seasonTable').innerHTML = `
    <thead><tr><th>עונה</th>${months.map((m) => `<th>${MONTH_SHORT[m]}</th>`).join('')}<th>סה"כ</th><th>ימי גשם</th><th>% מהממוצע</th><th>היום הגשום</th></tr></thead>
    <tbody>${rows.map((s) => `<tr class="${s.isCurrent ? 'cur' : ''}${s.incomplete ? ' inc' : ''}"><td>${esc(s.label)} <span class="hint">${s.years}</span>${s.incomplete ? ' <span class="hint">*</span>' : ''}</td>${months.map((m) => cell(s.mm[m])).join('')}
      <td class="tot">${fmt(s.total)}</td><td>${s.rainDays}</td><td>${fmt0((100 * s.total) / M.avgTotal)}%</td><td>${s.maxMm != null ? `${fmt(s.maxMm)} <span class="hint">${s.maxDate ? s.maxDate.slice(8, 10) + '.' + s.maxDate.slice(5, 7) : ''}</span>` : '—'}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>ממוצע</td>${months.map((m) => `<td>${fmt(M.avgMonth[m])}</td>`).join('')}<td>${fmt(M.avgTotal)}</td><td>${fmt0(M.avgRainDays)}</td><td>100%</td><td></td></tr></tfoot>`;
  $('tableNote').textContent = 'כל הכמויות במ"מ. * = חסרים חודשים בקובץ ההיסטורי, ולכן העונה לא נכללת בממוצע.';
}

function exportRows() {
  const M = state.M, months = tableMonths();
  const header = ['עונה', 'שנים', ...months.flatMap((m) => [`${MONTH_NAMES[m]} מ"מ`, `${MONTH_NAMES[m]} ימי גשם`]), 'סה"כ מ"מ', 'סה"כ ימי גשם', 'היום הגשום מ"מ', 'היום הגשום תאריך'];
  const rows = M.seasons.map((s) => [s.label, s.years, ...months.flatMap((m) => [s.mm[m], s.days[m]]), s.total, s.rainDays, s.maxMm ?? '', s.maxDate ?? '']);
  const daily = [['תאריך', 'מ"מ', 'הערה', 'מצטבר (ימים)'], ...M.api.daily.map(([d, mm, n, a]) => [d, mm, n || '', a || 1])];
  return { header, rows, daily };
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function exportCsv() {
  const { header, rows } = exportRows();
  const q = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = '﻿' + [header, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
  download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `rain-magen-${state.M.today}.csv`);
}
async function exportXlsx() {
  const btn = $('exportXlsx'); btn.disabled = true;
  try {
    if (!window.XLSX) await new Promise((ok, fail) => { const s = document.createElement('script'); s.src = '/vendor/xlsx.mini.min.js'; s.onload = ok; s.onerror = fail; document.head.append(s); });
    const { header, rows, daily } = exportRows();
    const wb = window.XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    const ws1 = window.XLSX.utils.aoa_to_sheet([header, ...rows]);
    const ws2 = window.XLSX.utils.aoa_to_sheet(daily);
    window.XLSX.utils.book_append_sheet(wb, ws1, 'סיכום עונות');
    window.XLSX.utils.book_append_sheet(wb, ws2, 'מדידות יומיות');
    window.XLSX.writeFile(wb, `rain-magen-${state.M.today}.xlsx`);
  } catch (e) { alert('הייצוא נכשל: ' + e.message); } finally { btn.disabled = false; }
}

// ---------------------------------------------------------------- editor
const ago = (n) => { const d = new Date(state.M.today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const shiftDay = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** ימים מאז שהמודד התחיל להזין באפליקציה (עד 45 יום אחורה) שאין להם מדידה ולא סומנו "לא ירד גשם" */
function missingDays(M) {
  const from = M.api.trackFrom;
  if (!from) return [];
  const covered = new Set(M.api.checked || []);
  for (const [d, , , a] of M.api.daily) for (let i = 0; i < (a || 1); i++) covered.add(shiftDay(d, -i));
  const stop = from > ago(45) ? from : ago(45);
  const out = [];
  for (let d = ago(1); d >= stop; d = shiftDay(d, -1)) if (!covered.has(d)) out.push(d);
  return out;
}
function renderMissing() {
  const miss = missingDays(state.M);
  $('missCard').hidden = !miss.length;
  $('missAll').hidden = miss.length < 2;
  $('missList').innerHTML = miss.map((d) => `<div class="miss-row"><button type="button" class="miss-pick" data-date="${d}">${wdFmt.format(new Date(d + 'T12:00:00Z'))}, ${fDate(d, false)}</button><button type="button" class="btn small miss-no" data-date="${d}">לא ירד</button></div>`).join('');
}
async function markNoRain(dates) {
  for (const b of document.querySelectorAll('#missCard button')) b.disabled = true;
  try {
    for (const d of dates) await api(`/api/checked/${d}`, { method: 'POST', body: '{}' });
    const raw = await api('/api/data');
    state.M = buildModel(raw);
    renderAll();
    setMsg(dates.length > 1 ? `נרשם ✓ לא ירד גשם ב-${dates.length} ימים.` : `נרשם ✓ ${fDate(dates[0], false)}: לא ירד גשם.`, 'ok');
  } catch (e) { handleEditError(e); }
  finally { for (const b of document.querySelectorAll('#missCard button')) b.disabled = false; }
}
function renderEditor() {
  const M = state.M;
  const dateIn = $('entryDate');
  dateIn.max = M.today;
  const byDate = new Map(M.api.daily.map(([d, mm, n, a]) => [d, { mm, note: n, accum: a || 1 }]));
  state.byDate = byDate;
  if (!dateIn.value) { const y = ago(1); dateIn.value = y; fillEntry(y); }
  const list = M.api.daily.filter(([d]) => seasonOf(d) >= M.cur - 1).slice().reverse();
  if (!list.length) { $('editList').innerHTML = '<p class="hint">אין עדיין הזנות.</p>'; }
  else {
    let html = '', month = null;
    for (const [d, mm, n, a] of list) {
      const key = d.slice(0, 7);
      if (key !== month) {
        month = key;
        const s = M.byYear.get(seasonOf(d)), m = Number(d.slice(5, 7));
        html += `<div class="month-h"><span>${MONTH_NAMES[m]} ${d.slice(0, 4)}</span><span class="num">${fmt(s.mm[m])} ${mmU} · ${dayW(s.days[m])}</span></div>`;
      }
      html += `<button type="button" class="edit-row" data-date="${d}"><span>${wdFmt.format(new Date(d + 'T12:00:00Z'))}, ${fDate(d)}${a > 1 ? `<span class="n">מצטבר של ${a} ימים</span>` : ''}${n ? `<span class="n">${esc(n)}</span>` : ''}</span><span class="v">${fmt(mm)} ${mmU}</span></button>`;
    }
    $('editList').innerHTML = html;
  }
  renderMissing();
  if (!byDate.get(dateIn.value)) setTimeout(() => $('entryMm').focus(), 50);
}
function fillEntry(date) {
  const e = state.byDate?.get(date);
  $('entryMm').value = e ? String(e.mm) : '';
  $('entryNote').value = e?.note || '';
  $('entryAccum').value = String(e?.accum || 1);
  $('entryDelete').hidden = !e;
  $('entryNoRain').hidden = !!e;
  $('entrySave').textContent = e ? 'עדכון' : 'שמירה';
  $('entryMsg').textContent = e ? `כבר הוזנו ליום זה ${fmt(e.mm)} ${mmU}. אפשר לתקן ולשמור.` : '';
  $('entryMsg').className = 'span2 msg';
}
function setMsg(text, cls = '') { $('entryMsg').innerHTML = text; $('entryMsg').className = `span2 msg ${cls}`; }
/** בדיקות סבירות לפני שמירה — מחזיר false אם המודד ביטל */
function plausible(date, mm, accum) {
  const M = state.M, old = state.byDate.get(date);
  const D = dailyStats(M);
  const record = D?.recordDaily?.mm ?? 100;
  const warn = [];
  if (old && old.mm !== mm) warn.push(`ליום הזה כבר רשומים ${fmt(old.mm)} מ"מ, והם יוחלפו ב-${fmt(mm)}.`);
  if (accum === 1 && mm > record) warn.push(`${fmt(mm)} מ"מ ביום אחד זה יותר מהשיא היומי (${fmt(record)} מ"מ).`);
  else if (accum === 1 && mm >= 50) warn.push(`${fmt(mm)} מ"מ ביום אחד זו כמות חריגה מאוד.`);
  if (mm >= 100 && Number.isInteger(mm)) warn.push(`אולי התכוונתם ל-${fmt(mm / 10)} (עם נקודה עשרונית)?`);
  const m = Number(date.slice(5, 7));
  if ([6, 7, 8, 9].includes(m) && mm > 0) warn.push('גשם בקיץ הוא נדיר.');
  const seasonTotal = M.byYear.get(seasonOf(date))?.total;
  if (seasonTotal > 20 && Math.abs(mm - seasonTotal) < 0.05) warn.push('הכמות שווה בדיוק לסך העונה. ייתכן שהוזן המצטבר במקום הכמות היומית?');
  if (date < ago(3) && !old) warn.push(`התאריך הוא ${fDate(date)}, לפני יותר משלושה ימים.`);
  return !warn.length || confirm(warn.join('\n') + '\n\nלשמור בכל זאת?');
}
async function saveEntry(ev) {
  ev.preventDefault();
  const date = $('entryDate').value;
  const raw = $('entryMm').value.trim().replace(',', '.');
  const mm = Number(raw);
  const accum = Number($('entryAccum').value) || 1;
  if (!date || raw === '' || !Number.isFinite(mm) || mm < 0) { setMsg('נא להזין תאריך וכמות במספרים, למשל 12.5', 'bad'); return; }
  if (mm === 0) return noRain();
  if (mm > 300) { setMsg('הכמות גבוהה מדי. המקסימום הוא 300 מ"מ.', 'bad'); return; }
  if (!plausible(date, Math.round(mm * 10) / 10, accum)) return;
  $('entrySave').disabled = true;
  try {
    await api(`/api/daily/${date}`, { method: 'PUT', body: JSON.stringify({ mm, note: $('entryNote').value, accum_days: accum }) });
    await refreshAfterEdit(date, `נשמר ✓ ${fDate(date, false)}: ${fmt(mm)} ${mmU}.`);
  } catch (e) { handleEditError(e); }
  finally { $('entrySave').disabled = false; }
}
async function noRain() {
  const date = $('entryDate').value;
  const old = state.byDate.get(date);
  if (old) {
    if (!confirm(`ליום ${fDate(date)} רשומים ${fmt(old.mm)} מ"מ. למחוק אותם ולסמן שלא ירד גשם?`)) return;
    try { await api(`/api/daily/${date}`, { method: 'DELETE' }); } catch (e) { return handleEditError(e); }
  }
  try {
    await api(`/api/checked/${date}`, { method: 'POST', body: '{}' });
    await refreshAfterEdit(date, `נרשם ✓ ${fDate(date, false)}: לא ירד גשם.`);
  } catch (e) { handleEditError(e); }
}
function handleEditError(e) {
  setMsg(esc(e.message), 'bad');
  if (e.status === 401 || e.status === 403) { setMsg('פג תוקף הכניסה. התחברו שוב, והמדידה תישאר בטופס.', 'bad'); $('loginErr').textContent = ''; $('loginDialog').showModal(); }
}
async function deleteEntry() {
  const date = $('entryDate').value;
  if (!confirm(`למחוק את המדידה של ${fDate(date)}?`)) return;
  try {
    await api(`/api/daily/${date}`, { method: 'DELETE' });
    await refreshAfterEdit(date, `המדידה של ${fDate(date, false)} נמחקה.`);
  } catch (e) { handleEditError(e); }
}
async function refreshAfterEdit(date, text) {
  const raw = await api('/api/data');
  state.M = buildModel(raw);
  renderAll();
  $('entryDate').value = date;
  fillEntry(date);
  const s = state.M.byYear.get(seasonOf(date));
  setMsg(`${esc(text)} סך העונה עכשיו: <b>${fmt(s?.total)} ${mmU}</b>`, 'ok');
  if ($('auditBox').open) loadAudit();
}
async function loadAudit() {
  try {
    const { log } = await api('/api/audit');
    const act = { insert: 'הוספה', update: 'עדכון', delete: 'מחיקה', check: 'נבדק, לא ירד גשם' };
    const tf = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
    $('auditList').innerHTML = log.length ? log.map((r) => `<div>${esc(tf.format(new Date(r.at.replace(' ', 'T') + 'Z')))} · ${act[r.action] || esc(r.action)} · ${esc(fDate(r.date, false))}${r.action === 'check' ? '' : `: ${r.old_mm != null ? fmt(r.old_mm) + ' ← ' : ''}${r.new_mm != null ? fmt(r.new_mm) : '—'}`}</div>`).join('') : '<div>אין שינויים עדיין</div>';
  } catch (e) { $('auditList').textContent = e.message; }
}

// ---------------------------------------------------------------- events
function wire() {
  for (const b of document.querySelectorAll('[role=tab]')) b.addEventListener('click', () => selectTab(b.dataset.tab));
  const fromHash = location.hash.slice(1);
  if (['charts', 'facts', 'table'].includes(fromHash)) state.tab = fromHash;
  state.wantEdit = fromHash === 'edit';
  selectTab(state.tab, false);

  $('gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('gateErr').textContent = '';
    try { await api('/api/auth/viewer', { method: 'POST', body: JSON.stringify({ code: $('gateCode').value }) }); state.me.role = 'viewer'; await loadData(); }
    catch (err) { $('gateErr').textContent = err.message; }
  });

  const dlg = $('loginDialog');
  $('loginBtn').addEventListener('click', () => { $('loginErr').textContent = ''; dlg.showModal(); });
  $('loginForm').addEventListener('submit', async (e) => {
    if (e.submitter?.value === 'cancel') return;
    e.preventDefault();
    $('loginSubmit').disabled = true;
    try {
      const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: $('loginUser').value, password: $('loginPass').value }) });
      state.me = { ...state.me, role: r.role, user: r.user };
      $('loginPass').value = '';
      dlg.close();
      const keep = state.tab === 'edit' ? { d: $('entryDate').value, mm: $('entryMm').value, n: $('entryNote').value } : null;
      await loadData();
      selectTab('edit');
      if (keep?.mm) { $('entryDate').value = keep.d; $('entryMm').value = keep.mm; $('entryNote').value = keep.n; setMsg('התחברתם מחדש. לחצו "שמירה" כדי לשמור את המדידה.'); }
    } catch (err) { $('loginErr').textContent = err.message; }
    finally { $('loginSubmit').disabled = false; }
  });
  $('logoutBtn').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => {}); location.hash = ''; location.reload(); });

  $('entryForm').addEventListener('submit', saveEntry);
  $('entryDate').addEventListener('change', (e) => fillEntry(e.target.value));
  $('missList').addEventListener('click', (e) => {
    const no = e.target.closest('.miss-no'), pick = e.target.closest('.miss-pick');
    if (no) markNoRain([no.dataset.date]);
    else if (pick) { $('entryDate').value = pick.dataset.date; fillEntry(pick.dataset.date); $('entryForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('entryMm').focus({ preventScroll: true }); }
  });
  $('missAll').addEventListener('click', () => { const miss = missingDays(state.M); if (miss.length && confirm(`לסמן שלא ירד גשם ב-${miss.length} ימים?`)) markNoRain(miss); });
  $('entryDelete').addEventListener('click', deleteEntry);
  $('entryNoRain').addEventListener('click', noRain);
  $('editList').addEventListener('click', (e) => {
    const row = e.target.closest('.edit-row'); if (!row) return;
    $('entryDate').value = row.dataset.date; fillEntry(row.dataset.date);
    $('entryForm').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); $('entryMm').focus({ preventScroll: true });
  });
  $('calGrid').addEventListener('click', (e) => {
    const b = e.target.closest('.cal-d'); if (!b) return;
    const s = state.M.byYear.get(Number($('calSeason').value));
    const d = s?.daily.find((x) => x.date === b.dataset.d);
    $('calInfo').textContent = `${wdFmt.format(new Date(b.dataset.d + 'T12:00:00Z'))}, ${fDate(b.dataset.d)}: ${d ? fmt(d.mm) + ' ' + mmU + (d.note ? ' — ' + d.note : '') : 'לא ירד גשם'}`;
  });
  $('auditBox').addEventListener('toggle', (e) => { if (e.target.open) loadAudit(); });
  $('exportCsv').addEventListener('click', exportCsv);
  $('trendSort').addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (!b) return; state.trendSort = b.dataset.sort; renderSeasons(); });
  $('trendMore').addEventListener('click', () => { state.trendAll = !state.trendAll; renderSeasons(); });
  $('tblOut').addEventListener('click', (e) => { if (e.target.id === 'tblMore') { state.tblAll = !state.tblAll; renderTable(); } });
  $('tblView').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; state.tblView = b.dataset.v; state.fSort = ''; renderTable(); });
  $('tblFilters').addEventListener('change', (e) => { const id = e.target.id; if (!id) return; state[id] = e.target.value; renderTable(); });
  document.addEventListener('click', (e) => {
    const ph = e.target.closest('[data-photo]'); if (ph) { openPhoto(ph.dataset.photo); return; }
    const g = e.target.closest('[data-goto]'); if (g) { selectTab(g.dataset.goto); setTimeout(() => $('gallery').scrollIntoView({ block: 'start' }), 50); }
  });
  $('photoDialog').addEventListener('click', (e) => { if (e.target === $('photoDialog')) $('photoDialog').close(); });
  $('exportXlsx').addEventListener('click', exportXlsx);

  // חיפוש בנתונים
  const sDlg = $('searchDialog'), sIn = $('searchInput');
  $('searchChips').innerHTML = SUGGESTIONS.map((t) => `<button type="button" class="sd-chip">${esc(t)}</button>`).join('');
  const runSearch = (q) => {
    const out = $('searchResult');
    let html;
    if (!state.M) html = '<section class="sr-card"><p class="sr-warn">הנתונים עוד נטענים. נסו שוב בעוד רגע.</p></section>';
    else { try { html = answer(state.M, q); } catch { html = '<section class="sr-card"><h3>משהו השתבש</h3><p class="sr-warn">לא הצלחתי לענות על החיפוש הזה. נסו לכתוב אותו אחרת, למשל 5.1.2020 או ינואר 2020.</p></section>'; } }
    out.innerHTML = html;
    out.classList.remove('sr-new'); void out.offsetWidth; out.classList.add('sr-new');
    out.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  $('searchBtn').addEventListener('click', () => { sDlg.showModal(); if (!matchMedia('(pointer: coarse)').matches) sIn.focus(); });
  $('searchClose').addEventListener('click', () => sDlg.close());
  const syncClear = () => { $('searchClear').hidden = !sIn.value; };
  sIn.addEventListener('input', syncClear);
  $('searchClear').addEventListener('click', () => { sIn.value = ''; $('searchResult').innerHTML = ''; syncClear(); sIn.focus(); });
  sDlg.addEventListener('click', (e) => { if (e.target === sDlg) sDlg.close(); });
  $('searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(sIn.value); sIn.blur(); });
  $('searchChips').addEventListener('click', (e) => { const b = e.target.closest('.sd-chip'); if (!b) return; sIn.value = b.textContent; syncClear(); runSearch(b.textContent); });

  // מצב כהה/בהיר — לצבוע מחדש את הגרפים
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => state.M && renderAll());
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

function start() { wire(); boot(); }
if (window.Chart) start(); else window.addEventListener('load', start, { once: true });
