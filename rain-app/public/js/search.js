// חיפוש בנתונים: מקלידים תאריך, חודש, עונה או מילת מפתח, ומקבלים תשובה שמחושבת ישר מהנתונים.
// אין כאן בינה מלאכותית: כל תשובה היא חישוב פשוט, ולכן היא תמיד מדויקת.
import { MONTH_NAMES, seasonOf, addDays } from './model.js?v=55';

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

const MONTHS = [
  [1, ['ינואר', 'ינו']], [2, ['פברואר', 'פבר']], [3, ['מרץ', 'מרס']], [4, ['אפריל', 'אפר']], [5, ['מאי']], [6, ['יוני']],
  [7, ['יולי']], [8, ['אוגוסט', 'אוג']], [9, ['ספטמבר', 'ספט']], [10, ['אוקטובר', 'אוק']], [11, ['נובמבר', 'נוב']], [12, ['דצמבר', 'דצמ']],
];
function findMonth(q) {
  for (const [m, names] of MONTHS) for (const n of names) if (new RegExp(`(^|[^א-ת])ב?${n}`).test(q)) return m;
  return null;
}
const fullYear = (y) => (y < 100 ? (y >= 50 ? 1900 + y : 2000 + y) : y); // המדידות מתחילות ב-1950
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const validDate = (s) => { const d = new Date(s + 'T12:00:00Z'); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const noRainOr = (v, text) => (v ? text : '<p class="sr-big">לא ירד גשם</p>');

// ------------------------------------------------------------------ answers
const card = (title, body) => `<section class="sr-card"><h3>${title}</h3>${body}</section>`;

function dayAnswer(M, date) {
  if (date > M.today) return card(fDate(date), '<p class="sr-warn">התאריך הזה עוד לא הגיע.</p>');
  const y = seasonOf(date), s = M.byYear.get(y);
  if (!s) return card(fDate(date), '<p class="sr-warn">אין נתונים לתאריך הזה. המדידות מתחילות בספטמבר 1950.</p>');
  const m = Number(date.slice(5, 7));
  if (!s.daily) {
    return card(fDate(date), `<p class="sr-warn">אין נתונים ליום הזה. מדידה לכל יום נרשמת רק מעונת <bdi>2013-14</bdi>, ולפני כן נשמר רק סיכום חודשי.</p>
      <p>${s.mm[m] ? `בכל ${MONTH_NAMES[m]} ${monthYear(s, m)} ירדו ${mm(s.mm[m])}.` : `בכל ${MONTH_NAMES[m]} ${monthYear(s, m)} לא ירד גשם.`}</p>`);
  }
  const e = s.daily.find((d) => d.date === date);
  let main;
  if (e) {
    main = `<p class="sr-big">${mm(e.mm)}</p>${e.accum > 1 ? `<p>מדידה מצטברת של ${e.accum} ימים.</p>` : ''}`;
    if (e.note) main += `<p class="sr-note">${e.note.replace(/[<>&]/g, '')}</p>`;
  } else {
    const cover = s.daily.find((d) => d.accum > 1 && d.date > date && addDays(d.date, -(d.accum - 1)) <= date);
    if (cover) main = `<p>היום הזה נכלל במדידה מצטברת: ${mm(cover.mm)} ב-${cover.accum} ימים, שנרשמה ב-${fDate(cover.date)}.</p>`;
    else if (M.lastReading && date > M.lastReading) main = '<p class="sr-warn">עוד לא נרשמה מדידה לתאריך הזה. המודד מזין את הכמות בבוקר שלמחרת.</p>';
    else main = '<p class="sr-big">לא ירד גשם</p>';
  }
  return card(fDay(date), main);
}

function monthYearAnswer(M, m, year) {
  const y = m >= 9 ? year : year - 1, s = M.byYear.get(y);
  const title = `${MONTH_NAMES[m]} ${year}`;
  if (iso(year, m, 1) > M.today) return card(title, '<p class="sr-warn">החודש הזה עוד לא הגיע.</p>');
  if (!s) return card(title, '<p class="sr-warn">אין נתונים לחודש הזה. המדידות מתחילות בספטמבר 1950.</p>');
  const open = s.isCurrent && year === Number(M.today.slice(0, 4)) && m === Number(M.today.slice(5, 7));
  return card(title, noRainOr(s.mm[m], `<p class="sr-big">${mm(s.mm[m])}</p><p>${s.days[m]} ימי גשם${open ? ' עד עכשיו' : ''}.</p>`));
}

function monthAnswer(M, m) {
  return card(MONTH_NAMES[m], `<p>בממוצע יורדים ב${MONTH_NAMES[m]} ${mm(M.avgMonth[m])}.</p>
    <p class="sr-hint">רוצים שנה מסוימת? כתבו למשל "${MONTH_NAMES[m]} 2020".</p>`);
}

function seasonAnswer(M, y) {
  const s = M.byYear.get(y);
  if (!s) return card(`עונת <bdi>${y}-${String((y + 1) % 100).padStart(2, '0')}</bdi>`, y > M.cur ? '<p class="sr-warn">העונה הזו עוד לא התחילה.</p>' : '<p class="sr-warn">אין נתונים לעונה הזו. העונה הראשונה שנמדדה היא <bdi>1950-51</bdi>.</p>');
  return card(sName(s), `<p class="sr-big">${mm(s.total)}</p><p>${s.rainDays} ימי גשם${s.isCurrent ? ' עד עכשיו' : ''}.</p>${s.incomplete ? '<p class="sr-warn">בעונה הזו חסרים נתונים של חלק מחודשי החורף, ולכן הסכום חלקי.</p>' : ''}`);
}

function recordsAnswer(M, wet) {
  const sorted = M.complete.slice().sort((a, b) => (wet ? b.total - a.total : a.total - b.total)).slice(0, 3);
  return card(wet ? 'העונות הגשומות ביותר' : 'העונות השחונות ביותר', `<ol class="sr-list">${sorted.map((s) => `<li>${sName(s)}: ${mm(s.total)}</li>`).join('')}</ol>`);
}

function wettestDayAnswer(M) {
  const days = M.seasons.flatMap((s) => s.daily || []).filter((d) => d.accum === 1).sort((a, b) => b.mm - a.mm).slice(0, 3);
  return card('הימים הגשומים ביותר', `<ol class="sr-list">${days.map((d) => `<li>${fDate(d.date)}: ${mm(d.mm)}</li>`).join('')}</ol>`);
}

function averageAnswer(M) {
  return card('הממוצע', `<p>בממוצע יורדים במגן ${mm(M.avgTotal)} בעונה.</p>`);
}

// ------------------------------------------------------------------ parser
export function answer(M, raw) {
  const q = raw.trim().replace(/[״"]/g, '"').replace(/[׳']/g, "'").replace(/\s+/g, ' ');
  if (!q) return card('מה לחפש?', '<p>כתבו תאריך, חודש או עונה, או בחרו אחת השאלות המוכנות.</p>');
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

  // עונה: 2019-20 / 2019/20 / 2019-2020 (לפני התאריכים, כדי ש-2019-20 לא ייקרא כתאריך)
  let r = q.match(/(?<!\d)(19|20)(\d{2})\s*[-/–]\s*(\d{2}|\d{4})(?!\d)/);
  if (r) return seasonAnswer(M, +(r[1] + r[2]));
  // תאריך במספרים: 5.1.2020 / 5/1/89 / 5-1-2020 / 5 1 89 / 5.1 (בלי שנה = התאריך האחרון שכבר עבר)
  r = q.match(/(?<!\d)(\d{1,2})\s*[./-]\s*(\d{1,2})(?:\s*[./-]\s*(\d{4}|\d{2}))?(?!\d)/) || q.match(/^(\d{1,2}) (\d{1,2}) (\d{4}|\d{2})$/);
  if (r && !(!r[3] && +r[2] > 12)) { // 9.89 = חודש ושנה, לא תאריך
    const d = +r[1], m = +r[2];
    let y = r[3] ? fullYear(+r[3]) : +T.slice(0, 4);
    if (!r[3] && iso(y, m, d) > T) y -= 1;
    const s = iso(y, m, d);
    if (validDate(s)) return dayAnswer(M, s);
    return card('התאריך לא תקין', `<p class="sr-warn">אין תאריך כזה: <bdi>${r[0]}</bdi>. כתבו יום, חודש ושנה, למשל <bdi>8.9.1989</bdi> או <bdi>8.9.89</bdi>.</p>`);
  }
  // חודש ושנה במספרים: 1.2020 / 9.89 / 9/1989
  r = q.match(/(?<!\d)(\d{1,2})\s*[./-]\s*(\d{4}|\d{2})(?!\d)/);
  if (r && +r[1] >= 1 && +r[1] <= 12) return monthYearAnswer(M, +r[1], fullYear(+r[2]));
  // עונה: 2019-20 / 2019/20 / 2019-2020
  const m = findMonth(q);
  // שנה: 4 ספרות, או 2 ספרות ליד שם חודש ("ספטמבר 89")
  let year = q.match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/);
  if (!year && m) {
    const nums = q.match(/(?<!\d)\d{1,2}(?!\d)/g) || [];
    // "5 בינואר 20": שני מספרים = יום ושנה. "ספטמבר 89": מספר גדול מ-31 = שנה
    const y2 = nums.length >= 2 ? nums.at(-1) : nums.find((x) => +x > 31);
    if (y2) { year = [y2, String(fullYear(+y2))]; year.index = q.lastIndexOf(y2); }
  }
  // תאריך במילים: 5 בינואר 2020
  r = m && q.match(/(?<!\d)(\d{1,2})(?!\d)/);
  if (m && r && +r[1] <= 31 && !(year && r.index >= year.index && r.index < year.index + year[0].length)) {
    let y = year ? +year[1] : +T.slice(0, 4);
    if (!year && iso(y, m, +r[1]) > T) y -= 1;
    const s = iso(y, m, +r[1]);
    if (validDate(s)) return dayAnswer(M, s);
    return card('התאריך לא תקין', `<p class="sr-warn">אין תאריך כזה: ${r[1]} ב${MONTH_NAMES[m]}.</p>`);
  }
  if (m && year) return monthYearAnswer(M, m, +year[1]);
  if (m) return monthAnswer(M, m);
  if (year) {
    const y = +year[1];
    return `<p class="sr-hint">עונת גשם עוברת על שתי שנים, אז הנה שתיהן:</p>${seasonAnswer(M, y - 1)}${seasonAnswer(M, y)}`;
  }
  return card('לא הבנתי את החיפוש', `<p class="sr-warn">לא מצאתי תשובה ל"${q.replace(/[<>&"]/g, '')}". החיפוש מבין תאריכים, חודשים ועונות. נסו למשל:</p>
    <ul class="sr-list"><li>תאריך: <b>5.1.2020</b>, <b>5.1.20</b> או <b>5 בינואר 2020</b></li><li>חודש: <b>ינואר 2020</b> או רק <b>ינואר</b></li>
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
