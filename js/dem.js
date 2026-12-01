// =====================================================================
//  DEM – Método dos Elementos Discretos com cannon-es
//
//  Representa a fração graúda (esqueleto pétreo / torrões) como esferas
//  rígidas com atrito, imersas numa matriz viscosa (mástique ou solo fino).
//  • Contatos partícula-partícula, base e pistão: solver de restrições do
//    cannon-es (Gauss-Seidel projetado, atrito de Coulomb).
//  • Parede do molde: contorno analítico – cilindro de raio R cujo eixo
//    está inclinado do ângulo de giro θ e em precessão (azimute α) em
//    torno do pivô a meia altura, exatamente como no SGC. Contato do tipo
//    Cundall-Strack: mola-amortecedor normal + atrito de Coulomb
//    tangencial calculado com a velocidade real da parede (ω × r).
//  • Base e pistão permanecem horizontais (o corpo de prova vira um
//    paralelogramo em corte) – a altura do pistão vem do modelo contínuo.
//  • A matriz transmite às partículas o campo de deformação afim do
//    giro + compressão vertical através de arraste viscoso (Stokes):
//        F = m · c · (v_matriz(x) − v)
//    onde c cresce com a viscosidade do ligante / coesão do solo.
// =====================================================================
import * as CANNON from 'cannon-es';

export const DEM_STEPS_PER_GYR = 60;
export const DEM_DT = 1 / 120;

export class DEM {
  constructor() {
    this.world = null;
    this.particles = [];
    this.radii = [];
    this.speed = new Float32Array(0);
  }

