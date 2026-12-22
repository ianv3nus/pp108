# C.A.S.E. — TRUE IRON: Auditoría de Fidelidad y Comportamiento frente a Kazrog True Iron

**Tipo de tarea:** Auditoría técnica *read-only* (investigación y diagnóstico).  
**Alcance de cambios en el proyecto:** Ninguno. No se ha modificado código DSP, controles, parámetros, presets, interfaz, routing, persistencia ni ningún otro efecto.  
**Fecha de auditoría:** 2026-12-19  
**Referencia principal del plugin original:** Kazrog True Iron v1.4.3 (documentación pública de manual y notas de versión de Kazrog / reseñas técnicas documentadas en fuentes públicas) y documentación interna existente en el repositorio.

---

## 1. Archivos inspeccionados

| Archivo | Rol en la auditoría |
| :--- | :--- |
| `src/dsp/effects/LineTransformerProcessor.ts` | Implementación completa de `LineTransformerDsp`, los 6 `LINE_TRANSFORMER_VOICINGS`, oversampling 1×–32×, red de filtros lineales, flujo Faraday, histéresis reducida Jiles-Atherton, `DNA`, `DC Filter` y compensación de ganancia. |
| `src/dsp/effects/UniversalProcessorDescriptors.ts` | Descriptor de `line-transformer` (líneas 289–327), categoría (`saturation`), rangos, pasos y valores por defecto de los 11 parámetros. |
| `src/dsp/effects/UniversalProcessorCatalog.ts` | Cableado en `UniversalDspProcessorInstance` (líneas 651–668, 1183, 1235, 1472–1474, 1871–1874), suavizado de `mix` y propagación de `oversamplingCeiling`. |
| `src/dsp/filters/HalfBandFir.ts` | Etapas FIR polifásicas Kaiser `HalfBand2xStage` (`HB_COEFFS_S1_K12`, `S2_K6`, `S3_K3`). |
| `src/dsp/filters/FastMath.ts` | LUT C¹ Hermite cúbica de `fastTanh(x)` (dominio `[-8, 8]`, `N=1024` intervalos). |
| `src/routing/UniversalRoutingEngine.ts` | Registro de `line-transformer` (línea 920), cálculo de latencia PDC (líneas 5596–5614), `setOversamplingCeiling()` (1909–1927), `processMasterChainBlock()` (4900+). |
| `src/engine/PerformanceProfile.ts` | Política de tope de oversampling (`low-latency`: `2×`, `balanced`/`high-quality`: `32×`). |
| `src/engine/OfflineRenderer.ts` y `src/engine/AudioEngineOfflineMixdownService.ts` | Uso del mismo kernel `Tascam244DspKernel` y `UniversalRoutingEngine` en renderizado offline. |
| `src/catalog/MasterProductCatalog.ts` | Clasificación comercial y de navegación (`familyId: 'extra-fx-studio'`, `navigationCategory: undefined`). |
| `src/ui/effects/fxVisualRegistry.ts` | Identidad visual (`True Iron Transformer`, badge `LINE TX`, controles asignados en líneas 389–431). |
| `src/tests/dsp/LineTransformerProcessor.test.ts` | Pruebas existentes y contratos declarados (Vitest no está instalado en este contenedor). |
| `docs/CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md`, `docs/CASE_GLOBAL_FX_HARDWARE_CONTROLS_REDESIGN.md`, `docs/INFORME_FRECUENCIA_MUESTREO_Y_OPTIMIZACION_DSP.md`, `docs/hardware-spec/UNIVERSAL_FX_AND_CASE.md` | Contexto y estado documentado previo. |

**Pruebas empíricas ejecutadas (sin alterar el repositorio):** scripts temporales independientes en `/tmp/` ejecutados vía `npx tsx` sobre Node.js v22.24.0 importando directamente `LineTransformerDsp`, `UniversalDspProcessorInstance` y `UniversalRoutingEngine` (borrados tras su ejecución).

---

## 2. Identidad del producto y clasificación actual

- **Identidad confirmada:** `line-transformer` (`Transformador de Línea (True Iron)`) es un procesador independiente de coloración y saturación de transformadores de línea (`LineTransformerDsp`). No comparte motor DSP con `case-reel-tape`, `geloso-g257-tape`, `geloso-g257-tube-amp` ni con los pedales de distorsión/fuzz.
- **Estado de categoría en el catálogo actual (hallazgo informativo):**
  - En `src/dsp/effects/UniversalProcessorDescriptors.ts:292`, su `category` interna es `'saturation'`.
  - En `src/catalog/MasterProductCatalog.ts:926–929`, únicamente `desc.category === 'tape-saturation-color'` o `'amps-speakers-sim'` reciben `navigationCategory`. En consecuencia, `fx:line-transformer` tiene actualmente `navigationCategory: undefined` y pertenece a `familyId: 'extra-fx-studio'` (`eligibleTiers: ['case-full-full', 'extra-fx']`).
  - **Nota:** su futura reclasificación visual/comercial hacia **`TAPE SATURATION & COLOR`** está pendiente de decisión y **no** ha sido aplicada en esta auditoría.

---

## 3. Arquitectura DSP actual de C.A.S.E.

La cadena de señal por canal (`processChannelSingle`) en `LineTransformerProcessor.ts` es:

1. **Red lineal primaria (base rate, minimum-phase IIR Biquad):**
   - `preHpf` (highpass 2.º orden, `Q = 0.707`, corte `14–44 Hz` según voicing).
   - `preLow` (peaking biquad: `68–230 Hz`, `+0.2` a `+0.9 dB`).
   - `preMid` (peaking biquad: `980–3600 Hz`, `-0.35` a `+1.35 dB`).
   - `boostLoadFilter` (peaking biquad activo solo si `boost >= 0.5`, `140–6000 Hz`, `+0.20` a `+0.65 dB`, `Q = 0.85`).
2. **Drive de entrada:** `driven = x * crushGain * (boostActive ? Math.SQRT2 : 1.0)`.
3. **Cascada de sobremuestreo FIR lineal (`1×` a `32×`):**
   - 5 etapas `HalfBand2xStage`: `S1` (`K=12, N=51, β=9.2`), `S2` (`K=6, N=27, β=9.0`), `S3..S5` (`K=3, N=15, β=8.8`).
   - Latencias enteras exactas a frecuencia base: `[0, 25, 33, 35, 36, 37]` muestras.
4. **Núcleo magnético (compartido por los 6 voicings, parametrizado):**
   - Shelf recíproco de preénfasis de flujo de Faraday de 1.er orden (`f0 = 48 Hz`, `fluxK = 1.15 + subFluxWeight * 0.32`). Su inversa exacta `1 / H_pre(s)` se aplica a la salida del núcleo.
   - Modelo reducido tipo Jiles-Atherton (`mAn = fastTanh(hInst + alpha * mTotal + biasShift) - tanhBiasShift`, `mIrr` con pinning `kPin`, `mTotal = (1-c)*mIrr + c*mAn`).
   - Damping de corrientes de Foucault de 1.er orden (`eddy = alphaEddy*eddy + (1-alphaEddy)*mTotal`).
   - **Shaper principal compartido:** `shapedNorm = (fastTanh(hInst * coreGDrive + bBias) - tanhBBias) * invSech2BDivGDrive`.
   - Suma final: `(shapedNorm + 0.14 * (mTotal - eddy) * hAbsSmooth/(1+hAbsSmooth)) * scaleBack`.
   - **Observación arquitectónica clave:** el **núcleo no lineal es idéntico en estructura matemática para los 6 transformadores** (un `fastTanh` sesgado más un delta de histéresis con peso fijo `0.14`). Además, el campo `lowFluxWeight` declarado en las 6 especificaciones **no se utiliza en ningún punto del DSP**, y el encabezado de `LineTransformerProcessor.ts:34–35` menciona una *"multi-band identity-preserving decomposition"* que **no existe** en el código (hay un único shelf bilineal de 1.er orden en `48 Hz`).
5. **Compensación de ganancia y salida:**
   - `outCompGain = effectiveCrushCompensation * outTrimGain` (la compensación de `Crush` es una fórmula estática calibrada a `NOMINAL_0VU_INTERNAL = 0.1` con `a0 = 0.34`, mezclada con `1/crushGain` cuando `strength < 1.18`).
   - Red lineal secundaria (`postHigh` highshelf + `postLpf` lowpass 2.º orden).
   - `dnaDispersion` (peaking biquad `+0.25 dB`, `Q = 0.75`, `f = highFreqHz * 0.85`, solo si `dna >= 0.5`).
   - `dcFilter` opcional (HPF 1.er orden en `4.5 Hz`, encendido por defecto).
6. **Mezcla Dry/Wet:** en `UniversalProcessorCatalog.ts`, el `dryRef` se alinea con la latencia FIR entera (`getAlignedDry`), **pero no compensa la fase** de los filtros IIR minimum-phase (`preHpf`, `preLow`, `preMid`, `boostLoadFilter`, `postHigh`, `postLpf`, `dnaDispersion`, `dcFilter`).

### Defectos de código / inconsistencias detectadas (sin corregir)

| ID | Severidad | Ubicación | Descripción verificada |
| :--- | :--- | :--- | :--- |
| D1 | Media | `LineTransformerProcessor.ts:81,117,151,185,219,253,287` | `lowFluxWeight` está definido en los 6 voicings pero **nunca se lee** en el cálculo DSP. |
| D2 | Baja | `LineTransformerProcessor.ts:424,554` | `requestedOsIndex` se asigna en `configure()` pero **nunca se lee**. |
| D3 | Media | `LineTransformerProcessor.ts:627` | `hfEddyWeight` no modula una no linealidad dependiente de alta frecuencia: se usa como multiplicador **de banda ancha** del `fastTanh` (`coreGDrive = 0.65 + spec.hfEddyWeight * 0.48`). |
| D4 | Media | `LineTransformerProcessor.ts:34–35` | Comentario de cabecera desactualizado: describe descomposición multibanda, pero el código usa un único shelf recíproco de 1 polo a `48 Hz`. |
| D5 | Baja | `LineTransformerProcessor.ts:355,1050` | Comentarios desactualizados indican max latency `33` y buffer length `32`, mientras el código real usa `37` y `Float64Array(64)`. (Sin desbordamiento real.) |
| D6 | Baja | `UniversalProcessorCatalog.ts:664–665` | `configure(cfg, immediateSync)` se invoca **antes** de `setMaxOversamplingFactor(this.oversamplingCeiling)`, provocando una doble configuración (y potencial reset de buffers OS) si el techo difiere del default `32×`. |
| D7 | Alta | `LineTransformerProcessor.ts:641,676` | `DNA` solo activa `coreSubSteps = 2` cuando `osFactor < 8`. En `8×`, `16×` y `32×` es únicamente un peaking EQ fijo de `+0.25 dB` (`Q = 0.75`) más `eddyHz × 1.15`. |
| D8 | Alta | `HalfBandFir.ts:47–49` + `LineTransformerProcessor.ts:374–380` | En la prueba de aliasing a `6.5 kHz`, **`OS=4×` presenta `+8.5 dB` más aliasing combinado (`-73.5 dBc`) que `OS=2×` (`-82.0 dBc`)**, y a `5 kHz` **`OS=4×` no mejora sobre `OS=2×`** (`-51.5` vs `-50.5 dBc` en `3 kHz`) mientras `OS=16×` es `+2.8 dB` peor que `OS=8×` (`-87.7` vs `-90.5 dBc`). |
| D9 | Media | `LineTransformerProcessor.ts:604–615` | Auto-gain de `Crush` es estático e independiente del nivel real de entrada: a `-40 dBFS`, subir `Crush` `0 → 24 dB` sube la salida **`+10.94 dB`**; a `-6 dBFS`, la **baja `-10.44 dB`**. Además, en `crush=12` sobre multitone musical, hay **6.7 dB** de diferencia entre `111C` (`-22.94 dB`) y `O-12` (`-29.64 dB`). |
| D10 | Alta | `LineTransformerProcessor.ts:810–812` | Bajo saturación fuerte (`+3 dBFS` o `Crush 48`), el `fastTanh` sesgado colapsa hacia un recortador simétrico: **`H2` cae a `-38 dBc` / `-164.7 dBc`** y todos los perfiles convergen hacia onda cuadrada (`H3 ≈ -9.5 dBc`, `THD ≈ 42–47%`). En `-40 dBFS` con `crush=6`, en cambio, el sesgo introduce **THD excesiva en pequeña señal** (`1.242%` en `O-12`, `0.530%` en `108X`). |
| D11 | Media | `LineTransformerProcessor.ts:947–1040` + `UniversalProcessorCatalog.ts` | Con `Mix = 50%` y `strength = 0`, la mezcla con dry alineado solo por muestras genera **cancelación de fase (comb-filtering)** en extremos de banda: hasta **`-7.87 dB @ 30 Hz`** y **`-6.95 dB @ 19 kHz`** en `O-12`, y **`-3.97 dB @ 20 Hz`** en `108X`. |

