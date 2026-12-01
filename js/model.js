// =====================================================================
//  Modelo físico (contínuo) da compactação giratória – SGC / Superpave
//
//  Estado: G = %Gmm (densidade relativa à densidade sem vazios da mistura)
//  Só o AR é compressível: sólidos e líquido (ligante ou água) conservam
//  volume. A densificação por giro segue uma lei de encruamento
//  logarítmica (análoga à compressão secundária, Cα):
//
//     dG/dN = A · exp(-(G − G0)/s) · [1 − exp(-(Glim − G)/δ)]
//
//  • A  – mobilidade inicial (∝ deformação cisalhante plástica imposta
//          pelo ângulo de giro, √(σv), lubrificação e inverso da
//          resistência friccional + viscosa do material)
//  • s  – inclinação logarítmica (k = s·ln10 ≈ %Gmm por década de giros)
//  • G0 – densidade após o pré-carregamento estático (N = 0)
//  • Glim – limite físico: VAM do esqueleto travado preenchido pelo
//          líquido (ligante efetivo / água) + ar ocluso
//  Integração numérica por Runge-Kutta de 4ª ordem.
// =====================================================================
import { BINDERS, AGGREGATES, GRADATIONS, NMAS, SOILS, TRAFFIC } from './materials.js';

const DEG = Math.PI / 180;
const RHO_W = 1.0; // g/cm³ (água a ~4–25 °C)

// Constantes de calibração (mistura de referência: 12,5 mm densa, granito,
// CAP 50/70 a 0,28 Pa·s, 600 kPa, 1,16°, 30 rpm → ≈ 88 %Gmm @ 8 giros,
// ≈ 96 %Gmm @ 100 giros)
const REF = { A: 7.9, s: 3.25, G0: 78.0, gammaY: 0.012, delta: 0.8 };
const SOIL_REF = { A: 5.0, s: 4.0, G0: 76.0, delta: 0.6 };

// ---------- viscosidade do ligante (ASTM D2493, A-VTS) -------------------
export function binderViscosity(binder, T_C) {
  const TR = T_C * 1.8 + 32 + 459.67;
  const ll = binder.A + binder.VTS * Math.log10(TR);
  return Math.pow(10, Math.pow(10, ll)) / 1000; // Pa·s
}
export function tempForViscosity(binder, eta) {
  const ll = Math.log10(Math.log10(eta * 1000));
  const TR = Math.pow(10, (ll - binder.A) / binder.VTS);
  return (TR - 459.67 - 32) / 1.8;
}

// deformação cisalhante plástica imposta por giro
function plasticShear(thetaDeg, Rfric) {
  const gy = REF.gammaY * Math.sqrt(Rfric);
  return Math.max(1e-4, Math.tan(thetaDeg * DEG) - gy);
}

