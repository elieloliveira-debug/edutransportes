// =====================================================================
//  Banco de materiais – misturas asfálticas e solos/materiais granulares
//  Valores típicos de literatura (aproximados). Todos podem ser editados
//  na interface; aqui ficam apenas os presets.
// =====================================================================

// Ligantes – relação viscosidade × temperatura ASTM D2493 (A-VTS):
//   log10(log10(η[cP])) = A + VTS · log10(T[°Rankine])
// Os pares A-VTS são aproximações calibradas para viscosidades Brookfield
// típicas a 135–150 °C de ligantes brasileiros (equivalência PG indicativa).
export const BINDERS = {
  cap85100: { name: 'CAP 85/100 (≈ PG 58-22)', A: 10.594, VTS: -3.548, Gb: 1.010 },
  cap5070:  { name: 'CAP 50/70 (≈ PG 64-22)',  A: 10.3123, VTS: -3.440, Gb: 1.030 },
  cap3045:  { name: 'CAP 30/45 (≈ PG 70-22)',  A: 10.1266, VTS: -3.370, Gb: 1.035 },
  amp6085:  { name: 'AMP 60/85 – SBS (≈ PG 76-22)', A: 9.8147, VTS: -3.250, Gb: 1.020 },
  ab:       { name: 'Asfalto-borracha AB8',     A: 9.1335, VTS: -3.000, Gb: 1.040 },
};

// Agregados – densidades e ângulo de atrito interno equivalente do esqueleto
export const AGGREGATES = {
  granito:  { name: 'Granito / gnaisse',       Gsb: 2.640, Gse: 2.670, phi: 42, color: 0x9a948c },
  basalto:  { name: 'Basalto',                 Gsb: 2.850, Gse: 2.890, phi: 44, color: 0x55555c },
  calcario: { name: 'Calcário',                Gsb: 2.700, Gse: 2.720, phi: 40, color: 0xc9c2b0 },
  seixo:    { name: 'Seixo rolado (arredondado)', Gsb: 2.620, Gse: 2.640, phi: 34, color: 0xb49a78 },
  escoria:  { name: 'Escória de aciaria',      Gsb: 3.300, Gse: 3.380, phi: 45, color: 0x6b5d52 },
};

// Tamanho máximo nominal (TMN) – critérios Superpave (AASHTO M 323)
//   VMAmin: VAM mínimo  | VMAlock: VAM do esqueleto travado (limite físico)
//   PbRef: teor de ligante de referência | fines: % passante 0,075 mm típico
export const NMAS = {
  '9.5':  { label: '9,5 mm',  VMAmin: 15, VMAlock: 13.0, PbRef: 5.6, dmin: 2.36, dmax: 12.5 },
  '12.5': { label: '12,5 mm', VMAmin: 14, VMAlock: 12.0, PbRef: 5.0, dmin: 4.75, dmax: 19.0 },
  '19':   { label: '19 mm',   VMAmin: 13, VMAlock: 11.0, PbRef: 4.6, dmin: 4.75, dmax: 25.0 },
  '25':   { label: '25 mm',   VMAmin: 12, VMAlock: 10.0, PbRef: 4.2, dmin: 4.75, dmax: 37.5 },
  '37.5': { label: '37,5 mm', VMAmin: 11, VMAlock: 9.0,  PbRef: 3.8, dmin: 9.5,  dmax: 50.0 },
};

// Tipo de graduação – efeitos sobre a compactabilidade
export const GRADATIONS = {
  densa:  { name: 'Densa (próxima à linha de máx. densidade)', G0shift: 0.0,  sFactor: 1.00, phiShift: 0.0,  VMAlockShift: 0.0,  PbShift: 0.0,  p200: 5.0, coarseFrac: 0.50 },
  grossa: { name: 'Grossa (abaixo da LMD)',                   G0shift: -2.0, sFactor: 1.10, phiShift: 1.5,  VMAlockShift: 0.8,  PbShift: 0.2,  p200: 4.0, coarseFrac: 0.62 },
  fina:   { name: 'Fina (acima da LMD)',                      G0shift: 1.5,  sFactor: 0.92, phiShift: -1.5, VMAlockShift: -0.8, PbShift: -0.2, p200: 6.5, coarseFrac: 0.38 },
  sma:    { name: 'SMA – descontínua (esqueleto pétreo)',     G0shift: -3.0, sFactor: 1.12, phiShift: 4.0,  VMAlockShift: 4.0,  PbShift: 1.2,  p200: 9.0, coarseFrac: 0.75 },
  cpa:    { name: 'CPA – porosa / aberta',                    G0shift: -6.0, sFactor: 0.80, phiShift: 3.0,  VMAlockShift: 10.0, PbShift: -0.5, p200: 3.0, coarseFrac: 0.85 },
};