---

## 4. Referencia documentada de los seis transformadores y comparación en tres niveles (A / B / C)

Se distinguen tres niveles explícitos:
- **A. Plugin original (Kazrog True Iron v1.4.3):** comportamiento documentado públicamente por Kazrog y reseñas técnicas.
- **B. Transformador físico:** especificaciones eléctricas y magnéticas verificables en catálogos/literatura técnica.
- **C. Implementación C.A.S.E.:** parámetros reales y mediciones empíricas obtenidas en `LineTransformerProcessor.ts`.

### 4.1. UTC 108X (`UTC HA-108X`)
- **B. Físico documentado:** Serie Hipermalloy HA de UTC (Ampex, UA/Teletronix). Múltiples tomas `50/125-150/200-250/333/500-600 Ω`. Respuesta catalogada `30 Hz – 20 kHz (±1–2 dB)` con extensión práctica mayor bajo carga adecuada. Blindaje multi-aleación. Curvas B-H exactas de unidades vintage: **PENDING**.
- **A. Kazrog True Iron:** Descrito como cálido, grueso, con fuerte carácter de tercer armónico (`H3`) al empujarse.
- **C. C.A.S.E. actual:**
  - *Lineal (`-40 dBFS`, `crush=0`):* realce grave `+0.85 dB @ 100 Hz`, `-0.35 dB @ 3 kHz`, `-1.99 dB @ 20 Hz`, `-1.35 dB @ 20 kHz`.
  - *Armónicos (`1 kHz`, `crush=6`):* a `0 VU` produce `THD=6.003%` con `H2=-27.5 dBc` y `H3=-27.5 dBc` (`E/O=0.0 dB`). En `-40 dBFS` ya muestra `0.530%` THD (`H2=-45.5 dBc`, dominancia par en baja señal). A `-10 dBFS` pasa a `H3=-13.8 dBc`, `H2=-26.8 dBc`.
  - *`100 Hz @ 0 VU`:* `16.441%` (`crush=6`), `33.769%` (`crush=12`), `60.951%` (`crush=24`).
  - *Saturación dependiente de frecuencia (`amp=0.08, crush=8`):* `40 Hz: 27.694%`, `100 Hz: 16.584%`, `400 Hz: 6.777%`, `1 kHz: 6.054%`, `5 kHz: 5.705%`.
  - *Diferenciación:* **Muy similar a `1166` en `100 Hz`** (`16.44%` vs `16.47%` en `crush=6`; residual nivelado `-9.07 dB` en `100 Hz` y `-5.9 dB` en multitone musical gracias al EQ de medios de `1166`). En `1 kHz`, `108X` tiene más `H2` que `V178` (`-27.5` vs `-40.2 dBc`), pero en `+3 dBFS` converge con `O-12` (`H2=-38.1, H3=-9.7` vs `H2=-38.1, H3=-9.5`).

### 4.2. Malotki 4001B (`Malotki E4-M 4001B`)
- **B. Físico documentado:** Transformador alemán de broadcast/mastering (p. ej. Rohde & Schwarz U23, TAB/Telefunken U73b). Usualmente `200 Ω / 600 Ω`, ancho de banda muy amplio (`10 Hz – ~100 kHz`). Curvas B-H / DCR de época: **PENDING**.
- **A. Kazrog True Iron:** Descrito como de alta fidelidad, abierto en agudos, alto headroom, saturación suave y dinámica.
- **C. C.A.S.E. actual:**
  - *Lineal:* el perfil más plano junto a `111C`: `-1.39 dB @ 20 Hz`, `+0.18 dB @ 100 Hz`, `+0.14 dB @ 2–3 kHz`, `+0.22 dB @ 15 kHz`, `-0.44 dB @ 20 kHz`.
  - *Armónicos (`1 kHz`, `crush=6`):* `THD=2.394% @ 0 VU` (`H2=-38.7`, `H3=-33.6`, `E/O=-5.1 dB`), `-40 dBFS: 0.131%`.
  - *`100 Hz @ 0 VU`:* `5.163%` (`crush=6`), `14.890%` (`crush=12`), `45.746%` (`crush=24`).
  - *Diferenciación:* **Es el par más cercano del banco junto con `111C`**: residual nivelado **`-21.6 dB` en multitone musical** y **`-30.4 dB` en seno de `1 kHz @ 0 VU` (`crush=12`)** (muy similares en carácter).

### 4.3. Haufe V178
- **B. Físico documentado:** Transformador alemán de estudio (Siemens, Telefunken, TAB, Neumann), típicamente `200–600 Ω`, respuesta amplia (`10 Hz – 40 kHz+`). Curvas B-H / impedancias exactas de par medido: **PENDING**.
- **A. Kazrog True Iron:** Empuje en medios-graves y medios-agudos, carácter valvular con fuerte presencia de armónicos impares (`H3`) al empujarse.
- **C. C.A.S.E. actual:**
  - *Lineal:* realce en `200 Hz` (`+0.81 dB`) y `3 kHz` (`+1.03 dB`), caída grave marcada (`-6.07 dB @ 20 Hz`, `-2.03 dB @ 30 Hz`), `-0.91 dB @ 20 kHz`.
  - *Armónicos (`1 kHz`, `crush=6`):* es el perfil **más simétrico / impar** por defecto (`baseAsymBias = 0.05`). A `0 VU`: `THD=4.625%`, `H2=-40.2 dBc`, **`H3=-26.9 dBc` (`E/O=-13.3 dB`)**.
  - *`100 Hz @ 0 VU`:* `11.687%` (`crush=6`), `27.754%` (`crush=12`), `56.051%` (`crush=24`).
  - *Diferenciación:* Distinto de `108X`/`1166`/`O-12` por su muy bajo `H2` cuando `morph=0` (`-38.5 dBc @ crush=12`, `E/O=-20.5 dB`) y su realce en `230 Hz / 2.75 kHz`. Al activar `morph=1`, esa diferencia se diluye parcialmente (`H2` salta a `-17.2 dBc`).

### 4.4. Western Electric 111C
- **B. Físico documentado:** Bobina repetidora toroidal de permalloy (~2 lb). Configuraciones `600:600`, `150:600`, `600:150`, `150:150 Ω`. Especificación de fábrica `30 Hz – 15 kHz`; bancos reales muestran `+0/-0.2 dB` de `28 Hz a 20 kHz` (`-2 dB @ 65 kHz`). Pérdida de inserción `<0.5 dB`, potencia máx. `+30 dBm` (`1.1 W @ 30 Hz`). Curvas B-H exactas: **PENDING**.
- **A. Kazrog True Iron:** Máximo headroom, transparencia de bus/master, integridad en graves.
- **C. C.A.S.E. actual:**
  - *Lineal:* el más extendido en graves (`-1.08 dB @ 20 Hz`, `-0.15 dB @ 30 Hz`, `+0.30 dB @ 60 Hz`, `-0.08 dB @ 1–2 kHz`, `-0.65 dB @ 20 kHz`).
  - *Armónicos (`1 kHz`, `crush=6`):* el menor nivel de THD a igual entrada (`1.702% @ 0 VU`, `9.769% @ -10 dBFS`, `23.962% @ -3 dBFS`).
  - *`100 Hz @ 0 VU`:* `3.436%` (`crush=6`), `10.099%` (`crush=12`), `40.122%` (`crush=24`).
  - *Diferenciación:* Claramente el de mayor headroom, **pero demasiado cercano a `4001B`** en multitone musical (`-21.6 dB` residual) y en `1 kHz` (`-30.4 dB`).

### 4.5. Marinair 1166 (`Marinair LO1166/A`)
- **B. Físico documentado:** Transformador de salida con entrehierro (gapped EI CRGO) diseñado para módulos Neve (p. ej. 1073). Relación típica `~1:1.68` voltaje (`~215 Ω : 600 Ω` / impedancia ~1:2.1–2.8 según lote), inductancia primaria típica `~180 mH` (nota: cifras exactas modernas pertenecen a réplicas, unidades vintage originales **PENDING**). Ancho utilizable `<10 Hz – >150 kHz` con ligero realce en agudos.
- **A. Kazrog True Iron:** Medios densos y con pegada ("punch"), carácter clásico británico.
- **C. C.A.S.E. actual:**
  - *Lineal:* realce centrado en **`1 kHz` (`+1.12 dB`)** y shelf agudo (`+0.58 dB @ 10 kHz`), **pero caída temprana en subgraves (`-8.98 dB @ 20 Hz`, `-3.67 dB @ 30 Hz`) y en `20 kHz` (`-3.47 dB`)**. Ese recorte en `20 Hz` y `20 kHz` contrasta con la banda ancha documentada (`<10 Hz – >150 kHz`) del LO1166 físico.
  - *Armónicos (`1 kHz`, `crush=6`):* `THD=7.750% @ 0 VU` (`H2=-28.1`, `H3=-23.6`, `E/O=-4.5 dB`).
  - *`100 Hz @ 0 VU`:* `16.472%` (`crush=6`), `33.912%` (`crush=12`), `59.922%` (`crush=24`) — prácticamente idéntico en THD a `108X`.
  - *Diferenciación:* En multitone musical se distingue bien de `108X` (`-5.9 dB`) y `4001B` (`-5.8 dB`) sobre todo por su contorno EQ (`+1.12 dB @ 1 kHz`, caída en `20 kHz`), aunque su THD en graves replica a `108X`.

### 4.6. UTC O-12
- **B. Físico documentado:** Serie miniatura "Ouncer" (p. ej. entrada del UREI 1176 Rev A–F). Impedancias típicas `200 Ω / 500 Ω` (DCR devanados ~26–40 Ω según pines). Especificación vintage `30 Hz – 20 kHz`. Núcleo compacto Hipermalloy más fácil de saturar que el hierro grande. Curvas B-H exactas: **PENDING**.
- **A. Kazrog True Iron:** Agresivo, carácter muy marcado, armónicos pares ("sugar") y pegada incisiva.
- **C. C.A.S.E. actual:**
  - *Lineal:* el más recortado en extremos: **`-14.08 dB @ 20 Hz`**, `-7.58 dB @ 30 Hz`, `-3.94 dB @ 40 Hz`, realce en `200 Hz` (`+0.86 dB`) y `3 kHz` (`+1.18 dB`), caída en **`18 kHz` (`-3.64 dB`) y `20 kHz` (`-9.94 dB`)**. (Aproximación mucho más angosta que réplicas como Sowter 1260 / CineMag CM-O12 `5 Hz–70 kHz`.)
  - *Armónicos (`1 kHz`, `crush=6`):* el más agresivo: `0 VU -> THD=11.465%` (`H2=-22.1`, `H3=-21.7`, `E/O=-0.3 dB`); a `-40 dBFS` ya tiene **`1.242%` THD** (`H2=-38.1 dBc`). En `-3 dBFS` y `+3 dBFS` pierde su ventaja de `H2` y converge a `H2=-38.1, H3=-9.5 dBc` (idéntico a `108X`).
  - *`100 Hz @ 0 VU`:* `26.112%` (`crush=6`), `44.291%` (`crush=12`), `65.907%` (`crush=24`).
  - *Diferenciación:* El perfil **más diferenciado** de los seis en multitone musical (`-2.4` a `-7.7 dB` residual respecto a los demás), aunque impulsado fuertemente por su filtro pasa-altos de `44 Hz` y pasa-bajos de `17.5 kHz`.

---

## 5. Auditoría de los siete controles (+ `CRUSH ×2`, `DC Filter`, `Oversampling`)

