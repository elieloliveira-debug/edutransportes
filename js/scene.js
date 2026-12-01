// =====================================================================
//  Cena 3D (three.js) – compactador giratório Superpave (SGC)
//  Unidades: centímetros, eixo Y para cima. Origem = centro da base.
// =====================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const MOLD_T = 0.8;  // espessura da parede do molde (cm)

export class SGCScene {
  constructor(container) {
    this.container = container;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1b1f26);
    scene.fog = new THREE.Fog(0x1b1f26, 140, 320);
    // mapa de ambiente para reflexos realistas dos metais (PBR)
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.6;
    this.scene = scene;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 1000);
    this.camera.position.set(46, 30, 52);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.set(0, 9, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.55;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 200;

    // ---- iluminação ----
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2622, 0.65));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(40, 80, 30);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -45, right: 45, top: 70, bottom: -30, near: 1, far: 200 });
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x88aaff, 0.5);
    rim.position.set(-40, 30, -40);
    scene.add(rim);
    const inner = new THREE.PointLight(0xffe2b0, 30, 40, 1.6);
    inner.position.set(0, 14, 0);
    scene.add(inner);
    this.innerLight = inner;

    this._buildLab();
    this._buildMachine();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  _buildLab() {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(220, 64),
      new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.95 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -34;
    floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(220, 44, 0x3b4452, 0x313844);
    grid.position.y = -33.9;
    this.scene.add(grid);
  }

  _buildMachine() {
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec6, metalness: 0.85, roughness: 0.28 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2e3440, metalness: 0.4, roughness: 0.55 });
    const paint = new THREE.MeshStandardMaterial({ color: 0x1f6fb2, metalness: 0.3, roughness: 0.45 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xe8ecf0, metalness: 1.0, roughness: 0.12 });
    this.mats = { steel, dark, paint, chrome };
    const add = (geo, mat, x, y, z, parent = this.scene) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // gabinete / base da máquina
    add(new THREE.BoxGeometry(56, 32, 44), paint, 0, -18, 0);
    add(new THREE.BoxGeometry(58, 1.5, 46), dark, 0, -1.4, 0);
    // painel frontal
    const panel = add(new THREE.BoxGeometry(18, 10, 0.6), dark, 14, -14, 22.2);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(14, 6),
      new THREE.MeshBasicMaterial({ color: 0x0b2a3d }));
    screen.position.set(0, 0.8, 0.31); panel.add(screen);
    this.screenMesh = screen;

    // pórtico de reação: duas colunas traseiras + travessa em balanço
    const colGeo = new THREE.CylinderGeometry(1.8, 1.8, 72, 24);
    for (const x of [-18, 18]) add(colGeo, chrome, x, 34, -17);
    add(new THREE.BoxGeometry(44, 7, 30), paint, 0, 70, -4);
    // atuador (cilindro hidráulico / eletromecânico)
    add(new THREE.CylinderGeometry(5, 5, 14, 32), dark, 0, 60, 0);
    this.rod = add(new THREE.CylinderGeometry(1.8, 1.8, 1, 24), chrome, 0, 40, 0);

    // placa base (dentro do molde)
    this.basePlate = add(new THREE.CylinderGeometry(7.45, 7.45, 0.6, 48), steel, 0, -0.36, 0);

    // cabeçote de carga (pistão)
    this.ram = new THREE.Group();
    add(new THREE.CylinderGeometry(7.4, 7.4, 1.2, 48), steel, 0, 0.6, 0, this.ram);
    add(new THREE.CylinderGeometry(3.2, 3.2, 1.5, 32), dark, 0, 1.95, 0, this.ram);
    this.scene.add(this.ram);

    // ---- molde (grupo inclinado) ----
    this.moldGroup = new THREE.Group();
    this.scene.add(this.moldGroup);
    this.moldMat = new THREE.MeshStandardMaterial({
      color: 0xc3c9d1, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide,
      transparent: true, opacity: 1,
    });
    // anel de giro (mecanismo excêntrico) – fixo ao bastidor, com rolete
    this.gyroRing = new THREE.Mesh(new THREE.TorusGeometry(11.5, 0.9, 16, 72),
      new THREE.MeshStandardMaterial({ color: 0x3d4654, metalness: 0.7, roughness: 0.35 }));
    this.gyroRing.rotation.x = Math.PI / 2;
    this.gyroRing.castShadow = true;
    this.scene.add(this.gyroRing);
    this.roller = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.2, 24),
      new THREE.MeshStandardMaterial({ color: 0xf2a33a, metalness: 0.5, roughness: 0.3, emissive: 0x3a2200 }));
    this.roller.castShadow = true;
    this.scene.add(this.roller);
    // vetor do eixo do molde (indicador de inclinação)
    this.axisLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)]),
      new THREE.LineDashedMaterial({ color: 0xf2a33a, dashSize: 0.8, gapSize: 0.5 }));
    this.scene.add(this.axisLine);
  }

  /** (re)constrói molde, matriz e partículas para um novo ensaio */
  setup({ R, moldH, nParticles, radii, colors, matrixColor, cutaway }) {
    this.R = R;
    this.moldH = moldH;
    // molde
    this.moldGroup.clear();
    const thetaLen = cutaway ? Math.PI * 1.45 : Math.PI * 2;
    const thetaStart = cutaway ? Math.PI * 0.5 : 0; // abertura voltada para a câmera
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(R + MOLD_T, R + MOLD_T, moldH, 64, 1, true, thetaStart, thetaLen), this.moldMat);
    const innerM = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.02, R + 0.02, moldH, 64, 1, true, thetaStart, thetaLen), this.moldMat);
    for (const m of [outer, innerM]) { m.position.y = moldH / 2 - 2; m.castShadow = true; m.receiveShadow = true; this.moldGroup.add(m); }
    // bordas (anéis) do molde
    const lip = new THREE.RingGeometry(R + 0.02, R + MOLD_T, 64, 1, thetaStart - Math.PI / 2, thetaLen);
    for (const y of [-2, moldH - 2]) {
      const ring = new THREE.Mesh(lip, this.moldMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = y;
      this.moldGroup.add(ring);
    }
    // flange
    const fl = new THREE.Mesh(new THREE.TorusGeometry(R + MOLD_T + 0.4, 0.5, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0x8d96a3, metalness: 0.9, roughness: 0.3 }));
    fl.rotation.x = Math.PI / 2; fl.position.y = moldH - 3;
    this.moldGroup.add(fl);
    this.basePlate.scale.set(R / 7.45, 1, R / 7.45);
    this.ram.scale.set(R / 7.5, 1, R / 7.5);

    // matriz (mástique / solo fino) – cilindro deformável (cisalhamento afim)
    if (this.matrix) { this.scene.remove(this.matrix); this.matrix.geometry.dispose(); }
    const mg = new THREE.CylinderGeometry(R - 0.03, R - 0.03, 1, 64, 12, false, thetaStart, thetaLen);
    mg.translate(0, 0.5, 0);
    this.matrixRef = Float32Array.from(mg.attributes.position.array);
    this.matrix = new THREE.Mesh(mg, new THREE.MeshPhysicalMaterial({
      color: matrixColor, roughness: 0.35, metalness: 0.0, transparent: true, opacity: 0.55,
      side: THREE.DoubleSide, depthWrite: false, clearcoat: 0.3,
    }));
    this.matrix.renderOrder = 2;
    this.scene.add(this.matrix);

    // partículas (InstancedMesh)
    if (this.parts) { this.scene.remove(this.parts); this.parts.dispose(); }
    const geo = new THREE.IcosahedronGeometry(1, 2);
    // leve irregularidade (agregado britado)
    const pa = geo.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pa, i);
      const n = 1 + 0.07 * Math.sin(v.x * 5.1) * Math.cos(v.y * 4.3 + v.z * 3.7);
      pa.setXYZ(i, v.x * n, v.y * n, v.z * n);
    }
    geo.computeVertexNormals();
    this.parts = new THREE.InstancedMesh(geo,
      new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 }), Math.max(1, nParticles));
    this.parts.count = nParticles;
    this.parts.castShadow = true;
    this.parts.receiveShadow = true;
    this.baseColors = colors;
    this.radii = radii;
    this.rotations = radii.map(() => new THREE.Quaternion().setFromEuler(
      new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)));
    const c = new THREE.Color();
    for (let i = 0; i < nParticles; i++) { c.set(colors[i]); this.parts.setColorAt(i, c); }
    this.scene.add(this.parts);
  }

  setMatrixVisible(v) { if (this.matrix) this.matrix.visible = v; }
  setMatrixOpacity(op) { if (this.matrix) this.matrix.material.opacity = op; }

  /** atualiza a pose do equipamento: h (cm), α (rad), tan θ visual */
  update({ h, alpha, tanT, bodies, colorMode, speeds }) {
    const theta = Math.atan(tanT);
    const ax = Math.sin(theta) * Math.cos(alpha), az = Math.sin(theta) * Math.sin(alpha);
    const axis = new THREE.Vector3(az, 0, -ax);
    const q = new THREE.Quaternion();
    if (axis.lengthSq() > 1e-12) q.setFromAxisAngle(axis.normalize(), theta);
    const half = new THREE.Vector3(0, h / 2, 0).applyQuaternion(q);
    this.moldGroup.quaternion.copy(q);
    this.moldGroup.position.set(-half.x, h / 2 - half.y, -half.z);

    // mecanismo de giro: anel à meia altura do corpo de prova + rolete
    const mid = h / 2;
    this.gyroRing.position.set(0, mid + 6, 0);
    this.roller.position.set(Math.cos(alpha) * 11.5, mid + 6, Math.sin(alpha) * 11.5);
    const top = new THREE.Vector3(0, this.moldH, 0).applyQuaternion(q).add(this.moldGroup.position);
    const bot = new THREE.Vector3(0, -2, 0).applyQuaternion(q).add(this.moldGroup.position);
    this.axisLine.geometry.setFromPoints([bot, top.clone().addScaledVector(top.clone().sub(bot).normalize(), 6)]);
    this.axisLine.computeLineDistances();

    // pistão e haste
    this.ram.position.y = h;
    const rodTop = 53, rodBot = h + 2.7;
    this.rod.scale.y = Math.max(0.1, rodTop - rodBot);
    this.rod.position.y = (rodTop + rodBot) / 2;
    this.innerLight.position.y = h + 4;

    // matriz: x = X + (y − h/2)·tanθ·cos α ; y = ζ·h
    if (this.matrix) {
      const pos = this.matrix.geometry.attributes.position;
      const ref = this.matrixRef;
      const ca = Math.cos(alpha) * tanT, sa = Math.sin(alpha) * tanT;
      for (let i = 0; i < pos.count; i++) {
        const X = ref[3 * i], Z = ref[3 * i + 2], y = ref[3 * i + 1] * h;
        pos.setXYZ(i, X + (y - h / 2) * ca, y, Z + (y - h / 2) * sa);
      }
      pos.needsUpdate = true;
      this.matrix.geometry.computeVertexNormals();
      this.matrix.geometry.computeBoundingSphere();
    }

    // partículas
    if (bodies && this.parts) {
      const m4 = new THREE.Matrix4(), s = new THREE.Vector3(), p = new THREE.Vector3();
      const c = new THREE.Color();
      const qq = new THREE.Quaternion();
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        const r = this.radii[i];
        p.set(b.position.x, b.position.y, b.position.z);
        qq.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w).multiply(this.rotations[i]);
        s.set(r, r, r);
        m4.compose(p, qq, s);
        this.parts.setMatrixAt(i, m4);
        if (colorMode === 'speed') {
          const v = Math.min(1, speeds[i] / 4);
          c.setHSL(0.62 - 0.62 * v, 0.85, 0.45 + 0.1 * v);
          this.parts.setColorAt(i, c);
        } else if (colorMode === 'height') {
          const t = Math.min(1, Math.max(0, b.position.y / Math.max(1, h)));
          c.setHSL(0.75 * (1 - t), 0.7, 0.5);
          this.parts.setColorAt(i, c);
        } else if (this._lastMode !== 'material') {
          c.set(this.baseColors[i]);
          this.parts.setColorAt(i, c);
        }
      }
      this._lastMode = colorMode;
      this.parts.instanceMatrix.needsUpdate = true;
      if (this.parts.instanceColor) this.parts.instanceColor.needsUpdate = true;
    }
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
