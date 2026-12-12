#!/usr/bin/env node
// טעינה חד-פעמית: קורא את שני קבצי האקסל, מנקה את הנתונים ומייצר קובץ SQL למסד הנתונים.
//
// שימוש:
//   node scripts/import-excel.mjs --history "טבלת_גשם_רב_שנתית.xls" --current "rain_144800_2027.xlsx"
// אפשרויות:
//   --out data/seed.sql      קובץ ה-SQL שייווצר (ברירת מחדל)
//   --overwrite-daily        לדרוס מדידות יומיות שכבר קיימות במסד (ברירת מחדל: לא לדרוס הזנות של המודד)
//
// התוצרים: data/seed.sql (להרצה עם wrangler), data/clean.json (הנתונים הנקיים), data/import-report.txt (דוח בדיקות).

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { hebrewYearLabel } from '../src/hebrew.js';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const historyFile = opt('--history');
const currentFile = opt('--current');
const outFile = opt('--out') || 'data/seed.sql';
const overwriteDaily = args.includes('--overwrite-daily');
if (!historyFile || !currentFile) {
  console.error('שימוש: node scripts/import-excel.mjs --history <קובץ רב-שנתי.xls> --current <קובץ השנה.xlsx>');
  process.exit(1);
}

const MONTHS = { 'ספטמבר': 9, 'אוקטובר': 10, 'נובמבר': 11, 'דצמבר': 12, 'ינואר': 1, 'פברואר': 2, 'מרץ': 3, 'אפריל': 4, 'מאי': 5, 'יוני': 6, 'יולי': 7, 'אוגוסט': 8 };
const warnings = [];
const info = [];
const warn = (m) => warnings.push(m);

const norm = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);
const round1 = (x) => Math.round(x * 10) / 10;
function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim().replace(',', '.');
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function cell(ws, r, c) {
  const x = ws[XLSX.utils.encode_cell({ r, c })];
  return x ? norm(x.v) : null;
}
function range(ws) { return XLSX.utils.decode_range(ws['!ref']); }
const calYear = (season, month) => (month >= 9 ? season : season + 1);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// =====================================================================
// 1) הקובץ הרב-שנתי
// =====================================================================
const hwb = XLSX.readFile(historyFile, { cellFormula: false });
const hws = hwb.Sheets[hwb.SheetNames[0]];
const hr = range(hws);

// איתור שורת הכותרת עם שמות החודשים
let headerRow = -1;
const monthCol = {};
let totalCol = -1, maxDayCol = -1;
for (let r = hr.s.r; r <= Math.min(hr.e.r, 15) && headerRow < 0; r++) {
  for (let c = hr.s.c; c <= hr.e.c; c++) {
    const v = cell(hws, r, c);
    if (typeof v === 'string' && MONTHS[v] === 9) { headerRow = r; break; }
  }
}
if (headerRow < 0) throw new Error('לא נמצאה שורת כותרת עם שמות החודשים בקובץ הרב-שנתי');
for (let c = hr.s.c; c <= hr.e.c; c++) {
  const v = cell(hws, headerRow, c);
  if (typeof v !== 'string') continue;
  if (MONTHS[v]) monthCol[MONTHS[v]] = c;
  else if (v.includes('סה"כ שנתי')) totalCol = c;
  else if (v.includes('היום הגשום')) maxDayCol = c;
}
info.push(`קובץ רב-שנתי: גיליון "${hwb.SheetNames[0]}", חודשים: ${Object.keys(monthCol).length}, עמודת סה"כ: ${totalCol}, עמודת יום גשום: ${maxDayCol}`);

// עמודת השנה = עמודה שבה יש מספר 1900-2100 בשורות הנתונים
let yearCol = -1, labelCol = -1;
for (let c = hr.s.c; c < monthCol[9]; c++) {
  let hits = 0;
  for (let r = headerRow + 2; r <= hr.e.r; r++) { const n = toNum(cell(hws, r, c)); if (n && n >= 1900 && n <= 2100) hits++; }
  if (hits > 10) { yearCol = c; break; }
}
for (let c = hr.s.c; c < yearCol; c++) {
  for (let r = headerRow + 2; r <= headerRow + 6; r++) { const v = cell(hws, r, c); if (typeof v === 'string' && /תש/.test(v)) labelCol = c; }
}
if (yearCol < 0) throw new Error('לא נמצאה עמודת שנה בקובץ הרב-שנתי');