| Control | Kazrog True Iron v1.4.3 (ref. documentada) | Implementación C.A.S.E. | Rango / escala | Comportamiento medido y diferencias | Estado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CRUSH (+ ×2)** | Drive de entrada para saturar el transformador; `×2` amplía el rango hasta `+48 dB` auto-compensado. | Ganancia de entrada `crushDb` (0..24 dB) multiplicada por 2 con `crushX2` (0..48 dB) + compensación estática calibrada a `0 VU`. | `0..24 dB` (paso `0.5`) + `crushX2` (`0/1`). | A `0 VU` (`108X`): `RMSΔ = -0.29 dB` (`12 dB`), `-1.15 dB` (`24 dB`), `-2.97 dB` (`48 dB`), THD `2.76% → 36.46% → 46.70%`. **Defecto D9:** a `-40 dBFS` sube `+10.94 dB` (`24 dB`) y `+16.51 dB` (`48 dB`); a `-6 dBFS` cae `-10.44 dB` (`24 dB`). Además en `48 dB`, `H2` colapsa a `-81.2` / `-164.7 dBc`. | `APPROXIMATION` |
| **STRENGTH** | Control continuo de tendencia a la no linealidad del transformador manteniendo el headroom. | Escalado no lineal de `coreDriveNorm` (`5.0 = 1.0`). No es mezcla dry/wet. | `0..10` (paso `0.2`, def. `5.0`). | `108X`, `1 kHz @ 0 VU, crush=6`: `S=0 → THD 0.000%`, `S=1 → 0.841%`, `S=2.5 → 2.301%`, `S=5 → 6.003%`, `S=7.5 → 11.003%`, `S=10 → 17.124%` (`OutRMS` cae `3.4 dB` de `S=2.5` a `S=10`). Funciona bien como intensidad de núcleo. | `VERIFIED` (funcional) / `APPROXIMATION` (curva) |
| **MORPH** | **Interruptor (toggle)** que modifica la interacción de `Strength` para desplazar la respuesta hacia armónicos pares. | **Control continuo `0..1`** (`%`) que suma `morph * spec.morphAsymSpan` al sesgo DC del `fastTanh` y de `mAn`. | `0..1` (paso `0.02`, def. `0`). | **NO es cosmético ni anula el perfil**, pero difiere del toggle original (es continuo). En `V178` (`1 kHz @ 0 VU, crush=10`): con `S=0` no hace nada (`0.000%`); con `S=1`, `m=0→1` sube `H2` de `-50.4` a `-29.3 dBc` (`THD 0.44% → 3.43%`, **`7.7×`**); con `S=5`, `E/O` pasa de `-18.1` a `+5.3 dB`. En todos los perfiles sube fuertemente `H2` (`+10` a `+21 dB`). | `APPROXIMATION` |
| **UNITY / BOOST** | `Unity` equilibrado para bus estéreo; `Boost` aplica **`+3 dB`** de entrada emulando carga de pistas mono. | `boost=1` aplica `Math.SQRT2` (`+3.01 dB`) pre-núcleo **sin** auto-compensar en salida + peaking EQ `boostLoadFilter` (`+0.20` a `+0.65 dB`). | `0/1` (`UNITY` / `+3 dB`). | `1 kHz @ 0 VU, crush=6`: salida sube `+2.71 dB` (`111C`), `+2.53 dB` (`4001B`), `+2.17 dB` (`V178`), `+2.13 dB` (`108X`), `+2.00 dB` (`1166`), `+1.55 dB` (`O-12`) — la compresión natural reduce el salto neto al saturar. En pequeña señal a `boostInteractionFreqHz`, sube `+3.21` a `+3.66 dB` (`+3 dB` + EQ). | `VERIFIED` (`+3 dB`) / `APPROXIMATION` (EQ de carga) |
| **DNA** | Modelado avanzado de respuesta en frecuencia basado en **pares estéreo físicos medidos** (mayor uso de CPU). | En `osFactor < 8`: `coreSubSteps = 2` en Jiles-Atherton; siempre: `eddyHz *= 1.15` y `dnaDispersion` peaking **`+0.25 dB` fijo** (`Q=0.75`, `f=0.85*highHz`) idéntico en L y R. | `0/1` (`STD` / `DNA HR`). | Diferencia **muy pequeña y casi idéntica** en todos los OS (`1×..32×`, `1166, 1 kHz`): `ΔRMS = +0.032 dB`, `ΔTHD = +0.36%`, **`null = -39.7 a -39.9 dB`**. A `5 kHz`, `ΔTHD = -0.36%` (baja THD porque sube fundamental `+0.216 dB`). **Defecto D7:** en `8×/16×/32×` ya **no** hace substeps (CPU `32×`: `286.1 ms` vs `282.6 ms`). No replica pares físicos medidos. | `APPROXIMATION` (muy lejana a la referencia) |
| **MIX** | Mezcla paralela wet/dry de alta resolución. | Interpolación lineal `dryAligned * (1-mix) + wet * mix` en `UniversalProcessorCatalog`. | `0..1` (paso `0.02`, def. `1.0`). | En `mix=0`, nulidad exacta con delay PDC entero. **Defecto D11:** en `mix=0.5` (`crush=0, strength=0`) la fase de los filtros IIR produce comb-filtering: `O-12` pierde **`-7.87 dB @ 30 Hz`** y **`-6.95 dB @ 19 kHz`**; `108X` pierde **`-3.97 dB @ 20 Hz`**. | `APPROXIMATION` |
| **OUT** | Volumen de salida final para compensar `Crush`/`Boost`. | Ganancia lineal pura post-núcleo (antes de `postHigh`/`postLpf`/`dcFilter`). | `-12..+12 dB` (paso `0.5`, def. `0`). | Precisión exacta: `-12/-6/0/+6/+12 dB` → `ΔRMS = ±12.000/±6.000/0.000 dB`, `ΔTHD = 0.00000%`. | `VERIFIED` |
| *Extras C.A.S.E.:* **Oversampling / DC Filter** | True Iron incluye oversampling interno (no idéntico en selector público) y opción de filtro DC según versión. | `oversampling: 1×..32×`, `dcFilter: 0/1` (`4.5 Hz` 1.er orden, def. ON). | `0..5` / `0..1`. | `DC Filter` elimina offset de rectificación en saturación asimétrica (`dcDb < -130 dB` en todas las pruebas). `Oversampling`: ver sección 7 (anomalía en `4×` y `16×`). | `VERIFIED` (DC) / `APPROXIMATION` (OS) |

---

## 6. Mediciones detalladas de comportamiento

**Condiciones estándar:** `SR = 48 kHz`, `NOMINAL_0VU_INTERNAL = 0.1` (`-20.00 dBFS` pico / `-23.01 dBFS` RMS seno), `oversampling = 1` (`2×`), `dcFilter = 1`, `mix = 1`, `strength = 5`, `morph = 0`, `boost = 0`, `dna = 0`, salvo donde se indique lo contrario.

### 6.1. Barrido de nivel `1 kHz` (`crush = 6 dB` por defecto)

| Perfil | `-40 dBFS` THD / H2 / H3 | `0 VU (-20)` THD / H2 / H3 | `-10 dBFS` THD / H2 / H3 | `-3 dBFS` THD / H2 / H3 | `+3 dBFS` THD / H2 / H3 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **108X** | `0.530%` / `-45.5` / `-66.4` | `6.003%` / `-27.5` / `-27.5` | `21.808%` / `-26.8` / `-13.8` | `35.065%` / `-32.3` / `-10.4` | `41.639%` / `-38.1` / `-9.7` |
| **4001B** | `0.131%` / `-57.8` / `-73.0` | `2.394%` / `-38.7` / `-33.6` | `13.880%` / `-34.5` / `-17.4` | `28.810%` / `-38.0` / `-11.6` | `38.113%` / `-43.5` / `-10.0` |
| **V178** | `0.133%` / `-58.3` / `-65.7` | `4.625%` / `-40.2` / `-26.9` | `21.763%` / `-39.8` / `-13.6` | `35.179%` / `-45.3` / `-10.4` | `41.719%` / `-51.1` / `-9.7` |
| **111C** | `0.123%` / `-58.2` / `-77.7` | `1.702%` / `-38.8` / `-38.1` | `9.769%` / `-32.6` / `-20.5` | `23.962%` / `-34.4` / `-12.9` | `35.086%` / `-39.3` / `-10.4` |
| **1166** | `0.562%` / `-45.1` / `-61.8` | `7.750%` / `-28.1` / `-23.6` | `26.753%` / `-29.9` / `-12.2` | `38.791%` / `-36.1` / `-10.0` | `44.343%` / `-42.0` / `-9.5` |
| **O-12** | `1.242%` / `-38.1` / `-59.7` | `11.465%` / `-22.1` / `-21.7` | `29.802%` / `-25.6` / `-11.5` | `39.849%` / `-32.1` / `-9.8` | `43.987%` / `-38.1` / `-9.5` |

### 6.2. Respuesta en frecuencia lineal (`-40 dBFS`, `crush = 0`, dB respecto a entrada)

| Perfil | `20 Hz` | `30 Hz` | `60 Hz` | `100 Hz` | `200 Hz` | `1 kHz` | `3 kHz` | `10 kHz` | `15 kHz` | `20 kHz` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **108X** | `-1.99` | `-0.41` | `+0.41` | `+0.85` | `+0.55` | `-0.03` | `-0.35` | `-0.13` | `-0.29` | `-1.35` |
| **4001B** | `-1.39` | `-0.31` | `+0.12` | `+0.18` | `+0.08` | `+0.06` | `+0.14` | `+0.08` | `+0.22` | `-0.44` |
| **V178** | `-6.07` | `-2.03` | `-0.09` | `+0.22` | `+0.81` | `+0.25` | `+1.03` | `-0.03` | `-0.20` | `-0.91` |
| **111C** | `-1.08` | `-0.15` | `+0.30` | `+0.27` | `+0.09` | `-0.08` | `-0.04` | `+0.13` | `+0.19` | `-0.65` |
| **1166** | `-8.98` | `-3.67` | `-0.20` | `+0.37` | `+0.50` | `+1.12` | `+0.24` | `+0.58` | `+0.53` | `-3.47` |
| **O-12** | `-14.08` | `-7.58` | `-1.03` | `+0.17` | `+0.86` | `+0.13` | `+1.18` | `+0.06` | `-0.73` | `-9.94` |

**Verificación de unidad del shelf Faraday (`-70 dBFS`, `S5` vs `S0`, `108X`):** `20/48/100/1000 Hz = -0.0000 dB`, `10 kHz = 0.0001 dB` (`VERIFIED`).

### 6.3. Saturación dependiente de frecuencia (`amp = 0.08`, `crush = 8`, THD%)

| Perfil | `40 Hz` | `100 Hz` | `400 Hz` | `1 kHz` | `5 kHz` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **108X** | `27.694%` | `16.584%` | `6.777%` | `6.054%` | `5.705%` |
| **4001B** | `10.281%` | `5.224%` | `2.570%` | `2.422%` | `2.456%` |
| **V178** | `20.522%` | `11.813%` | `5.342%` | `4.681%` | `4.650%` |
| **111C** | `6.661%` | `3.475%` | `1.839%` | `1.720%` | `1.754%` |
| **1166** | `24.321%` | `16.620%` | `7.577%` | `7.823%` | `6.647%` |
| **O-12** | `28.545%` | `26.290%` | `12.745%` | `11.543%` | `11.517%` |

Los graves saturan entre `3.8×` y `4.8×` más que `1 kHz` (coherente con flujo Faraday `~V/f`).

### 6.4. Intermodulación SMPTE (`60 Hz + 7 kHz` 4:1 @ `0 VU` pico, `crush = 12`)

| Perfil | Nivel `7 kHz` | Bandas `±60 Hz` | Bandas `±120 Hz` | IMD total |
| :--- | :---: | :---: | :---: | :---: |
| **108X** | `-42.74 dB` | `-21.6 dBc` | `0.0 dBc` | **`100.86%`** |
| **4001B** | `-36.80 dB` | `-26.8 dBc` | `-6.1 dBc` | `49.90%` |
| **V178** | `-41.04 dB` | `-33.1 dBc` | `-1.0 dBc` | `88.71%` |
| **111C** | `-34.96 dB` | `-24.9 dBc` | `-9.7 dBc` | `33.34%` |
| **1166** | `-42.27 dB` | `-23.4 dBc` | `+0.1 dBc` | **`101.61%`** |
| **O-12** | `-44.68 dB` | `-20.5 dBc` | `+1.3 dBc` | **`116.74%`** |

### 6.5. Transitorio percusivo (pulso con barrido `205 → 65 Hz`, pico `0.3`, crest `11.82 dB`, `crush = 12`)

