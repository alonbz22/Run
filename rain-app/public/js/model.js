// חישובי סטטיסטיקה — פונקציות טהורות, ללא DOM (נבדקות ב-test/model.test.mjs)

export const SEASON_MONTHS = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8];
export const RAIN_MONTHS = [9, 10, 11, 12, 1, 2, 3, 4, 5];
export const MONTH_NAMES = { 9: 'ספטמבר', 10: 'אוקטובר', 11: 'נובמבר', 12: 'דצמבר', 1: 'ינואר', 2: 'פברואר', 3: 'מרץ', 4: 'אפריל', 5: 'מאי', 6: 'יוני', 7: 'יולי', 8: 'אוגוסט' };
export const MONTH_SHORT = { 9: 'ספט׳', 10: 'אוק׳', 11: 'נוב׳', 12: 'דצמ׳', 1: 'ינו׳', 2: 'פבר׳', 3: 'מרץ', 4: 'אפר׳', 5: 'מאי', 6: 'יוני', 7: 'יולי', 8: 'אוג׳' };
export const SIGNIFICANT_MM = 20; // "גשם משמעותי" = מצטבר עונתי של 20 מ"מ

// לוח שנה "מנורמל" לעונה (ללא 29 בפברואר), כדי שאפשר יהיה להשוות שנים זו לזו לפי יום בעונה
const MLEN = { 9: 30, 10: 31, 11: 30, 12: 31, 1: 31, 2: 28, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31 };
export const MSTART = {};
{ let acc = 0; for (const m of SEASON_MONTHS) { MSTART[m] = acc; acc += MLEN[m]; } }
export const SEASON_DAYS = 365;
export const monthEndIdx = (m) => MSTART[m] + MLEN[m] - 1;
export const refIdx = (m, d) => MSTART[m] + Math.min(d, MLEN[m]) - 1;
export function idxOfDate(iso) { return refIdx(Number(iso.slice(5, 7)), Number(iso.slice(8, 10))); }
export function seasonOf(iso) { const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)); return m >= 9 ? y : y - 1; }
export function idxToMonthDay(idx) {
  for (const m of SEASON_MONTHS) if (idx <= monthEndIdx(m)) return { m, d: idx - MSTART[m] + 1 };
  return { m: 8, d: 31 };
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export function daysBetween(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5); }
const r1 = (x) => Math.round(x * 10) / 10;
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
/** אחוזון (אינטרפולציה לינארית), p בין 0 ל-1 */
export function quantile(arr, p) {
  const a = arr.filter((v) => v != null).sort((x, y) => x - y);
  if (!a.length) return null;
  const k = (a.length - 1) * p, lo = Math.floor(k), hi = Math.ceil(k);
  return a[lo] + (a[hi] - a[lo]) * (k - lo);
}

