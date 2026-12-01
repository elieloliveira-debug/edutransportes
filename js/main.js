// =====================================================================
//  Orquestração: interface ↔ modelo contínuo ↔ DEM ↔ cena 3D
// =====================================================================
/* global math */
import { BINDERS, AGGREGATES, GRADATIONS, NMAS, SOILS, TRAFFIC, MIX_PRESETS } from './materials.js';
import { createModel, checkCriteria, binderViscosity, tempForViscosity } from './model.js';
import { DEM, DEM_STEPS_PER_GYR } from './dem.js';
import { SGCScene } from './scene.js';
import { Charts } from './charts.js';

const $ = (id) => document.getElementById(id);
const SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100];
const LOAD_TIME = 2.0;  // s (tempo real a 1×) para aplicar a carga vertical
const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–');

// ---------------- preenchimento dos selects ----------------
const fill = (id, obj, label = (o) => o.name) => {
  $(id).innerHTML = Object.entries(obj).map(([k, o]) => `<option value="${k}">${label(o, k)}</option>`).join('');
};
fill('preset', { ...MIX_PRESETS, custom: { name: 'Personalizada' } });
fill('aggregate', AGGREGATES);
fill('nmas', NMAS, (o) => o.label);
fill('gradation', GRADATIONS);
fill('binder', BINDERS);
fill('soil', SOILS);
fill('traffic', TRAFFIC);
$('traffic').value = 't3';

function applyAggregate() {
  const a = AGGREGATES[$('aggregate').value];
  $('Gsb').value = a.Gsb; $('Gse').value = a.Gse; $('phi').value = a.phi;
}
function applyBinder() {
  const b = BINDERS[$('binder').value];
  $('A').value = b.A; $('VTS').value = b.VTS; $('Gb').value = b.Gb;
}
function applyPreset() {
  const p = MIX_PRESETS[$('preset').value];
  if (!p) return;
  for (const k of ['aggregate', 'nmas', 'gradation', 'binder']) $(k).value = p[k];
  $('Pb').value = p.Pb; $('T').value = p.T;
  applyAggregate(); applyBinder();
}
function applySoil() {
  const s = SOILS[$('soil').value];
  $('Gs').value = s.Gs; $('wopt').value = s.wopt; $('sphi').value = s.phi; $('sc').value = s.c;
  $('w').value = s.wopt;
}
applyPreset(); applySoil();

// ---------------- leitura da configuração ----------------
function readCfg() {
  const kind = $('kind').value;
  const cfg = {
    kind,
    diameter: +$('diameter').value,
    pressure: +$('pressure').value,
    angle: +$('angle').value,
    rpm: +$('rpm').value,
    mass: +$('mass').value,
    traffic: $('traffic').value,
  };
  if (kind === 'asphalt') {
    Object.assign(cfg, {
      aggregate: $('aggregate').value, nmas: $('nmas').value, gradation: $('gradation').value,
      binder: $('binder').value, Pb: +$('Pb').value, T: +$('T').value,
      aggOverride: { Gsb: +$('Gsb').value, Gse: Math.max(+$('Gse').value, +$('Gsb').value), phi: +$('phi').value },
      binderOverride: { A: +$('A').value, VTS: +$('VTS').value, Gb: +$('Gb').value },
    });
  } else {
    Object.assign(cfg, {
      soil: $('soil').value, w: +$('w').value,
      soilOverride: { Gs: +$('Gs').value, wopt: +$('wopt').value, phi: +$('sphi').value, c: +$('sc').value },
    });
  }
  return cfg;
}

// ---------------- estado da simulação ----------------
const scene = new SGCScene($('three'));
const charts = new Charts();
const dem = new DEM();
const S = {
  running: false, phase: 'idle', gyr: 0, lastN: -1, loadT: 0, endT: 0,
  model: null, curve: null, Nend: 0, data: [], hStart: 0, h0: 0, marks: [], stepMs: 2,
};

function targetN(cfg) {
  if (cfg.kind === 'soil') return Math.max(10, Math.round(+$('Nsoil').value));
  const tr = TRAFFIC[cfg.traffic];
  return $('stopAt').value === 'ndes' ? tr.Ndes : tr.Nmax;
}
function designN(cfg) { return cfg.kind === 'soil' ? targetN(cfg) : TRAFFIC[cfg.traffic].Ndes; }

