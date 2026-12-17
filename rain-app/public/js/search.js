// חיפוש בנתונים: מקלידים תאריך, חודש, עונה או מילת מפתח, ומקבלים תשובה שמחושבת ישר מהנתונים.
// אין כאן בינה מלאכותית: כל תשובה היא חישוב פשוט, ולכן היא תמיד מדויקת.
import { MONTH_NAMES, SEASON_MONTHS, seasonOf, idxOfDate, addDays } from './model.js?v=53';

const nf1 = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 });
const fmt = (n) => nf1.format(Math.round(n * 10) / 10);
const mm = (n) => `${fmt(n)} מ"מ`;
const dFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const wdFmt = new Intl.DateTimeFormat('he-IL', { weekday: 'long', timeZone: 'UTC' });
const fDate = (iso) => dFmt.format(new Date(iso + 'T12:00:00Z'));
const fDay = (iso) => `${wdFmt.format(new Date(iso + 'T12:00:00Z'))}, ${fDate(iso)}`;
const yrs = (s) => `<bdi>${s.years}</bdi>`;
const sName = (s) => (s.label && s.label !== String(s.y) ? `${s.label} (${yrs(s)})` : `עונת ${yrs(s)}`);
const monthYear = (s, m) => (m >= 9 ? s.y : s.y + 1);
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const vsAvg = (v, avg) => {
  const p = pct(v, avg);
  if (Math.abs(p - 100) < 5) return 'כמעט בדיוק כמו הממוצע';
  return p > 100 ? `${p - 100}% יותר מהממוצע` : `${100 - p}% פחות מהממוצע`;
};

const MONTHS = [
  [1, ['ינואר', 'ינו']], [2, ['פברואר', 'פבר']], [3, ['מרץ', 'מרס']], [4, ['אפריל', 'אפר']], [5, ['מאי']], [6, ['יוני']],
  [7, ['יולי']], [8, ['אוגוסט', 'אוג']], [9, ['ספטמבר', 'ספט']], [10, ['אוקטובר', 'אוק']], [11, ['נובמבר', 'נוב']], [12, ['דצמבר', 'דצמ']],
];
function findMonth(q) {
  for (const [m, names] of MONTHS) for (const n of names) if (new RegExp(`(^|[^א-ת])ב?${n}`).test(q)) return m;
  return null;
}
const fullYear = (y) => (y < 100 ? (y > 40 ? 1900 + y : 2000 + y) : y);
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const validDate = (s) => { const d = new Date(s + 'T12:00:00Z'); return !Number.isNaN(d) && d.toISOString().slice(0, 10) === s; };

// ------------------------------------------------------------------ answers
const card = (title, body) => `<section class="sr-card"><h3>${title}</h3>${body}</section>`;