/** בונה את המודל המלא מתשובת /api/data */
export function buildModel(api) {
  const cur = api.currentSeason;
  const today = api.today;
  const byYear = new Map();
  for (const s of api.seasons) {
    const mm = {}, days = {};
    for (const m of SEASON_MONTHS) { mm[m] = s.mm[m] ?? 0; days[m] = s.days[m] ?? 0; }
    byYear.set(s.y, { y: s.y, label: s.label, mm, days, maxMm: s.maxMm, maxDate: s.maxDate, daily: null });
  }
  // נתונים יומיים: הם הקובעים לעונה שלהם (הסיכומים החודשיים מחושבים מהם)
  const dailyBySeason = new Map();
  for (const [date, mm, note, accum] of api.daily) {
    const y = seasonOf(date);
    if (!dailyBySeason.has(y)) dailyBySeason.set(y, []);
    dailyBySeason.get(y).push({ date, mm, note: note || null, accum: accum > 1 ? accum : 1 });
  }
  for (let y = api.firstDailySeason; y <= cur; y++) if (!dailyBySeason.has(y)) dailyBySeason.set(y, []);
  for (const [y, list] of dailyBySeason) {
    const mm = {}, days = {};
    for (const m of SEASON_MONTHS) { mm[m] = 0; days[m] = 0; }
    let max = null;
    for (const d of list) {
      const m = Number(d.date.slice(5, 7));
      mm[m] = r1(mm[m] + d.mm); days[m] += 1;
      if (d.accum === 1 && (!max || d.mm > max.mm)) max = d; // מדידה מצטברת של כמה ימים לא נחשבת "יום"
    }
    byYear.set(y, { y, label: api.labels?.[y] || byYear.get(y)?.label || String(y), mm, days, maxMm: max?.mm ?? null, maxDate: max?.date ?? null, daily: list });
  }
  const seasons = [...byYear.values()].sort((a, b) => a.y - b.y);
  for (const s of seasons) {
    s.total = r1(SEASON_MONTHS.reduce((a, m) => a + s.mm[m], 0));
    s.rainDays = SEASON_MONTHS.reduce((a, m) => a + s.days[m], 0);
    s.isCurrent = s.y === cur;
    // עונה עם שני חודשי חורף (דצמבר–מרץ) ריקים בקובץ ההיסטורי = כנראה חסרים נתונים, ולא "אפס גשם"
    s.incomplete = !s.daily && [12, 1, 2, 3].filter((m) => !s.mm[m] && !s.days[m]).length >= 2;
    s.complete = s.y < cur && !s.incomplete;
    s.years = `${s.y}-${String((s.y + 1) % 100).padStart(2, '0')}`;
    s.cum = cumSeries(s, s.isCurrent ? idxOfDate(today) : SEASON_DAYS - 1);
  }
  const complete = seasons.filter((s) => s.complete);
  const current = byYear.get(cur);

  // ממוצעים רב-שנתיים (כל העונות שהסתיימו)
  const avgTotal = mean(complete.map((s) => s.total));
  const avgMonth = {}, avgDays = {};
  for (const m of SEASON_MONTHS) { avgMonth[m] = mean(complete.map((s) => s.mm[m])); avgDays[m] = mean(complete.map((s) => s.days[m])); }
  const avgCum = new Array(SEASON_DAYS).fill(0).map((_, i) => mean(complete.map((s) => s.cum[i])));
  const avgRainDays = mean(complete.map((s) => s.rainDays));
  // טווח "רגיל": חצי מהעונות נמצאות בין האחוזון ה-25 ל-75; חציון = העונה "הטיפוסית"
  const p25Cum = new Array(SEASON_DAYS).fill(0).map((_, i) => quantile(complete.map((s) => s.cum[i]), 0.25));
  const p75Cum = new Array(SEASON_DAYS).fill(0).map((_, i) => quantile(complete.map((s) => s.cum[i]), 0.75));
  const medianTotal = quantile(complete.map((s) => s.total), 0.5);
  const lastReading = [api.lastReading, current?.daily?.at(-1)?.date].filter(Boolean).sort().at(-1) || null;

  return { api, today, lastReading, cur, todayIdx: idxOfDate(today), seasons, byYear, complete, current, avgTotal, medianTotal, avgMonth, avgDays, avgCum, p25Cum, p75Cum, avgRainDays, normals: api.normals };
}

/** מצטבר יומי לעונה (מערך של 365 ערכים). חודשי ← אינטרפולציה לינארית בין סופי חודשים. */
export function cumSeries(s, lastIdx = SEASON_DAYS - 1) {
  const out = new Array(SEASON_DAYS).fill(null);
  if (s.daily) {
    const add = new Array(SEASON_DAYS).fill(0);
    for (const d of s.daily) add[idxOfDate(d.date)] += d.mm;
    let acc = 0;
    for (let i = 0; i <= lastIdx; i++) { acc += add[i]; out[i] = r1(acc); }
    return out;
  }
  let prevX = -1, prevY = 0;
  for (const m of SEASON_MONTHS) {
    const x = monthEndIdx(m), y = prevY + s.mm[m];
    for (let i = prevX + 1; i <= x; i++) out[i] = prevY + ((y - prevY) * (i - prevX)) / (x - prevX);
    prevX = x; prevY = y;
  }
  return out;
}

