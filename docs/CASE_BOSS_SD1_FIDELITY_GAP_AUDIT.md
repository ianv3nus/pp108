# C.A.S.E. — BOSS SD-1 SUPER OVERDRIVE (1981)
## ETAPA 1 — AUDITORÍA READ-ONLY DE FIDELIDAD AL PEDAL ORIGINAL

**Fecha de auditoría:** 2026-12-19  
**Producto auditado:** BOSS SD-1 Super OverDrive (1981)  
**ID técnico en código:** `boss-sd1` (`catalogId: fx:boss-sd1`)  
**Clase DSP:** `BossSd1Dsp` (`/src/dsp/effects/GuitarPedalDirtProcessors.ts:1186-1269`)  
**Alcance:** **READ-ONLY estricto.** No se modificó ningún archivo de código fuente, DSP, interfaz, routing, catálogo comercial, pruebas ni documentación existente. Este informe es el único archivo creado.

---

### Sistema de clasificación de evidencia

| Etiqueta | Significado |
|---|---|
| `VERIFIED` | Respaldado directamente por el código fuente real inspeccionado, mediciones reproducibles ejecutadas en esta auditoría o especificaciones oficiales de BOSS. |
| `APPROXIMATION` | Implementación DSP que sustituye la topología física por un modelo simplificado o fenomenológico. |
| `NOT_VERIFIED_EXTERNALLY` | No contrastado directamente contra lectura directa del PDF del esquema de servicio original de 1981, hardware físico real o mediciones de banco/SPICE. |
| `PENDING` | Comprobación no ejecutada en esta etapa (p. ej. Preview interactivo en navegador o AudioWorklet real). |
| `NOT_APPLICABLE` | Elemento fuera del dominio de la emulación digital o reservado a la arquitectura del host C.A.S.E. |

---

## 1. Identidad y arquitectura encontrada

| Campo | Valor real en el repositorio | Estado |
|---|---|---|
| ID técnico (`type`) | `'boss-sd1'` | `VERIFIED` |
| `catalogId` | `'fx:boss-sd1'` (`MasterProductCatalog.ts:969`) | `VERIFIED` |
| `runtimeTypeId` | No existe un campo `runtimeTypeId` separado; el despacho usa `type: 'boss-sd1'` en `UniversalProcessorCatalog.ts`. | `VERIFIED` |
| Nombre visible en descriptor | `'BOSS SD-1 Super OverDrive (1981)'` | `VERIFIED` |
| Nombre visible en UI visual | `'BOSS SD-1 Super OverDrive'` (badge `'SD-1'`, chasis amarillo esmalte `#f0b800`/`#c99700`) | `VERIFIED` |
| Categoría | `'saturation'` | `VERIFIED` |
| Descripción | `'Overdrive asimétrico clásico con medios destacados, graves controlados y calidez armónica.'` | `VERIFIED` |
| Clase DSP | `BossSd1Dsp` (`src/dsp/effects/GuitarPedalDirtProcessors.ts:1186-1269`) | `VERIFIED` |
| Dependencias DSP | `BiquadFilter` (`src/dsp/filters/BiquadFilter.ts`), `NOMINAL_0VU_INTERNAL` (`0.1`, desde `src/dsp/preamps/TascamPreamp.ts` / `ChannelPreamp.ts:7`), funciones locales `diodeAsymClip` y `StereoDcBlocker` | `VERIFIED` |
| Latencia declarada | `defaultLatencySamples: 0` (sin oversampling; procesamiento `1×` a sample rate nativo) | `VERIFIED` |
| Compatibilidad de canal | `stereoCapable: true`, `channelCompatibility: 'mono-and-stereo'` (dual-mono independiente L/R) | `VERIFIED` |
| Vectorización lineal | `isLinearVectorizableProcessorType('boss-sd1') === false` | `VERIFIED` |
| Compatibilidad RT / offline | Zero heap allocations dentro de `BossSd1Dsp.process()` y `processMono()`; paridad bit a bit RT (128) vs offline (4096) | `VERIFIED` |
| AudioWorklet real | Arquitectura compatible (sin asignaciones ni APIs de DOM), pero no ejecutado en AudioWorklet real del navegador en esta auditoría | `PENDING` |
| Multi-instancia | Cada `UniversalDspProcessorInstance` instancia su propio `new BossSd1Dsp(this.sampleRate)`; aislamiento verificado en Node (`diff = 0`) | `VERIFIED` |
| Persistencia de parámetros | Gestionada por la infraestructura genérica de slots (`UniversalDspProcessorInstance` / `UniversalRoutingConfig`). Sin campos legacy propios. | `VERIFIED` |
| Disponibilidad comercial real | `familyId: 'extra-fx-pedals'`, `commercialModel: 'addon-pack'`, `eligibleTiers: ['case-full-full', 'extra-fx']`, `availableNow: true`, `implementationStatus: 'implemented-active'`. **NO** es `universal-included` (solo familia Geloso y `proco-rat` lo son en `MasterProductCatalog.ts:913-965`). | `VERIFIED` |
| Separación de producto | Producto independiente en el catálogo y en DSP; no comparte clase con `proco-rat`, `boss-ds2`, `boss-hm2` ni un overdrive genérico. | `VERIFIED` |

### Controles declarados (`UniversalProcessorDescriptors.ts:373-378`)

| Key | Etiqueta UI | Rango | Step | Default | Unidad | Naturaleza |
|---|---|---|---|---|---|---|
| `drive` | `Drive` | `0.05 – 1.0` | `0.02` | `0.48` | `%` | Control físico SD-1 |
| `tone` | `Tone` | `0.0 – 1.0` | `0.02` | `0.55` | `%` | Control físico SD-1 |
| `levelDb` | `Level` | `-14 – +6` | `0.5` | `0` | `dB` | Control físico SD-1 (mapeado en `fxVisualRegistry.ts:491` como `'knob'`) |
| `mix` | `Mezcla` | `0.0 – 1.0` | `0.02` | `1` | `%` | **Control host de C.A.S.E.** (no existe en el pedal físico; `1.0` = 100% WET) |

---

## 2. Archivos y clases inspeccionados

### Código fuente (lectura completa o ventana exacta relevante)
- `src/dsp/effects/GuitarPedalDirtProcessors.ts` (líneas 1–130: `softClip`, `diodeAsymClip`, `StereoDcBlocker`; líneas 1184–1269: clase `BossSd1Dsp`)
- `src/dsp/effects/UniversalProcessorCatalog.ts` (líneas 686–691 `configure`, 1358 `reset`, 1531–1533 `processStereo`, 1932–1934 `processMono`, 2125–2185 `processStereoBlock`)
- `src/dsp/effects/UniversalProcessorDescriptors.ts` (líneas 365–379: descriptor `boss-sd1`)
- `src/dsp/filters/BiquadFilter.ts` (líneas 1–100: TDF-II y `smoothCoeff = scaleExpAlphaFrom48k(0.015, sampleRate)`)
- `src/dsp/preamps/ChannelPreamp.ts` (línea 7: `export const NOMINAL_0VU_INTERNAL = 0.1`)
- `src/routing/UniversalRoutingEngine.ts` (línea 992: registro de procesador activo)
- `src/catalog/MasterProductCatalog.ts` (líneas 45–120, 905–1010: `STUDIO_UTILITY_FX_TYPES`, `BASE_COMMON_CORE_FX`, `eligibleTiers`, `familyId`)
- `src/ui/effects/fxVisualRegistry.ts` (líneas 468–492: identidad visual `SD-1`, amarillo `#f0b800`, knob `levelDb`)

### Pruebas existentes que referencian `boss-sd1`
- `src/tests/dsp/SaturationFidelityAndBounds.test.ts` (línea 119: verifica salidas finitas, ausencia de deriva DC `< 2e-3` en mono/estéreo y `reset()`)
- `src/tests/dsp/ProcessorRegistryInfrastructure.test.ts` (líneas 70, 72, 102–104: creación desde registro, no vectorizable linealmente, detección de bypass efectivo)
- `src/tests/dsp/UniversalProcessorLibrary.test.ts` (línea 42: presencia en catálogo universal)
- `src/tests/dsp/Fase3DspOptimization.test.ts` (líneas 214, 249: optimización y creación bajo demanda)
- `src/tests/routing/UniversalEngineCompleteness.test.ts` (línea 259: inserción en `slot-ch1-posteq-1`)
- `src/tests/routing/InsertsFxSendsMasterReorg.test.ts` (líneas 1572, 1574: parámetros por defecto en ruta `'insert'`)
- `src/tests/session/AcceptanceParteVI.test.ts` (líneas 851, 853)
- `src/tests/session/DspAutomationAndMidiArchParteV.test.ts` (líneas 241–258: **hallazgo menor**: la prueba pasa `{ level: 0.9 }` en vez de `levelDb`, por lo que ese argumento es ignorado y se usa `levelDb = 0`, verificado en runtime)
- `src/tests/ui/ConsoleDomInteraction.e2e.test.tsx` (líneas 91, 100, 102)
- `src/tests/ui/FxHardwareControlsRedesign.test.tsx` (líneas 207, 251–252)