function reset() {
  S.running = false;
  $('btnStart').textContent = '▶ Iniciar';
  let cfg = readCfg();
  let model = createModel(cfg);
  if ($('massAuto').checked) {
    const hTarget = cfg.diameter === 150 ? 115 : 63.5;
    cfg.mass = Math.round(model.massForHeight(designN(cfg), hTarget));
    $('mass').value = cfg.mass;
    model = createModel(cfg);
  }
  S.cfg = cfg; S.model = model;
  S.Nend = targetN(cfg);
  S.curve = model.curve(S.Nend + 1);
  S.data = []; S.gyr = 0; S.lastN = -1; S.loadT = 0; S.endT = 0; S.phase = 'idle';
  S.h0 = model.state(S.curve[0], 0).h_mm / 10;
  S.hStart = S.h0 * 1.15;  // mistura solta antes da carga

  // ---- DEM ----
  const R = cfg.diameter / 20;
  const n = +$('nPart').value;
  let dmin, dmax, drag, friction, colors = [], matrixColor;
  if (cfg.kind === 'asphalt') {
    dmin = model.nm.dmin; dmax = model.nm.dmax * 0.85;
    drag = Math.min(40, Math.max(6, 12 * Math.sqrt(model.eta / 0.28)));
    friction = 0.6 * model.tanPhi;
    matrixColor = 0x2b211a; // mástique asfáltico (ligante + fíler)
  } else {
    dmin = model.soil.dmax > 10 ? 4.75 : 1.5; dmax = model.soil.dmax > 10 ? model.soil.dmax : 9;
    drag = 10 + model.soil.c / 4;
    friction = 0.6 * model.tanPhi;
    matrixColor = shade(model.color, 0.55);
  }
  if (n > 0) {
    dem.build({ R, n, hStart: S.hStart, phi0: 0.26, dmin, dmax, drag, friction, density: 2.6 });
  } else {
    dem.particles = []; dem.radii = []; dem.speed = new Float32Array(0);
  }
  for (let i = 0; i < dem.particles.length; i++) {
    const v = 0.75 + Math.random() * 0.4;
    if (cfg.kind === 'asphalt') {
      // agregado recoberto por ligante – mistura entre cor da rocha e preto
      const coat = 0.35 + Math.random() * 0.3;
      colors.push(mix(shade(model.color, v), 0x0d0d0d, coat));
    } else colors.push(shade(model.color, v));
  }
  scene.setup({ R, moldH: Math.max(25, S.hStart * 1.7), nParticles: dem.particles.length, radii: dem.radii,
    colors, matrixColor, cutaway: $('cutaway').checked });
  scene.setMatrixVisible($('showMatrix').checked);

  // ---- gráficos ----
  const marks = [], limits = [];
  if (cfg.kind === 'asphalt') {
    const tr = TRAFFIC[cfg.traffic];
    marks.push({ N: tr.Nini, label: 'Nini' }, { N: tr.Ndes, label: 'Ndes' });
    if (S.Nend >= tr.Nmax) marks.push({ N: tr.Nmax, label: 'Nmax' });
    limits.push({ y: tr.GiniMax, label: 'lim. Nini', color: 'rgba(74,163,255,.6)' },
      { y: 96, label: 'Ndes', color: 'rgba(62,207,142,.6)' },
      { y: 98, label: 'lim. Nmax', color: 'rgba(255,107,107,.6)' });
  } else {
    limits.push({ y: 100 - model.soil.Va_res, label: 'saturação (ar ocluso)', color: 'rgba(74,163,255,.6)' });
  }
  S.marks = marks;
  $('hGlabel').textContent = cfg.kind === 'asphalt' ? '%Gmm' : '% dens.';
  charts.reset({ Nend: S.Nend, marks, limits, yLabel: cfg.kind === 'asphalt' ? '%Gmm' : '% dens. sem ar' });
  record(0);
  $('fit').innerHTML = '';
  $('btnCsv').disabled = true;
  renderParams();
  renderResults();
  updateInfo();
  updateLegend();
  setPhase('Pronto – pressione Iniciar');
  draw(0);
}