/** ממוצע רשמי 1961-2010 (מצטבר לסוף כל עשרת ימים) כסדרה יומית */
export function normalSeries(dekadCum) {
  if (!dekadCum || dekadCum.length < 27) return null;
  const knots = [[-1, 0]];
  RAIN_MONTHS.forEach((m, k) => {
    knots.push([MSTART[m] + 9, dekadCum[k * 3]], [MSTART[m] + 19, dekadCum[k * 3 + 1]], [monthEndIdx(m), dekadCum[k * 3 + 2]]);
  });
  const out = new Array(SEASON_DAYS).fill(null);
  for (let k = 1; k < knots.length; k++) {
    const [x0, y0] = knots[k - 1], [x1, y1] = knots[k];
    for (let i = x0 + 1; i <= x1; i++) out[i] = y0 + ((y1 - y0) * (i - x0)) / (x1 - x0);
  }
  for (let i = 0; i < SEASON_DAYS; i++) if (out[i] === null) out[i] = out[i - 1];
  return out;
}

/** כרטיסי הסיכום הראשיים */
export function summary(M) {
  const c = M.current;
  const t = M.todayIdx;
  const total = c.total;
  const avgToDate = M.avgCum[t];
  const daily = c.daily || [];
  const last = daily.length ? daily[daily.length - 1] : null;
  // ימי גשם ממוצעים עד היום: חודשים שלמים + חלק יחסי מהחודש הנוכחי
  const { m: tm, d: td } = idxToMonthDay(t);
  let avgDaysToDate = 0;
  for (const m of SEASON_MONTHS) { if (m === tm) { avgDaysToDate += (M.avgDays[m] * td) / (monthEndIdx(m) - MSTART[m] + 1); break; } avgDaysToDate += M.avgDays[m]; }
  // אחוזון: כמה מהעונות הקודמות היו יבשות יותר עד אותו תאריך (החציון עמיד יותר לשנים חריגות)
  const toDate = M.complete.map((s) => s.cum[t]).filter((v) => v != null);
  const drierThan = toDate.filter((v) => v < total - 1e-9).length;
  const percentile = toDate.length ? Math.round((100 * drierThan) / toDate.length) : null;
  const medianToDate = quantile(toDate, 0.5);
  // תחזית "אנלוגית": מבין העונות שהיו גשומות לפחות כמו העונה עד התאריך הזה — כמה הסתיימו מעל הממוצע
  const similar = M.complete.filter((s) => s.cum[t] >= total - 1e-9);
  const similarAbove = similar.filter((s) => s.total >= M.avgTotal).length;
  const restAvg = mean(M.complete.map((s) => s.total - (s.cum[t] ?? 0)));
  return {
    total,
    percentile,
    drierThan,
    nSeasons: toDate.length,
    medianToDate,
    similar: similar.length,
    similarAbove,
    restAvg,
    avgTotal: M.avgTotal,
    pctOfSeason: M.avgTotal ? (100 * total) / M.avgTotal : 0,
    avgToDate,
    diffToDate: total - avgToDate,
    pctToDate: avgToDate ? (100 * total) / avgToDate : null,
    rainDays: c.rainDays,
    avgDaysToDate,
    avgRainDays: M.avgRainDays,
    last,
    daysSinceLast: last ? daysBetween(last.date, M.today) : null,
  };
}