const seasons = []; // {start_year,label,months:{m:{mm,days}},max_day_mm,max_day_date,file_total}
for (let r = headerRow + 2; r <= hr.e.r; r++) {
  const y = toNum(cell(hws, r, yearCol));
  if (!y || y < 1900 || y > 2100) continue;
  const season = Math.round(y);
  const fileLabel = labelCol >= 0 ? String(cell(hws, r, labelCol) || '') : '';
  const label = hebrewYearLabel(season);
  const fileHeb = (fileLabel.match(/[א-ת'"״׳]+/g) || []).join('').replace(/['׳]/g, '"').replace(/״/g, '"');
  if (fileHeb && fileHeb.replace(/"/g, '') !== label.replace(/"/g, '')) warn(`עונה ${season}: השם העברי בקובץ "${fileLabel}" שונה מהמחושב "${label}" — נשמר המחושב`);

  const months = {};
  let anyValue = false;
  for (const [mStr, c] of Object.entries(monthCol)) {
    const m = Number(mStr);
    let mm = toNum(cell(hws, r, c));
    let days = toNum(cell(hws, r, c + 1));
    if (mm !== null || days !== null) anyValue = true;
    if (mm !== null && mm < 0) { warn(`עונה ${season} חודש ${m}: כמות שלילית ${mm} — נרשם 0`); mm = 0; }
    mm = mm === null ? 0 : round1(mm);
    days = days === null ? 0 : Math.round(days);
    if (mm > 0 && days === 0) warn(`עונה ${season} חודש ${m}: ${mm} מ"מ אבל 0 ימי גשם בקובץ`);
    if (mm === 0 && days > 0) warn(`עונה ${season} חודש ${m}: ${days} ימי גשם אבל 0 מ"מ בקובץ`);
    months[m] = { mm, days };
  }
  if (!anyValue) { info.push(`עונה ${season}: שורה ריקה — דילוג`); continue; }

  const sum = round1(Object.values(months).reduce((a, b) => a + b.mm, 0));
  const fileTotal = totalCol >= 0 ? toNum(cell(hws, r, totalCol)) : null;
  if (fileTotal !== null && Math.abs(round1(fileTotal) - sum) > 0.15) warn(`עונה ${season}: הסה"כ בקובץ ${round1(fileTotal)} שונה מסכום החודשים ${sum} — נשמר סכום החודשים`);

  // היום הגשום בעונה
  let max_day_mm = null, max_day_date = null;
  if (maxDayCol >= 0) {
    max_day_mm = toNum(cell(hws, r, maxDayCol));
    const rawDate = cell(hws, r, maxDayCol + 1);
    if (max_day_mm !== null && rawDate !== null) {
      const parts = String(rawDate).trim().split(/[./\-]/).map((p) => p.trim()).filter(Boolean);
      const d = Number(parts[0]), m = Number(parts[1]);
      if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
        const y2 = calYear(season, m); // השנה נגזרת מהעונה ומהחודש — מתקן שגיאות הקלדה של שנה
        if (parts[2] && Number(parts[2]) % 100 !== y2 % 100) warn(`עונה ${season}: תאריך היום הגשום "${rawDate}" — השנה תוקנה ל-${y2}`);
        if (d > daysIn(y2, m)) warn(`עונה ${season}: תאריך לא תקין "${rawDate}" — התאריך לא נשמר`);
        else max_day_date = iso(y2, m, d);
        if (months[m] && max_day_mm > months[m].mm + 0.05) warn(`עונה ${season}: היום הגשום (${max_day_mm} מ"מ ב-${rawDate}) גדול מסך החודש (${months[m].mm}) — כדאי לבדוק`);
      } else warn(`עונה ${season}: לא הצלחתי לפענח את התאריך "${rawDate}"`);
    }
    if (max_day_mm !== null) max_day_mm = round1(max_day_mm);
  }
  seasons.push({ start_year: season, label, months, max_day_mm, max_day_date, file_total: fileTotal });
}
info.push(`נקראו ${seasons.length} עונות: ${seasons[0]?.start_year}–${seasons.at(-1)?.start_year}`);