// ---------------- auxiliares de cor ----------------
function shade(hex, k) {
  const r = Math.min(255, ((hex >> 16) & 255) * k), g = Math.min(255, ((hex >> 8) & 255) * k), b = Math.min(255, (hex & 255) * k);
  return (r << 16) | (g << 8) | b;
}
function mix(a, b, t) {
  const ch = (h, s) => (h >> s) & 255;
  const m = (s) => Math.round(ch(a, s) * (1 - t) + ch(b, s) * t);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}

// ---------------- dinâmica ----------------
function Gat(g) {
  const i = Math.floor(g), f = g - i;
  const a = S.curve[Math.min(i, S.curve.length - 1)], b = S.curve[Math.min(i + 1, S.curve.length - 1)];
  return a + (b - a) * f;
}
const hAt = (g) => S.model.state(Gat(g), g).h_mm / 10;
const tanVis = () => Math.tan((+$('angle').value * +$('exag').value) * Math.PI / 180);

function stepDEM(fromG, toG, hFn, tFn) {
  if (!dem.particles.length) return;
  // orçamento de ~9 ms de DEM por quadro (média móvel do custo por passo)
  const maxSteps = Math.max(2, Math.min(16, Math.floor(9 / S.stepMs)));
  const n = Math.max(1, Math.min(maxSteps, Math.ceil((toG - fromG) * DEM_STEPS_PER_GYR)));
  const t0 = performance.now();
  for (let i = 1; i <= n; i++) {
    const g = fromG + (toG - fromG) * (i / n);
    dem.step(hFn(g), 2 * Math.PI * g, tFn(g));
  }
  S.stepMs = 0.9 * S.stepMs + 0.1 * (performance.now() - t0) / n;
}

function record(N) {
  const st = S.model.state(S.curve[N], N);
  S.data.push(st);
  charts.push(st);
  S.lastN = N;
}

function tick(dtReal) {
  const speed = SPEEDS[+$('speed').value];
  const rpm = S.cfg.rpm;
  if (S.phase === 'loading') {
    S.loadT += dtReal * speed;
    const f = Math.min(1, S.loadT / LOAD_TIME);
    const e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
    const hNow = S.hStart + (S.h0 - S.hStart) * e;
    if (dem.particles.length) for (let i = 0; i < 3; i++) dem.step(hNow, 0, 0);
    S.hNow = hNow; S.pressureFrac = f;
    if (f >= 1) { S.phase = 'gyrating'; setPhase(`Girando – ${S.cfg.angle.toFixed(2)}° · ${rpm} rpm · ${S.cfg.pressure} kPa`); }
  } else if (S.phase === 'gyrating') {
    const g0 = S.gyr;
    const g1 = Math.min(S.Nend, g0 + dtReal * speed * rpm / 60);
    const ramp = (g) => tanVis() * Math.min(1, g / 0.25);
    stepDEM(g0, g1, hAt, ramp);
    S.gyr = g1;
    let added = false;
    while (S.lastN < Math.floor(g1)) { record(S.lastN + 1); added = true; }
    if (added) { charts.update(); renderResults(); }
    S.hNow = hAt(g1);
    if (g1 >= S.Nend) { S.phase = 'unloading'; setPhase('Removendo inclinação e aliviando carga…'); }
  } else if (S.phase === 'unloading') {
    S.endT += dtReal * speed;
    const f = Math.min(1, S.endT / 1.0);
    const t = tanVis() * (1 - f);
    if (dem.particles.length) dem.step(S.hNow, 2 * Math.PI * S.gyr, t);
    S.pressureFrac = 1 - f;
    if (f >= 1) finish();
  }
}

function finish() {
  S.phase = 'done'; S.running = false;
  $('btnStart').textContent = '▶ Iniciar';
  setPhase('Ensaio concluído');
  // regressão %G = a + b·log10(N) com math.js (mínimos quadrados)
  const pts = S.data.filter((d) => d.N >= 1);
  const X = math.matrix(pts.map((d) => [1, Math.log10(d.N)]));
  const y = math.matrix(pts.map((d) => [d.G]));
  const Xt = math.transpose(X);
  const beta = math.lusolve(math.multiply(Xt, X), math.multiply(Xt, y));
  const a = beta.get([0, 0]), b = beta.get([1, 0]);
  const yy = pts.map((d) => d.G), mean = math.mean(yy);
  const ssr = math.sum(pts.map((d) => (d.G - (a + b * Math.log10(d.N))) ** 2));
  const sst = math.sum(yy.map((v) => (v - mean) ** 2));
  const r2 = 1 - ssr / sst;
  charts.setFit(a, b, S.Nend); charts.update();
  const N92 = Math.pow(10, (92 - a) / b);
  $('fit').innerHTML = `Ajuste: <b>%G = ${fmt(a, 2)} + ${fmt(b, 2)}·log N</b> (R² = ${fmt(r2, 4)})<br>` +
    `Inclinação k = ${fmt(b, 2)} %/década · C1 (N=1) = ${fmt(a, 1)} %` +
    (S.cfg.kind === 'asphalt' ? ` · N para 92 % Gmm ≈ ${fmt(N92, 0)} giros` : '');
  $('btnCsv').disabled = false;
  renderResults();
}