  /**
   * @param {object} o
   *  R – raio do molde (cm) | n – nº de partículas | hStart – altura inicial (cm)
   *  phi0 – fração volumétrica de partículas na altura hStart
   *  dmin,dmax – diâmetros reais (mm), usados só para a forma da distribuição
   *  drag – coeficiente de arraste da matriz (1/s) | friction – atrito
   */
  build(o) {
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, 0) });
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.solver.iterations = 8;
    world.allowSleep = false;
    world.defaultContactMaterial.friction = o.friction;
    world.defaultContactMaterial.restitution = 0.02;
    world.defaultContactMaterial.contactEquationStiffness = 5e6;
    world.defaultContactMaterial.contactEquationRelaxation = 4;
    this.world = world;
    this.R = o.R;
    this.drag = o.drag;
    this.mu = o.friction;

    // Base e pistão como semiespaços (CANNON.Plane, normal local +Z)
    const Z = new CANNON.Vec3(0, 0, 1);
    const base = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    base.quaternion.setFromVectors(Z, new CANNON.Vec3(0, 1, 0));
    world.addBody(base);
    this.ram = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Plane() });
    this.ram.quaternion.setFromVectors(Z, new CANNON.Vec3(0, -1, 0));
    this.ram.position.set(0, o.hStart, 0);
    world.addBody(this.ram);

    // ---- partículas ----
    const n = o.n;
    const sizes = [];
    for (let i = 0; i < n; i++) {
      // distribuição log-uniforme enviesada para o graúdo (curva tipo Fuller)
      const u = Math.pow(Math.random(), 0.7);
      sizes.push(o.dmin * Math.pow(o.dmax / o.dmin, u));
    }
    sizes.sort((a, b) => b - a);
    const vol = sizes.reduce((s, d) => s + d ** 3, 0) * Math.PI / 6;
    const targetVol = o.phi0 * Math.PI * o.R * o.R * o.hStart;
    let scale = Math.cbrt(targetVol / vol);
    scale = Math.min(scale, (o.R / 3.2) / (sizes[0] / 2)); // maior raio ≤ R/3,2
    const radii = sizes.map((d) => (d * scale) / 2);

    // deposição aleatória sequencial (sem sobreposição)
    const placed = [];
    this.particles = [];
    for (const r of radii) {
      let pos = null;
      for (let tries = 0; tries < 400 && !pos; tries++) {
        const rr = Math.sqrt(Math.random()) * (o.R - r - 0.05);
        const th = Math.random() * Math.PI * 2;
        const cand = [rr * Math.cos(th), r + Math.random() * Math.max(0.01, o.hStart - 2 * r), rr * Math.sin(th)];
        let ok = true;
        for (const q of placed) {
          const dx = cand[0] - q[0], dy = cand[1] - q[1], dz = cand[2] - q[2];
          if (dx * dx + dy * dy + dz * dz < (r + q[3]) ** 2) { ok = false; break; }
        }
        if (ok) pos = cand;
      }
      if (!pos) continue;
      placed.push([...pos, r]);
      const b = new CANNON.Body({
        mass: o.density * (4 / 3) * Math.PI * r ** 3,
        shape: new CANNON.Sphere(r),
        position: new CANNON.Vec3(pos[0], pos[1], pos[2]),
        angularDamping: 0.6,
      });
      b.radius = r;
      world.addBody(b);
      this.particles.push(b);
    }
    this.radii = this.particles.map((b) => b.radius);
    this.speed = new Float32Array(this.particles.length);
    this.wallForce = 0;
    this.h = o.hStart;
    this.alpha = 0;
    this.tanT = 0;
    return this;
  }

  // eixo do molde: inclinado de θ (tan θ = tanT) na direção azimutal α
  static axis(alpha, tanT) {
    const c = 1 / Math.sqrt(1 + tanT * tanT);
    return [tanT * c * Math.cos(alpha), c, tanT * c * Math.sin(alpha)];
  }

  /** um passo de DEM rumo ao estado alvo (h, α, tanθ) */
  step(h, alpha, tanT) {
    const dt = DEM_DT;
    const hdot = (h - this.h) / dt;
    const adot = (alpha - this.alpha) / dt;

    // velocidade angular do eixo do molde: ω = a_prev × a_next / dt
    const a0 = DEM.axis(this.alpha, this.tanT), a1 = DEM.axis(alpha, tanT);
    const wx = (a0[1] * a1[2] - a0[2] * a1[1]) / dt;
    const wy = (a0[2] * a1[0] - a0[0] * a1[2]) / dt;
    const wz = (a0[0] * a1[1] - a0[1] * a1[0]) / dt;
    const py = h / 2; // pivô (0, h/2, 0)

    this.ram.velocity.set(0, hdot, 0);

    const c = this.drag, mu = this.mu, R = this.R;
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    let wallF = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const b = this.particles[i], r = b.radius, m = b.mass;
      const x = b.position.x, y = b.position.y, z = b.position.z;

      // --- arraste da matriz (campo afim de giro + compressão) ---
      const zrel = y - h / 2;
      const vmx = -zrel * tanT * sa * adot + (y / h - 0.5) * hdot * tanT * ca;
      const vmz = zrel * tanT * ca * adot + (y / h - 0.5) * hdot * tanT * sa;
      const vmy = (y / h) * hdot;
      let fx = m * c * (vmx - b.velocity.x);
      let fy = m * c * (vmy - b.velocity.y);
      let fz = m * c * (vmz - b.velocity.z);

      // --- contato com a parede cilíndrica inclinada (Cundall-Strack) ---
      const rx = x, ry = y - py, rz = z;
      const along = rx * a1[0] + ry * a1[1] + rz * a1[2];
      const qx = rx - along * a1[0], qy = ry - along * a1[1], qz = rz - along * a1[2];
      const d = Math.hypot(qx, qy, qz);
      const pen = d + r - R;
      if (pen > 0 && d > 1e-9) {
        const nx = qx / d, ny = qy / d, nz = qz / d;            // normal para fora
        const kn = 0.25 * m / (dt * dt), cn = 0.6 * m / dt;     // rigidez e amortecimento
        // velocidade da parede no ponto de contato: ω × r (o molde não translada)
        const px = rx + nx * (R - d), pY = ry + ny * (R - d), pz = rz + nz * (R - d);
        const vwx = wy * pz - wz * pY, vwy = wz * px - wx * pz, vwz = wx * pY - wy * px;
        const vrx = b.velocity.x - vwx, vry = b.velocity.y - vwy, vrz = b.velocity.z - vwz;
        const vn = vrx * nx + vry * ny + vrz * nz;
        const Fn = Math.max(0, kn * pen + cn * vn);
        fx -= Fn * nx; fy -= Fn * ny; fz -= Fn * nz;
        // atrito tangencial (Coulomb regularizado)
        const tx = vrx - vn * nx, ty = vry - vn * ny, tz = vrz - vn * nz;
        const vt = Math.hypot(tx, ty, tz);
        if (vt > 1e-6) {
          const Ft = Math.min(mu * Fn, m * vt / dt * 0.5);
          fx -= Ft * tx / vt; fy -= Ft * ty / vt; fz -= Ft * tz / vt;
        }
        wallF += Fn;
      }
      b.force.x += fx; b.force.y += fy; b.force.z += fz;
    }
    this.wallForce = wallF;

    this.world.step(dt);
    this.ram.position.set(0, h, 0);
    this.h = h; this.alpha = alpha; this.tanT = tanT;

    // contenção de segurança contra penetrações profundas
    for (let i = 0; i < this.particles.length; i++) {
      const b = this.particles[i], r = b.radius;
      const rx = b.position.x, ry = b.position.y - py, rz = b.position.z;
      const along = rx * a1[0] + ry * a1[1] + rz * a1[2];
      const qx = rx - along * a1[0], qy = ry - along * a1[1], qz = rz - along * a1[2];
      const d = Math.hypot(qx, qy, qz), lim = R - 0.6 * r;
      if (d > lim) {
        const k = lim / d;
        b.position.x = along * a1[0] + qx * k;
        b.position.y = py + along * a1[1] + qy * k;
        b.position.z = along * a1[2] + qz * k;
      }
      if (b.position.y < 0.5 * r) b.position.y = 0.5 * r;
      if (b.position.y > h - 0.5 * r) b.position.y = Math.max(0.5 * r, h - 0.5 * r);
      this.speed[i] = b.velocity.length();
    }
  }
}