### Documentación existente consultada (sin modificar)
- `docs/CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md` (línea 56)
- `docs/CASE_LEGACY_FX_INDIVIDUAL_AUDIT.md` (líneas 73, 75)

---

## 3. Reconstrucción funcional del circuito de referencia

Se separan estrictamente las tres categorías de fuente exigidas por la auditoría:

### A. Especificaciones oficiales BOSS (`boss.info/us/products/sd-1/specs/`)
- Lanzamiento original: **1981**. (`VERIFIED` como dato histórico oficial BOSS)
- Nivel nominal de entrada / salida: `-20 dBu`. (`VERIFIED`)
- Impedancia de entrada: `470 kΩ`; impedancia de carga de salida recomendada: `≥ 10 kΩ`. (`VERIFIED`)
- Controles físicos: interruptor de pedal, `LEVEL`, `TONE`, `DRIVE` (OVERDRIVE). (`VERIFIED`)
- Bypass: **bypass bufferizado** (conmutación electrónica FET). (`VERIFIED`)
- Alimentación: `9 V` (consumo nominal clásico bajo; `4 mA` en las unidades clásicas documentadas). (`VERIFIED`)
- Carácter declarado: overdrive suave de ganancia moderada con **clipping asimétrico**, medios destacados, graves controlados y control de tono activo. (`VERIFIED`)

### B. Referencias del esquema de servicio histórico (3 de marzo de 1981) y notas técnicas de servicio
> **Nota metodológica crítica:** En esta sesión el entorno solo permite consultas web indexadas y no lectura binaria directa del PDF `civade.com/AudioPro/Boss/Boss_SD-1_Super_Overdrive_Schematic.pdf`. Por ello, **ninguna designación de referencia exacta (`R1..R12`, `C1..C10`, `D4..D6`) ni valor exacto atribuido al plano del 3/3/1981 se marca como `VERIFIED` por lectura directa del PDF**. Donde coinciden fuentes de servicio / clones documentados (GGG, Aion FX, PedalPCB, BOSS Service Notes) se indica explícitamente como referencia secundaria (`NOT_VERIFIED_EXTERNALLY` frente al PDF original de 1981).

- **Etapa de entrada y bias:** Buffer transistorizado NPN (según revisión histórica: `2SC732` / `2SC2458` en unidades tempranas de Japón; otras variantes/clones emplean `2SC945`/`2SC1815`), acoplamiento capacitivo de entrada y referencia de media tensión `Vref ≈ 4.5 V` (`9 V / 2`). (`NOT_VERIFIED_EXTERNALLY` respecto a designador exacto del PDF 1981)
- **Etapa de ganancia y clipping (IC1A):** Op-amp dual **`µPC4558C`** en unidades vintage tempranas de Japón (reemplazado en revisiones posteriores de Taiwán/Malasia/SMD por `JRC4558DD` / `M5218AL` u equivalentes). Configuración **no inversora** donde el potenciómetro `DRIVE` y una resistencia fija serie en el lazo de realimentación interactúan con la rama a tierra `Vref` (`R6 ≈ 4.7 kΩ` + `C3 ≈ 0.047 µF` en esquemas estándar SD-1, produciendo un polo pasa-altos en el lazo alrededor de `~720 Hz`). (`NOT_VERIFIED_EXTERNALLY` frente al PDF original)
- **Red de diodos asimétrica:** Tres diodos de silicio de conmutación **`1S2473`** en unidades japonesas tempranas (o `1SS133` / `1N4148` en revisiones posteriores) en antiparalelo dentro del lazo de realimentación: **2 diodos en serie en una polaridad vs 1 diodo en la polaridad opuesta** (`~2×Vf` vs `~1×Vf`). (`NOT_VERIFIED_EXTERNALLY` frente a orientación exacta y presencia de resistencia serie en la revisión exacta del 3/3/1981)
- **Control `TONE` activo (IC1B):** Red activa con potenciómetro **`W20k` (20 kΩ taper W)** y capacitores de película típicos (`0.018 µF`, `0.027 µF` en análisis/BOMs de SD-1) que realiza un balance activo tipo tilt/shelving-peaking alrededor de los medios-altos en vez de un simple filtro pasa-bajos pasivo. (`NOT_VERIFIED_EXTERNALLY` frente a valores exactos de la revisión 3/3/1981)
- **Control `LEVEL` y buffer de salida:** Potenciómetro de volumen (`100 kΩ B` citado en las BOSS Service Notes indexadas; algunos clones/derivados usan `10 kΩ` o `100 kΩ` — requiere confirmación directa sobre el PDF del 3/3/1981) seguido de buffer emisor-seguidor NPN y capacitor de acoplamiento de salida. (`NOT_VERIFIED_EXTERNALLY`)
- **Conmutación / bypass:** Flip-flop con transistores FET (familia `2SK30A` en diseños vintage Boss) para conmutación silenciosa entre ruta bufferizada dry y ruta efecto. (`NOT_VERIFIED_EXTERNALLY`)

### C. Análisis independientes (`electricdruid.net`, literatura DIY)
- `electricdruid.net` (*Designing a classic OD-1/TS-808/SD-1 Overdrive*) analiza el linaje común **OD-1 (1977) → TS-808 (1979) → SD-1 (1981)**:
  - El **OD-1** introdujo el clipping asimétrico por diodos en la realimentación sin control de tono.
  - El **TS-808** añadió control de tono activo manteniendo clipping **simétrico** (`1+1`).
  - El **SD-1** conserva el clipping **asimétrico** (`2+1`) del OD-1 añadiendo una red de `TONE` activo, generando un carácter más mordiente, abierto y con más armónicos pares que el TS-808.
- Estas fuentes son análisis de ingeniería independientes y **no** especificaciones oficiales de BOSS.

---

## 4. Comparación de cada etapa original con el DSP actual

### 4.1 Etapa de entrada (buffer, impedancia, acoplamiento, bias 4.5 V)
- **Referencia:** Buffer NPN de entrada (`470 kΩ` oficial BOSS), acoplamiento capacitivo HPF subsónico y punto de polarización `Vref ≈ 4.5 V`.
- **DSP actual (`BossSd1Dsp`):** No existe modelo de buffer de entrada, impedancia, ruido térmico, capacitor de entrada ni riel/bias de 9 V. Entra directamente a `preHp` (Biquad HPF 2.º orden `110 Hz, Q = 0.707`).
- **Clasificación:** `APPROXIMATION` (omisión de etapa de entrada y reemplazo del HPF del lazo por un HPF fijo de 2.º orden pre-clipping).

### 4.2 Etapa de ganancia y clipping (`µPC4558C`, no inversora, `DRIVE`, RC feedback, 3 diodos asimétricos)
- **Referencia:** Topología no inversora con `Gv(s) = 1 + Z_fb(s) / Z_g(s)`, donde `Z_fb` contiene el potenciómetro `DRIVE`, capacitancia de compensación y la red **asimétrica 2:1 de 3 diodos de silicio** (`1S2473` en 1981), y `Z_g` (`R6`/`C3`) fija la transición entre ganancia unitaria en graves y alta ganancia en medios. La señal seca siempre atraviesa con ganancia `1` (el término `+1` de la ecuación no inversora).
- **DSP actual (`BossSd1Dsp:1242-1247`):**
  ```ts
  const ref = NOMINAL_0VU_INTERNAL * 1.6; // = 0.16
  const pre = mid.processSample(preHp.processSample(s));
  const x = (pre / ref) * (1.3 + drive * 12.0);
  const asym = diodeAsymClip(x + 0.06, 1.35, 0.85) - 0.08082391589742388;
  const mixed = asym * 0.8 + Math.tanh(x * 0.3) * 0.2;
  ```