/** "נתונים מעניינים" */
export function facts(M) {
  const c = M.current, t = M.todayIdx;
  const out = {};

  // היום הגשום ביותר בהיסטוריה (לכל עונה נשמר היום הגשום שלה)
  const withMax = M.seasons.filter((s) => s.maxMm != null && !s.incomplete);
  const rec = withMax.reduce((a, b) => (b.maxMm > a.maxMm ? b : a), withMax[0]);
  out.recordDay = rec ? { mm: rec.maxMm, date: rec.maxDate, label: rec.label, y: rec.y } : null;
  out.seasonMaxDay = c.maxMm != null ? { mm: c.maxMm, date: c.maxDate } : null;
  if (out.seasonMaxDay) {
    const others = withMax.filter((s) => s.y !== c.y).map((s) => s.maxMm);
    out.seasonMaxDay.rank = 1 + others.filter((v) => v > c.maxMm).length;
    out.seasonMaxDay.of = others.length + 1;
  }
  out.avgMaxDay = mean(M.complete.filter((s) => s.maxMm != null).map((s) => s.maxMm));

  // התחלת הגשם המשמעותי (מצטבר 20 מ"מ). בהיסטוריה — ברמת חודש (אין נתונים יומיים)
  const crossMonth = (s) => { let acc = 0; for (const m of SEASON_MONTHS) { acc += s.mm[m]; if (acc >= SIGNIFICANT_MM) return m; } return null; };
  const dist = {};
  let n = 0;
  for (const s of M.complete) { const m = crossMonth(s); const k = m ?? 'never'; dist[k] = (dist[k] || 0) + 1; n++; }
  let curDate = null;
  if (c.daily) { let acc = 0; for (const d of c.daily) { acc += d.mm; if (acc >= SIGNIFICANT_MM) { curDate = d.date; break; } } }
  const curMonth = curDate ? Number(curDate.slice(5, 7)) : null;
  const order = (m) => (m == null ? 99 : SEASON_MONTHS.indexOf(m));
  const laterThan = curMonth ? M.complete.filter((s) => order(crossMonth(s)) > order(curMonth)).length : null;
  const sameMonth = curMonth ? M.complete.filter((s) => crossMonth(s) === curMonth).length : null;
  // אם עוד לא הגיע — כמה שנים כבר עברו את הסף עד סוף החודש הקודם
  const { m: tm } = idxToMonthDay(t);
  const alreadyByNow = M.complete.filter((s) => order(crossMonth(s)) < order(tm)).length;
  out.significant = { date: curDate, month: curMonth, dist, n, laterThan, sameMonth, alreadyByNow, todayMonth: tm, firstRain: c.daily?.[0] || null };

  // רצף הימים היבשים הארוך ביותר העונה (מהגשם הראשון ועד היום)
  out.dry = drySpell(c.daily || [], M.today);

  // השוואה לאותו תאריך בשנה שעברה
  const prev = M.byYear.get(M.cur - 1);
  if (prev) out.lastYear = { label: prev.label, years: prev.years, y: prev.y, toDate: prev.cum[t], total: prev.total, estimated: !prev.daily, now: c.total };

  // דירוג העונה עד היום בין כל השנים (לפי מצטבר לאותו יום — משוער לשנים עם נתונים חודשיים)
  const vals = M.complete.map((s) => ({ s, v: s.cum[t] }));
  out.rankToDate = { rank: 1 + vals.filter((x) => x.v > c.total + 1e-9).length, of: vals.length + 1 };

  // שיאים
  const byTotal = [...M.complete].sort((a, b) => b.total - a.total);
  out.wettest = byTotal.slice(0, 5);
  out.driest = byTotal.slice(-5).reverse();
  out.mostDays = [...M.complete].sort((a, b) => b.rainDays - a.rainDays)[0];
  let wm = null;
  for (const s of M.seasons.filter((x) => !x.incomplete)) for (const m of SEASON_MONTHS) if (!wm || s.mm[m] > wm.mm) wm = { mm: s.mm[m], m, s };
  out.wettestMonth = wm;

  // רצף עונות מתחת לממוצע / מעליו (העונות האחרונות שהסתיימו)
  let run = 0; const lastC = M.complete.at(-1);
  const below = lastC && lastC.total < M.avgTotal;
  for (let i = M.complete.length - 1; i >= 0; i--) { if ((M.complete[i].total < M.avgTotal) === below) run++; else break; }
  out.run = { len: run, below };
  out.incomplete = M.seasons.filter((s) => s.incomplete);
  return out;
}

