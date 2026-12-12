// גשם בקיבוץ מגן — ממשק המשתמש
import { buildModel, summary, facts, trend, normalSeries, dailyStats, BUCKETS, idxOfDate, SEASON_MONTHS, RAIN_MONTHS, MONTH_NAMES, MONTH_SHORT, MSTART, monthEndIdx, idxToMonthDay, SIGNIFICANT_MM, seasonOf } from './model.js';

const $ = (id) => document.getElementById(id);
const state = { M: null, me: { role: null }, charts: {}, tab: 'home', compareYear: null, showLast: true, showNormal: false, rendered: new Set() };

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
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const mmU = 'מ"מ';

// ---------------------------------------------------------------- api
async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...opts, headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
  let body = null;
  try { body = await res.json(); } catch { /* ignore */ }
  if (!res.ok) { const e = new Error(body?.error || `שגיאה ${res.status}`); e.status = res.status; throw e; }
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

function renderAuth() {
  const editor = state.me.role === 'editor';
  $('editTabBtn').hidden = !editor;
  $('loginBtn').hidden = editor;
  $('logoutBtn').hidden = !editor;
  $('who').hidden = !editor;
  $('who').textContent = editor ? `מודד: ${state.me.user}` : '';
  if (!editor && state.tab === 'edit') selectTab('home');
}

function renderAll() {
  const M = state.M;
  const c = M.current;
  $('seasonTitle').textContent = `עונת ${c.label} · ${c.years}`;
  state.rendered.clear();
  for (const ch of Object.values(state.charts)) ch.destroy();
  state.charts = {};
  renderKpis();
  renderRecent();
  renderFooter();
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
  if (tab === 'charts') { renderMonthChart(); renderCalendar(); renderTrend(); }
  if (tab === 'facts') renderFacts();
  if (tab === 'table') renderTable();
  if (tab === 'edit') renderEditor();
}

// ---------------------------------------------------------------- KPIs
function renderKpis() {
  const M = state.M, S = summary(M);
  const pct = Math.min(S.pctOfSeason, 130);
  const toDatePct = M.avgTotal ? Math.min((100 * S.avgToDate) / M.avgTotal, 130) : 0;
  const up = S.diffToDate >= 0;
  $('kpis').innerHTML = `
    <div class="kpi hero">
      <span class="k-label">סך הגשם העונה</span>
      <span class="k-value">${fmt(S.total)}<small>${mmU}</small></span>
      <span class="k-sub">${fmt0(S.pctOfSeason)}% מהממוצע לעונה שלמה (${fmt0(M.avgTotal)} ${mmU})</span>
      <div class="meter" role="img" aria-label="${fmt0(S.pctOfSeason)} אחוז מהממוצע השנתי"><i style="width:${(pct / 130) * 100}%"></i><b style="inset-inline-start:${(toDatePct / 130) * 100}%" title="הממוצע עד היום"></b></div>
      <div class="meter-cap"><span>0</span><span>הקו = הממוצע עד היום</span><span>${fmt0(M.avgTotal * 1.3)}</span></div>
    </div>
    <div class="kpi">
      <span class="k-label">לעומת הממוצע עד היום</span>
      <span class="k-value"><span class="delta ${up ? 'up' : 'down'}">${signed(S.diffToDate)}</span><small>${mmU}</small></span>
      <span class="k-sub">${S.pctToDate != null ? `${fmt0(S.pctToDate)}% מהממוצע לתאריך (${fmt(S.avgToDate)} ${mmU})` : ''}</span>
    </div>
    <div class="kpi">
      <span class="k-label">ימי גשם העונה</span>
      <span class="k-value">${fmt0(S.rainDays)}<small>ימים</small></span>
      <span class="k-sub">בממוצע עד היום: ${fmt0(S.avgDaysToDate)} · בעונה שלמה: ${fmt0(S.avgRainDays)}</span>
    </div>
    <div class="kpi wide-m">
      <span class="k-label">הגשם האחרון</span>
      ${S.last
        ? `<span class="k-value">${fmt(S.last.mm)}<small>${mmU}</small></span><span class="k-sub">${fDate(S.last.date, false)} · ${relDays(S.daysSinceLast)}</span>`
        : `<span class="k-value">—</span><span class="k-sub">עוד לא ירד גשם העונה</span>`}
    </div>`;
}

function renderRecent() {
  const c = state.M.current;
  const list = [...(c.daily || [])].reverse();
  if (!list.length) { $('recentList').innerHTML = '<p class="hint">עוד לא נרשמו ימי גשם העונה.</p>'; return; }
  const max = Math.max(...list.map((d) => d.mm));
  let html = '', month = null;
  for (const d of list) {
    const m = Number(d.date.slice(5, 7));
    if (m !== month) { month = m; html += `<div class="month-h"><span>${MONTH_NAMES[m]}</span><span class="num">${fmt(c.mm[m])} ${mmU} · ${c.days[m]} ימים</span></div>`; }
    html += `<div class="day-row"><span class="d">${wdFmt.format(new Date(d.date + 'T12:00:00Z'))}, ${fDate(d.date, false)}</span><span class="v">${fmt(d.mm)} ${mmU}</span>
      <span class="bar"><i style="width:${Math.max(2, (100 * d.mm) / max)}%"></i></span>${d.note ? `<span class="n">${esc(d.note)}</span>` : ''}</div>`;
  }
  $('recentList').innerHTML = html;
}

function renderFooter() {
  const M = state.M;
  const first = M.complete[0], last = M.complete[M.complete.length - 1];
  $('foot').innerHTML = `תחנת ${esc(M.api.station.name)}${M.api.station.number ? ` (${esc(M.api.station.number)})` : ''} · הממוצע הרב-שנתי מחושב מ-${M.complete.length} עונות שהסתיימו (${first?.years}–${last?.years})`;
}