- **Brechas críticas verificadas en el DSP actual:**
  1. **Ausencia total de oversampling (`1×` SR nativo):** la no linealidad sin memoria genera **aliasing audible severo** (`-16.1 dBc` total / `-19.1 dBc` spur a `5031 Hz`, `drive=1.0`, `amp=0.20`).
  2. **Asimetría invertida e incompleta:** `diodeAsymClip` usa `Math.tanh(x * 1.35)` para `x >= 0` y `Math.tanh(x * 0.85)` para `x < 0`. Ambas ramas saturan a **`±1.0`**, por lo que NO modela una diferencia de umbral de `2:1` (`2×Vf` vs `1×Vf`). Debido al offset estático `+0.06`, la polaridad de asimetría **se invierte** entre señal baja y alta (`|y+|/|y-| = 1.251` en `|x|=0.5` → `1.082` en `|x|=1.0` → **`0.914` en `|x|=2.0`** → **`0.876` en `|x|=4.0`**) y converge apenas a `~1.14:1` (`+0.9353` / `-1.0647`), provocando un **colapso total de H2** a `amp=0.020` (`H2 = 0.18%`) y debilitamiento en saturación alta (`H2 = 0.66%`, `H3 = 32.80%` a `amp=0.50`).
  3. **Error residual en constante DC hard-codeada:** `Math.tanh(0.06 * 1.35) = 0.08082331667324004`, mientras que el código resta `0.08082391589742388` (error de `-5.992e-7`). Esto causa una salida **no nula ante silencio exacto**: `silenceMax = 8.009e-8` (pico transitorio al arrancar el filtro DC blocker de `8 Hz`).
  4. **Ganancia lineal y rango recortado:** `1.3 + drive * 12.0` (`1.9×` a `13.3×`, más `+5.5 dB` del peaking fijo = `+11.1 dB` a `+28.0 dB` en `1 kHz` small-signal), sin curva de potenciómetro real, sin dependencia con el ancho de banda ni headroom de riel `9 V`.
  5. **Mezcla `0.8 / 0.2` arbitraria:** sustituye el feedthrough unitario físico del amplificador no inversor por `Math.tanh(x * 0.3) * 0.2`, que también comprime en lugar de permanecer lineal como señal seca.
  6. **Sin modelo de slew-rate / ancho de banda del `µPC4558C` ni resistencia serie/dinámica de diodo** (curva exponencial Shockley / tabla implícita en lazo).
- **Clasificación:** `APPROXIMATION` (brecha de fidelidad **alta**).

### 4.3 Filtrado y respuesta tonal
- **Referencia:** Filtrado pre-clipping acoplado al lazo de ganancia (`DRIVE`), realce de medios que cambia de forma/esquina según `DRIVE`, control `TONE` activo con potenciómetro `W20k` (realce/atenuación en agudos y medios-altos alrededor del centro) y recorte de agudos posterior.
- **DSP actual (`BossSd1Dsp:1207-1220`):**
  - `preHp`: Biquad 2.º orden `highpass` fijo a **`110 Hz`, `Q = 0.707`**.
  - `mid`: Biquad 2.º orden `peaking` fijo a **`780 Hz`, `Q = 0.95`, `+5.5 dB`**.
  - `tone`: Biquad 2.º orden **`lowpass` pasivo** a **`hz = 1200 + t * 5600` Hz**, `Q = 0.707` (barrido lineal `1.2 kHz – 6.8 kHz`).
- **Brechas verificadas:**
  - **Desacoplamiento total `DRIVE × FR`:** en señal pequeña (`amp = 1e-5`), variar `drive` de `0.05` a `1.00` cambia la curva relativa a `1 kHz` en apenas **`9.46e-6 dB`** (cero interacción tonal real).
  - **`TONE` no es un control activo:** no realiza tilt ni boost/cut; únicamente desplaza un corte pasa-bajos `-12 dB/oct`. Incluso con `tone = 1.0` (`fc = 6800 Hz`), **`10 kHz` cae a `-13.12 dB`** y **`16 kHz` a `-26.71 dB`**. Debajo de `780 Hz`, el barrido completo de `TONE` (`0 → 1`) no introduce inclinación alguna.
  - **Zona muerta en `configure()`:** `if (!immediate && Math.abs(t - this.lastTone) < 0.005) return;` (verificado en medición: cambio `0.55 → 0.554` no inmediato se ignora).
- **Clasificación:** `APPROXIMATION` (brecha de fidelidad **alta**).

### 4.4 `LEVEL` y etapa de salida
- **Referencia:** Potenciómetro físico de volumen seguido de buffer de salida emisor-seguidor (`≥ 10 kΩ` carga oficial BOSS), capaz de atenuar hasta silencio real (`-∞ dB`) y entregar boost nominal de salida.
- **DSP actual (`BossSd1Dsp:1252-1258`):** Ganancia escalar pura `Math.pow(10, levelDb / 20)` en el rango fijo **`-14 dB .. +6 dB`**, seguida de `StereoDcBlocker` (`8 Hz`).
- **Brechas verificadas:**
  - No puede llevar la salida a silencio real (mínimo `-14 dB`, no `-∞ dB`).
  - No hay suavizado (*smoothing*) al cambiar `levelDb` (`-14 → +6 dB` provoca salto instantáneo de `0.27624` en una sola muestra).
  - Tampoco hay suavizado para `drive`.
  - No se modela el buffer de salida ni impedancia/headroom de 9 V.
  - Nota positiva: el `StereoDcBlocker` de 8 Hz **sí** mantiene el DC residual en estado estacionario muy bajo (`~5.5e-5` a `1.7e-4` bajo seno asimétrico).
- **Clasificación:** `APPROXIMATION` (brecha **media**).

### 4.5 Bypass y conmutación
- **Referencia:** Bypass bufferizado con conmutación electrónica FET (característico de BOSS).
- **DSP actual / Host C.A.S.E.:** El bypass lo gestiona la arquitectura de slots de C.A.S.E. (true digital bypass / `mix = 0` devuelve la señal de entrada exacta, `err = 0`). No se propone ni debe modificarse el sistema global de bypass de C.A.S.E.
- **Clasificación:** `NOT_APPLICABLE` (decisión deliberada de arquitectura del host).

---

## 5. Evaluación de los tres controles físicos + `mix` host

| Control | Tipo | Rango actual | Comportamiento verificado | Fiel al pedal original |
|---|---|---|---|---|
| `drive` | Físico | `0.05–1.00` (step `0.02`, default `0.48`) | Ley lineal `1.3 + drive * 12.0` sin smoothing; no afecta respuesta en frecuencia ni el balance limpio/clipping de un lazo no inversor real. | **No (`APPROXIMATION`)** — faltan ley de potenciómetro real, acoplamiento RC con HPF y smoothing. |
| `tone` | Físico | `0.00–1.00` (step `0.02`, default `0.55`) | LPF 2.º orden lineal `1.2–6.8 kHz` con banda muerta `0.005`; `BiquadFilter` sí interpola coeficientes (`smoothCoeff`). | **No (`APPROXIMATION`)** — no replica la red activa `W20k` ni permite brillo abierto en `10–16 kHz`. |
| `levelDb` | Físico | `-14 a +6 dB` (step `0.5`, default `0`) | Trim lineal `10^(dB/20)` sin smoothing; rango exacto verificado (`-3.06 dB` a `+16.94 dB` total a `330 Hz, drive=0.48`). | **Parcial (`APPROXIMATION`)** — sin atenuación hasta silencio ni smoothing. |
| `mix` | **Host C.A.S.E.** | `0.00–1.00` (step `0.02`, default `1.00`) | Mezcla dry/wet suavizada en `UniversalDspProcessorInstance`. Con `mix = 0` entrega señal seca exacta (`err = 0`). | `NOT_APPLICABLE` — función adicional del host; `100% WET` preserva la emulación pura. |

---

## 6. Resultados cuantitativos disponibles

Todas las mediciones siguientes fueron ejecutadas directamente contra `BossSd1Dsp` y `UniversalDspProcessorInstance` en Node.js (`npx tsx`, `SR = 48000 Hz`, `NOMINAL_0VU_INTERNAL = 0.1`, `ref = 0.16`). **No** representan mediciones sobre hardware físico ni sobre AudioWorklet real.