function dayAnswer(M, date) {
  if (date > M.today) return card(fDate(date), '<p>התאריך הזה עוד לא הגיע.</p>');
  const y = seasonOf(date), s = M.byYear.get(y);
  if (!s) return card(fDate(date), '<p>אין נתונים לתאריך הזה. המדידות מתחילות ב-1950.</p>');
  const m = Number(date.slice(5, 7));
  if (!s.daily) {
    return card(fDate(date), `<p>מדידה לכל יום יש רק מעונת <bdi>2013-14</bdi>. לפני כן נשמר רק סיכום חודשי.</p>
      <p>בכל ${MONTH_NAMES[m]} ${monthYear(s, m)} ירדו ${mm(s.mm[m])} ב-${s.days[m]} ימי גשם.</p>`);
  }
  const e = s.daily.find((d) => d.date === date);
  let main;
  if (e) {
    main = `<p class="sr-big">${mm(e.mm)}</p><p>${e.accum > 1 ? `מדידה מצטברת של ${e.accum} ימים, שנמדדה בבוקר שלמחרת.` : 'הגשם שירד מ-8 בבוקר ועד 8 בבוקר שלמחרת.'}</p>`;
    if (e.note) main += `<p class="sr-note">${e.note.replace(/[<>&]/g, '')}</p>`;
  } else {
    const cover = s.daily.find((d) => d.accum > 1 && d.date > date && addDays(d.date, -(d.accum - 1)) <= date);
    if (cover) main = `<p>היום הזה נכלל במדידה מצטברת: ${mm(cover.mm)} ב-${cover.accum} ימים, שנרשמה ב-${fDate(cover.date)}.</p>`;
    else if (M.lastReading && date > M.lastReading) main = '<p>עוד לא נרשמה מדידה לתאריך הזה.</p>';
    else main = '<p class="sr-big">לא ירד גשם</p>';
  }
  const toDate = s.daily.filter((d) => d.date <= date).reduce((a, d) => a + d.mm, 0);
  const mTot = s.daily.filter((d) => d.date.slice(0, 7) === date.slice(0, 7) && d.date <= date).reduce((a, d) => a + d.mm, 0);
  return card(fDay(date), `${main}
    <ul class="sr-list"><li>מתחילת ${MONTH_NAMES[m]} ועד התאריך הזה: ${mm(mTot)}</li>
    <li>מתחילת העונה ועד התאריך הזה: ${mm(toDate)} (בממוצע עד התאריך הזה: ${fmt(M.avgCum[idxOfDate(date)])} מ"מ)</li></ul>`);
}

function monthYearAnswer(M, m, year) {
  const y = m >= 9 ? year : year - 1, s = M.byYear.get(y);
  const title = `${MONTH_NAMES[m]} ${year}`;
  if (!s || (s.isCurrent && iso(year, m, 1) > M.today)) return card(title, '<p>אין נתונים לחודש הזה.</p>');
  const sorted = M.complete.slice().sort((a, b) => b.mm[m] - a.mm[m]);
  const rank = sorted.findIndex((x) => x.y === y) + 1;
  let body = `<p class="sr-big">${mm(s.mm[m])}</p><p>${s.days[m]} ימי גשם${s.isCurrent && year === Number(M.today.slice(0, 4)) && m === Number(M.today.slice(5, 7)) ? ' (החודש עוד לא נגמר)' : ''}.</p>
    <ul class="sr-list"><li>הממוצע ל${MONTH_NAMES[m]}: ${fmt(M.avgMonth[m])} מ"מ. כלומר ${vsAvg(s.mm[m], M.avgMonth[m])}.</li>`;
  if (rank) body += `<li>${rank === 1 ? `ה${MONTH_NAMES[m]} הגשום ביותר מאז שמודדים` : `ה${MONTH_NAMES[m]} ה-${rank} הגשום ביותר מתוך ${sorted.length}`}.</li>`;
  if (s.daily) {
    const top = s.daily.filter((d) => d.date.slice(5, 7) === String(m).padStart(2, '0') && d.accum === 1).sort((a, b) => b.mm - a.mm)[0];
    if (top) body += `<li>היום הגשום ביותר בחודש: ${fDate(top.date)}, ${mm(top.mm)}.</li>`;
  }
  return card(title, body + '</ul>');
}

function monthAnswer(M, m) {
  const sorted = M.complete.slice().sort((a, b) => b.mm[m] - a.mm[m]);
  const wet = sorted[0], dry = sorted.at(-1), cur = M.current;
  const curLine = SEASON_MONTHS.indexOf(m) <= SEASON_MONTHS.indexOf(Number(M.today.slice(5, 7)))
    ? `<li>בעונה הנוכחית: ${mm(cur.mm[m])}.</li>` : '';
  return card(`${MONTH_NAMES[m]} לאורך השנים`, `<p>בממוצע יורדים ב${MONTH_NAMES[m]} ${mm(M.avgMonth[m])}, ב-${fmt(M.avgDays[m])} ימי גשם.</p>
    <ul class="sr-list"><li>ה${MONTH_NAMES[m]} הגשום ביותר: ${MONTH_NAMES[m]} ${monthYear(wet, m)}, ${mm(wet.mm[m])}.</li>
    <li>ה${MONTH_NAMES[m]} השחון ביותר: ${MONTH_NAMES[m]} ${monthYear(dry, m)}, ${mm(dry.mm[m])}.</li>${curLine}</ul>
    <p class="sr-hint">רוצים שנה מסוימת? כתבו למשל "${MONTH_NAMES[m]} 2020".</p>`);
}