// ---------------------------------------------------------------- charts: common
function chartBase() {
  const C = window.Chart;
  C.defaults.font.family = css('--font') || 'system-ui';
  C.defaults.color = css('--ink-2');
  C.defaults.borderColor = css('--grid');
  return C;
}
const tooltipBase = () => ({ rtl: true, textDirection: 'rtl', backgroundColor: css('--surface'), titleColor: css('--ink'), bodyColor: css('--ink-2'), borderColor: css('--line'), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true });
const legendBase = () => ({ rtl: true, textDirection: 'rtl', position: 'top', align: 'start', labels: { usePointStyle: true, pointStyle: 'line', boxWidth: 18, padding: 12 } });
const idxDate = (i) => { const { m, d } = idxToMonthDay(i); return `${d} ב${MONTH_NAMES[m]}`; };

// ---------------------------------------------------------------- cumulative chart
function renderCum() {
  const M = state.M;
  const C = chartBase();
  if (!C) return;
  const lastIdx = Math.max(monthEndIdx(5), M.todayIdx);
  const labels = Array.from({ length: lastIdx + 1 }, (_, i) => i);
  const cut = (arr) => arr.slice(0, lastIdx + 1).map((v) => (v == null ? null : Math.round(v * 10) / 10));
  const prev = M.byYear.get(M.cur - 1);

  // controls
  const options = [...M.complete].reverse();
  const wettest = [...M.complete].sort((a, b) => b.total - a.total)[0];
  const driest = [...M.complete].sort((a, b) => a.total - b.total)[0];
  $('cumControls').innerHTML = `
    ${prev ? `<button class="chip" type="button" id="tLast" aria-pressed="${state.showLast}"><span class="sw" style="background:${css('--s-last')}"></span>שנה שעברה (${esc(prev.label)})</button>` : ''}
    <label class="chip"><span class="sw" style="background:${css('--s-compare')}"></span><select id="cmpSel" aria-label="שנה להשוואה">
      <option value="">השוואה לשנה…</option>
      <option value="${wettest.y}">הגשומה ביותר — ${esc(wettest.label)}</option>
      <option value="${driest.y}">השחונה ביותר — ${esc(driest.label)}</option>
      ${options.map((s) => `<option value="${s.y}">${esc(s.label)} ${s.years} (${fmt0(s.total)})</option>`).join('')}
    </select></label>
    ${M.normals?.dekadCum?.length ? `<button class="chip" type="button" id="tNorm" aria-pressed="${state.showNormal}"><span class="sw" style="background:${css('--s-avg')}"></span>ממוצע רשמי 1961–2010</button>` : ''}`;
  if (state.compareYear) $('cmpSel').value = String(state.compareYear);

  const ds = [];
  ds.push({ key: 'cur', label: `העונה (${M.current.label})`, data: cut(M.current.cum), borderColor: css('--s-current'), backgroundColor: css('--s-current'), borderWidth: 3, order: 0 });
  ds.push({ key: 'avg', label: 'ממוצע רב-שנתי', data: cut(M.avgCum), borderColor: css('--s-avg'), backgroundColor: css('--s-avg'), borderWidth: 2, borderDash: [6, 4], order: 3 });
  const norm = normalSeries(M.normals?.dekadCum);
  if (norm) ds.push({ key: 'norm', label: 'ממוצע רשמי 1961–2010', data: cut(norm), borderColor: css('--s-avg'), backgroundColor: css('--s-avg'), borderWidth: 1.5, borderDash: [2, 3], hidden: !state.showNormal, order: 4 });
  if (prev) ds.push({ key: 'last', label: `שנה שעברה (${prev.label})`, data: cut(prev.cum), borderColor: css('--s-last'), backgroundColor: css('--s-last'), borderWidth: 2, hidden: !state.showLast, order: 1 });
  const cmp = state.compareYear ? M.byYear.get(state.compareYear) : null;
  ds.push({ key: 'cmp', label: cmp ? `${cmp.label} (${cmp.years})` : 'השוואה', data: cmp ? cut(cmp.cum) : [], borderColor: css('--s-compare'), backgroundColor: css('--s-compare'), borderWidth: 2, hidden: !cmp, order: 2 });
  for (const d of ds) Object.assign(d, { pointRadius: 0, pointHoverRadius: 5, pointHitRadius: 8, tension: 0, spanGaps: false, fill: false });

  const monthStart = new Map(SEASON_MONTHS.map((m) => [MSTART[m], m]));
  const todayLine = {
    id: 'today',
    afterDatasetsDraw(chart) {
      const x = chart.scales.x.getPixelForValue(M.todayIdx);
      const { top, bottom } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save(); ctx.strokeStyle = css('--ink-2'); ctx.globalAlpha = 0.5; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = css('--ink-2'); ctx.font = `600 11px ${css('--font')}`; ctx.textAlign = 'center';
      ctx.fillText('היום', x, top - 4); ctx.restore();
    },
  };
  state.charts.cum = new C($('cumChart'), {
    type: 'line',
    data: { labels, datasets: ds },
    plugins: [todayLine],
    options: {
      maintainAspectRatio: false, animation: false, layout: { padding: { top: 22 } },
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { type: 'category', ticks: { autoSkip: false, maxRotation: 0, callback: (v, i) => (monthStart.has(i) ? MONTH_SHORT[monthStart.get(i)] : '') }, grid: { color: (c) => (monthStart.has(c.index) ? css('--grid') : 'transparent') } },
        y: { beginAtZero: true, position: 'right', title: { display: true, text: mmU }, grid: { color: css('--grid') } },
      },
      plugins: {
        legend: { ...legendBase(), labels: { ...legendBase().labels, filter: (item, data) => !data.datasets[item.datasetIndex].hidden } },
        tooltip: { ...tooltipBase(), filter: (i) => i.raw != null, itemSort: (a, b) => b.raw - a.raw, callbacks: { title: (items) => idxDate(items[0].dataIndex), label: (i) => ` ${i.dataset.label}: ${fmt(i.raw)} ${mmU}` } },
      },
    },
  });

  const tog = (key, on) => { const d = state.charts.cum.data.datasets.find((x) => x.key === key); d.hidden = !on; state.charts.cum.update(); };
  $('tLast')?.addEventListener('click', (e) => { state.showLast = !state.showLast; e.currentTarget.setAttribute('aria-pressed', state.showLast); tog('last', state.showLast); });
  $('tNorm')?.addEventListener('click', (e) => { state.showNormal = !state.showNormal; e.currentTarget.setAttribute('aria-pressed', state.showNormal); tog('norm', state.showNormal); });
  $('cmpSel').addEventListener('change', (e) => {
    state.compareYear = e.target.value ? Number(e.target.value) : null;
    const s = state.compareYear ? M.byYear.get(state.compareYear) : null;
    const d = state.charts.cum.data.datasets.find((x) => x.key === 'cmp');
    d.data = s ? cut(s.cum) : []; d.label = s ? `${s.label} (${s.years})` : 'השוואה'; d.hidden = !s;
    state.charts.cum.update();
  });
  const fd = M.seasons.find((s) => s.daily);
  $('cumNote').textContent = `מעונת ${fd ? fd.years : ''} והלאה הקווים מבוססים על מדידות יומיות. בעונות מוקדמות יותר יש רק סיכומים חודשיים, ולכן הקו בין סופי החודשים משוער. הממוצע מחושב מכל ${M.complete.length} העונות.`;
}