### 6.1 Barrido de `DRIVE` @ `330 Hz`, `amp = 0.05`, `tone = 0.55`, `levelDb = 0`
| `drive` | RMS | Gain (dB) | `pk+` | `pk-` | `p+/p-` | Crest (dB) | DC | THD (%) | H2/H1 | H3/H1 | H4/H1 | H5/H1 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `0.0642` | `+5.18` | `+0.0879` | `-0.0850` | `1.034` | `2.73` | `9.02e-5` | `6.54` | `3.11%` | `5.20%` | `2.09%` | `0.87%` |
| `0.25` | `0.1048` | `+9.44` | `+0.1261` | `-0.1357` | `0.930` | `2.24` | `1.36e-4` | `13.95` | `2.91%` | `13.18%` | `1.08%` | `2.93%` |
| `0.48` | `0.1247` | `+10.95` | `+0.1409` | `-0.1528` | `0.922` | `1.77` | `1.54e-4` | `21.26` | `4.48%` | `19.62%` | `0.89%` | `6.33%` |
| `0.75` | `0.1357` | `+11.68` | `+0.1492` | `-0.1587` | `0.941` | `1.36` | `1.64e-4` | `26.40` | `3.99%` | `23.81%` | `1.95%` | `9.55%` |
| `1.00` | `0.1414` | `+12.04` | `+0.1535` | `-0.1609` | `0.954` | `1.12` | `1.69e-4` | `29.41` | `3.32%` | `26.06%` | `2.16%` | `11.60%` |

### 6.2 Barrido de `DRIVE` @ `1000 Hz`, `amp = 0.08`, `tone = 0.55`, `levelDb = 0`
| `drive` | RMS | Gain (dB) | `pk+` | `pk-` | `p+/p-` | Crest (dB) | DC | THD (%) | H2/H1 | H3/H1 | H4/H1 | H5/H1 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `0.1055` | `+5.41` | `+0.1280` | `-0.1374` | `0.931` | `2.29` | `5.53e-5` | `12.72` | `2.97%` | `12.19%` | `0.77%` | `1.80%` |
| `0.25` | `0.1335` | `+7.46` | `+0.1526` | `-0.1613` | `0.946` | `1.64` | `6.90e-5` | `22.38` | `4.01%` | `21.23%` | `1.45%` | `5.47%` |
| `0.48` | `0.1428` | `+8.04` | `+0.1632` | `-0.1693` | `0.964` | `1.48` | `7.21e-5` | `26.42` | `2.77%` | `24.95%` | `1.63%` | `7.71%` |
| `0.75` | `0.1469` | `+8.29` | `+0.1689` | `-0.1733` | `0.975` | `1.44` | `7.31e-5` | `28.73` | `1.99%` | `26.98%` | `1.36%` | `9.04%` |
| `1.00` | `0.1486` | `+8.39` | `+0.1713` | `-0.1750` | `0.979` | `1.42` | `7.32e-5` | `29.95` | `1.59%` | `28.03%` | `1.14%` | `9.78%` |

### 6.3 Sensibilidad al nivel de entrada @ `330 Hz`, `drive = 0.48`, `tone = 0.55`, `levelDb = 0`
| `amp` | Nivel ref. (dBVU) | RMS | Gain (dB) | `p+/p-` | Crest (dB) | THD (%) | H2/H1 | H3/H1 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.005` | `-29.0` | `0.0279` | `+17.94` | `1.114` | `3.26` | `7.01` | `6.27%` | `2.70%` |
| `0.010` | `-23.0` | `0.0509` | `+17.14` | `1.071` | `2.99` | `6.44` | `4.72%` | `3.77%` |
| `0.020` | `-17.0` | `0.0841` | `+15.48` | `0.977` | `2.42` | `8.80` | **`0.18%`** | `8.35%` |
| `0.050` | `-9.0` | `0.1247` | `+10.95` | `0.922` | `1.77` | `21.26` | `4.48%` | `19.62%` |
| `0.080` | `-4.9` | `0.1379` | `+7.74` | `0.946` | `1.27` | `27.53` | `3.76%` | `24.68%` |
| `0.150` | `+0.5` | `0.1487` | `+2.94` | `0.972` | `0.81` | `33.92` | `2.18%` | `29.19%` |
| `0.250` | `+4.9` | `0.1532` | `-1.24` | `0.984` | `0.78` | `37.46` | `1.32%` | `31.46%` |
| `0.500` | `+11.0` | `0.1559` | `-7.11` | `0.991` | `1.07` | `39.97` | **`0.66%`** | `32.80%` |

*(Observación clave: en `amp=0.020` la polaridad de asimetría se cruza y `H2` colapsa a `0.18%`; a niveles altos `H3` domina abrumadoramente sobre `H2`.)*

### 6.4 Curva de transferencia estática sin filtro (`asym` + `0.2 * tanh(0.3x)`)
| `|x|` | `y(+x)` | `y(-x)` | `|y+| / |y-|` |
|---:|---:|---:|---:|
| `0.5` | `+0.47609` | `-0.38042` | **`1.251`** |
| `1.0` | `+0.70710` | `-0.65370` | **`1.082`** |
| `2.0` | `+0.83663` | `-0.91505` | **`0.914`** (inversión) |
| `4.0` | `+0.90204` | `-1.02942` | **`0.876`** (límite `0.879`) |

Límites asintóticos exactos: `x → +∞` = `+0.93534`; `x → -∞` = `-1.06466`.

### 6.5 Respuesta en frecuencia small-signal (`amp = 0.001`, `drive = 0.48`, relativa a `1 kHz`)
| `tone` | `fc` (Hz) | `1 kHz` abs | `50 Hz` | `100 Hz` | `330 Hz` | `780 Hz` | `1.5 kHz` | `3 kHz` | `6 kHz` | `10 kHz` | `16 kHz` | `18 kHz` |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.00` | `1200` | `+20.63 dB` | `-16.55` | `-6.41` | `-1.39` | `+1.93` | `-5.97` | `-18.34` | `-31.33` | `-42.11` | `-56.27` | `-62.04` |
| `0.25` | `2600` | `+22.25 dB` | `-18.17` | `-8.03` | `-2.98` | `+0.99` | `-2.65` | `-8.22` | `-19.51` | `-30.17` | `-44.33` | `-50.10` |
| `0.50` | `4000` | `+22.33 dB` | `-18.24` | `-8.11` | `-3.05` | `+0.94` | `-2.36` | `-4.98` | `-12.44` | `-22.59` | `-36.69` | `-42.46` |
| `0.55` | `4280` | `+22.33 dB` | `-18.25` | `-8.11` | `-3.06` | `+0.94` | `-2.35` | `-4.73` | `-11.42` | `-21.38` | `-35.46` | `-41.23` |
| `0.75` | `5400` | `+22.34 dB` | `-18.26` | `-8.12` | `-3.07` | `+0.94` | `-2.32` | `-4.19` | `-8.32` | `-17.20` | `-31.15` | `-36.92` |
| `1.00` | `6800` | `+22.35 dB` | `-18.26` | `-8.13` | `-3.07` | `+0.93` | `-2.31` | `-3.97` | `-6.15` | `-13.12` | `-26.71` | `-32.46` |

### 6.6 Interacción `DRIVE × FR` en régimen estrictamente lineal (`amp = 1e-5`, `tone = 0.55`)
| `drive` | `1 kHz` abs | Delta máx. rel. vs `0.05` | `50 Hz` | `100 Hz` | `780 Hz` | `4 kHz` | `12 kHz` |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `+11.10 dB` | `0.000 dB` | `-18.41` | `-8.27` | `+1.06` | `-6.63` | `-26.09` |
| `0.48` | `+22.50 dB` | `5.094e-6 dB` | `-18.41` | `-8.27` | `+1.06` | `-6.63` | `-26.09` |
| `1.00` | `+28.00 dB` | `9.463e-6 dB` | `-18.41` | `-8.27` | `+1.06` | `-6.63` | `-26.09` |

*(Confirma matemáticamente que `DRIVE` no modifica ningún polo/cero de la respuesta en frecuencia.)*

### 6.7 Aliasing a `1×` SR nativo (`48 kHz`, FFT Hann `N = 16384`)
| `f0` (Hz) | `amp` | `drive` | `tone` | Energía no armónica total | Peor spur aliased |
|---:|---:|---:|---:|---:|---:|
| `2971` | `0.08` | `0.48` | `0.55` | **`-43.0 dBc`** | `-50.4 dBc` @ `463 Hz` |
| `2971` | `0.20` | `1.00` | `0.55` | **`-24.9 dBc`** | `-31.1 dBc` @ `2508 Hz` |
| `2971` | `0.20` | `1.00` | `1.00` | **`-24.0 dBc`** | `-30.7 dBc` @ `3434 Hz` |
| `5031` | `0.08` | `0.48` | `0.55` | **`-28.8 dBc`** | `-31.4 dBc` @ `2722 Hz` |
| `5031` | `0.20` | `1.00` | `0.55` | **`-16.1 dBc`** | **`-19.1 dBc`** @ `2722 Hz` |
| `5031` | `0.20` | `1.00` | `1.00` | **`-18.5 dBc`** | `-22.3 dBc` @ `2722 Hz` |