// =====================================================================
// 2) קובץ השנה הנוכחית (מדידות יומיות)
// =====================================================================
const cwb = XLSX.readFile(currentFile, { cellFormula: false });
let currentSeason = null, stationName = null, stationNumber = null;
const expl = cwb.Sheets['הסבר'];
if (expl) {
  const er = range(expl);
  for (let r = er.s.r; r <= er.e.r; r++) for (let c = er.s.c; c <= er.e.c; c++) {
    const v = cell(expl, r, c);
    if (typeof v !== 'string') continue;
    if (v.includes('שנה (בתחילת העונה)')) currentSeason = toNum(cell(expl, r, c + 1));
    if (v.includes('שם התחנה')) stationName = cell(expl, r, c + 1);
    if (v.includes("מס' תחנה")) stationNumber = cell(expl, r, c + 1);
  }
}
if (!currentSeason) {
  const m = path.basename(currentFile).match(/(20\d\d)/);
  if (m) currentSeason = Number(m[1]) - 1;
  warn(`לא נמצאה "שנה בתחילת העונה" בגיליון הסבר — הוסקה מהשם: ${currentSeason}`);
}
info.push(`קובץ השנה: עונה ${currentSeason}-${String(currentSeason + 1).slice(2)} (${hebrewYearLabel(currentSeason)}), תחנה ${stationName} ${stationNumber}`);

const daily = []; // {date, mm, note}
let zeros = 0;
for (const sheetName of cwb.SheetNames) {
  const m = MONTHS[sheetName.trim()];
  if (!m) continue;
  const ws = cwb.Sheets[sheetName];
  const y = calYear(currentSeason, m);
  // עמודות "יום" — מספרים 1..31 בשורות הטבלה; הכמות בעמודה שלידן, ההערות 3 עמודות אחריה
  const r0 = range(ws);
  for (let r = 1; r <= Math.min(r0.e.r, 14); r++) {
    for (let c = 0; c <= Math.min(r0.e.c, 16); c++) {
      if (cell(ws, 1, c) !== 'יום') continue;
      const d = toNum(cell(ws, r, c));
      if (!d || d < 1 || d > 31 || !Number.isInteger(d)) continue;
      const raw = cell(ws, r, c + 1);
      if (raw === null) continue;
      const mm = toNum(raw);
      if (mm === null) { warn(`${sheetName} ${d}: ערך לא מספרי "${raw}" — דילוג`); continue; }
      if (d > daysIn(y, m)) { warn(`${sheetName} ${d}: תאריך לא קיים (${y}) — דילוג`); continue; }
      if (mm < 0) { warn(`${sheetName} ${d}: כמות שלילית ${mm} — דילוג`); continue; }
      if (mm === 0) { zeros++; continue; }
      const noteParts = [cell(ws, r, c + 2), cell(ws, r, c + 4)].filter((x) => x !== null && String(x).trim() !== '');
      daily.push({ date: iso(y, m, d), mm: round1(mm), note: noteParts.length ? noteParts.join(' · ') : null });
    }
  }
}
daily.sort((a, b) => a.date.localeCompare(b.date));
info.push(`נקראו ${daily.length} ימי גשם מקובץ השנה${zeros ? ` (${zeros} תאים עם 0 דולגו)` : ''}`);

// בדיקה מול השורה של העונה הנוכחית בקובץ הרב-שנתי
const histCur = seasons.find((s) => s.start_year === currentSeason);
if (histCur) {
  for (const [mStr, v] of Object.entries(histCur.months)) {
    const m = Number(mStr);
    const dm = daily.filter((x) => Number(x.date.slice(5, 7)) === m);
    const dSum = round1(dm.reduce((a, b) => a + b.mm, 0));
    if (v.mm > 0 && Math.abs(dSum - v.mm) > 0.05) warn(`עונה ${currentSeason} חודש ${m}: בטבלה הרב-שנתית ${v.mm} מ"מ, בקובץ היומי ${dSum} — המסד משתמש בנתונים היומיים`);
    else if (v.mm > 0) info.push(`בדיקה: חודש ${m} תואם בין שני הקבצים (${v.mm} מ"מ, ${dm.length} ימים)`);
  }
}
// העונה הנוכחית נשמרת רק כנתונים יומיים (הסיכומים החודשיים מחושבים מהם אוטומטית)
const histSeasons = seasons.filter((s) => s.start_year !== currentSeason);