// ---------------------------------------------------------------- month chart
function renderMonthChart() {
  const M = state.M, C = chartBase();
  const c = M.current, prev = M.byYear.get(M.cur - 1);
  const months = RAIN_MONTHS;
  const curMonthOrder = SEASON_MONTHS.indexOf(idxToMonthDay(M.todayIdx).m);
  const ds = [
    { label: `העונה (${c.label})`, data: months.map((m) => (SEASON_MONTHS.indexOf(m) <= curMonthOrder ? c.mm[m] : null)), backgroundColor: css('--s-current') },
    prev && { label: `שנה שעברה (${prev.label})`, data: months.map((m) => prev.mm[m]), backgroundColor: css('--s-last') },
    { label: 'ממוצע רב-שנתי', data: months.map((m) => Math.round(M.avgMonth[m] * 10) / 10), backgroundColor: css('--s-avg') },
  ].filter(Boolean).map((d) => ({ ...d, borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', categoryPercentage: 0.8, barPercentage: 0.92, borderColor: css('--surface'), borderWidth: { left: 1, right: 1 } }));
  state.charts.month = new C($('monthChart'), {
    type: 'bar',
    data: { labels: months.map((m) => MONTH_SHORT[m]), datasets: ds },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false } }, y: { beginAtZero: true, position: 'right', title: { display: true, text: mmU } } },
      plugins: {
        legend: { ...legendBase(), labels: { ...legendBase().labels, pointStyle: 'rectRounded' } },
        tooltip: { ...tooltipBase(), callbacks: { title: (it) => MONTH_NAMES[months[it[0].dataIndex]], label: (i) => ` ${i.dataset.label}: ${i.raw == null ? '—' : fmt(i.raw) + ' ' + mmU}` } },
      },
    },
  });
}

// ---------------------------------------------------------------- 70-year trend
function renderTrend() {
  const M = state.M, C = chartBase();
  const T = trend(M);
  const list = [...M.complete, M.current];
  const wet = css('--wet'), dry = css('--dry'), cur = css('--s-current');
  const colors = list.map((s) => (s.isCurrent ? hexAlpha(cur, 0.35) : s.total >= M.avgTotal ? wet : dry));
  $('trendLegend').innerHTML = `
    <span><i class="sw box" style="background:${wet}"></i>מעל הממוצע</span>
    <span><i class="sw box" style="background:${dry}"></i>מתחת לממוצע</span>
    <span><i class="sw box" style="background:${hexAlpha(cur, 0.35)}"></i>העונה (עד כה)</span>
    <span><i class="sw" style="background:${css('--ink')}"></i>ממוצע נע 10 שנים</span>
    <span><i class="sw" style="background:${css('--s-avg')}"></i>ממוצע ${fmt0(M.avgTotal)} ${mmU}</span>`;
  state.charts.trend = new C($('trendChart'), {
    type: 'bar',
    data: {
      labels: list.map((s) => s.y),
      datasets: [
        { type: 'line', label: 'ממוצע נע 10 שנים', data: [...T.ma, null], borderColor: css('--ink'), borderWidth: 2, pointRadius: 0, tension: 0.3, order: 0 },
        { type: 'line', label: 'ממוצע רב-שנתי', data: list.map(() => Math.round(M.avgTotal)), borderColor: css('--s-avg'), borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, order: 1 },
        { label: 'סך עונתי', data: list.map((s) => s.total), backgroundColor: colors, borderRadius: { topLeft: 3, topRight: 3 }, borderSkipped: 'bottom', categoryPercentage: 0.9, barPercentage: 0.85, order: 2 },
      ],
    },
    options: {
      maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, callback: function (v) { const y = Number(this.getLabelForValue(v)); return y % 10 === 0 ? String(y) : null; } } },
        y: { beginAtZero: true, position: 'right', title: { display: true, text: mmU } },
      },
      plugins: {
        legend: { display: false },
        tooltip: { ...tooltipBase(), callbacks: {
          title: (it) => { const s = list[it[0].dataIndex]; return `${s.label} · ${s.years}${s.isCurrent ? ' (עד כה)' : ''}`; },
          label: (i) => (i.raw == null ? null : ` ${i.dataset.label}: ${fmt(i.raw)} ${mmU}`),
          afterBody: (it) => { const s = list[it[0].dataIndex]; return s.isCurrent ? '' : `${fmt0((100 * s.total) / M.avgTotal)}% מהממוצע · ${s.rainDays} ימי גשם`; },
        } },
      },
    },
  });

  const maxDec = Math.max(...T.decades.map((d) => d.avg), M.avgTotal) * 1.08;
  $('decades').innerHTML = T.decades.map((d) => `
    <div class="b" title="${d.n} עונות"><span>שנות ה-${String(d.decade).slice(2)}</span>
      <span class="track"><i style="width:${(100 * d.avg) / maxDec}%;background:${d.avg >= M.avgTotal ? wet : dry}"></i><b style="inset-inline-start:${(100 * M.avgTotal) / maxDec}%"></b></span>
      <span class="val">${fmt0(d.avg)}</span></div>`).join('') + `<p class="note">הקו האנכי = הממוצע הרב-שנתי (${fmt0(M.avgTotal)} ${mmU}). ${T.decades.at(-1)?.n < 10 ? `העשור האחרון כולל ${T.decades.at(-1).n} עונות בלבד.` : ''}</p>`;

  const F = facts(M);
  const li = (s) => `<li><span class="grow">${esc(s.label)} <span class="hint">${s.years}</span></span><span class="mm">${fmt(s.total)} ${mmU}</span></li>`;
  $('wettestList').innerHTML = F.wettest.map(li).join('');
  $('driestList').innerHTML = F.driest.map(li).join('');
}
function hexAlpha(hex, a) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