### 6.8 Dinámica de transitorios (burst guitarra `220/440/660 Hz`, `amp = 0.16`, `inAtk/Sus = 15.66 dB`)
| `drive` | `atkPk` | `atkCrest` | `susCrest` | `outAtk/Sus` | Compresión |
|---:|---:|---:|---:|---:|---:|
| `0.25` | `0.1712` | `3.18 dB` | `8.16 dB` | `8.04 dB` | `7.62 dB` |
| `0.48` | `0.1845` | `2.79 dB` | `6.99 dB` | `6.33 dB` | `9.33 dB` |
| `1.00` | `0.1964` | `2.61 dB` | `5.77 dB` | `4.21 dB` | `11.45 dB` |

### 6.9 Bajo nivel, silencio y barrido de `LEVEL`
- **Silencio exacto (`0`):** pico residual **`8.009e-8`** (no es `0.0` exacto por el desajuste `-5.992e-7` en la constante `0.08082391589742388`).
- **Señal muy baja (`1e-4`, `330 Hz`, `drive=0.48`):** ganancia `+19.29 dB` vs `+6.09 dB` en `amp=0.1` (compresión de `13.2 dB`).
- **Barrido `LEVEL` (`drive=0.48, tone=0.55, 330 Hz, amp=0.05`):** `-14 → -3.06 dB`; `-6 → +4.94 dB`; `0 → +10.94 dB`; `+3 → +13.94 dB`; `+6 → +16.94 dB` (escalado lineal exacto `1:1` en dB).

### 6.10 Integración, paridad y micro-benchmark (Node/`tsx`)
| Prueba | Resultado | Estado |
|---|---|---|
| Paridad mono vs estéreo dual-mono | `maxDiff = 0` | `VERIFIED` |
| Determinismo + `reset()` | `maxDiff = 0` | `VERIFIED` |
| Ausencia de `NaN/Inf` (`44.1 / 48 / 88.2 / 96 kHz`) | Todas finitas (`true`) | `VERIFIED` |
| Paridad RT (128) vs offline (4096) | `maxDiff = 0` | `VERIFIED` |
| `mix = 0` dry exacto | `err = 0` | `VERIFIED` |
| Aislamiento multi-instancia | `maxDiff = 0` | `VERIFIED` |
| Banda muerta `tone` (`0.55 → 0.554` non-imm vs imm) | `15.8684 dB` (ignorado) vs `15.9092 dB` (aplicado) | `VERIFIED` |
| Salto `drive` `0.05 → 1.0` | `jumpAbs = 0.01577` (sin smoothing) | `VERIFIED` |
| Salto `levelDb` `-14 → +6 dB` | `jumpAbs = 0.27624` (sin smoothing) | `VERIFIED` |
| Micro-benchmark CPU Node (128 samples estéreo, `1×`) | `0.07018 ms` (`2.63%` del presupuesto de `2.667 ms`) — *solo orientativo en V8, no AudioWorklet* | `APPROXIMATION` |
| Parámetro `level: 0.9` en test existente `DspAutomationAndMidiArchParteV.test.ts:244` | Ignorado (`diff = 0` vs `levelDb = 0`) | `VERIFIED` |
| Preview interactivo / AudioWorklet real / escucha A-B | No ejecutado en esta etapa | `PENDING` |

---

## 7. Diferencias de fidelidad encontradas (incluida comparativa OD-1 / Tube Screamer)

1. **Aliasing crítico (`1×` sin oversampling):** spurs de hasta `-19.1 dBc` en `5031 Hz` con `drive = 1.0`. Es la deficiencia técnica más obvia frente a estándares DSP modernos.
2. **Modelo de clipping asimétrico incorrecto:** en lugar de una relación real `~2:1` en voltaje de conducción de diodos de silicio (`2×Vf` vs `1×Vf`) dentro del lazo no inversor (conservando la señal seca unitaria), el DSP aplica dos ramas `tanh` con distinta pendiente pero igual techo `±1.0` más un bias `+0.06`. Eso **invierte la polaridad** de la asimetría a partir de `|x| ≈ 1.4` y hace colapsar `H2` (`0.18%` en `amp=0.020`, `0.66%` en `amp=0.50`).
3. **Topología de ganancia y EQ estática desacoplada:** `DRIVE` es un escalar lineal antes del waveshaper, mientras `preHp (110 Hz)` y `mid (780 Hz, +5.5 dB)` son fijos. No existe acoplamiento real `DRIVE × ancho de banda / realce de medios` como en el lazo RC no inversor.
4. **Control `TONE` pasivo en vez de activo:** `lowpass` 2.º orden lineal (`1.2–6.8 kHz`) recorta `-13 dB` en `10 kHz` incluso al máximo y carece de acción tilt sobre medios-altos/agudos.
5. **Ausencia de suavizado en `drive` y `levelDb`, y banda muerta `0.005` en `tone`:** saltos de automatización generan discontinuidades inmediatas (especialmente `levelDb` con `0.276` en un sample).
6. **Residual DC en silencio exacto:** constante hard-codeada `0.08082391589742388` ligeramente distinta de `Math.tanh(0.06 * 1.35)` (`-5.992e-7`), generando `8.009e-8` en silencio.
7. **Ausencia de modelado de op-amp `µPC4558C` (slew-rate / riel 9 V), buffers NPN y curva real de potenciómetro `LEVEL` (sin `-∞ dB`).**
8. **Comparación conceptual OD-1 / TS-808 / SD-1 (referencia, sin fusionar modelos):**
   - Frente a un **Tube Screamer (TS-808/TS9)** (clipping simétrico `1+1`, tono activo, compresión más uniforme y predominio impar `H3/H5`), el SD-1 físico se distingue precisamente por su **clipping asimétrico `2+1`** con armónicos pares persistentes, ataque más abierto/mordiente y grano más agresivo. Paradójicamente, **el DSP actual suena más simétrico y dominado por `H3` en saturación media-alta de lo que debería ser un SD-1**, acercándose en comportamiento armónico a un clipping casi simétrico (`p+/p- ≈ 0.95–0.99`, `H3 = 26–33%` vs `H2 = 0.7–3.3%`).
   - Frente al **OD-1 (1977)** (asimétrico `2+1` sin `TONE`), el SD-1 debe conservar su control `TONE` activo propio. **No debe convertirse en un overdrive genérico compartido.**

---

## 8. Características que ya funcionan correctamente y no deben modificarse

- Identidad técnica única `boss-sd1` (`fx:boss-sd1`) y separación total como producto independiente.
- Disponibilidad comercial actual (`extra-fx-pedals` / `case-full-full` + `extra-fx`) y presentación visual clásica amarilla `SD-1` (`fxVisualRegistry.ts`).
- Estructura exacta de 3 controles físicos (`drive`, `tone`, `levelDb`) más `mix` host independiente (`100% WET` por defecto).
- Eliminación efectiva de deriva DC en estado estacionario (`StereoDcBlocker`, `~5.5e-5` a `1.7e-4`).
- Compatibilidad mono/estéreo dual-mono exacta (`maxDiff = 0`), determinismo + `reset()` (`0`), estabilidad numérica (`NaN/Inf` libre en `44.1 / 48 / 88.2 / 96 kHz`), paridad RT (128) / offline (4096) (`0`), aislamiento multi-instancia (`0`) y `mix = 0` dry exacto (`0`).
- Zero heap allocations dentro del lazo por muestra.
- Comportamiento de bypass gestionado por la arquitectura del host C.A.S.E.

---

## 9. Lista priorizada de posibles correcciones (propuesta para futura Etapa 2 — NO iniciada)

