// Gráficos (Chart.js – global `Chart`)
/* global Chart */
const GRID = '#2c3340', TICK = '#98a2b3';
Chart.defaults.color = TICK;
Chart.defaults.font.size = 10.5;

const axis = (title, extra = {}) => ({
  title: { display: !!title, text: title, color: TICK },
  grid: { color: GRID }, ticks: { color: TICK }, ...extra,
});

function lineChart(canvas, { xTitle, yTitle, logX = false, color }) {
  return new Chart(canvas, {
    type: 'line',
    data: { datasets: [{ label: 'simulado', data: [], borderColor: color, backgroundColor: color, pointRadius: 0, borderWidth: 2, tension: 0 }] },
    options: {
      animation: false, responsive: true, maintainAspectRatio: false, parsing: false,
      plugins: { legend: { display: false }, tooltip: { mode: 'nearest', intersect: false } },
      scales: {
        x: axis(xTitle, { type: logX ? 'logarithmic' : 'linear', min: logX ? 1 : 0 }),
        y: axis(yTitle),
      },
    },
  });
}

export class Charts {
  constructor() {
    this.g = lineChart(document.getElementById('cG'), { xTitle: 'Nº de giros (log)', yTitle: '%Gmm', logX: true, color: '#f2a33a' });
    this.h = lineChart(document.getElementById('cH'), { xTitle: 'giros', yTitle: 'mm', color: '#4aa3ff' });
    this.t = lineChart(document.getElementById('cT'), { xTitle: 'giros', yTitle: 'kPa', color: '#3ecf8e' });
  }

  reset({ Nend, marks, limits, yLabel }) {
    const g = this.g;
    g.options.scales.x.max = Nend;
    g.options.scales.y.title.text = yLabel;
    g.data.datasets.length = 1;
    g.data.datasets[0].data = [];
    // linhas de referência (Nini/Ndes/Nmax) e limites de densidade
    for (const m of marks) {
      g.data.datasets.push({ label: m.label, data: [{ x: m.N, y: 70 }, { x: m.N, y: 100 }],
        borderColor: 'rgba(152,162,179,.45)', borderDash: [4, 4], borderWidth: 1, pointRadius: 0 });
    }
    for (const l of limits) {
      g.data.datasets.push({ label: l.label, data: [{ x: 1, y: l.y }, { x: Nend, y: l.y }],
        borderColor: l.color, borderDash: [2, 3], borderWidth: 1, pointRadius: 0 });
    }
    this.fitIdx = g.data.datasets.push({ label: 'ajuste log', data: [], borderColor: 'rgba(255,255,255,.55)',
      borderDash: [6, 4], borderWidth: 1.2, pointRadius: 0 }) - 1;
    g.options.scales.y.min = undefined;
    g.options.scales.y.max = 100;
    this.h.data.datasets[0].data = [];
    this.t.data.datasets[0].data = [];
    this.h.options.scales.x.max = Nend;
    this.t.options.scales.x.max = Nend;
    this.update();
  }

  push(st) {
    if (st.N >= 1) this.g.data.datasets[0].data.push({ x: st.N, y: st.G });
    this.h.data.datasets[0].data.push({ x: st.N, y: st.h_mm });
    this.t.data.datasets[0].data.push({ x: st.N, y: st.tau });
  }

  setFit(a, b, Nend) {
    const d = [];
    for (let N = 1; N <= Nend; N *= 1.25) d.push({ x: N, y: a + b * Math.log10(N) });
    d.push({ x: Nend, y: a + b * Math.log10(Nend) });
    this.g.data.datasets[this.fitIdx].data = d;
  }

  update() {
    const ys = this.g.data.datasets[0].data.map((p) => p.y);
    if (ys.length) this.g.options.scales.y.min = Math.floor(Math.min(...ys) - 2);
    this.g.update('none'); this.h.update('none'); this.t.update('none');
  }
}