// ---------------------------------------------------------------- facts
function renderFacts() {
  const M = state.M, F = facts(M), c = M.current, D = dailyStats(M);
  const cards = [];

  // 1. היום הגשום ביותר
  if (F.recordDay) {
    cards.push(`<article class="card fact"><h3><span class="ico">⛈️</span>היום הגשום ביותר</h3>
      <div class="vs">
        <div><div class="t">שיא כל הזמנים</div><div class="big">${fmt(F.recordDay.mm)}<small> ${mmU}</small></div><div class="s">${fDate(F.recordDay.date)}<br>עונת ${esc(F.recordDay.label)}</div></div>
        <div><div class="t">העונה</div>${F.seasonMaxDay ? `<div class="big">${fmt(F.seasonMaxDay.mm)}<small> ${mmU}</small></div><div class="s">${fDate(F.seasonMaxDay.date)}</div>` : '<div class="big">—</div><div class="s">עוד לא ירד גשם</div>'}</div>
      </div>
      <p>${F.seasonMaxDay ? `היום הגשום של העונה ${F.seasonMaxDay.rank === 1 ? '<b>שובר את השיא!</b>' : `היה נכנס למקום <b>${F.seasonMaxDay.rank}</b> מתוך ${F.seasonMaxDay.of} בטבלת ימי השיא השנתיים.`} ` : ''}בממוצע, היום הגשום של עונה מביא ${fmt(F.avgMaxDay)} ${mmU}.</p>
      ${D ? `<p class="est" style="margin-top:12px">5 הימים הגשומים ביותר מאז ${D.from.years}:</p><ol class="rank">${D.topDays.map((d) => `<li class="${d.s.isCurrent ? 'me' : ''}"><span class="grow">${fDate(d.date)}${d.s.isCurrent ? ' · העונה' : ''}</span><span class="mm">${fmt(d.mm)} ${mmU}</span></li>`).join('')}</ol>` : ''}
    </article>`);
  }

  // היום בהיסטוריה
  if (D) {
    const o = D.onThisDay;
    cards.push(`<article class="card fact"><h3><span class="ico">🗓️</span>${fDate(M.today, false)} בשנים קודמות</h3>
      <div class="vs">
        <div><div class="t">שנים עם גשם בתאריך הזה</div><div class="big">${o.rainy.length}<small> מתוך ${o.n}</small></div>${o.max.mm > 0 ? `<div class="s">הכי הרבה: ${fmt(o.max.mm)} ${mmU} ב-${o.max.y}</div>` : ''}</div>
        <div><div class="t">בשבוע שאחרי התאריך הזה</div><div class="big">${fmt(D.nextWeekAvg)}<small> ${mmU}</small></div><div class="s">בממוצע · ירד גשם ב-${D.nextWeekRainyYears} מתוך ${D.n} שנים</div></div>
      </div>
      ${o.rainy.length ? `<p>${o.rainy.map((h) => `${h.y}: ${fmt(h.mm)} ${mmU}`).join(' · ')}</p>` : '<p>בתאריך הזה לא ירד גשם באף אחת מהשנים האלה.</p>'}
      <p class="est">לפי המדידות היומיות של ${D.n} העונות ${D.from.years}–${D.to.years}</p>
    </article>`);
  }

  // 2. תחילת הגשם המשמעותי
  const sig = F.significant;
  const distMonths = [9, 10, 11, 12, 1, 2];
  const pctOf = (k) => (sig.n ? (100 * (sig.dist[k] || 0)) / sig.n : 0);
  const laterPct = sig.n ? Math.max(0, 100 - distMonths.reduce((a, m) => a + pctOf(m), 0)) : 0;
  const hitMonth = sig.month ?? null;
  const cols = distMonths.map((m) => ({ k: m, name: MONTH_SHORT[m], p: pctOf(m) })).concat([{ k: 'later', name: 'מאוחר', p: laterPct }]);
  const maxP = Math.max(...cols.map((x) => x.p), 1);
  let sigText;
  if (sig.date) {
    const earlierThan = Math.round((100 * sig.laterThan) / sig.n);
    const samePct = Math.round((100 * sig.sameMonth) / sig.n);
    sigText = `השנה המצטבר עבר ${SIGNIFICANT_MM} ${mmU} ב-<b>${fDate(sig.date, false)}</b>. ב-${100 - earlierThan - samePct}% מהשנים זה קרה כבר בחודש מוקדם יותר, ב-${samePct}% באותו חודש, וב-${earlierThan}% רק בחודש מאוחר יותר.`;
  } else {
    sigText = `השנה המצטבר עוד לא הגיע ל-${SIGNIFICANT_MM} ${mmU}. ב-${Math.round((100 * sig.alreadyByNow) / sig.n)}% מהשנים זה כבר קרה לפני ${MONTH_NAMES[sig.todayMonth]}.`;
  }
  cards.push(`<article class="card fact"><h3><span class="ico">🌱</span>מתי התחיל הגשם המשמעותי</h3>
    <div class="vs">
      <div><div class="t">${SIGNIFICANT_MM} ${mmU} מצטבר — העונה</div><div class="big">${sig.date ? fDate(sig.date, false) : 'עוד לא'}</div></div>
      <div><div class="t">הגשם הראשון העונה</div><div class="big">${sig.firstRain ? fDate(sig.firstRain.date, false) : '—'}</div>${sig.firstRain ? `<div class="s">${fmt(sig.firstRain.mm)} ${mmU}</div>` : ''}</div>
    </div>
    <p>${sigText}</p>
    <div class="dist" role="img" aria-label="התפלגות החודש שבו המצטבר עבר ${SIGNIFICANT_MM} מ״מ">
      ${cols.map((x) => `<div class="col ${x.k === hitMonth ? 'hit' : ''}"><span class="p">${fmt0(x.p)}%</span><i style="height:${(70 * x.p) / maxP}%"></i><span>${x.name}</span></div>`).join('')}
    </div>
    <p class="est">באיזה חודש עבר המצטבר ${SIGNIFICANT_MM} ${mmU} ב-${sig.n} העונות הקודמות (לפי סיכומים חודשיים)</p>
    ${D ? sigTimeline(M, D) : ''}
  </article>`);

  // 3. רצף יבש
  const dry = F.dry;
  cards.push(`<article class="card fact"><h3><span class="ico">☀️</span>רצף הימים היבשים</h3>
    <div class="vs">
      <div><div class="t">הרצף הארוך ביותר העונה</div><div class="big">${dry ? fmt0(dry.len) : '—'}<small> ימים</small></div>${dry && dry.len ? `<div class="s">${fDate(dry.from, false)} – ${fDate(dry.to, false)}${dry.ongoing ? ' (נמשך)' : ''}</div>` : ''}</div>
      <div><div class="t">ימים מאז הגשם האחרון</div><div class="big">${dry ? fmt0(dry.current) : '—'}<small> ימים</small></div></div>
    </div>
    ${D ? `<p>בלב החורף (נובמבר–מרץ) הרצף היבש הארוך ביותר בעונה נמשך בממוצע <b>${fmt0(D.avgGap)} ימים</b>. השיא מאז ${D.from.years}: <b>${D.recordGap.gap.len} ימים</b> בעונת ${esc(D.recordGap.s.label)} (${fDate(D.recordGap.gap.from, false)} – ${fDate(D.recordGap.gap.to)}).</p>` : ''}
    <p class="est">נספר מהגשם הראשון של העונה. ההשוואה לשנים קודמות לפי המדידות היומיות מ-${D ? D.from.years : ''}.</p>
  </article>`);

  // 4. אותו תאריך בשנה שעברה
  if (F.lastYear) {
    const d = F.lastYear.now - F.lastYear.toDate;
    cards.push(`<article class="card fact"><h3><span class="ico">📅</span>לעומת אותו תאריך בשנה שעברה</h3>
      <div class="vs">
        <div><div class="t">העונה, עד ${fDate(M.today, false)}</div><div class="big">${fmt(F.lastYear.now)}<small> ${mmU}</small></div></div>
        <div><div class="t">${esc(F.lastYear.label)}, עד אותו תאריך</div><div class="big">${F.lastYear.estimated ? '~' : ''}${fmt(F.lastYear.toDate)}<small> ${mmU}</small></div><div class="s">בכל העונה: ${fmt(F.lastYear.total)} ${mmU}</div></div>
      </div>
      <p>${Math.abs(d) < 0.5 ? 'בערך אותה כמות כמו בשנה שעברה.' : `<span class="delta ${d > 0 ? 'up' : 'down'}">${signed(d)} ${mmU}</span> ${d > 0 ? 'יותר' : 'פחות'} מאשר בשנה שעברה באותו זמן.`}</p>
      ${F.lastYear.estimated ? '<p class="est">~ הערכה: לשנה שעברה יש רק סיכומים חודשיים, ולכן הכמות לתאריך מחושבת לפי חלק יחסי מהחודש.</p>' : ''}
    </article>`);
  }

  // 5. דירוג
  cards.push(`<article class="card fact"><h3><span class="ico">🏅</span>איפה העונה עומדת</h3>
    <div class="vs">
      <div><div class="t">דירוג עד היום</div><div class="big">${F.rankToDate.rank}<small> מתוך ${F.rankToDate.of}</small></div><div class="s">לפי כמות הגשם עד ${fDate(M.today, false)}</div></div>
      <div><div class="t">מהממוצע לעונה שלמה</div><div class="big">${fmt0((100 * c.total) / M.avgTotal)}<small>%</small></div><div class="s">חסרים ${fmt(Math.max(0, M.avgTotal - c.total))} ${mmU} לממוצע</div></div>
    </div>
    <p class="est">${D ? `מדויק לעונות מ-${D.from.years}; לעונות מוקדמות יותר הכמות לתאריך מחושבת מסיכומים חודשיים.` : 'הדירוג משוער: בשנים הקודמות הכמות לתאריך מחושבת מסיכומים חודשיים.'}</p>
  </article>`);

  // עוצמת הגשם
  if (D) {
    const maxB = Math.max(...D.bucketsAvg, ...D.bucketsCur, 1);
    cards.push(`<article class="card fact"><h3><span class="ico">💧</span>כמה חזק יורד הגשם</h3>
      <div class="legend-row"><span><i class="sw box" style="background:${css('--s-current')}"></i>העונה</span><span><i class="sw box" style="background:${css('--s-avg')}"></i>ממוצע לעונה שלמה (${D.from.years}–${D.to.years})</span></div>
      <div class="buckets">${BUCKETS.map((b, i) => `<div class="bk"><span class="bl">${b.label} ${mmU}</span>
        <span class="bt"><i style="width:${(100 * D.bucketsCur[i]) / maxB}%;background:${css('--s-current')}"></i></span><span class="bv">${D.bucketsCur[i]}</span>
        <span class="bt"><i style="width:${(100 * D.bucketsAvg[i]) / maxB}%;background:${css('--s-avg')}"></i></span><span class="bv muted">${fmt(D.bucketsAvg[i])}</span></div>`).join('')}</div>
      <p>ימים של 20 ${mmU} ומעלה הביאו העונה <b>${fmt0(D.heavyShareCur)}%</b> מהגשם (בממוצע: ${fmt0(D.heavyShareAvg)}%). רוב הכמות מגיעה ממעט ימים חזקים.</p>
      <p class="est">מספר ימי הגשם לפי כמות יומית</p>
    </article>`);
  }

  // 6. שיאים
  const wt = F.wettest[0], dr = F.driest[0], wm = F.wettestMonth, md = F.mostDays;
  cards.push(`<article class="card fact"><h3><span class="ico">🏆</span>שיאים מ-${M.seasons.length} עונות</h3>
    <ol class="rank">
      <li><span class="grow">העונה הגשומה ביותר: ${esc(wt.label)} <span class="hint">${wt.years}</span></span><span class="mm">${fmt(wt.total)} ${mmU}</span></li>
      <li><span class="grow">העונה השחונה ביותר: ${esc(dr.label)} <span class="hint">${dr.years}</span></span><span class="mm">${fmt(dr.total)} ${mmU}</span></li>
      <li><span class="grow">החודש הגשום ביותר: ${MONTH_NAMES[wm.m]} ${wm.m >= 9 ? wm.s.y : wm.s.y + 1}</span><span class="mm">${fmt(wm.mm)} ${mmU}</span></li>
      <li><span class="grow">הכי הרבה ימי גשם: ${esc(md.label)} <span class="hint">${md.years}</span></span><span class="mm">${md.rainDays} ימים</span></li>
    </ol>
  </article>`);

  $('facts').innerHTML = cards.join('');
}