// ---------- ממוצע רשמי 1961-2010 מגיליון "סיכומים" ----------
const normals = [];
const sumWs = cwb.Sheets['סיכומים'];
if (sumWs) {
  const sr = range(sumWs);
  let colCum = -1, colMonAvg = -1, colMonName = -1, hdr = -1;
  for (let r = 0; r <= 3; r++) for (let c = 0; c <= sr.e.c; c++) {
    const v = cell(sumWs, r, c);
    if (typeof v === 'string' && v.startsWith('ממוצע מגן')) { colCum = c; hdr = r; }
    if (typeof v === 'string' && v.startsWith('ממוצע 1961')) colMonAvg = c;
  }
  if (colCum >= 0) {
    let idx = 0;
    for (let r = hdr + 1; r <= sr.e.r && idx < 27; r++) {
      const n = toNum(cell(sumWs, r, colCum));
      if (n === null) continue;
      normals.push({ kind: 'dekad_cum', idx: idx++, mm: round1(n) });
    }
  }
  if (colMonAvg >= 0) {
    colMonName = colMonAvg - 2;
    for (let r = 0; r <= sr.e.r; r++) {
      const m = MONTHS[String(cell(sumWs, r, colMonName) || '').trim()];
      const n = toNum(cell(sumWs, r, colMonAvg));
      if (m && n !== null) normals.push({ kind: 'month', idx: m, mm: round1(n) });
    }
  }
  info.push(`ממוצע רשמי 1961-2010: ${normals.filter((n) => n.kind === 'dekad_cum').length} עשרות ימים, ${normals.filter((n) => n.kind === 'month').length} חודשים`);
}

// =====================================================================
// 3) כתיבת SQL
// =====================================================================
const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const sql = [];
sql.push('-- נוצר אוטומטית ע"י scripts/import-excel.mjs — ' + new Date().toISOString());
sql.push('DELETE FROM monthly_rain;', 'DELETE FROM seasons;', 'DELETE FROM normals;');
for (const s of histSeasons) {
  sql.push(`INSERT INTO seasons (start_year,label,max_day_mm,max_day_date,source) VALUES (${s.start_year},${q(s.label)},${q(s.max_day_mm)},${q(s.max_day_date)},'history');`);
  const vals = Object.entries(s.months).map(([m, v]) => `(${s.start_year},${m},${v.mm},${v.days})`);
  sql.push(`INSERT INTO monthly_rain (start_year,month,mm,rain_days) VALUES ${vals.join(',')};`);
}
for (const n of normals) sql.push(`INSERT INTO normals (kind,idx,mm) VALUES (${q(n.kind)},${n.idx},${n.mm});`);
const verb = overwriteDaily ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
for (const d of daily) sql.push(`${verb} INTO daily_rain (date,mm,note,updated_by) VALUES (${q(d.date)},${d.mm},${q(d.note)},'import');`);
const settings = { station_name: stationName || 'מגן', station_number: stationNumber ? String(stationNumber) : '', imported_at: new Date().toISOString(), first_daily_season: String(currentSeason) };
for (const [k, v] of Object.entries(settings)) sql.push(`INSERT OR REPLACE INTO settings (key,value) VALUES (${q(k)},${q(v)});`);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, sql.join('\n') + '\n');
const dir = path.dirname(outFile);
fs.writeFileSync(path.join(dir, 'clean.json'), JSON.stringify({ seasons: histSeasons, daily, normals, settings }, null, 1));

const report = [
  'דוח טעינה — גשם בקיבוץ מגן', '='.repeat(30), '', ...info, '',
  `אזהרות (${warnings.length}) — הנתונים נטענו, אבל כדאי להציץ:`, ...warnings.map((w) => ' • ' + w), '',
  `נכתב: ${outFile} (${sql.length} פקודות)`,
];
fs.writeFileSync(path.join(dir, 'import-report.txt'), report.join('\n') + '\n');
console.log(report.join('\n'));