export function drySpell(daily, today) {
  if (!daily.length) return null;
  let best = { len: 0, from: null, to: null };
  for (let i = 1; i < daily.length; i++) {
    const gap = daysBetween(daily[i - 1].date, daily[i].date) - 1;
    if (gap > best.len) best = { len: gap, from: addDays(daily[i - 1].date, 1), to: addDays(daily[i].date, -1) };
  }
  const lastDate = daily[daily.length - 1].date;
  const ongoing = daysBetween(lastDate, today);
  if (ongoing > best.len) best = { len: ongoing, from: addDays(lastDate, 1), to: today, ongoing: true };
  return { ...best, current: ongoing };
}

/** סיווג עונה שלמה לפי חמישונים של כל העונות: שחונה מאוד … גשומה מאוד */
export function seasonCategory(M, total) {
  const v = M.complete.map((s) => s.total);
  const q = [0.2, 0.4, 0.6, 0.8].map((p) => quantile(v, p));
  const names = ['שחונה מאוד', 'שחונה', 'רגילה', 'גשומה', 'גשומה מאוד'];
  const i = q.filter((x) => total > x).length;
  return { i, name: names[i] };
}

/** מגמה ארוכת טווח: ממוצע נע של 10 שנים (רק כשיש 10 עונות מלאות) וממוצעים לפי עשור */
export function trend(M) {
  const list = M.complete;
  const ma = list.map((s, i) => (i >= 9 ? mean(list.slice(i - 9, i + 1).map((x) => x.total)) : null));
  const decades = new Map();
  for (const s of list) { const d = Math.floor(s.y / 10) * 10; if (!decades.has(d)) decades.set(d, []); decades.get(d).push(s.total); }
  return { ma, decades: [...decades.entries()].map(([d, v]) => ({ decade: d, avg: mean(v), n: v.length })) };
}

// =====================================================================
// סטטיסטיקות שמתאפשרות בזכות נתונים יומיים (מ-2013-14 והלאה)
// =====================================================================
export const BUCKETS = [
  { min: 0, max: 1, label: 'עד 1' },
  { min: 1, max: 5, label: '1 עד 5' },
  { min: 5, max: 10, label: '5 עד 10' },
  { min: 10, max: 20, label: '10 עד 20' },
  { min: 20, max: 40, label: '20 עד 40' },
  { min: 40, max: Infinity, label: 'מעל 40' },
];
const bucketOf = (mm) => { const i = BUCKETS.findIndex((b) => mm < b.max); return i < 0 ? BUCKETS.length - 1 : i; };

/** הרצף היבש הארוך ביותר בלב החורף (1 בנובמבר – 31 במרץ), בין ימי גשם */
export function longestGap(daily, season) {
  const y = season ?? seasonOf(daily[0]?.date || '2000-10-01');
  const winStart = `${y}-11-01`, winEnd = `${y + 1}-03-31`;
  let best = { len: 0, from: null, to: null };
  for (let i = 1; i < daily.length; i++) {
    let from = addDays(daily[i - 1].date, 1), to = addDays(daily[i].date, -1);
    if (to < winStart || from > winEnd) continue;
    if (from < winStart) from = winStart;
    if (to > winEnd) to = winEnd;
    const len = daysBetween(from, to) + 1;
    if (len > best.len) best = { len, from, to };
  }
  return best;
}
/** התאריך שבו המצטבר העונתי עבר סף מסוים */
export function crossDate(daily, threshold) {
  let acc = 0;
  for (const d of daily) { acc += d.mm; if (acc >= threshold - 1e-9) return d.date; }
  return null;
}
/** ממוצע של ימים-בעונה → תווית "D בחודש" */
export function avgIdxLabel(idxs) {
  if (!idxs.length) return null;
  const { m, d } = idxToMonthDay(Math.round(mean(idxs)));
  return { m, d, idx: Math.round(mean(idxs)) };
}