// ---------------- HUD / tabelas ----------------
function setPhase(t) { $('phase').textContent = t; }

function draw() {
  const g = S.gyr;
  const h = S.phase === 'idle' ? S.hStart : (S.hNow ?? S.h0);
  let tanT = 0;
  if (S.phase === 'gyrating') tanT = tanVis() * Math.min(1, g / 0.25);
  if (S.phase === 'unloading') tanT = tanVis() * (1 - Math.min(1, S.endT / 1.0));
  scene.update({ h, alpha: 2 * Math.PI * g, tanT, bodies: dem.particles, colorMode: $('colorMode').value, speeds: dem.speed });

  const last = S.data[S.data.length - 1];
  const live = S.phase === 'gyrating' || S.phase === 'unloading' || S.phase === 'done' ? S.model.state(Gat(g), g) : null;
  $('hN').textContent = S.phase === 'gyrating' ? Math.floor(g) : (last ? last.N : 0);
  $('hH').textContent = live ? fmt(live.h_mm, 1) + ' mm' : (S.phase === 'loading' ? fmt(h * 10, 1) + ' mm' : '–');
  $('hG').textContent = live ? fmt(live.G, 1) + ' %' : '–';
  $('hVa').textContent = live ? fmt(live.Va, 1) + ' %' : '–';
  $('hTau').textContent = live ? fmt(live.tau, 0) + ' kPa' : '–';
  $('hT').textContent = fmt(g * 60 / S.cfg.rpm, 0) + ' s';
  $('progress').style.width = `${100 * g / S.Nend}%`;
}

function renderResults() {
  const m = S.model, cfg = S.cfg;
  let rows = [];
  if (cfg.kind === 'asphalt') {
    rows = checkCriteria(m, cfg.traffic, S.curve.slice(0, S.lastN + 1));
  } else {
    const st = S.data[S.data.length - 1];
    if (st && st.N > 0) {
      rows = [
        { k: `γd @ N = ${st.N}`, v: fmt(st.gd, 3) + ' g/cm³', lim: '' },
        { k: 'Grau de compactação (γd/γd,máx ref.)', v: fmt(st.GC, 1) + ' %', lim: '≥ 98 %', ok: st.GC >= 98 },
        { k: 'Índice de vazios, e', v: fmt(st.e, 3), lim: '' },
        { k: 'Grau de saturação, Sr', v: fmt(st.Sr, 0) + ' %', lim: '< 90 % (sem poropressão)', ok: st.Sr < 90 },
        { k: 'Ar (Va)', v: fmt(st.Va, 1) + ' %', lim: '' },
      ];
    }
  }
  $('results').innerHTML = rows.length
    ? '<tr><td>Parâmetro</td><td>Valor</td><td>Critério</td><td></td></tr>' + rows.map((r) =>
      `<tr><td>${r.k}</td><td>${r.v}</td><td>${r.lim}</td><td class="${r.ok === undefined ? '' : r.ok ? 'ok' : 'bad'}">${r.ok === undefined ? '' : r.ok ? '✓' : '✗'}</td></tr>`).join('')
    : '<tr><td>Inicie o ensaio para obter os resultados.</td></tr>';
}