// ---------------------------------------------------------------------
export function createModel(cfg) {
  const r_cm = cfg.diameter / 20;          // mm → raio em cm
  const area = Math.PI * r_cm * r_cm;      // cm²
  const p = cfg.pressure;                  // kPa
  const theta = cfg.angle;                 // graus (interno)
  const rpm = cfg.rpm;
  const m = { cfg, area, kind: cfg.kind };

  if (cfg.kind === 'asphalt') {
    const agg = { ...AGGREGATES[cfg.aggregate], ...(cfg.aggOverride || {}) };
    const grad = GRADATIONS[cfg.gradation];
    const nm = NMAS[cfg.nmas];
    const binder = { ...BINDERS[cfg.binder], ...(cfg.binderOverride || {}) };
    const Pb = cfg.Pb, Ps = 100 - Pb;
    const Gsb = agg.Gsb, Gse = agg.Gse, Gb = binder.Gb;

    // --- volumetria (Asphalt Institute MS-2) ---
    const Gmm = 100 / (Ps / Gse + Pb / Gb);
    const Pba = 100 * Gb * (Gse - Gsb) / (Gsb * Gse);
    const Pbe = Pb - Pba * Ps / 100;
    const VMAlock = nm.VMAlock + grad.VMAlockShift;
    const Gmb_lock = Gsb * (100 - VMAlock) / Ps;
    const Vbe_lock = Pbe * Gmb_lock / Gb;
    const Va_min = Math.max(0.5, VMAlock - Vbe_lock);
    const Glim = 100 - Va_min;

    // --- reologia e resistência ---
    const eta = binderViscosity(binder, cfg.T);
    const phi = agg.phi + grad.phiShift;
    const Rfric = Math.tan(phi * DEG) / Math.tan(42 * DEG);
    const Rvisc = 0.25 * Math.sqrt(eta / 0.28) * Math.pow(rpm / 30, 0.3);
    const R = (Rfric + Rvisc) / 1.25;
    const PbRef = nm.PbRef + grad.PbShift;
    const lub = Math.exp(0.18 * (Pb - PbRef));
    const gp = plasticShear(theta, Rfric) / plasticShear(1.16, 1);

    const A = REF.A * gp * Math.sqrt(p / 600) * lub / Math.pow(R, 1.5);
    const s = REF.s * grad.sFactor * Math.sqrt(Rfric);
    const G0 = Math.min(Glim - 3,
      REF.G0 + grad.G0shift + 1.2 * (Pb - PbRef) - 6 * (Rfric - 1)
      - 0.8 * Math.log(eta / 0.28) + 1.5 * Math.log(p / 600));

    Object.assign(m, {
      Gmm, Gsb, Gse, Gb, Pb, Ps, Pba, Pbe, Va_min, Glim, VMAlock, eta, phi, Rfric, R,
      A, s, G0, delta: REF.delta, dust: grad.p200 / Pbe, binder, agg, grad, nm,
      rhoVoidless: Gmm * RHO_W, tanPhi: Math.tan(phi * DEG),
      color: agg.color,
      compactT: [tempForViscosity(binder, 0.31), tempForViscosity(binder, 0.25)],
    });
  } else {
    const soil = { ...SOILS[cfg.soil], ...(cfg.soilOverride || {}) };
    const w = cfg.w / 100, wopt = soil.wopt / 100, Gs = soil.Gs;
    const Vres = soil.Va_res / 100;
    // porosidade de travamento: na umidade ótima o ar remanescente = ar ocluso
    const nLock = (Vres + wopt * Gs) / (1 + wopt * Gs);
    const gdMaxRef = Gs * (1 - nLock) * RHO_W;            // γd,máx de referência
    const wr = w / wopt;
    // ramo seco: sucção/atrito capilar impedem o travamento denso do esqueleto
    const gdLock = gdMaxRef * (wr < 1 ? 1 - 0.35 * Math.pow(1 - wr, 2) - 0.05 * (1 - wr) : 1);
    const Va_min = 100 * Math.max(Vres, (1 - gdLock / Gs) - w * gdLock);
    const Glim = 100 - Va_min;
    const rhoVoidless = (1 + w) / (1 / Gs + w) * RHO_W; // densidade úmida sem ar

    const Rfric = Math.tan(soil.phi * DEG) / Math.tan(42 * DEG);
    const R = Rfric + soil.c / 300;
    const lub = wr <= 1 ? 0.3 + 0.7 * Math.pow(wr, 2) : 1 + 0.25 * (wr - 1);
    const gp = plasticShear(theta, Rfric) / plasticShear(1.16, 1);
    const A = SOIL_REF.A * gp * Math.sqrt(p / 600) * lub / Math.pow(R, 1.5);
    const s = SOIL_REF.s * Math.pow(Rfric, 0.25);
    const G0 = Math.min(Glim - 3, SOIL_REF.G0 + 5 * (Math.min(wr, 1.3) - 1) + 1.5 * Math.log(p / 600));

    Object.assign(m, {
      soil, w, wopt, Gs, nLock, Va_min, Glim, rhoVoidless, gdMaxRef, Rfric, R,
      A, s, G0, delta: SOIL_REF.delta, tanPhi: Math.tan(soil.phi * DEG),
      color: soil.color,
    });
  }

  // ---------- dinâmica ----------
  m.rate = (G) => {
    if (G >= m.Glim) return 0;
    return m.A * Math.exp(-(G - m.G0) / m.s) * (1 - Math.exp(-(m.Glim - G) / m.delta));
  };
  // avança ΔN giros (RK4 com sub-passos)
  m.advance = (G, dN = 1, sub = 12) => {
    const h = dN / sub;
    for (let i = 0; i < sub; i++) {
      const k1 = m.rate(G);
      const k2 = m.rate(G + 0.5 * h * k1);
      const k3 = m.rate(G + 0.5 * h * k2);
      const k4 = m.rate(G + h * k3);
      G = Math.min(m.Glim - 1e-6, G + h / 6 * (k1 + 2 * k2 + 2 * k3 + k4));
    }
    return G;
  };
  m.curve = (Nend) => {
    const out = [m.G0];
    let G = m.G0;
    for (let n = 1; n <= Nend; n++) { G = m.advance(G); out.push(G); }
    return out;
  };

  // ---------- estado / propriedades derivadas ----------
  m.state = (G, N) => {
    const rho = G / 100 * m.rhoVoidless;            // densidade aparente (g/cm³)
    const h_mm = 10 * cfg.mass / (rho * area);      // altura do corpo de prova
    const Va = 100 - G;
    const st = { N, G, rho, h_mm, Va };
    // resistência ao cisalhamento estimada (kPa) – Mohr-Coulomb mobilizado
    const mob = 1 - 0.45 * Math.exp(-(G - m.G0) / 4);
    let tau;
    if (m.kind === 'asphalt') {
      st.Gmb = rho / RHO_W;
      st.VMA = 100 - st.Gmb * m.Ps / m.Gsb;
      st.VFA = 100 * (st.VMA - Va) / st.VMA;
      const over = 1 / (1 + Math.exp(-(st.VFA - 82) / 2.5)); // lubrificação por excesso de ligante
      tau = p * (0.55 + 0.6 * m.tanPhi) * mob * (1 - 0.3 * over)
          + 30 * Math.sqrt(m.eta / 0.28) * Math.pow(rpm / 30, 0.3);
    } else {
      st.gd = rho / (1 + m.w);
      st.e = m.Gs * RHO_W / st.gd - 1;
      st.Sr = 100 * m.w * m.Gs / st.e;
      st.GC = 100 * st.gd / m.gdMaxRef;
      const sat = 1 / (1 + Math.exp(-(st.Sr - 92) / 2)); // poropressão perto da saturação
      tau = (p * (0.45 + 0.6 * m.tanPhi) * mob + m.soil.c) * (1 - 0.35 * sat);
    }
    st.tau = tau;
    st.t_s = N * 60 / rpm; // tempo real do ensaio
    return st;
  };

  // massa para atingir a altura-alvo em N giros
  m.massForHeight = (N, h_mm) => {
    const G = m.curve(N)[N];
    return G / 100 * m.rhoVoidless * area * h_mm / 10;
  };
  return m;
}