| Perfil | `Peak Δ` | `RMS Δ` | `Crest` (`Δ`) |
| :--- | :---: | :---: | :---: |
| **108X** | `-7.07 dB` | `-5.87 dB` | `10.62 dB` (`-1.20`) |
| **4001B** | `-5.17 dB` | `-2.95 dB` | `9.60 dB` (`-2.22`) |
| **V178** | `-7.41 dB` | `-5.60 dB` | `10.01 dB` (`-1.81`) |
| **111C** | `-3.73 dB` | `-1.49 dB` | `9.57 dB` (`-2.24`) |
| **1166** | `-8.01 dB` | `-6.52 dB` | `10.32 dB` (`-1.49`) |
| **O-12** | `-9.44 dB` | `-8.49 dB` | `10.86 dB` (`-0.95`) |

Hay compresión/limitación natural progresiva del pico (reduciendo el factor de cresta entre `0.95` y `2.24 dB`), aunque acompañada de una caída general de RMS de hasta `-8.49 dB` en `O-12` debido al auto-gain estático.

### 6.6. Multitono musical de espectro amplio (18 tonos `50 Hz – 13.5 kHz`, `0 VU` RMS, `crush = 12`)

**Matriz de residual nivelado (dB; valores más negativos = más similares):**

|  | `108X` | `4001B` | `V178` | `111C` | `1166` | `O-12` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **108X** | `-inf` | `-12.7` | `-9.5` | `-10.4` | `-5.9` | `-2.4` |
| **4001B** | `-12.7` | `-inf` | `-9.1` | **`-21.6`** | `-5.8` | `-2.6` |
| **V178** | `-9.5` | `-9.1` | `-inf` | `-8.1` | `-13.2` | `-5.0` |
| **111C** | `-10.4` | **`-21.6`** | `-8.1` | `-inf` | `-5.4` | `-2.5` |
| **1166** | `-5.9` | `-5.8` | `-13.2` | `-5.4` | `-inf` | `-7.7` |
| **O-12** | `-2.4` | `-2.6` | `-5.0` | `-2.5` | `-7.7` | `-inf` |

Niveles RMS de salida sobre la misma señal (`crush = 12`): `111C: -22.94 dB`, `4001B: -24.21 dB`, `V178: -26.80 dB`, `108X: -27.08 dB`, `1166: -27.75 dB`, `O-12: -29.64 dB` (dispersión de **`6.70 dB`** entre extremos).

---

## 7. Paridad, antialiasing, estabilidad y rendimiento

| Aspecto | Resultado medido / verificado | Estado |
| :--- | :--- | :--- |
| **Paridad mono vs estéreo** | `max diff = 0.00e+0` (`processMono` vs `processStereo(s, s)`). | `VERIFIED` |
| **Paridad L vs R (estéreo idéntico)** | `max diff = 0.00e+0` (incluso con `DNA = 1`, cero asimetría sintética L/R). | `VERIFIED` |
| **Aislamiento multi-instancia** | `max diff = 0.00e+0` con dos instancias simultáneas en configuraciones opuestas. | `VERIFIED` |
| **Paridad muestra vs bloque (128 smp)** | `UniversalRoutingEngine`: `processMasterChainSample` vs `processMasterChainBlock` = `0.00e+0`. | `VERIFIED` |
| **Paridad realtime Worklet vs offline WAV** | `OfflineRenderer` y `WorkletProcessorCore` comparten `Tascam244DspKernel` y `UniversalRoutingEngine`, pero **no** pudo ejecutarse un test end-to-end en Node (`AudioEngine.ts` importa `tascam244Worklet.ts?worker&url` sin bundler Vite y `vitest` no está instalado). | `PENDING` |
| **Invariancia de frecuencia de muestreo** | `44.1 / 48 / 96 / 192 kHz` (`108X`, `1 kHz @ 0 VU`, `crush=12`): `RMS=-23.62 dB`, `THD=13.692–13.701%`, `H2=-25.7`, `H3=-18.1 dBc`. | `VERIFIED` |
| **Estabilidad numérica y sobrecarga** | `+31 dB` sobre `0 VU` (`Crush 48 + Boost + S10`, `44.1–192 kHz`): `anyNaN = false`, `maxAbs = 0.0500` (`-26.02 dBFS`). | `VERIFIED` |
| **Latencia PDC y techo OS** | `LINE_TRANSFORMER_LATENCIES = [0, 25, 33, 35, 36, 37]`; `setOversamplingCeiling(2)` con `req=16×` reporta `25` muestras exactas. | `VERIFIED` |
| **Antialiasing (`6.5 kHz`, `O-12`, `crush=24, S=6`)** | `1×`: `-10.5 dBc`, `2×`: `-82.0 dBc`, **`4×`: `-73.5 dBc` (peor que `2×`)**, `8×`: `-93.2 dBc`, `16×`: `-106.9 dBc`, `32×`: `-105.8 dBc`. (`22 kHz` queda fijo en `-76.0 dBc` desde `2×` por banda de transición de `S1`.) | `APPROXIMATION` (anomalía en `4×`) |
| **Antialiasing (`5 kHz`, `O-12`, `crush=24, S=6`)** | `3 kHz` alias: `1×: -20.4`, `2×: -50.5`, **`4×: -51.5`**, `8×: -90.5`, **`16×: -87.7` (peor que `8×`)**, `32×: -107.4 dBc`. | `APPROXIMATION` (anomalías en `4×` y `16×`) |
| **CPU (1 s @ 48 kHz, Node.js 1 núcleo)** | `ST 1×: 40.5 ms` (`24.7× RT`), `ST 2× DNA=0: 45.7 ms` (`21.9× RT`), `ST 2× DNA=1: 55.3 ms` (`18.1× RT`), `MO 2×: 23.7 ms` (`42.2× RT`), `ST 4×: 62.4 ms`, `ST 8×: 94.3 ms`, `ST 16×: 151.8 ms`, `ST 32× DNA=0: 286.1 ms` (`3.5× RT`), `ST 32× DNA=1: 282.6 ms` (`3.5× RT`). | `VERIFIED` (Node) / `PENDING` (navegador real) |
| **Persistencia de parámetros** | Los 11 parámetros se almacenan en `processorSlots[].params` (no se ejecutó round-trip con `AudioEngine` en este entorno; cubierto en `LineTransformerProcessor.test.ts` pendiente de Vitest). | `PENDING` (runner Vitest) |

---

## 8. Matriz de clasificación (`VERIFIED` / `APPROXIMATION` / `PENDING` / `NOT_APPLICABLE`)