function renderParams() {
  const m = S.model;
  const rows = m.kind === 'asphalt' ? [
    ['Gmm (densidade máx. teórica)', fmt(m.Gmm, 3)],
    ['Viscosidade do ligante a ' + S.cfg.T + ' °C', fmt(m.eta, 3) + ' Pa·s'],
    ['Pba / Pbe (absorvido / efetivo)', fmt(m.Pba, 2) + ' % / ' + fmt(m.Pbe, 2) + ' %'],
    ['VAM do esqueleto travado', fmt(m.VMAlock, 1) + ' %'],
    ['Vazios mínimos atingíveis', fmt(m.Va_min, 2) + ' %'],
    ['φ equivalente do esqueleto', fmt(m.phi, 1) + '°'],
    ['Mobilidade inicial A', fmt(m.A, 2) + ' %/giro'],
    ['Inclinação k = s·ln10', fmt(m.s * Math.LN10, 2) + ' %/década'],
    ['%Gmm após pré-carga (G0)', fmt(m.G0, 1) + ' %'],
    ['Massa / altura inicial', fmt(S.cfg.mass, 0) + ' g / ' + fmt(S.h0 * 10, 1) + ' mm'],
  ] : [
    ['Densidade úmida sem ar', fmt(m.rhoVoidless, 3) + ' g/cm³'],
    ['γd,máx de referência', fmt(m.gdMaxRef, 3) + ' g/cm³'],
    ['w / w ótima', fmt(m.w * 100, 1) + ' % / ' + fmt(m.wopt * 100, 1) + ' %'],
    ['Ar mínimo atingível', fmt(m.Va_min, 2) + ' %'],
    ['Mobilidade inicial A', fmt(m.A, 2) + ' %/giro'],
    ['Inclinação k = s·ln10', fmt(m.s * Math.LN10, 2) + ' %/década'],
    ['Massa / altura inicial', fmt(S.cfg.mass, 0) + ' g / ' + fmt(S.h0 * 10, 1) + ' mm'],
  ];
  rows.push(['Partículas DEM (graúdo)', String(dem.particles.length)]);
  $('params').innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
}

function updateInfo() {
  const out = (id, txt) => { $(id + '-o').textContent = txt; };
  out('Pb', fmt(+$('Pb').value, 1) + ' %');
  out('T', $('T').value + ' °C');
  out('w', fmt(+$('w').value, 1) + ' %');
  out('pressure', $('pressure').value + ' kPa');
  out('angle', fmt(+$('angle').value, 2) + '°');
  out('rpm', $('rpm').value + ' rpm');
  out('speed', SPEEDS[+$('speed').value] + '×');
  out('nPart', $('nPart').value);
  out('exag', '×' + $('exag').value);
  const kind = $('kind').value;
  if (kind === 'asphalt') {
    const b = { A: +$('A').value, VTS: +$('VTS').value };
    const T = +$('T').value;
    const eta = binderViscosity(b, T);
    const t1 = tempForViscosity(b, 0.31), t2 = tempForViscosity(b, 0.25);
    const out = T < t1 - 5 || T > t2 + 5;
    $('viscInfo').innerHTML = `η = <b>${fmt(eta, 3)} Pa·s</b> · faixa de compactação (0,28 ± 0,03 Pa·s): <b>${fmt(t1, 0)}–${fmt(t2, 0)} °C</b>` +
      (out ? '<br><span class="warn">Temperatura fora da faixa recomendada.</span>' : '');
    const d = +$('diameter').value, nm = $('nmas').value;
    if (d === 100 && (nm === '25' || nm === '37.5')) $('viscInfo').innerHTML += '<br><span class="warn">TMN ≥ 25 mm exige molde de 150 mm.</span>';
  } else {
    const w = +$('w').value, wo = +$('wopt').value;
    $('soilInfo').innerHTML = `w − w<sub>ót</sub> = <b>${fmt(w - wo, 1)} %</b> (${w < wo ? 'ramo seco' : w > wo ? 'ramo úmido' : 'umidade ótima'})`;
  }
}

function updateLegend() {
  const k = S.cfg.kind;
  $('legend').innerHTML = `Ângulo exibido ×${$('exag').value} (física usa ${fmt(S.cfg.angle, 2)}°).<br>` +
    (k === 'asphalt' ? 'Esferas: agregado graúdo recoberto · Matriz: mástique (ligante + finos).'
      : 'Esferas: grãos/torrões · Matriz: fração fina + água.') +
    '<br>Rolete laranja: posição do excêntrico de giro.';
}

