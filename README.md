# Simulador 3D do Compactador Giratório Superpave (SGC)

Ferramenta web educacional e de pesquisa que simula em 3D o ensaio de compactação giratória
Superpave (AASHTO T 312 / R 35 / M 323). Ela acopla um **modelo físico contínuo de densificação** a um
**modelo de elementos discretos (DEM)** das partículas graúdas.

## Como executar

Os módulos ES não carregam por `file://`, então é preciso servir a pasta por HTTP:

```bash
node serve.mjs          # http://localhost:8080
```

Também funciona com a extensão *Live Server* do VS Code ou `npx serve .`.

## Deploy na Vercel

O projeto é um site estático, sem etapa de build. O arquivo `vercel.json` já define `framework: null`,
build vazio e a raiz (`.`) como diretório de saída.

* **Pelo painel:** *Add New → Project* → importe o repositório. Deixe *Framework Preset = Other* e o
  *Root Directory* na raiz, depois clique em *Deploy*.
* **Pela CLI:** `npx vercel` (prévia) ou `npx vercel --prod` (produção).

O `.vercelignore` exclui do deploy os arquivos usados só no desenvolvimento local (`serve.mjs` etc.).
As bibliotecas vêm de CDN (jsDelivr): **three.js 0.160** (render 3D/PBR), **cannon-es 0.20** (física de corpos
rígidos/DEM), **math.js 12.4** (álgebra/regressão) e **Chart.js 4.4** (gráficos).

Parâmetros de URL úteis em aula: `?autostart&speed=5` (inicia sozinho), `?kind=soil`, `?n=400` (nº de partículas),
`?selftest` (executa o ensaio inteiro de forma síncrona, para testes).

## O que é possível alterar

| Grupo | Parâmetros |
|---|---|
| Mistura asfáltica | preset, agregado (granito, basalto, calcário, seixo, escória), TMN 9,5–37,5 mm, graduação (densa, grossa, fina, SMA, CPA), ligante (CAP 85/100, 50/70, 30/45, AMP 60/85, asfalto-borracha), teor de ligante, temperatura; avançado: Gsb, Gse, φ, A, VTS, Gb |
| Solo / granular | LG′, LA′, NS′, BGS, solo-cimento, umidade; avançado: Gs, w ótima, φ, c |
| Ensaio | tráfego (Nini/Ndes/Nmax), parada em Ndes ou Nmax, pressão vertical, ângulo interno, velocidade de giro (rpm), molde 100/150 mm, massa (manual ou automática para h = 115 mm) |
| Simulação | velocidade (0,25× a 100×), nº de partículas DEM, exagero visual do ângulo, cor das partículas (material, velocidade, altura), corte do molde, matriz |

## Física implementada

### 1. Modelo contínuo de densificação ([js/model.js](js/model.js))

O estado é a densidade relativa `G` (%Gmm). Só o ar é compressível: sólidos e líquido (ligante ou água)
conservam volume. A cada giro:

```
dG/dN = A · exp(−(G − G0)/s) · [1 − exp(−(Glim − G)/δ)]
```

* Lei de encruamento logarítmica (análoga à compressão secundária, Cα), que reproduz a forma clássica
  `%Gmm = C1 + k·log N` (k = s·ln10) e satura no limite físico `Glim`.
* **A (mobilidade)** ∝ deformação cisalhante plástica por giro `tan θ − γy` · √(σv/600) · lubrificação ÷ R^1,5,
  com resistência `R = (tan φ / tan 42° + 0,25·√(η/0,28)·(rpm/30)^0,3)/1,25`. Assim, atrito, viscosidade do
  ligante e velocidade de giro entram explicitamente.
* **Viscosidade do ligante**: ASTM D2493, `log log η(cP) = A + VTS·log T_R`. A ferramenta também informa a faixa de
  compactação para η = 0,28 ± 0,03 Pa·s.
* **Glim (vazios mínimos)**: o VAM do esqueleto travado preenchido pelo ligante efetivo,
  `Va,min = VAM_lock − Pbe·Gmb_lock/Gb`. Com excesso de ligante, o limite chega perto de 0 (exsudação).
* **Volumetria** (Asphalt Institute MS-2): Gmm, Pba, Pbe, Gmb, Va, VAM, RBV, proporção pó/ligante, altura
  `h = M/(Gmb·ρw·A)`.
* **Solos**: densidade de referência sem ar `(1+w)/(1/Gs + w)`, curva de travamento no ramo seco (sucção) e limite de
  saturação com ar ocluso no ramo úmido. Isso gera uma curva tipo Proctor, com γd, e, Sr e GC.
* **Resistência ao cisalhamento** (estimada): Mohr-Coulomb mobilizado + parcela viscosa, com perda por excesso de
  ligante (RBV > ~80 %) ou poropressão (Sr > ~92 %).
* RK4 por giro; regressão `%G = a + b·log N` por mínimos quadrados (math.js) ao final.

### 2. DEM ([js/dem.js](js/dem.js))

* Esferas rígidas representam a fração graúda (as partículas são *representativas*: o tamanho é escalado para que
  algumas centenas preencham o volume do CP).
* Os contatos partícula-partícula, base e pistão usam o solver de restrições do cannon-es (atrito de Coulomb).
* A parede do molde é um **cilindro analítico inclinado de θ em precessão** em torno do pivô a meia altura, com contato
  Cundall-Strack (mola-amortecedor normal + atrito tangencial usando a velocidade real da parede ω × r).
  Base e pistão ficam horizontais, então o CP vira um paralelogramo em corte, como no SGC real.
* A matriz fina (mástique ou solo fino + água) impõe às partículas o campo de deformação afim do giro e da compressão por
  arraste viscoso `F = m·c·(v_matriz − v)`. O coeficiente `c` cresce com a viscosidade do ligante ou com a coesão.
* A altura do pistão vem do modelo contínuo, então as duas escalas ficam sincronizadas.

### Calibração e limitações

As constantes de calibração (`REF`, `SOIL_REF` em `model.js`) foram ajustadas para reproduzir o comportamento típico
da literatura. A mistura de referência (12,5 mm densa, granito, CAP 50/70, 150 °C, 600 kPa, 1,16°) dá ≈ 87,6 % em Nini=8,
Va ≈ 4,3 % em Ndes=100 e 97,1 % em Nmax=160, com k ≈ 7,3 %/década. **O modelo é semi-empírico e não substitui o ensaio.**
Para pesquisa, recalibre `REF.A`, `REF.s` e `REF.G0` com curvas de laboratório próprias, por exemplo a partir do CSV
exportado. Os pares A-VTS dos ligantes brasileiros são aproximações e podem ser editados na interface. O resfriamento da
mistura durante o ensaio não é modelado.

## Referências

* AASHTO T 312 – *Preparing and Determining the Density of Asphalt Mixture Specimens by Means of the SGC*.
* AASHTO R 35 / M 323 – *Superpave Volumetric Design*.
* ASTM D2493 – *Viscosity-Temperature Chart for Asphalt Binders*.
* Asphalt Institute MS-2 – *Asphalt Mix Design Methods*.
* Cundall, P. A.; Strack, O. D. L. (1979). *A discrete numerical model for granular assemblies*. Géotechnique 29(1).
* Bernucci, L. B. et al. (2022). *Pavimentação Asfáltica: Formação Básica para Engenheiros*. 2ª ed.