function sigTimeline(M, D) {
  // ציר מספטמבר עד פברואר; לכל עונה: נקודה ריקה = הגשם הראשון, נקודה מלאה = חציית 20 מ"מ
  const end = monthEndIdx(2), pos = (iso) => `${Math.min(100, (100 * idxOfDate(iso)) / end)}%`;
  const rows = [...D.rows].reverse();
  const cur = M.current.daily?.length ? { s: M.current, first: M.current.daily[0].date, sig: D.curSig } : null;
  const row = (r, me) => `<div class="tl-row ${me ? 'me' : ''}"><span class="tl-y">${esc(r.s.label)}</span><span class="tl-track">
    ${r.first ? `<i class="tl-first" style="inset-inline-start:${pos(r.first)}" title="גשם ראשון: ${fDate(r.first)}"></i>` : ''}
    ${r.sig ? `<i class="tl-sig" style="inset-inline-start:${pos(r.sig)}" title="20 מ&quot;מ: ${fDate(r.sig)}"></i>` : ''}</span></div>`;
  const ticks = [9, 10, 11, 12, 1, 2].map((m) => `<span style="inset-inline-start:${(100 * MSTART[m]) / end}%">${MONTH_SHORT[m]}</span>`).join('');
  return `<p style="margin-top:14px"><b>לפי המדידות היומיות:</b> בממוצע הגשם הראשון יורד ב-${D.avgFirst.d} ב${MONTH_NAMES[D.avgFirst.m]}, ו-${SIGNIFICANT_MM} ${mmU} מצטברים עד ${D.avgSig.d} ב${MONTH_NAMES[D.avgSig.m]}.${D.curSig ? ` השנה זה קרה מוקדם יותר מאשר ב-${D.sigEarlierThan} מתוך ${D.n} העונות.` : ''}</p>
    <div class="timeline" role="img" aria-label="תאריכי תחילת הגשם בכל עונה">
      ${cur ? row(cur, true) : ''}${rows.map((r) => row(r, false)).join('')}
      <div class="tl-row"><span class="tl-y"></span><span class="tl-ticks">${ticks}</span></div>
    </div>
    <div class="legend-row"><span><i class="tl-first static"></i>גשם ראשון</span><span><i class="tl-sig static"></i>מצטבר ${SIGNIFICANT_MM} ${mmU}</span></div>`;
}