// Presets de misturas asfálticas
export const MIX_PRESETS = {
  cbuq125: { name: 'CA Superpave 12,5 mm densa', aggregate: 'granito', nmas: '12.5', gradation: 'densa', binder: 'cap5070', Pb: 5.0, T: 150 },
  cbuq19:  { name: 'CA Superpave 19 mm grossa',  aggregate: 'basalto', nmas: '19',   gradation: 'grossa', binder: 'cap3045', Pb: 4.7, T: 155 },
  cbuq95:  { name: 'CA 9,5 mm fina (calcário)',  aggregate: 'calcario', nmas: '9.5', gradation: 'fina', binder: 'cap85100', Pb: 5.6, T: 140 },
  sma:     { name: 'SMA 12,5 mm com polímero',   aggregate: 'granito', nmas: '12.5', gradation: 'sma', binder: 'amp6085', Pb: 6.2, T: 160 },
  cpa:     { name: 'CPA (camada porosa de atrito)', aggregate: 'granito', nmas: '12.5', gradation: 'cpa', binder: 'amp6085', Pb: 4.5, T: 160 },
  seixo:   { name: 'CA 12,5 mm com seixo rolado', aggregate: 'seixo', nmas: '12.5', gradation: 'densa', binder: 'cap5070', Pb: 5.0, T: 150 },
};

// Solos e materiais granulares (compactação giratória de solos)
//   Gs: densidade dos grãos | phi: atrito (°) | c: coesão aparente (kPa)
//   wopt: umidade ótima de referência (%) | Va_res: ar ocluso residual (%)
export const SOILS = {
  lg:  { name: 'Solo laterítico argiloso (LG′)',      Gs: 2.72, phi: 28, c: 40, wopt: 18.0, Va_res: 3.0, color: 0xa0462a, dmax: 4.8 },
  la:  { name: 'Areia argilosa laterítica (LA′)',     Gs: 2.66, phi: 33, c: 20, wopt: 11.0, Va_res: 3.0, color: 0xc0703a, dmax: 4.8 },
  ns:  { name: 'Solo siltoso não laterítico (NS′)',   Gs: 2.68, phi: 30, c: 10, wopt: 16.0, Va_res: 3.5, color: 0x9c8a6a, dmax: 4.8 },
  bgs: { name: 'Brita graduada simples (BGS)',        Gs: 2.75, phi: 45, c: 0,  wopt: 5.5,  Va_res: 2.5, color: 0x8f8f8f, dmax: 25 },
  sc:  { name: 'Solo-cimento (areia + 6 % cimento)',  Gs: 2.68, phi: 36, c: 30, wopt: 10.5, Va_res: 3.0, color: 0xb5a58a, dmax: 4.8 },
};

// Níveis de compactação Superpave (AASHTO R 35) por tráfego (N ESAL, milhões)
export const TRAFFIC = {
  t1: { name: '< 0,3 milhão',   Nini: 6, Ndes: 50,  Nmax: 75,  GiniMax: 91.5, VFA: [70, 80] },
  t2: { name: '0,3 a < 3 milhões', Nini: 7, Ndes: 75,  Nmax: 115, GiniMax: 90.5, VFA: [65, 78] },
  t3: { name: '3 a < 30 milhões',  Nini: 8, Ndes: 100, Nmax: 160, GiniMax: 89.0, VFA: [65, 75] },
  t4: { name: '≥ 30 milhões',      Nini: 9, Ndes: 125, Nmax: 205, GiniMax: 89.0, VFA: [65, 75] },
};