| Característica / Transformador | `108X` | `4001B` | `V178` | `111C` | `1166` | `O-12` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Nombre y rol histórico | `VERIFIED` | `VERIFIED` | `VERIFIED` | `VERIFIED` | `VERIFIED` | `VERIFIED` |
| Red lineal RLC / respuesta en frecuencia vs unidad física | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` |
| Saturación dependiente de frecuencia (`V/f`) | `VERIFIED` (comportamiento) | `VERIFIED` (comportamiento) | `VERIFIED` (comportamiento) | `VERIFIED` (comportamiento) | `VERIFIED` (comportamiento) | `VERIFIED` (comportamiento) |
| Núcleo magnético / curva B-H vs transformador físico | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `PENDING` |
| Diferenciación frente a otros 5 perfiles (en C.A.S.E.) | `APPROXIMATION` (cercano a `1166` en `100 Hz`) | `APPROXIMATION` (muy cercano a `111C`, `-21.6 dB`) | `VERIFIED` (perfil más impar) | `APPROXIMATION` (muy cercano a `4001B`, `-21.6 dB`) | `APPROXIMATION` (EQ propio, núcleo ≈ `108X`) | `VERIFIED` (más agresivo y recortado) |
| Comparación sonora / listening test A/B vs Kazrog True Iron | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `PENDING` | `PENDING` |
| Ruido térmico, hum, crosstalk, hiss, wow/flutter | `NOT_APPLICABLE` | `NOT_APPLICABLE` | `NOT_APPLICABLE` | `NOT_APPLICABLE` | `NOT_APPLICABLE` | `NOT_APPLICABLE` |

---

## 9. Limitaciones de las referencias disponibles

1. No se cuenta con capturas/archivos de referencia (audio A/B, curvas Sweep-Sine ni mediciones de distorsión por nivel) de **Kazrog True Iron v1.4.3** en este repositorio.
2. No se cuenta con curvas B-H medidas, DCR de devanados ni mediciones de saturación bajo carga real sobre unidades físicas vintage de los 6 transformadores (`UTC HA-108X`, `Malotki E4-M 4001B`, `Haufe V178`, `Western Electric 111C`, `Marinair LO1166/A`, `UTC O-12`).
3. Por tanto, **no es posible ni correcto afirmar que se haya logrado una emulación exacta** de los transformadores físicos ni una paridad exacta con Kazrog True Iron v1.4.3.
4. No se ejecutó prueba de escucha comparativa ni medición de CPU dentro de `AudioWorklet` en navegador real.

---

## 10. Diagnóstico final (respuestas a las 9 preguntas)

1. **¿TRUE IRON realmente se comporta como una emulación de los transformadores que promete?**  
   Funciona como un saturador magnético estilizado inspirado en transformadores (flujo `~V/f`, histéresis reducida, 6 redes lineales distintas y headroom escalonado), **no** como una emulación física exacta de los seis transformadores ni como una réplica medida de Kazrog True Iron v1.4.3.

2. **¿Los seis perfiles tienen personalidades sonoras distinguibles?**  
   Parcialmente. `O-12` (agresivo/angosto) y `V178` (impar/medios) se diferencian claramente. Sin embargo, **`4001B` y `111C` son muy similares** (`-21.6 dB` en multitone, `-30.4 dB` en `1 kHz`), **`108X` y `1166` tienen comportamiento THD casi idéntico en `100 Hz`**, y bajo saturación fuerte (`+3 dBFS` o `Crush` extremo) **los seis convergen al mismo recorte simétrico `fastTanh` (`H3 ≈ -9.5 dBc`)**.

3. **¿La saturación responde correctamente a la intensidad de entrada?**  
   Crece de forma monotónica y sin NaN/Inf, pero tiene **dos desviaciones importantes**: (a) en señales muy bajas (`-40 dBFS`, `crush=6`) ya genera demasiada `H2` (`0.53%–1.24%`) por el término cuadrático del sesgo DC; (b) en sobrecarga fuerte pierde toda asimetría par (`H2` colapsa a `-38` / `-164.7 dBc`), y la **auto-ganancia estática** produce desviaciones de `±11 dB` fuera de `0 VU`.

4. **¿Los controles reproducen las funciones esperadas?**  
   `OUT`, `STRENGTH`, `UNITY / BOOST` (`+3 dB`) y `DC Filter` cumplen bien su función. `CRUSH` y `CRUSH ×2` funcionan en `0 VU` pero descompensan fuera de nivel nominal. `MORPH` sí altera fuertemente `H2`, pero es un knob continuo (`0..1`) en lugar de un toggle que altere la interacción de `Strength`. **`DNA` es el control más alejado de la referencia**: en `8×/16×/32×` es prácticamente un EQ fijo de `+0.25 dB` sin substeps ni datos de pares físicos. `MIX` induce cancelación de fase en `20–30 Hz` y `19 kHz`.

5. **¿La respuesta armónica y frecuencial es razonable?**  
   Es razonable como coloración DSP general y el `V/f` funciona bien (`40 Hz` satura `~4×` más que `1 kHz`). Sin embargo, `1166` recorta demasiado `20 Hz` (`-8.98 dB`) y `20 kHz` (`-3.47 dB`) frente al LO1166 real; `O-12` cae `-14.08 dB @ 20 Hz` y `-9.94 dB @ 20 kHz`; y la **SMPTE IMD** a `crush=12` alcanza `100%–117%` en `108X`, `1166` y `O-12`.

6. **¿Qué tan cerca está C.A.S.E. de Kazrog True Iron?**  
   A nivel **arquitectónico/conceptual** está alineado (6 voces, Crush `×2`, Unity/Boost, Strength, Morph, DNA, Mix, Out, OS). A nivel **sonoro y de fidelidad de referencia**, es una **aproximación DSP independiente** con diferencias claras en `DNA`, `MORPH`, saturación en sobrecarga/baja señal, `MIX` y ausencia de mediciones A/B (`PENDING`).

7. **¿Qué aspectos están bien implementados?**  
   Cero asignaciones en el bucle de muestra, estabilidad numérica total hasta `+31 dB` sobre `0 VU`, invariancia exacta en `44.1–192 kHz`, paridad bit-exacta (`0.00e+0`) mono/estéreo, L/R, multi-instancia y muestra-vs-bloque, filtro `DC` limpio, `OUT` lineal exacto, latencias PDC enteras exactas y excelente eficiencia en `2×` (`42× RT` mono / `22× RT` estéreo en Node.js).

8. **¿Qué aspectos necesitan corrección?** *(Solo recomendaciones; no implementadas)*
   - Corregir la anomalía de **antialiasing en `OS=4×`** (y `16×` a `5 kHz`) revisando el diseño/longitud de `HB_COEFFS_S2_K6` / `S3_K3` y la banda de transición de `S1` (`22 kHz`).
   - Revisar la **auto-compensación de `Crush`** y la **consistencia de nivel entre voicings** (`6.7 dB` de salto entre `111C` y `O-12`).
   - Dar **curvas no lineales/asimetrias realmente distintas** por transformador (evitar que todos converjan al mismo `fastTanh` simétrico en sobrecarga y reducir la `H2` excesiva a `-40 dBFS`).
   - Replantear **`DNA`** (o documentarlo honestamente) para que no sea un `+0.25 dB` estático ni pierda `coreSubSteps = 2` a `≥8×`.
   - Utilizar **`lowFluxWeight`** o retirarlo del spec; convertir **`hfEddyWeight`** en damping/saturación genuinamente dependiente de frecuencia.
   - Resolver el **comb-filtering de `MIX`** (p. ej. alineación de fase o filtros allpass/lineales si se busca mezcla paralela transparente).
   - Revisar los extremos de banda de **`1166`** y **`O-12`** frente a la literatura técnica.
   - Ordenar `setMaxOversamplingFactor` **antes** de `configure()` en `UniversalProcessorCatalog.ts`.
   - Actualizar `navigationCategory` a **`tape-saturation-color`** cuando se apruebe la fase de catálogo (manteniendo independencia de producto).
   - Limpiar comentarios obsoletos y `requestedOsIndex` sin usar.

9. **¿Qué aspectos no pueden verificarse todavía?**  
   Comparativa acústica y mediciones de transferencia reales (Sweep-Sine, THD vs nivel, IMD) frente a **Kazrog True Iron v1.4.3** y frente a los **seis transformadores físicos vintage**; prueba de escucha A/B; ejecución de la suite Vitest (no instalada); y perfilado real de `AudioWorklet` + paridad end-to-end realtime/offline en navegador con hardware de audio.

---

# 9. REMEDIACIÓN TÉCNICA SELECTIVA Y CLASIFICACIÓN DE CATÁLOGO

> **Estado:** Aplicada sobre `LineTransformerProcessor.ts`, `UniversalProcessorCatalog.ts`, `UniversalProcessorDescriptors.ts`, `MasterProductCatalog.ts` y `GelosoUniversalAvailabilityAndCategories.test.ts`. No se modificó `HalfBandFir.ts`, `FastMath.ts`, `ReelTapeMachinesProcessor.ts`, efectos `Geloso`, `PRE/EQ`, ROMs ni infraestructura compartida. Se preservan las latencias enteras exactas `[0, 25, 33, 35, 36, 37]`, los 11 parámetros existentes y la compatibilidad de sesiones.

## 9.1 Hallazgos remediados y causa raíz

| ID | Área | Causa raíz verificada | Corrección aplicada | Estado |
|---|---|---|---|---|
| **D7** | **DNA** | `coreSubSteps = dnaEnabled && osFactor < 8 ? 2 : 1` desactivaba el sub-stepping en `8×`, `16×` y `32×`, dejando solo el filtro `+0.25 dB`. | `coreSubSteps = dnaEnabled ? 2 : 1` en **todos** los factores `1×..32×`, con integración de eddy a medio paso (`alphaEddyHalf = sqrt(alphaEddy)`). Sin diferencias L/R artificiales. | `VERIFIED` (mecanismo DSP); `APPROXIMATION` (fidelidad frente a DNA hardware/Kazrog) |
| **D9** | **CRUSH** | Compensación estática calibrada únicamente a `0 VU (0.1)`: subía `+16.51 dB` a `-40 dBFS` y caía `-12.64 dB` a `-6 dBFS`. | Compensación delta analítica dependiente de nivel sobre envolvente RMS lenta pre-crush (`~65 ms`, invariante en SR), excluyendo `Boost` (sigue siendo empuje real `+3 dB`) y desacoplada de `OUT`. Devuelve `1.0` exacto cuando `crushGain <= 1.0001`. | `VERIFIED` (rango operativo); `APPROXIMATION` (curva analítica frente a hardware) |
| **D11** | **MIX** | Mezcla wet/dry de señal seca sin filtrar contra `preHpf`/`postLpf`/`dcFilter` de fase mínima, provocando comb-filtering (`-7.87 dB @ 30 Hz`, `-6.95 dB @ 19 kHz` en `O-12`, `mix=50%`). | Nuevo `processBlended()` estéreo (y `processMonoBlended()` mono) con cascada allpass de 1 polo emparejada en fase a `preHpf` y `postLpf` sobre el dry alineado (0 muestras extra de latencia, estados siempre precalentados). `mix = 0` devuelve dry alineado bit-exacto; `mix = 1` devuelve wet completo (`DC` intacto). `process()` directo conserva `dryRef` sin procesar. | `VERIFIED` |
| **D10** | **Asimetría / H2** | Bias DC constante `bBias` en `fastTanh` elevaba `H2` a `-40 dBFS` (`O-12: 1.242%`) y colapsaba `H2` en sobrecarga (`-38 dBc` a `+3 dBFS`, `-164.7 dBc` en `Crush 48`). | Asimetría dinámica de ciclo de trabajo acoplada a envolvente RMS de flujo (`~45 ms`): limpia a `-40 dBFS`, musical a `0 VU`, y persistente en sobrecarga sin colapsar a onda cuadrada simétrica. | `APPROXIMATION` |
| **D1 / D3** | **Diferenciación de perfiles** | `lowFluxWeight` no se leía; `hfEddyWeight` actuaba como multiplicador de ganancia banda ancha (`coreGDrive`). | `lowFluxWeight` define la esquina superior del shelf de flujo Faraday (`f0 = 32 + lowFluxWeight * 16 Hz`). `hfEddyWeight` escala el acoplamiento dinámico de eddy/damping (`eddyCoupling = 0.08 + hfEddyWeight * 0.14`); `coreGDrive = 0.6 + jaPinning * 0.3`. | `APPROXIMATION` |
| **D12** | **1166 y O-12** | Recorte excesivo en extremos respecto a anchos de banda de referencia (`1166`: `-8.98 dB @ 20 Hz`, `-3.47 dB @ 20 kHz`; `O-12`: `-14.08 dB @ 20 Hz`, `-9.94 dB @ 20 kHz`). | `1166`: `hpfCutoffHz: 32→18`, `lpfCutoffHz: 19500→21500`, `lpfQ: 0.74→0.65`. `O-12`: `hpfCutoffHz: 44→24`, `lpfCutoffHz: 17500→21500`, `highGainDb: -0.65→-0.35` (tope seguro `0.45 * sr = 21.6 kHz @ 48 kHz`). | `APPROXIMATION` |
| **D8** | **Oversampling / Aliasing** | La aparente regresión en `4×` del informe inicial provenía de medir solo 2 bins (`2.5 kHz` y `15.5 kHz`). | Diagnóstico espectral completo confirmó mejora **estrictamente monótona** en banda audible (`<20 kHz`) en cada paso `1×→32×`. No se modificó `HalfBandFir.ts` (compartido). Se documenta el límite de transición de `S1_K12` en `22–23 kHz`. | `VERIFIED` (límite de transición documentado) |
| **D6** | **Orden de ceiling OS** | `UniversalProcessorCatalog.ts` llamaba `configure()` antes que `setMaxOversamplingFactor()`. | Invertido el orden: `setMaxOversamplingFactor()` se aplica **antes** de `configure()`. | `VERIFIED` |
| **D2 / D4 / D5** | **Limpieza** | Campo muerto `requestedOsIndex` y comentarios obsoletos (descomposición multibanda inexistente, latencia máx. `33` vs `37`). | Eliminado `requestedOsIndex` y corregidos los comentarios de cabecera y buffer (`37` / `Float64Array(64)`). | `VERIFIED` |
| **CAT** | **Clasificación** | `line-transformer` figuraba en `saturation`. | Reclasificado como producto independiente en `tape-saturation-color` (**`TAPE SATURATION & COLOR`**) en descriptor, descripción de categoría y auditoría de integridad. Sin cambios en `familyId: 'extra-fx-studio'`, `commercialDistribution: 'case-full'` ni `eligibleTiers`. | `VERIFIED` |

## 9.2 Mediciones comparativas Antes vs Después (48 kHz)

### A. `CRUSH` auto-gain en `108X`, `1 kHz`, `strength = 5` (ΔRMS respecto a `CRUSH = 0 dB`)

| Nivel entrada | Antes `0→24 dB` | Después `0→24 dB` | Antes `0→48 dB` | Después `0→48 dB` |
|---|---:|---:|---:|---:|
| **-40 dBFS** | `+10.94 dB` | **`-0.12 dB`** | `+16.51 dB` | **`-0.06 dB`** |
| **-30 dBFS** | *(no reg.)* | **`-0.59 dB`** | *(no reg.)* | **`+0.22 dB`** |
| **-20 dBFS (0 VU)** | `-1.15 dB` | **`-0.30 dB`** | `-2.97 dB` | **`+0.31 dB`** |
| **-12 dBFS** | *(no reg.)* | **`+0.35 dB`** | *(no reg.)* | **`+0.53 dB`** |
| **-6 dBFS** | `-10.44 dB` | **`+0.81 dB`** | `-12.64 dB` | **`+0.87 dB`** |
| **Multitono -20 dBFS** | *(n/a)* | **`-1.46 dB`** (`Δ12=-2.10 dB`) | *(n/a)* | **`-0.86 dB`** |

*`OUT (-6 / 0 / +6 dB)`: `-6.00 / 0.00 / +6.00 dB`, THD constante `10.386%`. `Boost (crush=6)`: `ΔRMS = +2.47 dB`, THD `4.22% → 6.79%`.*

### B. `MIX` paralelo en `O-12` (`crush=0, strength=0`, dB respecto a dry)

| Frecuencia | `0%` | `25%` | `50%` (antes → después) | `75%` | `100%` (antes → después) |
|---|---:|---:|---:|---:|---:|
| **20 Hz** | `0.00` | `-1.07` | *(antes notch)* → **`-2.27`** | `-3.60` | `-14.08` → **`-5.08`** |
| **30 Hz** | `0.00` | `-0.37` | `-7.87` → **`-0.75`** | `-1.15` | `-7.58` → **`-1.56`** |
| **1 kHz** | `0.00` | `+0.03` | **`+0.07`** | `+0.10` | **`+0.14`** |
| **19 kHz** | `0.00` | `-0.09` | `-6.95` → **`-0.16`** | `-0.20` | *(n/r)* → **`-0.23`** |
| **20 kHz** | `0.00` | `-0.16` | **`-0.31`** | `-0.45` | `-9.94` → **`-0.56`** |

### C. `DNA` across `1×..32×` (`1166`, `1 kHz`, `crush=12`, `0 VU`)

| Factor OS | Null DNA off vs on | ΔRMS | THD off → on (Δ) | CPU 1s estéreo (off / on) |
|---|---:|---:|---:|---:|
| **1×** | `-39.40 dB` | `+0.033 dB` | `13.23% → 13.51% (+0.274%)` | — |
| **2×** | `-39.68 dB` | `+0.032 dB` | `13.26% → 13.52% (+0.263%)` | `2s@2x: 111.8 ms` |
| **4×** | `-39.94 dB` | `+0.031 dB` | `13.29% → 13.54% (+0.254%)` | — |
| **8×** | `-40.11 dB` | `+0.030 dB` | `13.31% → 13.55% (+0.247%)` | — |
| **16×** | `-40.20 dB` | `+0.030 dB` | `13.32% → 13.56% (+0.244%)` | — |
| **32×** | `-40.25 dB` | `+0.029 dB` | `13.33% → 13.57% (+0.242%)` | `293.5 ms / 480.0 ms` |

*Cambio en vivo `DNA 0→1 @ 32×`: salto máximo por muestra `0.01951` (sin click). Diferencia L/R idéntico: `0.00` (`< 1e-12`).*

### D. Seis perfiles después de remediación

| Perfil | FR `[20, 30, 100, 1k, 10k, 20k Hz]` (dB) | `1 kHz` (`c12`) THD / H2 / H3 | `100 Hz` (`c12`) THD / H2 / H3 | `-40 dBFS` THD | `+3 dBFS` H2 | IMD / Drum crest |
|---|---|---|---|---:|---:|---|
| **108X** | `-1.98 / -0.39 / +0.86 / -0.02 / -0.13 / -1.35` | `12.81% / -23.4 / -19.4` | `36.76% / -21.3 / -9.5` | `0.022%` | `-26.3 dBc` | `86.25% / 8.14 dB` |
| **4001B** | `-1.38 / -0.30 / +0.18 / +0.06 / +0.08 / -0.44` | `6.22% / -34.0 / -24.6` | `13.97% / -30.4 / -17.4` | `0.005%` | `-32.7 dBc` | `33.99% / 7.74 dB` |
| **V178** | `-6.06 / -2.02 / +0.23 / +0.25 / -0.03 / -0.91` | `11.25% / -36.4 / -19.1` | `28.44% / -33.9 / -11.3` | `0.009%` | `-39.2 dBc` | `70.32% / 7.43 dB` |
| **111C** | `-1.07 / -0.14 / +0.27 / -0.08 / +0.13 / -0.65` | `4.59% / -33.8 / -27.8` | `10.18% / -29.5 / -20.4` | `0.004%` | `-30.1 dBc` | `24.11% / 7.99 dB` |
| **1166** | `-2.38 / -0.58 / +0.42 / +1.12 / +0.52 / -0.72` | `16.25% / -24.9 / -16.6` | `36.41% / -23.3 / -9.5` | `0.029%` | `-29.7 dBc` | `89.08% / 7.90 dB` |
| **O-12** | `-5.08 / -1.56 / +0.33 / +0.14 / +0.05 / -0.56` | `20.17% / -19.5 / -15.8` | `48.12% / -19.3 / -7.5` | `0.065%` | `-25.2 dBc` | `111.24% / 8.74 dB` |

*Matriz residual multitono (dB, `crush=12`): mínima diferencia `111C` vs `4001B` (`-23.1/-23.4 dB`); máxima `O-12` vs `111C` (`-7.8/-8.8 dB`).*

### E. Aliasing banda ancha (`O-12, crush=24, strength=6, amp=0.12`)

| Factor OS | `5 kHz` total / `<20 kHz` (worst) | `6.5 kHz` total / `<20 kHz` (worst) / `2-bin` |
|---|---|---|
| **1×** | `-13.5 dBc` / `-13.7 dBc (-18.7 @ 12.97k)` | `-10.7 dBc` / `-10.8 dBc (-15.0 @ 15.48k)` / `-10.7 dBc` |
| **2×** | `-25.5 dBc` / `-27.5 dBc (-34.0 @ 10.93k)` | `-23.1 dBc` / `-23.3 dBc (-28.7 @ 11.45k)` / `-72.3 dBc` |
| **4×** | `-38.9 dBc` / `-52.2 dBc (-58.6 @ 11.86k)` | `-42.9 dBc` / `-43.9 dBc (-50.4 @ 9.89k)` / `-73.8 dBc` |
| **8×** | `-39.1 dBc` / `-67.5 dBc (-75.3 @ 18.72k)` | `-50.1 dBc` / `-65.2 dBc (-71.0 @ 13.28k)` / `-92.6 dBc` |
| **16×** | `-39.1 dBc` / `-79.0 dBc (-87.1 @ 12.41k)` | `-50.3 dBc` / `-76.1 dBc (-82.9 @ 7.04k)` / `-96.7 dBc` |
| **32×** | `-39.0 dBc` / `-90.8 dBc (-98.8 @ 9.81k)` | `-50.3 dBc` / `-86.3 dBc (-94.1 @ 15.48k)` / `-93.7 dBc` |

*En banda audible (`<20 kHz`), cada etapa de oversampling reduce estrictamente el aliasing. El piso en `22–23 kHz` (`-39.1` / `-50.3 dBc`) corresponde a la banda de transición finita de `HB_COEFFS_S1_K12`, mantenido intacto para no alterar otros efectos que comparten `HalfBandFir.ts`.*

## 9.3 Verificaciones ejecutadas y pendientes

- **Verificado vía script temporal `tsx` (eliminado tras ejecución):**
  - Todas las aserciones DSP de `LineTransformerProcessor.test.ts` (latencias exactas `[0,25,33,35,36,37]`, `mix=0` bit-exacto, `Crush`, `Strength`, `Morph`, `Boost`, `DC Filter`, saturación dependiente de frecuencia, orden de los 6 voicings, `DNA` L/R `0`, aliasing `6.5 kHz`, multi-SR `44.1–192 kHz` + sobrecarga `+31 dB`, CPU `2×` y `32× DNA=1`).
  - Paridad de enrutamiento `1-muestra vs 128-bloque`, paridad `mono vs estéreo`, aislamiento multi-instancia, orden `setMaxOversamplingFactor` antes de `configure()`, y contrato directo `LineTransformerDsp.process()` (`dryRef` sin filtrar).
  - Integridad de catálogo (`auditMasterProductCatalogIntegrity()` `ok: true`, `tape-saturation-color = ['fx:case-reel-tape', 'fx:geloso-g257-tape', 'fx:line-transformer']`, `amps-speakers-sim = ['fx:geloso-g257-tube-amp']`, `ReelTape` y `Geloso` intactos).
- **Pendiente (`PENDING`):**
  - Mediciones A/B y curvas de transferencia frente a **Kazrog True Iron v1.4.3** y frente a los **6 transformadores físicos vintage** (no inventados ni afirmados).
  - Diferencias L/R analógicas reales de **`DNA`** (requerirían pares estéreo medidos de hardware; actualmente canales L/R estrictamente idénticos).
  - Ejecución directa mediante runner **Vitest** (no instalado en el proyecto).
  - Validación end-to-end de **`AudioWorklet`** y render offline en navegador con hardware real.

---

# 10. VALIDACIÓN FINAL EN PREVIEW (SOLO LECTURA)

> **Alcance:** Validación ejecutada sin modificar código fuente, DSP, controles, parámetros, presets, interfaz, routing, catálogo ni otros efectos. Solo se actualizó este informe.
>
> **Limitación explícita de entorno:** El contenedor Linux no incluye Playwright, Chromium, Chrome ni Firefox (`no playwright pkg`). Por lo tanto, la **interacción visual real en navegador** y la **ejecución `AudioWorklet` real en navegador** se clasifican honestamente como **`PENDING`**.

## 10.1 Resumen de estado por área

| Área | Estado | Evidencia / Resultado |
|---|---|---|
| Servidor Preview HTTP (`localhost:3000`) | `VERIFIED` | Responde `HTTP 200`. |
| Clasificación en `TAPE SATURATION & COLOR` y catálogos mono/estéreo | `VERIFIED` | `auditMasterProductCatalogIntegrity()` `ok: true`; presente en `['fx:case-reel-tape', 'fx:geloso-g257-tape', 'fx:line-transformer']`; visible en catálogos mono y estéreo/master. |
| Registro visual y render SSR de `ProcessorEditModal` | `VERIFIED` | `renderToStaticMarkup` sin errores (37,346 B activo / 37,356 B bypassed); presentes los 11 controles, badge `LINE TX`, título `True Iron Transformer`, 6 voicings, `STD`/`DNA HR`, `×2 CRUSH`, `UNITY`/`+3 dB`, `1×..32×`, `BALANCE WET / DRY` (`WET 75%`) y estado bypassed diferenciado. |
| Interacción DOM real en navegador Preview (click, arrastre, persistencia visual) | `PENDING` | Sin navegador headless/Playwright en el contenedor. |
| Integración DSP en contextos reales (`Tascam244DspKernel`) | `VERIFIED` | Probados canal mono, subgrupo estéreo, envío/retorno estéreo FX1, insert Master estéreo, cadena con otros efectos y múltiples instancias independientes (`maxErr = 0.00e+0`). |
| Cambios en vivo de parámetros (`crush`, `strength`, `morph`, `dna`, `boost`, `mix`, `dcFilter`, `out`) | `VERIFIED` | Sin `NaN`/`Inf` (`nan=0, inf=0`); `maxJump = 0.0766`. |
| Cambios en vivo de `oversampling`, `voicing` y `bypass` en kernel | `VERIFIED` *(con incidencia)* | Sin `NaN`/`Inf`, pero **salto transitorio notable** (`maxBypassJump = 0.6460`, `maxOsVoicingJump = 0.6408` en señal de bus caliente) debido al `.reset()` de buffers FIR/delay al cambiar `OS` y conmutación abrupta de bypass/latencia. No corregido (tarea solo lectura). |
| Ejecución `AudioWorklet` real en navegador | `PENDING` | No disponible en Node.js/`tsx`. |
| Render offline (`renderKernelOffline` y `renderKernelOfflineAsync`) | `VERIFIED` *(con alcance Node.js)* | Inclusión efectiva de TRUE IRON, `nan=0`, `inf=0`, repetibilidad bit-exacta (`0.00e+0`), paridad síncrono vs asíncrono (`0.00e+0`) e independencia total de tamaño de bloque `64/128/256/512` (`0.00e+0`). Equivalencia con `AudioWorklet` de navegador permanece `PENDING`. |
| Comparación homogénea de los 6 perfiles (`OS=4×, DNA=1, c12, s5, m0`) | `VERIFIED` (medición DSP) / `APPROXIMATION` (fidelidad) | Los 6 perfiles presentan diferencias medibles; se documentan los pares más cercanos (`111C`/`4001B` y `108X`/`1166`). |
| Comparativa acústica A/B con Kazrog True Iron v1.4.3 y mediciones físicas | `PENDING` | Sin referencias reales disponibles. |
| Piso de ruido térmico, hum, crosstalk, tape hiss, wow/flutter | `NOT_APPLICABLE` | Excluidos intencionalmente del diseño de transformador de línea. |

## 10.2 Verificación de interfaz y selectores (inspección estática + SSR)

- **Categoría en selectores UI:** `tape-saturation-color` (`TAPE SATURATION & COLOR`) está mapeada en `UniversalRoutingDialog.tsx`, `UniversalFxDock.tsx`, `ChannelStrip244.tsx`, `MasterCuePanel244.tsx`, `ClarionRackView.tsx`, `CutecMr402ConsoleView.tsx`, `FostexX15ConsoleView.tsx` y `YamahaRb30RackView.tsx`. No existe ningún filtro residual en `src/ui/` que fije `line-transformer` a `saturation`.
- **Controles verificados en descriptor y `fxVisualRegistry.ts` (`renderToStaticMarkup`):**
  - `voicing` → `rotary-selector` (`0..5`): `["108X (UTC)", "4001B", "V178", "111C", "1166", "O-12"]`
  - `crushDb` → `knob` (`0..24 dB`, step `0.5`, def `6`)
  - `crushX2` → `toggle` (`0..1`): `["1×", "×2 CRUSH"]`
  - `boost` → `toggle` (`0..1`): `["UNITY", "+3 dB"]`
  - `strength` → `knob` (`0..10`, step `0.2`, def `5`)
  - `morph` → `knob` (`0..1`, step `0.02`, def `0`)
  - `dna` → `toggle` (`0..1`): `["STD", "DNA HR"]`
  - `oversampling` → `button-bank` (`0..5`, def `1`): `["1×", "2×", "4×", "8×", "16×", "32×"]`
  - `dcFilter` → `toggle` (`0..1`, def `1`): `["OFF", "ON"]`
  - `outGainDb` → `fader` (`-12..12 dB`, step `0.5`, def `0`)
  - `mix` → `fader` dedicado (`0..1`, step `0.02`, def `1`), renderizado como `BALANCE WET / DRY` (`fx-editor-wetdry-slider`, `fx-editor-wetdry-value`).
  - `bypass` → renderizado diferenciado entre estado activo y bypassed (`bypassedDiffers = true`).
- **Pendiente (`PENDING`):** Comprobación interactiva real en navegador (respuesta de ratón/táctil, foco, persistencia visual al cerrar/reabrir modales y cambio entre vistas).

## 10.3 Pruebas en contexto (`Tascam244DspKernel` + `renderKernelOffline`, `48 kHz`)

| Contexto | Configuración | Resultado medido | `NaN`/`Inf` |
|---|---|---|---|
| **Baseline** | Sin TRUE IRON | `peak=1.0921`, `rms=-3.76 dB` | `0 / 0` |
| **Canal mono** | `slot-ch1-posteq-1`, `O-12`, `c12` | `diffVsBypass = 1.21 dB`, `stereoLRdiff = 1.0617` (`0.41 dB` vs baseline) | `0 / 0` |
| **Subgrupo estéreo** | `slot-sub1-comp`, `1166`, `stereo` | `peakL = 1.0921`, `diffVsBase = 2.34 dB` | `0 / 0` |
| **Envío estéreo FX1 (post-fader)** | `slot-fx1-reverb`, `V178`, `c18`, `return-1=0.8` | `diffVsBypass = +6.05 dB` | `0 / 0` |
| **Envío estéreo FX1 SOLO (pre-fader, faders=0)** | `slot-fx1-reverb`, `V178`, `c18`, `return-1=0.8` | `rmsByp = -139.78 dB` → `rmsOn = -11.70 dB`, `stereoLRdiff = 0.6226` | `0 / 0` |
| **Insert Master estéreo** | `slot-master-eq`, `108X`, `c12` | `diffVsBypass = 1.42 dB`, `stereoLRdiff = 1.0242` (`0.94 dB` vs baseline) | `0 / 0` |
| **Cadena con otros efectos** | `parametric-bus-eq` → `line-transformer (111C, c15)` → `studio-compressor` | `diff vs TI bypassed = 1.94 dB` (`maxAbs = 0.5840`) | `0 / 0` |
| **Múltiples instancias independientes** | `CH1=O-12 vs 4001B`, `CH2=111C`, `Master=1166` | `CH1 diffL = -13.99 dB`; aislamiento `CH2`/`Master`: **`maxErr = 0.00e+0`** | `0 / 0` |

### Incidencias observadas en cambios en vivo (sin corregir)
- **Instancia directa (`UniversalDspProcessorInstance`, seno `440 Hz` `0.1`):** `nan=0, inf=0`; saltos máximos: parámetros `0.0766`, `oversampling` `0.1373`, `voicing` `0.0347`, `bypass` `0.0064`.
- **Kernel completo (`Tascam244DspKernel`, señal mixta de bus caliente):** `nan=0, inf=0`; al conmutar `bypass` / `oversampling` (`1×→32×`) / `voicing` en bloque mediante `setUniversalRoutingConfig`, el salto máximo por muestra alcanzó **`maxBypassJump = 0.6460`** y **`maxOsVoicingJump = 0.6408`**. Causa conocida: reinicio instantáneo de buffers FIR/delay en cambios de `OS` (`LineTransformerProcessor.ts:571`) y ausencia de crossfade corto en conmutación de slot bypass/latencia. Queda documentado como mejora opcional futura.

## 10.4 Render offline (`renderKernelOffline` y `renderKernelOfflineAsync`)

Condiciones: `slot-master-eq = line-transformer (1166, crush=12, morph=0.35, OS=4×, DNA=1, mix=0.65)`, `16,384` muestras a `48 kHz`:
- **Repetibilidad (`128 vs 128`):** `maxDiff = 0.00e+0` (L y R).
- **Síncrono vs Asíncrono (`128`):** `maxDiff = 0.00e+0` (L y R).
- **Independencia de tamaño de bloque:** `64 vs 128`: `0.00e+0`; `256 vs 128`: `0.00e+0`; `512 vs 128`: `0.00e+0`.
- **Estabilidad:** `peak = 0.8856`, `rms = -4.96 dB`, `maxJump = 0.2677`, `nan = 0`, `inf = 0`.
- **Nota:** Esto valida el motor offline real en Node.js (`Tascam244DspKernel`); no equivale a una comparación bit-exacta contra `AudioWorklet` ejecutándose en navegador (`PENDING`).

## 10.5 Comparación homogénea de los seis perfiles

Condiciones idénticas: instancia fresca por perfil, `OS = 4×`, `DNA = 1`, `crushDb = 12`, `crushX2 = 0`, `boost = 0`, `strength = 5`, `morph = 0`, `dcFilter = 1`, `outGainDb = 0`, `mix = 1`, entrada `0 VU (0.1)` (`48 kHz`).

| Perfil | `1 kHz` RMS / THD | `H2 / H3 / H4 / H5` (`1 kHz`, dBc) | `100 Hz` THD (`H2 / H3`) | Multitono `[L / M / H]` (dB) |
|---|---|---|---|---|
| **108X** | `-23.63 dB / 10.43%` | `-24.1 / -21.7 / -39.0 / -41.7` | `31.64% (-20.7 / -10.8)` | `-28.04 / -28.31 / -29.99` |
| **4001B** | `-23.34 dB / 4.65%` | `-35.4 / -27.3 / -56.3 / -53.0` | `10.74% (-31.1 / -19.7)` | `-27.27 / -26.10 / -27.60` |
| **V178** | `-23.47 dB / 8.72%` | `-37.1 / -21.4 / -51.8 / -40.8` | `23.44% (-33.6 / -12.8)` | `-28.09 / -27.10 / -29.09` |
| **111C** | `-23.35 dB / 3.43%` | `-35.4 / -30.5 / -59.7 / -59.8` | `7.72% (-30.7 / -23.0)` | `-26.70 / -25.75 / -27.05` |
| **1166** | `-22.70 dB / 13.54%` | `-25.0 / -18.4 / -36.3 / -34.8` | `31.35% (-22.7 / -10.7)` | `-28.51 / -27.42 / -29.36` |
| **O-12** | `-23.47 dB / 17.46%` | `-19.4 / -17.6 / -29.6 / -33.4` | `43.66% (-18.3 / -8.4)` | `-28.49 / -28.29 / -30.17` |

**Matriz residual multitono homogénea (dB, `OS = 4×`, `DNA = 1`, `crush = 12`):**

| | `108X` | `4001B` | `V178` | `111C` | `1166` | `O-12` |
|---|---:|---:|---:|---:|---:|---:|
| **108X** | — | `-10.6` | `-12.0` | `-8.8` | **`-17.9`** | `-13.5` |
| **4001B** | `-11.8` | — | `-13.0` | **`-22.5`** | `-12.6` | `-9.1` |
| **V178** | `-12.5` | `-12.3` | — | `-10.2` | `-14.5` | `-12.6` |
| **111C** | `-10.5` | **`-22.9`** | `-11.4` | — | `-10.8` | `-8.2` |
| **1166** | **`-18.3`** | `-11.8` | `-14.4` | `-9.6` | — | `-14.4` |
| **O-12** | `-13.7` | `-8.1` | `-12.3` | `-6.7` | `-14.3` | — |

**Lectura honesta:** Los seis perfiles conservan diferencias medibles en THD, balance H2/H3 y energía espectral. Los dos pares más similares continúan siendo **`111C` vs `4001B`** (`-22.5 / -22.9 dB`, ambos de alto headroom y baja saturación) y **`108X` vs `1166`** (`-17.9 / -18.3 dB`, similares en THD a `100 Hz`, aunque diferenciables en medios `M: -28.31 vs -27.42 dB`, THD a `1 kHz` `10.43% vs 13.54%` y `RMS` `-23.63 vs -22.70 dB`).

## 10.6 Limitaciones y pendientes finales (`PENDING`)

1. Interacción real en **navegador Preview** (clics, perillas, faders, bypass visual, persistencia de sesión desde UI).
2. Ejecución de audio mediante **`AudioWorklet` real en navegador** y comparación acústica realtime vs offline.
3. Posible suavizado futuro (no aplicado aquí) ante saltos transitorios al cambiar `oversampling`, `voicing` o `bypass` en vivo sobre señal caliente.
4. Comparativa acústica A/B y mediciones de transferencia frente a **Kazrog True Iron v1.4.3** y los **seis transformadores físicos vintage**.



## 10.7 Retoma: verificación de transiciones suaves y corrección de dos defectos de bypass en bloque

> **Contexto:** Tras la validación de la sección 10, se incorporaron en una sesión paralela transiciones suaves raised-cosine (`10 ms`) para `oversampling`/`voicing` (doble ruta precalentada) y `bypass` en `LineTransformerProcessor.ts`, `ProcessorRegistry.ts`, `UniversalProcessorCatalog.ts` y `UniversalRoutingEngine.ts`. Al retomar y verificar esa implementación en Node.js (`Tascam244DspKernel`, `48 kHz`), se detectaron y corrigieron **dos defectos** que anulaban el fade-out de `bypass` en ejecución por bloques:

1. **`src/routing/UniversalRoutingEngine.ts` (`pruneDisconnectedResources()`):** inmediatamente después de que `syncActiveProcessorPool()` retuviera un `line-transformer` saliente en `bypassRetiringSlotIds`, `pruneDisconnectedResources()` lo descartaba por tener `slot.bypassed === true`. Corregido preservando instancias en `bypassRetiringSlotIds` mientras `isBypassTransitionActive()` sea verdadero y disponiendo vía `disposeSlotInstance()`.
2. **`src/dsp/effects/UniversalProcessorCatalog.ts` (`processStereoBlock()` y `processMonoBlock()`):** faltaba el guarda `!this.isBypassTransitionActive() &&` (ya presente en `processStereo()` y `processMono()`), por lo que el bloque retornaba de inmediato sin avanzar `bypassFadePos`. Al reactivar `bypass=false`, `currentBypassFade()` devolvía `0` y saltaba directamente a wet completo. Corregido en ambos métodos.

### Resultados medidos tras la corrección (`48 kHz`, `Tascam244DspKernel`, `nan = 0, inf = 0`)

| Prueba / Métrica | Antes de corregir los 2 defectos | Después de corregir |
|---|---|---|
| Master insert — baseline (`maxJump` L) | `0.04266` | `0.04266` |
| Master insert — `OS 1×→32× + voicing 0→5` (L / R) | `0.05118 / 0.04806` | `0.05118 / 0.04806` |
| Master insert — `bypass ON` (L / R) | `0.10588 / 0.16251` *(salto muestra 0)* | **`0.03782 / 0.03670`** |
| Master insert — `bypass OFF` (L / R) | `0.14559 / 0.12953` *(salto muestra 0)* | **`0.05675 / 0.04721`** |
| Master insert — cambio `processorType` a `'bypass'` (L / R) | `0.11222 / 0.07935` | `0.1039–0.1122 / 0.0794` *(inmediato por diseño)* |
| Canal mono — `bypass ON / OFF / OS+voicing` (baseline `0.04634`) | `0.03704 / 0.04345 / 0.03497` | **`0.03704 / 0.04345 / 0.03497`** |
| Paridad `mono` vs `estéreo` durante transiciones | `0` | **`0`** |
| Latencias PDC exactas | `[0, 25, 33, 35, 36, 37]` | **`[0, 25, 33, 35, 36, 37]`** |
| Render offline (`repeat128`, `syncVsAsync`, `64/256/512 vs 128`) | `0` | **`0`** |

- **Compilación y lint:** `compile_applet` y `lint_applet` (`tsc --noEmit`) sin errores.
- **Siguen en `PENDING`:** interacción DOM real en navegador Preview, audio real `AudioWorklet` y paridad realtime/offline en navegador, runner Vitest, comparativa A/B vs **Kazrog True Iron v1.4.3** y mediciones físicas de los 6 transformadores.

---

# 11. CIERRE DEFINITIVO DE IMPLEMENTACIÓN, VALIDACIÓN Y DOCUMENTACIÓN

> **Estado final:** **`IMPLEMENTATION COMPLETE — INTERNAL VALIDATION COMPLETE`**  
> **Alcance del cierre:** Esta sección cierra todas las validaciones internas ejecutables de **TRUE IRON (`line-transformer`)** en Node.js (`npx tsx`) y en navegador real **Chromium headless shell** (`playwright-cli`), preservando íntegro el algoritmo DSP consolidado, `HalfBandFir.ts`, `ReelTapeMachinesProcessor.ts` y los procesadores Geloso, sin introducir cambios de arquitectura ni nuevas dependencias.  
> **Criterios de clasificación:** `VERIFIED` · `APPROXIMATION` · `NOT_VERIFIED_EXTERNALLY` · `NOT_APPLICABLE`.

## 11.1 Identidad, catálogo e integración verificados

| Aspecto | Valor / Resultado verificado | Estado |
|---|---|---|
| Identificador interno | `line-transformer` (`fx:line-transformer`) | `VERIFIED` |
| Categoría canónica | `tape-saturation-color` (**`TAPE SATURATION & COLOR`**) | `VERIFIED` |
| Familia y distribución | `familyId: 'extra-fx-studio'`, `commercialDistribution: 'case-full'` (independiente de `case-reel-tape`, `geloso-g257-tape` y `geloso-g257-tube-amp`) | `VERIFIED` |
| Integridad de catálogo | `auditMasterProductCatalogIntegrity().ok === true`; presente en catálogos mono (47 opciones) y estéreo/master (57 opciones) | `VERIFIED` |
| Perfiles (6) | `108X`, `4001B`, `V178`, `111C`, `1166`, `O-12` | `VERIFIED` |
| Controles (11) | `voicing`, `crushDb`, `crushX2`, `boost`, `strength`, `morph`, `dna`, `oversampling`, `dcFilter`, `outGainDb`, `mix` | `VERIFIED` |
| Rutas verificadas con señal real | Canal mono (`slot-ch1-posteq-1`), subgrupo estéreo (`slot-sub1-comp`), envío/retorno FX (`slot-fx1-reverb` → `return-1`), master (`slot-master-eq`) y cadena de 3 efectos (`parametric-bus-eq` → `line-transformer` → `studio-compressor`) | `VERIFIED` |

*Nota documental sobre inventarios históricos:* `docs/CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md` y `docs/CASE_LEGACY_FX_ACTIVE_FX_COMPATIBILITY_MATRIX.md` corresponden a capturas previas *read-only* y se mantienen sin alteraciones para preservar su trazabilidad histórica; la clasificación vigente de `line-transformer` en código y UI es `tape-saturation-color` (`TAPE SATURATION & COLOR`).

## 11.2 Validación real en navegador Preview (`playwright-cli` + Chromium headless)

Ejecutada sobre la aplicación viva en `http://localhost:3000/` (`TEAC 144 (1979)`):