export function dailyStats(M) {
  const c = M.current;
  const past = M.complete.filter((s) => s.daily && s.daily.length);
  if (!past.length) return null;
  const out = { n: past.length, from: past[0], to: past[past.length - 1] };

  // הימים הגשומים ביותר ברשומה היומית
  const all = past.concat(c.daily ? [c] : []).flatMap((s) => s.daily.map((d) => ({ ...d, s })));
  out.topDays = all.filter((d) => d.accum === 1).sort((a, b) => b.mm - a.mm).slice(0, 5);
  out.recordDaily = out.topDays[0] || null;

  // תחילת העונה: הגשם הראשון וחציית 20 מ"מ
  const rows = past.map((s) => ({ s, first: s.daily[0]?.date || null, sig: crossDate(s.daily, SIGNIFICANT_MM), last: s.daily[s.daily.length - 1]?.date || null, gap: longestGap(s.daily, s.y) }));
  out.rows = rows;
  out.avgFirst = avgIdxLabel(rows.filter((r) => r.first).map((r) => idxOfDate(r.first)));
  out.avgSig = avgIdxLabel(rows.filter((r) => r.sig).map((r) => idxOfDate(r.sig)));
  out.avgLast = avgIdxLabel(rows.filter((r) => r.last).map((r) => idxOfDate(r.last)));
  const curSig = c.daily ? crossDate(c.daily, SIGNIFICANT_MM) : null;
  out.curSig = curSig;
  if (curSig) out.sigEarlierThan = rows.filter((r) => !r.sig || idxOfDate(r.sig) > idxOfDate(curSig)).length;

  // רצפים יבשים באמצע החורף
  out.avgGap = mean(rows.map((r) => r.gap.len));
  out.recordGap = rows.reduce((a, b) => (b.gap.len > a.gap.len ? b : a), rows[0]);
  out.curGap = c.daily?.length ? longestGap(c.daily, c.y) : null;

  // התפלגות עוצמות: כמה ימי גשם בכל טווח, העונה מול ממוצע עונה
  const count = (daily) => { const a = BUCKETS.map(() => 0); for (const d of daily) if (d.accum === 1) a[bucketOf(d.mm)]++; return a; };
  // ההשוואה היא עד אותו יום בעונה, כדי שעונה שעוד לא הסתיימה לא תיראה "קטנה"
  const toDate = (daily) => daily.filter((d) => idxOfDate(d.date) <= M.todayIdx);
  const perSeason = past.map((s) => count(toDate(s.daily)));
  out.bucketsAvg = BUCKETS.map((_, i) => mean(perSeason.map((x) => x[i])));
  out.bucketsCur = count(c.daily || []);
  const heavyShare = (daily) => { const t = daily.reduce((a, b) => a + b.mm, 0); return t ? (100 * daily.filter((d) => d.mm >= 20).reduce((a, b) => a + b.mm, 0)) / t : 0; };
  out.heavyShareAvg = mean(past.map((s) => heavyShare(toDate(s.daily))));
  out.heavyShareCur = heavyShare(c.daily || []);

  // היום בהיסטוריה: מה ירד בתאריך הזה בשנים הקודמות
  const md = M.today.slice(5);
  const hits = past.map((s) => {
    const y = Number(md.slice(0, 2)) >= 9 ? s.y : s.y + 1;
    const hit = s.daily.find((d) => d.date === `${y}-${md}`);
    return { s, y, mm: hit?.mm || 0 };
  });
  out.onThisDay = { rainy: hits.filter((h) => h.mm > 0), n: hits.length, max: hits.reduce((a, b) => (b.mm > a.mm ? b : a), hits[0]) };

  // השבוע הקרוב בשנים קודמות: ממוצע הגשם ב-7 הימים הבאים
  const t = M.todayIdx;
  out.nextWeekAvg = mean(past.map((s) => (s.cum[Math.min(t + 7, SEASON_DAYS - 1)] ?? 0) - (s.cum[t] ?? 0)));
  out.nextWeekRainyYears = past.filter((s) => (s.cum[Math.min(t + 7, SEASON_DAYS - 1)] ?? 0) - (s.cum[t] ?? 0) > 0).length;
  return out;
}