// ---------------- eventos ----------------
const resetIds = ['preset', 'aggregate', 'nmas', 'gradation', 'binder', 'Pb', 'T', 'Gsb', 'Gse', 'phi', 'A', 'VTS', 'Gb',
  'soil', 'w', 'Gs', 'wopt', 'sphi', 'sc', 'traffic', 'stopAt', 'Nsoil', 'pressure', 'angle', 'rpm', 'diameter', 'mass',
  'massAuto', 'nPart', 'cutaway', 'kind'];
for (const id of resetIds) {
  $(id).addEventListener('change', () => {
    if (id === 'preset') applyPreset();
    if (id === 'aggregate') applyAggregate();
    if (id === 'binder') applyBinder();
    if (id === 'soil') applySoil();
    if (['aggregate', 'nmas', 'gradation', 'binder', 'Pb', 'T', 'Gsb', 'Gse', 'phi', 'A', 'VTS', 'Gb'].includes(id)) $('preset').value = 'custom';
    if (id === 'mass') $('massAuto').checked = false;
    if (id === 'kind') {
      const soil = $('kind').value === 'soil';
      $('grp-asphalt').hidden = soil; $('grp-soil').hidden = !soil;
      $('grp-traffic').hidden = soil; $('grp-nsoil').hidden = !soil;
    }
    reset();
  });
}
for (const id of ['Pb', 'T', 'w', 'pressure', 'angle', 'rpm', 'speed', 'nPart', 'exag']) {
  $(id).addEventListener('input', updateInfo);
}
$('exag').addEventListener('input', updateLegend);
$('showMatrix').addEventListener('change', () => scene.setMatrixVisible($('showMatrix').checked));

$('btnStart').addEventListener('click', () => {
  if (S.phase === 'done') reset();
  if (S.phase === 'idle') { S.phase = 'loading'; setPhase(`Aplicando carga vertical (${S.cfg.pressure} kPa)…`); }
  S.running = !S.running;
  $('btnStart').textContent = S.running ? '❚❚ Pausar' : '▶ Continuar';
});
$('btnReset').addEventListener('click', reset);

const cams = [
  { p: [46, 30, 52], t: [0, 9, 0] },
  { p: [4, 16, 30], t: [0, 7, 0] },
  { p: [0.1, 62, 0.1], t: [0, 0, 0] },
  { p: [70, 45, -10], t: [0, 20, 0] },
];
let camIdx = 0;
$('btnCam').addEventListener('click', () => {
  camIdx = (camIdx + 1) % cams.length;
  scene.camera.position.set(...cams[camIdx].p);
  scene.controls.target.set(...cams[camIdx].t);
});

$('btnCsv').addEventListener('click', () => {
  const asph = S.cfg.kind === 'asphalt';
  const head = asph ? 'N;t_s;h_mm;Gmm_pct;Va_pct;VMA_pct;VFA_pct;Gmb;tau_kPa'
    : 'N;t_s;h_mm;Gvoidless_pct;Va_pct;gd_gcm3;e;Sr_pct;GC_pct;tau_kPa';
  const lines = S.data.map((d) => (asph
    ? [d.N, d.t_s, d.h_mm, d.G, d.Va, d.VMA, d.VFA, d.Gmb, d.tau]
    : [d.N, d.t_s, d.h_mm, d.G, d.Va, d.gd, d.e, d.Sr, d.GC, d.tau]).map((v) => (+v).toFixed(4).replace('.', ',')).join(';'));
  const blob = new Blob(['﻿' + [head, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `sgc_${asph ? 'mistura' : 'solo'}_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

// ---------------- laço principal ----------------
let last = performance.now();
function loop(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  if (S.running) tick(dt);
  draw();
  scene.render();
  requestAnimationFrame(loop);
}
// parâmetros de URL (ex.: ?autostart&speed=6) – úteis para aulas/demonstrações
const qs = new URLSearchParams(location.search);
if (qs.has('speed')) $('speed').value = qs.get('speed');
if (qs.has('n')) $('nPart').value = qs.get('n');
if (qs.has('kind')) { $('kind').value = qs.get('kind'); $('kind').dispatchEvent(new Event('change')); }
updateInfo();
reset();
if (qs.has('autostart') || qs.has('selftest')) $('btnStart').click();
if (qs.has('selftest')) { // executa o ensaio inteiro de forma síncrona (teste automatizado)
  for (let i = 0; i < 50000 && S.phase !== 'done'; i++) tick(0.05);
}
requestAnimationFrame(loop);