function seasonAnswer(M, y) {
  const s = M.byYear.get(y);
  if (!s) return card(`עונת <bdi>${y}-${String((y + 1) % 100).padStart(2, '0')}</bdi>`, '<p>אין נתונים לעונה הזו. העונה הראשונה שנמדדה היא <bdi>1950-51</bdi>.</p>');
  const n = M.complete.length;
  const rank = M.complete.slice().sort((a, b) => b.total - a.total).findIndex((x) => x.y === y) + 1;
  const topM = SEASON_MONTHS.slice().sort((a, b) => s.mm[b] - s.mm[a])[0];
  let body = `<p class="sr-big">${mm(s.total)}</p><p>${s.rainDays} ימי גשם${s.isCurrent ? ' עד עכשיו (העונה עוד לא נגמרה)' : ''}.</p><ul class="sr-list">`;
  if (s.isCurrent) body += `<li>הממוצע עד התאריך הזה: ${fmt(M.avgCum[M.todayIdx])} מ"מ. הממוצע לעונה שלמה: ${fmt(M.avgTotal)} מ"מ.</li>`;
  else body += `<li>הממוצע לעונה: ${fmt(M.avgTotal)} מ"מ. כלומר ${vsAvg(s.total, M.avgTotal)}.</li>`;
  if (s.incomplete) body += '<li>בעונה הזו חסרים נתונים של חלק מחודשי החורף, ולכן היא לא נכללת בממוצע.</li>';
  else if (rank) body += `<li>${rank === 1 ? 'העונה הגשומה ביותר מאז שמודדים' : rank === n ? 'העונה השחונה ביותר מאז שמודדים' : `העונה ה-${rank} הגשומה ביותר מתוך ${n}`}.</li>`;
  body += `<li>החודש הגשום ביותר בעונה: ${MONTH_NAMES[topM]}, ${mm(s.mm[topM])}.</li>`;
  if (s.maxDate) body += `<li>היום הגשום ביותר בעונה: ${fDate(s.maxDate)}, ${mm(s.maxMm)}.</li>`;
  return card(sName(s), body + '</ul>');
}

function recordsAnswer(M, wet) {
  const sorted = M.complete.slice().sort((a, b) => (wet ? b.total - a.total : a.total - b.total)).slice(0, 3);
  return card(wet ? 'העונות הגשומות ביותר' : 'העונות השחונות ביותר', `<ol class="sr-list">${sorted.map((s) => `<li>${sName(s)}: ${mm(s.total)}</li>`).join('')}</ol>
    <p>הממוצע לעונה: ${fmt(M.avgTotal)} מ"מ.</p>`);
}

function wettestDayAnswer(M) {
  const days = M.seasons.flatMap((s) => s.daily || []).filter((d) => d.accum === 1).sort((a, b) => b.mm - a.mm).slice(0, 3);
  return card('הימים הגשומים ביותר', `<ol class="sr-list">${days.map((d) => `<li>${fDate(d.date)}: ${mm(d.mm)}</li>`).join('')}</ol>
    <p class="sr-hint">מדידה לכל יום יש מעונת <bdi>2013-14</bdi>.</p>`);
}

function averageAnswer(M) {
  const n = M.complete.length;
  return card('הממוצע', `<p>בממוצע יורדים במגן ${mm(M.avgTotal)} בעונה, ב-${fmt(M.avgRainDays)} ימי גשם.</p>
    <p class="sr-hint">מחושב מכל ${n} העונות שהסתיימו, מעונת ${yrs(M.complete[0])} ועד ${yrs(M.complete.at(-1))}.</p>`);
}