- **Catálogo en DOM real (tras población diferida `pointerdown`):** `Transformador de Línea (True Iron)` visible bajo el grupo **`TAPE SATURATION & COLOR`** en `Slot Master 3 Estéreo y Mastering` (57 opciones), `MASTER · FX A COMPARTIDO (ESTÉREO)` (57 opciones) e `Insert Post EQ 1 canal 1` (47 opciones).
- **Modal `ProcessorEditModal`:** render real con badge `LINE TX`, título `Transformador de Línea (True Iron)` / `True Iron Transformer`, contexto `MASTER L/R · SLOT 3 (ESTÉREO / MASTERING)`, los 6 botones de voicing y los 11 controles conectados.
- **Interacción real de los 11 controles + bypass en M3:**
  - `voicing`: `1166` (`[pressed]`)
  - `crushDb`: `14.5 dB` (edición numérica inline desde `role="slider"`)
  - `crushX2`: `×2 CRUSH` (`[pressed]`)
  - `boost`: `+3 dB` (`[pressed]`)
  - `strength`: `7.4`
  - `morph`: `42%`
  - `dna`: `DNA HR` (`[pressed]`)
  - `oversampling`: `16×` (`[pressed]`)
  - `dcFilter`: `OFF` (`[pressed]`)
  - `outGainDb`: `-2.5 dB`
  - `mix`: `WET 68%` (`BALANCE WET / DRY (DRY 32%)`)
  - `bypass`: alternancia `ACTIVO (ON)` ↔ `BYPASS (OFF)` reflejada en modal, botón de slot (`ON`/`BYP`) y contador de pestaña (`Master L/R (1)`/`(0)`).