| Prioridad | Área | Acción propuesta (cuando sea autorizada) |
|---|---|---|
| **P1** | **Oversampling & Anti-aliasing** | Incorporar oversampling (p. ej. `4×` con filtrado polifásico o TPT anti-aliasing/imaging en el patrón ya probado en C.A.S.E.) para llevar spurs de `-19.1 dBc` por debajo de `-60 dBc`. |
| **P2** | **Modelo de lazo no inversor + diodos asimétricos `2:1`** | Sustituir `diodeAsymClip` por un modelo real de clipping asimétrico por umbral (`2×Vf` vs `1×Vf`, p. ej. ecuación implícita Newton-Raphson / tabla Shockley de `1S2473` en realimentación no inversora con feedthrough unitario `1`), eliminando la inversión de polaridad, el colapso de `H2` y el residuo DC en silencio (`8.009e-8 → 0`). |
| **P3** | **Acoplamiento `DRIVE` × red RC del lazo** | Reemplazar los filtros fijos `preHp (110 Hz)` + `mid (780 Hz)` y la ley lineal de `DRIVE` por una función de transferencia derivada de la rama de realimentación (`R6/C3` + potenciómetro `DRIVE` real con ley logarítmica/taper verificado sobre el PDF de 1981). |
| **P4** | **Control `TONE` activo** | Reemplazar el LPF pasivo 2.º orden (`1.2–6.8 kHz`) por la topología activa `W20k` de boost/cut de medios-altos y agudos (previa verificación directa de valores `R`/`C` en el esquema del 3/3/1981). |
| **P5** | **Smoothing de parámetros y silencio `LEVEL`** | Suavizar `drive` y `levelDb` en tiempo real sin asignaciones de memoria; evaluar eliminar/reducir la banda muerta `0.005` en `tone`; revisar si se conserva compatibilidad con rango `-14..+6 dB` existente en sesiones o se extiende atenuación hacia abajo sin romper presets. |
| **P6** | **Modelo `µPC4558C` y buffers NPN (refinamiento)** | Añadir opcionalmente slew-rate/rail `9 V` y ligera limitación de ancho de banda del `µPC4558C` + coloración sutil de buffers de entrada/salida si pruebas cuantitativas muestran beneficio audible. |
| **P7** | **Validación externa & corrección de prueba legacy** | Contraste con esquema PDF oficial del 3/3/1981 y unidad física/SPICE; corregir aparte (solo si se autoriza) el typo `level: 0.9` en `DspAutomationAndMidiArchParteV.test.ts:244`. |

---

## 10. Limitaciones de documentación y medición externa

- **`NOT_VERIFIED_EXTERNALLY`:** No se tuvo acceso binario directo al archivo PDF `civade.com/AudioPro/Boss/Boss_SD-1_Super_Overdrive_Schematic.pdf` (3/3/1981) en esta sesión; los valores exactos de `R/C/pot` del lazo y etapa `TONE` citados en la literatura secundaria deben confirmarse sobre el plano original antes de implementarse en una Etapa 2.
- **`NOT_VERIFIED_EXTERNALLY`:** Diferencias entre revisiones de hardware (1981 Japón `µPC4558C` + `1S2473` vs Taiwán/Malasia/SMD) documentadas solo de forma cualitativa; no se dispone de mediciones sobre una unidad física BOSS SD-1 de 1981 ni de comparación A/B de escucha.
- **`PENDING`:** Pruebas en navegador Preview real, instancia en `AudioWorklet` real y escucha perceptiva con señal real de guitarra (pastillas simples y humbuckers).
- **`APPROXIMATION`:** El micro-benchmark de CPU (`0.07018 ms` / bloque de 128) se midió en Node V8 (`tsx`) y no equivale a consumo real dentro del hilo de AudioWorklet.

---

## 11. Estado final de la auditoría

- **Estado:** **ETAPA 1 (READ-ONLY) COMPLETADA.**
- **Cambios en código / UI / catálogo / pruebas / docs previos:** **Ninguno (0 archivos modificados).**
- **Único archivo creado:** `/docs/CASE_BOSS_SD1_FIDELITY_GAP_AUDIT.md`.
- **Siguiente paso:** Esperar autorización explícita del usuario antes de iniciar cualquier remediación DSP o modificación de código en Etapa 2.

---

# ETAPA 2 — RECONSTRUCCIÓN DSP FIEL AL CIRCUITO ORIGINAL (1981)

**Fecha de reconstrucción:** 2026-12-19  
**Estado:** **IMPLEMENTACIÓN INTERNA COMPLETADA — VALIDACIÓN EXTERNA / PREVIEW / AUDIOWORKLET REAL `PENDING`.**  
**Archivos modificados (alcance mínimo estricto):**
- `src/dsp/effects/GuitarPedalDirtProcessors.ts` — reconstrucción de `BossSd1Dsp` y dos clases privadas (`Sd1AntiAliasCheby2`, `Sd1ActiveToneFilter`). Ningún otro pedal ni helper compartido fue alterado.
- `src/tests/session/DspAutomationAndMidiArchParteV.test.ts` — corrección del contrato en línea 244 (`level: 0.9` → `levelDb: 0`).
- `docs/CASE_BOSS_SD1_FIDELITY_GAP_AUDIT.md` — este apéndice de remediación (se conserva íntegra la Etapa 1 como línea base).

**Invariantes preservados (`VERIFIED`):** ID único `boss-sd1` (`fx:boss-sd1`), clase `BossSd1Dsp`, identidad visual amarilla `SD-1`, tres controles físicos (`drive`, `tone`, `levelDb`) + `mix` host independiente (`100% WET` por defecto), disponibilidad comercial intacta, mono/estéreo dual-mono, determinismo, multi-instancia, persistencia, routing universal y cero cambios en otros efectos.

---

## 12. Arquitectura implementada por etapas (`BossSd1Dsp`)

| Etapa | Implementación | Base técnica y atribución | Clasificación |
|---|---|---|---|
| **1. Entrada y buffer `Q1` (`2SC732TM-GR`)** | HPF RC TPT de 1.º orden (`470 kΩ` × `47 nF` → `~7.205 Hz`), filtro RF de 1.º orden (`38 kHz`, acotado a `0.46·SR`), compresión suave de riel (`±3.6 V`). | `470 kΩ` tomado de *Service Notes 3/3/1981* (discrepancia vs `1 MΩ` oficial actual conservada y no mezclada). Capacitor `47 nF` y knee `±3.6 V` son referencias secundarias / aproximación. | `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY` (bitmap PDF) |
| **2. Oversampling privado `4×` (subida)** | `Sd1AntiAliasCheby2` — IIR Chebyshev Tipo II de 12.º orden (6 biquads), `stopAttenDb = 66 dB`, `stopFreqHz = 0.505·SR`, fase mínima (0 muestras de retardo de encuadre), privado a `BossSd1Dsp`. | Infraestructura privada sin modificar `AntiAliasCheby2` de `ProCoRatDsp` ni filtros compartidos. | `VERIFIED` |
| **3. Lazo no inversor `IC1A` (`µPC4558C`) + `DRIVE` (`VR1 1 MΩ B`) + 3 diodos `1S2473`** | Rama a `Vref`: `OnePoleRcHighpass` (`R_g = 4.7 kΩ`, `C_g = 47 nF` → `720.5 Hz`). Realimentación: `R_fb = 33 kΩ + drive * 1 MΩ` (taper lineal japonés `B`), capacitor `C_fb = 51 pF` (Backward-Euler L-estable). Diodos asimétricos `1` vs `2` en serie (`I_s = 4.35 nA`, `n·V_T = 1.9 × 25.85 mV ≈ 0.04912 V`) resueltos implícitamente por Newton-Raphson acotado (máx. 6 iteraciones, identidad exacta `e2 = 1/sqrt(e1)` dentro de `±EXP_MAX_ARG`, continuación tangente C1 fuera de rango). Feedthrough unitario exacto `v_out = v_in + v_f`. Slew-rate `1.0 V/µs` y riel suave `9 V` (`±3.2 V` knee). | `VR1 = 1 MΩ B`, `µPC4558C`, `1S2473` (1 vs 2 en serie) y alimentación `9 V` provienen de *Service Notes 1981*. `R_g/C_g/R_fb_min/C_fb` provienen de análisis secundarios (no leídos desde bitmap PDF). Parámetros Shockley y slew-rate son aproximaciones estándar de familia. | `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY` (bitmap PDF y unidad física) |
| **4. Etapa activa `TONE` `IC1B` (`VR3 20 kΩ W`)** | `Sd1ActiveToneFilter` — función de transferencia bilinear exacta de 2.º orden (prewarp `1.5 kHz`) corriendo a `4×`: `H(s) = ((1 + s·R9·C6)(1 + s·C5·(Rs + Zp)) + s·w·R9·C5) / ((1 + s·R9·C6)(1 + s·C5·(Rs + Zp + (1-w)·Rin)))`, con `R_pot = 20 kΩ` (`W`-taper `u*0.45 + u³*0.55`), `R9 = 10 kΩ || C6 = 10 nF` (`1591.5 Hz`), `Rin = 10 kΩ`, `Rs = 1 kΩ`, `C5 = 27 nF`. | `VR3 = 20 kΩ W` (*Service Notes 1981*); `R9 = 10 kΩ || C6 = 10 nF` (`1591.5 Hz`, *Stompbox Electronics*). Resto de valores R/C y curva `W` exacta sin lectura directa del bitmap ni medición de potenciómetro original. | `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY` (curva `W` exacta / bitmap PDF) |
| **5. Decimación privada `4×` anti-imaging** | Segunda instancia privada de `Sd1AntiAliasCheby2` (66 dB stopband). | Separada de la red tonal del circuito. | `VERIFIED` |
| **6. `LEVEL` (`VR2 10 kΩ B`), buffer `Q2` y DC blocker** | Contrato de sesión preservado `levelDb ∈ [-14, +6 dB]` suavizado exponencialmente junto con `drive` (`alpha = scaleExpAlphaFrom48k(0.012, SR)`), escalado `OUTPUT_TO_INTERNAL = 0.22` (sin auto-normalizar `DRIVE`), riel suave de salida (`±1.8` interno) y `StereoDcBlocker` de `8 Hz`. | Mantiene compatibilidad total con sesiones y descriptores existentes. | `VERIFIED` (contrato/estabilidad) / `APPROXIMATION` (curva `LEVEL` en dB) |