// ---------------------------------------------------------------- rain calendar
function renderCalendar() {
  const M = state.M;
  const list = M.seasons.filter((s) => s.daily && s.daily.length).reverse();
  if (!list.length) { $('calCard').hidden = true; return; }
  const sel = $('calSeason');
  if (!sel.options.length) {
    sel.innerHTML = list.map((s) => `<option value="${s.y}">${esc(s.label)} ${s.years} — ${fmt0(s.total)} ${mmU}</option>`).join('');
    sel.addEventListener('change', drawCalendar);
  }
  drawCalendar();
}
function drawCalendar() {
  const M = state.M, s = M.byYear.get(Number($('calSeason').value)) || M.current;
  const by = new Map(s.daily.map((d) => [d.date, d]));
  const months = RAIN_MONTHS.concat(s.mm[6] > 0 ? [6] : []);
  const lvl = (mm) => (mm <= 0 ? 0 : mm < 1 ? 1 : mm < 5 ? 2 : mm < 10 ? 3 : mm < 20 ? 4 : mm < 40 ? 5 : 6);
  const ym = months.map((m) => { const y = m >= 9 ? s.y : s.y + 1; return { m, y, n: new Date(Date.UTC(y, m, 0)).getUTCDate() }; });
  // עמודה לכל חודש (מימין לשמאל: ספטמבר ← מאי), שורה לכל יום
  let html = `<div class="cal" style="--cols:${months.length}"><span></span>${ym.map(({ m }) => `<span class="cal-h">${MONTH_SHORT[m]}</span>`).join('')}`;
  for (let d = 1; d <= 31; d++) {
    html += `<span class="cal-n">${d % 5 === 0 || d === 1 ? d : ''}</span>`;
    for (const { m, y, n } of ym) {
      if (d > n) { html += '<span class="cal-x"></span>'; continue; }
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const e = by.get(iso), future = s.isCurrent && iso > M.today;
      html += `<button type="button" class="cal-d l${e ? lvl(e.mm) : 0}${future ? ' fut' : ''}" data-d="${iso}" aria-label="${fDate(iso)}: ${e ? fmt(e.mm) + ' מ״מ' : 'בלי גשם'}"></button>`;
    }
  }
  html += `<span class="cal-n">סה"כ</span>${ym.map(({ m }) => `<span class="cal-t">${fmt0(s.mm[m])}</span>`).join('')}</div>`;
  $('calGrid').innerHTML = html;
  $('calInfo').textContent = `${s.label} ${s.years}: ${fmt(s.total)} ${mmU} ב-${s.rainDays} ימי גשם. לחצו על יום לפרטים.`;
}