- **Aislamiento e instancias múltiples en UI:** insertado simultáneamente en **CH1 Post-EQ 1 (mono)** (`Inserts Mono (1)`) y **Master FX A compartido (estéreo)** (`MASTER · FX A COMPARTIDO (ESTÉREO)`, `BALANCE WET / DRY (Bus paralelo)`), ambos abren con sus defaults independientes (`108X`, `6.0 dB`, `5.0`, `0%`, `2×`, `ON`, `WET 100%`) sin alterar los 11 valores de **M3** ni los procesadores vecinos (`M1: EQ Estéreo de Bus`, `M2: CASE Reel Tape Machines`).
- **Persistencia real y reapertura tras recarga:** `Listo` → `Ed.` conserva los 11 parámetros; `Guardar` almacena la sesión en IndexedDB (`case_projects_v1`, con 4 respaldos automáticos); tras `page.reload()` y reapertura desde `Abrir proyecto`, se restauraron íntegramente las 3 instancias (`CH1`, `FX A`, `M3`) y los 11 parámetros personalizados de `M3` (`ACTIVO (ON)`).
- **Consola del navegador:** `0` errores de ejecución durante toda la validación Preview.

| Verificación Preview | Estado |
|---|---|
| Render, catálogo `TAPE SATURATION & COLOR`, 6 perfiles, 11 controles, bypass | `VERIFIED` |
| Instancias simultáneas mono (`CH1`), FX compartido (`FX A`) y master (`M3`) | `VERIFIED` |
| Persistencia close/reopen y recarga completa vía IndexedDB (`case_projects_v1`) | `VERIFIED` |