// ------------------------------------------------------------------ parser
export function answer(M, raw) {
  const q = raw.trim().replace(/[״"]/g, '"').replace(/[׳']/g, "'").replace(/\s+/g, ' ');
  if (!q) return '';
  const T = M.today;
  // מילים
  if (/שלשום/.test(q)) return dayAnswer(M, addDays(T, -2));
  if (/אתמול/.test(q)) return dayAnswer(M, addDays(T, -1));
  if (/לפני שנה|שנה שעברה|אשתקד/.test(q) && !/עונה/.test(q)) return dayAnswer(M, addDays(T, -365 - (T.slice(5) >= '03-01' && T.slice(0, 4) % 4 === 0 ? 1 : 0)));
  if (/עונה שעברה|העונה הקודמת|שנה שעברה/.test(q)) return seasonAnswer(M, M.cur - 1);
  if (/(יום|ימים).*(גשום|גשומים|שיא)/.test(q)) return wettestDayAnswer(M);
  if (/שחו|יבש|בצורת/.test(q) && !findMonth(q)) return recordsAnswer(M, false);
  if (/גשומ|שיא|הכי הרבה/.test(q) && !findMonth(q) && !/\d/.test(q)) return recordsAnswer(M, true);
  if (/ממוצע/.test(q) && !findMonth(q) && !/\d/.test(q)) return averageAnswer(M);
  if (/^היום\??$/.test(q)) return dayAnswer(M, T);
  if (/^(העונה|השנה)\??$/.test(q) || /העונה הנוכחית|עד עכשיו/.test(q)) return seasonAnswer(M, M.cur);

  // תאריך במספרים: 5.1.2020 / 5/1/20 / 5-1-2020 / 5.1
  let r = q.match(/(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?(?!\d)/);
  if (r && !/^\d{4}[-/]\d{2}$/.test(q)) {
    const d = +r[1], m = +r[2];
    let y = r[3] ? fullYear(+r[3]) : +T.slice(0, 4);
    if (!r[3] && iso(y, m, d) > T) y -= 1;
    const s = iso(y, m, d);
    if (validDate(s)) return dayAnswer(M, s);
  }
  // עונה: 2019-20 / 2019/20 / 2019-2020
  r = q.match(/(19|20)(\d{2})\s*[-/–]\s*(\d{2,4})/);
  if (r) return seasonAnswer(M, +(r[1] + r[2]));
  const m = findMonth(q);
  const year = q.match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/);
  // תאריך במילים: 5 בינואר 2020
  r = m && q.match(/(?<!\d)(\d{1,2})(?!\d)/);
  if (m && r && +r[1] <= 31 && !(year && r.index >= year.index && r.index < year.index + 4)) {
    let y = year ? +year[1] : +T.slice(0, 4);
    if (!year && iso(y, m, +r[1]) > T) y -= 1;
    const s = iso(y, m, +r[1]);
    if (validDate(s)) return dayAnswer(M, s);
  }
  if (m && year) return monthYearAnswer(M, m, +year[1]);
  if (m) return monthAnswer(M, m);
  if (year) {
    const y = +year[1];
    return `<p class="sr-hint">עונת גשם עוברת על שתי שנים, אז הנה שתיהן:</p>${seasonAnswer(M, y - 1)}${seasonAnswer(M, y)}`;
  }
  return card('לא מצאתי תשובה', `<p>החיפוש מבין תאריכים, חודשים ועונות. נסו למשל:</p>
    <ul class="sr-list"><li>תאריך: <b>5.1.2020</b> או <b>5 בינואר 2020</b></li><li>חודש: <b>ינואר 2020</b> או רק <b>ינואר</b></li>
    <li>עונה: <b>2019-20</b></li><li>או אחת השאלות המוכנות למעלה</li></ul>`);
}

export const SUGGESTIONS = [
  'כמה ירד אתמול?',
  'היום לפני שנה',
  'העונה הנוכחית',
  'העונה הגשומה ביותר',
  'העונה השחונה ביותר',
  'הימים הגשומים ביותר',
  'ינואר',
  'הממוצע',
];
