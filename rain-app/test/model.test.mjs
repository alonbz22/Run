// בדיקות לחישובים. מריצים: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, summary, facts, drySpell, cumSeries, idxOfDate, seasonOf, monthEndIdx } from '../public/js/model.js';
import { hebrewYearLabel } from '../src/hebrew.js';

const zero = () => Object.fromEntries([9, 10, 11, 12, 1, 2, 3, 4, 5].map((m) => [m, 0]));
function api() {
  const s = (y, mm, max) => ({ y, label: hebrewYearLabel(y), mm: { ...zero(), ...mm }, days: Object.fromEntries(Object.entries({ ...zero(), ...mm }).map(([k, v]) => [k, v > 0 ? 2 : 0])), maxMm: max?.[0] ?? null, maxDate: max?.[1] ?? null });
  return {
    today: '2026-12-12', currentSeason: 2026, firstDailySeason: 2026, labels: { 2026: 'תשפ"ז' },
    seasons: [s(2023, { 11: 5, 12: 20 }, [99, '2023-12-20']), s(2024, { 11: 10, 12: 50, 1: 40, 2: 1, 3: 1 }, [30, '2024-12-20']), s(2025, { 11: 57.3, 12: 135.6, 1: 62.9, 2: 1, 3: 1 }, [43.6, '2025-12-27'])],
    daily: [['2026-11-06', 0.2], ['2026-11-07', 17], ['2026-12-02', 27], ['2026-12-09', 21.3, 'סערה']],
    normals: { dekadCum: [], month: {} },
  };
}

test('Hebrew season labels', () => {
  assert.equal(hebrewYearLabel(2026), 'תשפ"ז');
  assert.equal(hebrewYearLabel(1954), 'תשט"ו');
  assert.equal(hebrewYearLabel(1955), 'תשט"ז');
  assert.equal(hebrewYearLabel(1959), 'תש"כ');
  assert.equal(hebrewYearLabel(1999), 'תש"ס');
});

test('season and day index helpers', () => {
  assert.equal(seasonOf('2026-12-12'), 2026);
  assert.equal(seasonOf('2027-03-01'), 2026);
  assert.equal(seasonOf('2026-09-01'), 2026);
  assert.equal(idxOfDate('2026-09-01'), 0);
  assert.equal(idxOfDate('2026-10-01'), 30);
  assert.equal(idxOfDate('2028-02-29'), idxOfDate('2028-02-28'));
});

test('daily data drives current-season totals', () => {
  const M = buildModel(api());
  assert.equal(M.current.total, 65.5);
  assert.equal(M.current.mm[11], 17.2);
  assert.equal(M.current.days[12], 2);
  assert.equal(M.current.maxMm, 27);
  const S = summary(M);
  assert.equal(S.rainDays, 4);
  assert.equal(S.last.date, '2026-12-09');
  assert.equal(S.daysSinceLast, 3);
  assert.equal(Math.round(M.avgTotal * 10) / 10, (102 + 257.8) / 2);
});

test('monthly cumulative interpolates and hits month-end totals', () => {
  const M = buildModel(api());
  const prev = M.byYear.get(2025);
  assert.equal(Math.round(prev.cum[monthEndIdx(11)] * 10) / 10, 57.3);
  assert.equal(Math.round(prev.cum[monthEndIdx(12)] * 10) / 10, 192.9);
  // same date last year (12 Dec) = Nov + 12/31 of Dec
  const F = facts(M);
  assert.equal(Math.round(F.lastYear.toDate * 10) / 10, Math.round((57.3 + 135.6 * 12 / 31) * 10) / 10);
  assert.equal(F.lastYear.estimated, true);
});

test('facts: record day, significant rain, rank', () => {
  const F = facts(buildModel(api()));
  assert.equal(F.recordDay.mm, 43.6);
  assert.equal(F.seasonMaxDay.mm, 27);
  assert.equal(F.seasonMaxDay.rank, 3);
  assert.equal(F.significant.date, '2026-12-02');
  assert.equal(F.significant.month, 12);
});

test('dry spells', () => {
  const d = drySpell([{ date: '2026-11-06', mm: 1 }, { date: '2026-11-07', mm: 1 }, { date: '2026-12-02', mm: 1 }], '2026-12-05');
  assert.equal(d.len, 24);
  assert.equal(d.from, '2026-11-08');
  assert.equal(d.to, '2026-12-01');
  assert.equal(d.current, 3);
  assert.equal(drySpell([], '2026-12-05'), null);
});

test('cumSeries for daily season stops at last index', () => {
  const s = { daily: [{ date: '2026-09-02', mm: 5 }], mm: {} };
  const c = cumSeries(s, 3);
  assert.deepEqual(c.slice(0, 5), [0, 5, 5, 5, null]);
});

import { longestGap, crossDate, dailyStats } from '../public/js/model.js';

test('winter dry spell is clipped to Nov–Mar', () => {
  const daily = [{ date: '2016-10-20', mm: 3 }, { date: '2016-11-10', mm: 5 }, { date: '2017-02-16', mm: 2 }, { date: '2017-05-01', mm: 1 }];
  const g = longestGap(daily, 2016);
  assert.deepEqual(g, { len: 97, from: '2016-11-11', to: '2017-02-15' });
});

test('crossDate finds the day the threshold is reached', () => {
  assert.equal(crossDate([{ date: '2020-10-01', mm: 5 }, { date: '2020-11-03', mm: 15 }, { date: '2020-11-04', mm: 1 }], 20), '2020-11-03');
  assert.equal(crossDate([{ date: '2020-10-01', mm: 5 }], 20), null);
});

test('dailyStats uses past daily seasons', () => {
  const a = api();
  a.firstDailySeason = 2025;
  a.daily.unshift(['2025-10-15', 2], ['2025-11-20', 30], ['2025-12-12', 8], ['2026-01-05', 45]);
  const D = dailyStats(buildModel(a));
  assert.equal(D.n, 1);
  assert.equal(D.topDays[0].mm, 45);
  assert.equal(D.rows[0].sig, '2025-11-20');
  assert.equal(D.onThisDay.rainy.length, 1);
  assert.equal(D.onThisDay.rainy[0].mm, 8);
  assert.deepEqual(D.bucketsCur, [1, 0, 0, 1, 2, 0]);
});

test('seasons with missing winter months are excluded from averages and records', () => {
  const M = buildModel(api());
  assert.equal(M.byYear.get(2023).incomplete, true);
  assert.equal(M.complete.length, 2);
  assert.equal(facts(M).recordDay.mm, 43.6); // 99 של העונה החסרה לא נחשב
});

test('percentile to date and accumulated readings', () => {
  const a = api();
  a.daily.push(['2026-12-11', 60, 'שבת', 3]);
  const M = buildModel(a);
  assert.equal(M.current.maxMm, 27); // מדידה מצטברת לא נחשבת "היום הגשום"
  const S = summary(M);
  assert.equal(S.nSeasons, 2);
  assert.ok(S.percentile >= 50);
});