const br = (v, d) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

export function trafficLevels(key) { return TRAFFIC[key]; }

// Verificação dos critérios Superpave (AASHTO M 323 / R 35)
export function checkCriteria(model, traffic, curve) {
  const tr = TRAFFIC[traffic];
  const at = (N) => (N < curve.length ? model.state(curve[N], N) : null);
  const ini = at(tr.Nini), des = at(tr.Ndes), max = at(tr.Nmax);
  const rows = [];
  if (ini) rows.push({ k: `%Gmm @ Nini (${tr.Nini})`, v: br(ini.G, 1), lim: `≤ ${br(tr.GiniMax, 1)}`, ok: ini.G <= tr.GiniMax });
  if (des) {
    rows.push({ k: `Va @ Ndes (${tr.Ndes})`, v: br(des.Va, 1) + ' %', lim: '4,0 ± 0,5 %', ok: Math.abs(des.Va - 4) <= 0.5 });
    rows.push({ k: 'VAM @ Ndes', v: br(des.VMA, 1) + ' %', lim: `≥ ${model.nm.VMAmin} %`, ok: des.VMA >= model.nm.VMAmin });
    rows.push({ k: 'RBV (VFA) @ Ndes', v: br(des.VFA, 0) + ' %', lim: `${tr.VFA[0]}–${tr.VFA[1]} %`, ok: des.VFA >= tr.VFA[0] && des.VFA <= tr.VFA[1] });
  }
  if (max) rows.push({ k: `%Gmm @ Nmax (${tr.Nmax})`, v: br(max.G, 1), lim: '≤ 98,0', ok: max.G <= 98 });
  rows.push({ k: 'Proporção pó/ligante', v: br(model.dust, 2), lim: '0,6–1,2', ok: model.dust >= 0.6 && model.dust <= 1.2 });
  return rows;
}