**Escalado de tensión documentado:** `INPUT_VOLT_SCALE = 1.0` (`0.1` interno RMS == `0.10 V` RMS, de modo que `amp = 0.10` equivale exactamente a `200 mVpp`, la señal de prueba de las *Service Notes* de marzo de 1981).

---

## 13. Comparativa cuantitativa ANTES (Etapa 1) vs DESPUÉS (Etapa 2)

Todas las mediciones en `SR = 48000 Hz`, Node.js/`tsx`.

### 13.1 Clipping asimétrico, `DRIVE` y armónicos (`330 Hz`, `amp = 0.05`, `tone = 0.55`, `levelDb = 0`)
| `drive` | Gain Antes → Después | `p+/p-` Antes → Después | THD Antes → Después | H2/H1 Antes → Después | H3/H1 Antes → Después |
|---:|---:|---:|---:|---:|---:|
| `0.05` | `+5.18 → +4.20 dB` | `1.034 → 0.873` | `6.54% → 7.23%` | `3.11% → 6.16%` | `5.20% → 3.70%` |
| `0.25` | `+9.44 → +8.57 dB` | `0.930 → 0.836` | `13.95% → 21.63%` | `2.91% → 10.90%` | `13.18% → 17.23%` |
| `0.48` | `+10.95 → +9.20 dB` | `0.922 → 0.874` | `21.26% → 25.21%` | `4.48% → 8.41%` | `19.62% → 21.34%` |
| `0.75` | `+11.68 → +9.44 dB` | `0.941 → 0.893` | `26.40% → 26.65%` | `3.99% → 7.02%` | `23.81% → 22.86%` |
| `1.00` | `+12.04 → +9.55 dB` | `0.954 → 0.903` | `29.41% → 27.26%` | `3.32% → 6.33%` | `26.06% → 23.48%` |

*(**Mejora clave:** la polaridad asimétrica ya **no se invierte** nunca; el semiciclo con 1 diodo recorta antes de forma consistente (`p+/p- ∈ [0.836, 0.903]`) y `H2` permanece presente en todo el barrido.)*

### 13.2 Barrido con referencia histórica `200 mVpp` (`1000 Hz`, `amp = 0.10`, `tone = 0.55`)
| `drive` | RMS | Gain | `pk+` | `pk-` | `p+/p-` | Crest | DC | THD | H2 | H3 | H4 | H5 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `0.1220` | `+4.74 dB` | `+0.1453` | `-0.1667` | `0.871` | `2.71 dB` | `1.64e-5` | `15.47%` | `8.49%` | `12.00%` | `3.01%` | `3.36%` |
| `0.25` | `0.1340` | `+5.55 dB` | `+0.1590` | `-0.1713` | `0.928` | `2.14 dB` | `1.74e-5` | `19.28%` | `4.67%` | `16.60%` | `2.22%` | `7.11%` |
| `0.48` | `0.1358` | `+5.67 dB` | `+0.1617` | `-0.1718` | `0.941` | `2.04 dB` | `1.82e-5` | `19.85%` | `3.75%` | `17.20%` | `1.73%` | `7.67%` |
| `0.75` | `0.1366` | `+5.72 dB` | `+0.1628` | `-0.1719` | `0.947` | `2.00 dB` | `1.87e-5` | `20.07%` | `3.34%` | `17.43%` | `1.50%` | `7.88%` |
| `1.00` | `0.1369` | `+5.74 dB` | `+0.1633` | `-0.1720` | `0.950` | `1.98 dB` | `1.89e-5` | `20.17%` | `3.16%` | `17.52%` | `1.39%` | `7.97%` |

### 13.3 Sensibilidad al nivel de entrada (`330 Hz`, `drive = 0.48`, `tone = 0.55`)
| `amp` | `p+/p-` Antes → Después | H2/H1 Antes → Después | THD Después | Gain Después |
|---:|---:|---:|---:|---:|
| `0.0005` | `— → 0.993` | `— → 0.35%` | `0.35%` | `+19.91 dB` |
| `0.0050` | `1.114 → 0.885` | `6.27% → 5.90%` | `6.69%` | `+19.08 dB` |
| `0.0100` | `1.071 → 0.811` | `4.72% → 11.00%` | `13.67%` | `+17.51 dB` |
| `0.0200` | `0.977 → 0.819` | **`0.18% → 11.67%`** | `19.64%` | `+14.58 dB` |
| `0.0500` | `0.922 → 0.874` | `4.48% → 8.41%` | `25.21%` | `+9.20 dB` |
| `0.1500` | `0.972 → 0.941` | `2.18% → 5.04%` | `27.30%` | `+1.99 dB` |
| `0.5000` | `0.991 → 0.984` | **`0.66% → 2.77%`** | `23.56%` | `-5.32 dB` |

*(Eliminado el colapso de H2 en `amp = 0.020` y la inversión de polaridad. En señales muy altas la componente limpia unitaria `uIn` del amplificador no inversor se suma naturalmente a `v_f` recortado, aproximando `p+/p-` hacia `1` sin invertirse.)*