// ---------------------------------------------------------------- table & export
function tableMonths() {
  const M = state.M;
  return SEASON_MONTHS.filter((m) => RAIN_MONTHS.includes(m) || M.seasons.some((s) => s.mm[m] > 0));
}
function renderTable() {
  const M = state.M;
  const months = tableMonths();
  const rows = [...M.seasons].reverse();
  const maxMonth = Math.max(...M.seasons.flatMap((s) => months.map((m) => s.mm[m])));
  const cell = (v) => (v > 0 ? `<td><span class="heat" style="background:${hexAlpha(css('--s-current'), Math.min(0.85, (v / maxMonth) * 0.9 + 0.05))};${v / maxMonth > 0.5 ? 'color:#fff' : ''}">${fmt(v)}</span></td>` : '<td class="zero">0</td>');
  $('seasonTable').innerHTML = `
    <thead><tr><th>עונה</th>${months.map((m) => `<th>${MONTH_SHORT[m]}</th>`).join('')}<th>סה"כ</th><th>ימי גשם</th><th>% מהממוצע</th><th>היום הגשום</th></tr></thead>
    <tbody>${rows.map((s) => `<tr class="${s.isCurrent ? 'cur' : ''}"><td>${esc(s.label)} <span class="hint">${s.years}</span></td>${months.map((m) => cell(s.mm[m])).join('')}
      <td class="tot">${fmt(s.total)}</td><td>${s.rainDays}</td><td>${fmt0((100 * s.total) / M.avgTotal)}%</td><td>${s.maxMm != null ? `${fmt(s.maxMm)} <span class="hint">${s.maxDate ? s.maxDate.slice(8, 10) + '.' + s.maxDate.slice(5, 7) : ''}</span>` : '—'}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>ממוצע</td>${months.map((m) => `<td>${fmt(M.avgMonth[m])}</td>`).join('')}<td>${fmt(M.avgTotal)}</td><td>${fmt0(M.avgRainDays)}</td><td>100%</td><td></td></tr></tfoot>`;
  $('tableNote').textContent = `הכמויות במ"מ. השורה המודגשת היא העונה הנוכחית (עד ${fDate(M.today)}). הממוצע מחושב מעונות שהסתיימו.`;
}