## 11.3 Validación real de `AudioWorklet` y fallback `ScriptProcessor` en Chromium

Ejecutada en el mismo runtime Chromium mediante `OfflineAudioContext` + `audioWorklet.addModule('/src/engine/worklets/tascam244Worklet.ts?worker_file&type=module')` + `AudioWorkletNode('tascam-244-processor')` (`48 kHz`, `16,384` muestras):

| Escenario en Chromium (`AudioWorkletNode`) | Métricas medidas | Errores / NaN / Inf | Estado |
|---|---|---|---|
| Baseline (sin TRUE IRON) | `peak = 7.424132`, `rms = 12.115 dB`, `maxJump = 0.469163` | `0 / 0 / 0` | `VERIFIED` |
| Master insert (`1166`, `crush=12`, `DNA=1`, `OS=4×`, `mix=0.75`) | `peak = 2.458914`, `rms = 3.170 dB`, `diffVsBase = 6.524697` | `0 / 0 / 0` | `VERIFIED` |
| Canal mono (`slot-ch1-posteq-1`, `O-12`, `crush=15`, `boost=1`, `OS=2×`) | `peak = 8.867066`, `rms = 15.217 dB`, `diffVsBase = 11.694648` | `0 / 0 / 0` | `VERIFIED` |
| **Paridad `AudioWorkletNode` vs `renderKernelOffline`** | **`maxDiffWorkletVsOffline = 0`** *(bit-exacto)* | `0 / 0 / 0` | `VERIFIED` |
| Transiciones en vivo (nivel nominal `0.008/0.003`, `ctx.suspend` + `postMessage`) | `steady maxJump = 0.025934`, `voicingOsSwap (0/1×→5/16×) = 0.027373`, `bypassOn = 0.022620`, `bypassOff (→3/4×) = 0.021546` | `0 / 0 / 0` | `VERIFIED` |
| Multi-instancia (2 `AudioWorkletNode` simultáneos con voicings distintos) | `peak = 1.487236`, `rms = -0.325 dB` | `0 / 0 / 0` | `VERIFIED` |
| Liberación (`postMessage({ type: 'dispose' })` + `disconnect()`) | Sin errores de ciclo de vida en ningún escenario | `0 / 0 / 0` | `VERIFIED` |
| Fallback `ScriptProcessor` (`AudioContext.createScriptProcessor(512, 2, 2)`) | Creación, `onaudioprocess`, `disconnect()` y `close()` operativos (único aviso: deprecation estándar de Chromium) | `0` errores | `VERIFIED` |

- **Limitación real de entorno documentada:** Chromium headless carece de interfaz de audio física de salida/entrada (micrófono/monitores), por lo que la ejecución `AudioWorkletNode` se realizó sobre `OfflineAudioContext` real (hilo `AudioWorklet` real de Chromium) y no mediante escucha acústica humana en altavoces físicos.

## 11.4 Regresión, estabilidad y paridad offline (Node.js / `npx tsx`)

Vitest no está instalado en este repositorio; conforme al alcance de cierre, no se instalaron dependencias nuevas y se ejecutaron scripts temporales con `npx tsx` (eliminados al finalizar):

- **PDC y alineación:** latencias exactas `[0, 25, 33, 35, 36, 37]` muestras para `1×..32×`; `mix = 0` dry null `maxDryNullDiff = 3.72e-9`.
- **Diferenciación de los 6 perfiles (`1 kHz`, `crush=12`):** `111C: 4.59%`, `4001B: 6.22%`, `V178: 11.25%`, `108X: 12.81%`, `1166: 16.28%`, `O-12: 20.23%`.
- **Controles verificados:** `CRUSH` (`0..48 dB`: `1.47% → 45.91%`, delta RMS `0→24 dB = -0.303 dB`), `STRENGTH` (`1..9`: `0.37% → 16.28%`), `MORPH` (boost H2 `+17.08 dB`), `BOOST` (`+2.47 dB`), `DC FILTER` (`0.054186 → 0.000001`), `MIX 50%` O-12 (`30 Hz: -0.75 dB`, `19 kHz: -0.16 dB`), `DNA` (`maxLrDiff = 0`).
- **Aliasing y estabilidad:** aliasing `6.5 kHz` (`OS 1×: -10.7 dB`, `2×: -72.3 dB`, `8×: -92.6 dB`, `32×: -93.7 dB`); frecuencias `44.1..192 kHz` + sobrecarga `+31 dB` todas finitas.
- **Determinismo, paridad y bloques:** `maxDeterminismDiff = 0`, `maxMonoStereoDiff = 0`, `maxIsolationDiff = 0`, `maxBlockContinuityDiff = 0` en `[1, 16, 32, 64, 128, 256, 512]`.
- **Paridad `WorkletProcessorCore` vs `renderKernelOffline`:** `repeat128 = 0`, `syncVsAsync = 0`, `blk64/256/512 vs 128 = 0`, `workletCore128VsOffline = 0`, `workletCoreVarBlockVsOffline = 0` (`[64, 128, 256, 64, 512, 128]`).
- **Persistencia JSON portable:** round-trip exacto `exportPortableSessionPackage` / `parsePortableSessionPackage` en CH1, FX1 y Master (incluyendo `bypassed: true`).
- **No regresión en otros procesadores:** `parametric-bus-eq`, `studio-compressor`, `plate-reverb`, `analog-delay`, `hpf-80hz`, `case-reel-tape` (lat `177`), `geloso-g257-tape` (lat `177`) y `geloso-g257-tube-amp` (lat `33`) todos `finite: true, nonZero: true`.
- **Cadenas y contextos de kernel con señal real:** mono (`slot-ch1-posteq-1`), subgrupo (`slot-sub1-comp`), master (`slot-master-eq`), FX1 send/return (`slot-fx1-reverb` → `return-1`, `maxDiff = 0.04492`) y cadena master de 3 FX (`maxDiffVsTiBypassed = 0.06614`) todos `nan = 0, inf = 0`.
- **Transiciones suaves en kernel caliente:** `baseMaxJump = 0.00785`, `osVoicingJump (1×→32×, 0→5) = 0.00690`, `bypassOnJump = 0.00816`, `bypassOffJump = 0.00617`.

## 11.5 Tratamiento documental de referencias externas

| Referencia / Aspecto | Clasificación | Alcance documental |
|---|---|---|
| Comparación A/B frente a **Kazrog True Iron v1.4.3** | `NOT_VERIFIED_EXTERNALLY` | Referencia externa de investigación y contraste; no constituye tarea abierta de implementación. |
| Mediciones físicas de curvas B-H de los **6 transformadores vintage** | `NOT_VERIFIED_EXTERNALLY` | Los seis perfiles (`108X`, `4001B`, `V178`, `111C`, `1166`, `O-12`) son aproximaciones DSP documentadas (`APPROXIMATION`), no réplicas calibradas contra hardware físico. |
| Escucha acústica humana en altavoces físicos | `NOT_VERIFIED_EXTERNALLY` | Limitación de entorno headless; la ejecución técnica de `AudioWorkletNode` en Chromium sí quedó verificada (`VERIFIED`). |
| Ruido de cinta (`hiss`), `hum`, `crosstalk` y `wow/flutter` | `NOT_APPLICABLE` | Fenómenos propios de mecanismos de cinta magnética; no aplican a un transformador de línea. |

## 11.6 Confirmación final de cierre

- **No se modificó código fuente (`src/`), `HalfBandFir.ts`, `FastMath.ts`, `ReelTapeMachinesProcessor.ts` ni procesadores Geloso** durante esta fase de cierre, al no haberse reproducido ningún defecto nuevo.
- **No quedan tareas internas ejecutables pendientes** de implementación, validación ni documentación para TRUE IRON (`line-transformer`).
- **Estado definitivo:** **`IMPLEMENTATION COMPLETE — INTERNAL VALIDATION COMPLETE`**.