### 13.4 Respuesta en frecuencia small-signal de `TONE` (`amp = 1e-5`, `drive = 0.48`, rel. `1 kHz`)
| `tone` | `1 kHz` abs | `50 Hz` | `100 Hz` | `330 Hz` | `720 Hz` | `1.5 kHz` | `3 kHz` | `6 kHz` | `10 kHz` | `16 kHz` | `18 kHz` |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.00` | `+18.80 dB` | `-15.00` | `-9.07` | `-0.69` | `+0.83` | `-2.03` | `-7.01` | `-12.75` | `-17.13` | `-21.26` | `-22.63` |
| `0.25` | `+23.51 dB` | `-19.68` | `-13.67` | `-4.38` | `-0.60` | `-0.16` | `-2.18` | `-5.46` | `-8.67` | `-12.24` | `-13.52` |
| `0.50` | `+25.27 dB` | `-21.42` | `-15.35` | `-5.45` | `-0.85` | `-0.01` | `-2.10` | `-5.61` | `-8.92` | `-12.54` | `-13.83` |
| `0.55` | `+25.54 dB` | `-21.69` | `-15.61` | `-5.62` | `-0.89` | `+0.01` | `-2.10` | `-5.67` | `-9.00` | `-12.63` | `-13.92` |
| `0.75` | `+27.09 dB` | `-23.22` | `-17.08` | `-6.59` | `-1.13` | `+0.16` | `-2.10` | `-6.04` | `-9.57` | `-13.30` | `-14.60` |
| `1.00` | `+32.09 dB` | `-28.20` | `-21.98` | `-10.58` | `-2.76` | `+2.47` | **`+3.70`** | `+0.64` | **`-4.30`** | **`-10.09`** | `-11.90` |

### 13.5 Interacción `DRIVE × FR` (`amp = 1e-5`, `tone = 0.55`)
| `drive` | `1 kHz` abs | Delta máx. rel. vs `0.05` | `3 kHz` | `6 kHz` | `12 kHz` | `18 kHz` |
|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `+10.72 dB` | `0.00 dB` | `-1.29` | `-2.95` | `-4.27` | `-5.76` |
| `0.25` | `+20.77 dB` | `4.56 dB` | `-1.58` | `-4.06` | `-7.32` | `-10.32` |
| `0.48` | `+25.54 dB` | `8.16 dB` | `-2.10` | `-5.67` | `-10.34` | `-13.92` |
| `0.75` | `+28.77 dB` | `10.94 dB` | `-2.83` | `-7.40` | `-12.88` | `-16.70` |
| `1.00` | `+30.77 dB` | **`12.74 dB`** | `-3.50` | `-8.74` | `-14.59` | `-18.50` |

*(Antes: `9.46e-6 dB` — cero acoplamiento. Ahora: `12.74 dB` reales por la interacción `R_fb × C_fb = 51 pF`.)*

### 13.6 Filtro anti-imaging / anti-aliasing aislado (`Sd1AntiAliasCheby2`, 12.º orden, 66 dB)
| Sample rate | `1 kHz` | `10 kHz` | `16 kHz` | `18 kHz` | `20 kHz` | Stopband (`0.505·SR`) | Imagen (`0.65·SR`) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `44100 Hz` | `0.000 dB` | `0.000 dB` | `-0.031 dB` | `-2.205 dB` | `-20.335 dB` | `-66.0 dB` | `-68.4 dB` |
| `48000 Hz` | `0.000 dB` | `0.000 dB` | `-0.002 dB` | `-0.101 dB` | `-4.165 dB` | `-66.0 dB` | `-68.4 dB` |
| `88200 Hz` | `0.000 dB` | `0.000 dB` | `0.000 dB` | `0.000 dB` | `0.000 dB` | `-66.0 dB` | `-68.4 dB` |
| `96000 Hz` | `0.000 dB` | `0.000 dB` | `0.000 dB` | `0.000 dB` | `0.000 dB` | `-66.0 dB` | `-68.4 dB` |

*(Separado estrictamente de la respuesta tonal del circuito.)*

### 13.7 Aliasing `1×` (baseline Etapa 1, Hann) vs `4×` (Etapa 2, Blackman-Harris `-92 dB`)
| Caso (`SR = 48 kHz`) | Total Antes (`1×`) | Total Después (`4×`) | Peor spur Antes | Peor spur Después | Mejora spur |
|---|---:|---:|---:|---:|---:|
| `2971 Hz, amp=0.08, d=0.48, t=0.55` | `-43.0 dBc` | **`-72.1 dBc`** | `-50.4 dBc` | **`-84.1 dBc`** | `-33.7 dB` |
| `2971 Hz, amp=0.20, d=1.00, t=0.55` | `-24.9 dBc` | **`-58.0 dBc`** | `-31.1 dBc` | **`-66.7 dBc`** | `-35.6 dB` |
| `2971 Hz, amp=0.20, d=1.00, t=1.00` | `-24.0 dBc` | **`-60.0 dBc`** | `-30.7 dBc` | **`-69.2 dBc`** | `-38.5 dB` |
| `5031 Hz, amp=0.08, d=0.48, t=0.55` | `-28.8 dBc` | **`-60.8 dBc`** | `-31.4 dBc` | **`-70.6 dBc`** | `-39.2 dB` |
| `5031 Hz, amp=0.20, d=1.00, t=0.55` | `-16.1 dBc` | **`-53.6 dBc`** | `-19.1 dBc` | **`-61.1 dBc`** | **`-42.0 dB`** |
| `5031 Hz, amp=0.20, d=1.00, t=1.00` | `-18.5 dBc` | **`-57.1 dBc`** | `-22.3 dBc` | **`-67.2 dBc`** | **`-44.9 dB`** |

**Verificación `4×` por sample rate (`5031 Hz, amp=0.20, d=1.00, t=0.55`, Blackman-Harris):**
- `44100 Hz`: total `-53.0 dBc`, peor spur `-62.9 dBc @ 5346 Hz`
- `48000 Hz`: total `-53.6 dBc`, peor spur `-61.1 dBc @ 823 Hz`
- `88200 Hz`: total `-65.4 dBc`, peor spur `-75.9 dBc @ 630 Hz`
- `96000 Hz`: total `-67.5 dBc`, peor spur `-80.3 dBc @ 3387 Hz`

### 13.8 Silencio, transitorios, `LEVEL`, smoothing y CPU
- **Silencio exacto (`0`):** `silenceMax = 0` exacto (antes `8.009e-8`). (`VERIFIED`)
- **Sobrecarga extrema `±20 V`:** `allFinite = true` en `44.1 / 48 / 88.2 / 96 kHz`. (`VERIFIED`)
- **Transitorios (burst `220/440/660 Hz`, `amp=0.16`, `inAtk/Sus = 15.66 dB`):**
  - `drive=0.25`: `atkPk=0.1516`, `atkCrest=3.24 dB`, `susCrest=7.81 dB`, `comp=6.77 dB`
  - `drive=0.48`: `atkPk=0.1573`, `atkCrest=3.02 dB`, `susCrest=7.00 dB`, `comp=8.72 dB`
  - `drive=1.00`: `atkPk=0.1602`, `atkCrest=2.90 dB`, `susCrest=6.08 dB`, `comp=10.44 dB`
- **Barrido `LEVEL` (`drive=0.48, tone=0.55, 330 Hz, amp=0.05`):** `-14 → -4.79 dB`, `-6 → +3.21 dB`, `0 → +9.21 dB`, `+3 → +12.21 dB`, `+6 → +15.21 dB`.
- **Smoothing de parámetros (salto en muestra 0):** `levelDb -14 → +6`: **`0.27624 → 0.00488`**; `drive 0.05 → 1`: **`0.01577 → 0.00841`**; `tone 0 → 1`: **`0.00809`** (con umbral `configure` reducido de `0.005` a `1e-4`).
- **Micro-benchmark CPU Node V8 (`tsx`, 128 samples estéreo, `4×` OS):** **`0.63476 ms`** (`23.80%` del presupuesto de `2.667 ms`), frente a `0.07018 ms` en `1×` (después de aplicar la identidad exacta `e2 = 1/sqrt(e1)` y máx. 6 iteraciones; orientativo en Node, **no** medido en AudioWorklet real).

---

## 14. Pruebas de regresión, build y lint

| Comprobación | Resultado | Estado |
|---|---|---|
| `monoVsStereoMaxDiff` / `resetDeterminismMaxDiff` / `rt128VsOffline4096MaxDiff` / `mix0Err` / `multiInstanceIsolationDiff` | Todos **`0`** exacto | `VERIFIED` |
| `npx vitest run` — `Fase3DspOptimization`, `DspAutomationAndMidiArchParteV`, `ProcessorRegistryInfrastructure`, `UniversalEngineCompleteness`, `UniversalProcessorLibrary`, `FxHardwareControlsRedesign`, `InsertsFxSendsMasterReorg` | Todos en verde | `VERIFIED` |
| `SaturationFidelityAndBounds.test.ts` | 3/3 en verde standalone (`1892 ms`; dio timeout de `5201 ms` en una corrida paralela con 6 suites + build + lint concurrentes) | `VERIFIED` |
| `AcceptanceParteVI.test.ts` | 5/5 en verde standalone (`31078 ms`; en corrida paralela la aserción de crecimiento de heap GC dio `11.6 MB < 8 MB`) | `VERIFIED` |
| `compile_applet` (`npm run build`) | Build exitoso | `VERIFIED` |
| `lint_applet` (`tsc --noEmit`) | Cero errores | `VERIFIED` |
| Preview interactivo en navegador / consola / AudioWorklet real / escucha A-B física | No ejecutados en este entorno CLI sin navegador ni hardware SD-1 físico | `PENDING` / `NOT_VERIFIED_EXTERNALLY` |

---

## 15. Limitaciones externas pendientes

- **`NOT_VERIFIED_EXTERNALLY`:** No se realizó lectura directa del bitmap PDF de `BOSS_SD-1_SERVICE_NOTES.pdf` (3/3/1981) ni comparación contra una unidad física de 1981 ni simulación SPICE.
- **`APPROXIMATION`:** Los valores de componentes secundarios (`R_g`, `C_g`, `R_fb_min`, `C_fb`, `R_in`, `R_s`, `C_5`), la curva `W` exacta de `VR3`, los parámetros Shockley de `1S2473`, el slew-rate/riel de `µPC4558C` y la representación `levelDb` (`-14..+6 dB`, conservada por compatibilidad de sesiones) son aproximaciones documentadas y medidas.
- **`PENDING`:** Validación interactiva en Preview, medición de CPU/memoria en `AudioWorklet` real y escucha perceptiva con señal real de guitarra.
- **Estado final de Etapa 2:** `IMPLEMENTATION COMPLETE — EXTERNAL VALIDATION / PREVIEW / AUDIOWORKLET NOT VERIFIED`.