function exportRows() {
  const M = state.M, months = tableMonths();
  const header = ['עונה', 'שנים', ...months.flatMap((m) => [`${MONTH_NAMES[m]} מ"מ`, `${MONTH_NAMES[m]} ימי גשם`]), 'סה"כ מ"מ', 'סה"כ ימי גשם', 'היום הגשום מ"מ', 'היום הגשום תאריך'];
  const rows = M.seasons.map((s) => [s.label, s.years, ...months.flatMap((m) => [s.mm[m], s.days[m]]), s.total, s.rainDays, s.maxMm ?? '', s.maxDate ?? '']);
  const daily = [['תאריך', 'מ"מ', 'הערה'], ...M.api.daily.map(([d, mm, n]) => [d, mm, n || ''])];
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
function renderEditor() {
  const M = state.M;
  const dateIn = $('entryDate');
  dateIn.max = M.today;
  if (!dateIn.value) { dateIn.value = M.today; fillEntry(M.today); }
  const byDate = new Map(M.api.daily.map(([d, mm, n]) => [d, { mm, note: n }]));
  const list = M.api.daily.filter(([d]) => seasonOf(d) >= M.cur - 1).slice().reverse();
  if (!list.length) { $('editList').innerHTML = '<p class="hint">אין עדיין הזנות.</p>'; }
  else {
    let html = '', month = null;
    for (const [d, mm, n] of list) {
      const key = d.slice(0, 7);
      if (key !== month) {
        month = key;
        const s = M.byYear.get(seasonOf(d)), m = Number(d.slice(5, 7));
        html += `<div class="month-h"><span>${MONTH_NAMES[m]} ${d.slice(0, 4)}</span><span class="num">${fmt(s.mm[m])} ${mmU} · ${s.days[m]} ימים</span></div>`;
      }
      html += `<button type="button" class="edit-row" data-date="${d}"><span>${wdFmt.format(new Date(d + 'T12:00:00Z'))}, ${fDate(d)}${n ? `<span class="n">${esc(n)}</span>` : ''}</span><span class="v">${fmt(mm)} ${mmU}</span></button>`;
    }
    $('editList').innerHTML = html;
  }
  state.byDate = byDate;
}
function fillEntry(date) {
  const e = state.byDate?.get(date) || new Map(state.M.api.daily.map(([d, mm, n]) => [d, { mm, note: n }])).get(date);
  $('entryMm').value = e ? String(e.mm) : '';
  $('entryNote').value = e?.note || '';
  $('entryDelete').hidden = !e;
  $('entrySave').textContent = e ? 'עדכון' : 'שמירה';
  $('entryMsg').textContent = e ? `קיימת הזנה ליום זה: ${fmt(e.mm)} ${mmU}` : '';
  $('entryMsg').className = 'span2 msg';
}
async function saveEntry(ev) {
  ev.preventDefault();
  const date = $('entryDate').value;
  const mm = Number($('entryMm').value.replace(',', '.'));
  const msg = $('entryMsg');
  if (!date || !Number.isFinite(mm) || mm < 0) { msg.textContent = 'נא להזין תאריך וכמות תקינה'; msg.className = 'span2 msg bad'; return; }
  if (mm > 200 && !confirm(`${fmt(mm)} מ"מ ביום אחד זו כמות חריגה מאוד. לשמור?`)) return;
  $('entrySave').disabled = true;
  try {
    await api(`/api/daily/${date}`, { method: 'PUT', body: JSON.stringify({ mm, note: $('entryNote').value }) });
    await refreshAfterEdit(date, mm === 0 ? `היום ${fDate(date, false)} נמחק` : `נשמר: ${fDate(date, false)} — ${fmt(mm)} ${mmU} ✓`);
  } catch (e) { msg.textContent = e.message; msg.className = 'span2 msg bad'; if (e.status === 403) setTimeout(() => location.reload(), 1500); }
  finally { $('entrySave').disabled = false; }
}
async function deleteEntry() {
  const date = $('entryDate').value;
  if (!confirm(`למחוק את המדידה של ${fDate(date)}?`)) return;
  try {
    await api(`/api/daily/${date}`, { method: 'DELETE' });
    await refreshAfterEdit(date, `המדידה של ${fDate(date, false)} נמחקה`);
  } catch (e) { $('entryMsg').textContent = e.message; $('entryMsg').className = 'span2 msg bad'; }
}
async function refreshAfterEdit(date, text) {
  const raw = await api('/api/data');
  state.M = buildModel(raw);
  renderAll();
  $('entryDate').value = date;
  fillEntry(date);
  $('entryMsg').textContent = text; $('entryMsg').className = 'span2 msg ok';
  if ($('auditBox').open) loadAudit();
}
async function loadAudit() {
  try {
    const { log } = await api('/api/audit');
    const act = { insert: 'הוספה', update: 'עדכון', delete: 'מחיקה' };
    $('auditList').innerHTML = log.length ? log.map((r) => `<div>${esc(r.at.replace('T', ' ').slice(0, 16))} UTC · ${esc(r.username)} · ${act[r.action] || esc(r.action)} ${esc(r.date)}: ${r.old_mm != null ? fmt(r.old_mm) + ' ← ' : ''}${r.new_mm != null ? fmt(r.new_mm) : '—'}</div>`).join('') : '<div>אין שינויים עדיין</div>';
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
      await loadData();
      selectTab('edit');
    } catch (err) { $('loginErr').textContent = err.message; }
    finally { $('loginSubmit').disabled = false; }
  });
  $('logoutBtn').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => {}); location.hash = ''; location.reload(); });

  $('entryForm').addEventListener('submit', saveEntry);
  $('entryDate').addEventListener('change', (e) => fillEntry(e.target.value));
  $('entryDelete').addEventListener('click', deleteEntry);
  $('editList').addEventListener('click', (e) => {
    const row = e.target.closest('.edit-row'); if (!row) return;
    $('entryDate').value = row.dataset.date; fillEntry(row.dataset.date);
    $('entryForm').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('entryMm').focus({ preventScroll: true });
  });
  $('calGrid').addEventListener('click', (e) => {
    const b = e.target.closest('.cal-d'); if (!b) return;
    const s = state.M.byYear.get(Number($('calSeason').value));
    const d = s?.daily.find((x) => x.date === b.dataset.d);
    $('calInfo').textContent = `${wdFmt.format(new Date(b.dataset.d + 'T12:00:00Z'))}, ${fDate(b.dataset.d)}: ${d ? fmt(d.mm) + ' ' + mmU + (d.note ? ' — ' + d.note : '') : 'לא ירד גשם'}`;
  });
  $('auditBox').addEventListener('toggle', (e) => { if (e.target.open) loadAudit(); });
  $('exportCsv').addEventListener('click', exportCsv);
  $('exportXlsx').addEventListener('click', exportXlsx);

  // מצב כהה/בהיר — לצבוע מחדש את הגרפים
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => state.M && renderAll());
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

function start() { wire(); boot(); }
if (window.Chart) start(); else window.addEventListener('load', start, { once: true });
