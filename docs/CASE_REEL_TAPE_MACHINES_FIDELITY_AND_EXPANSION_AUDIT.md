# C.A.S.E. — CASE REEL TAPE MACHINES: Auditoría de Fidelidad Sonora y Propuesta de Ampliación

**Tipo de tarea:** Auditoría técnica READ-ONLY + Investigación y propuesta de expansión (sin modificaciones de código, DSP, controles, pruebas ni dependencias).  
**Procesador auditado:** `case-reel-tape` (`src/dsp/effects/ReelTapeMachinesProcessor.ts`, `src/routing/ReelTapeGroupManager.ts`, `src/tests/dsp/ReelTapeMachinesProcessor.test.ts`).  
**Naturaleza arquitectónica:** Efecto universal independiente de C.A.S.E. (**NO** es una ROM de máquina).  
**Fecha de medición / entorno:** Sondeo cuantitativo directo sobre `ReelTapeMachinesDsp` mediante `npx tsx` a 48 kHz (y contraste a 96 kHz donde aplica). `NOMINAL_0VU_INTERNAL = 0.1` (`-20 dBFS` pico sinusoidal interno; `0 VU` de referencia operativa documentada = `-18 dBFS`).

---

## Resumen Ejecutivo

La arquitectura actual de **CASE Reel Tape Machines** está bien construida desde el punto de vista de ingeniería DSP en tiempo real (cero asignaciones en el bucle de audio, sobremuestreo FIR *linear-phase* 4x con supresión de aliasing `<-93 dBc` a 10 kHz, latencia PDC entera exacta de `177` muestras @ 48 kHz en modo 4x / `169` muestras en modo 2x, aislamiento bit-exacto del medidor VU, `ReelTapeGroupManager` de 8 grupos / 12 parámetros sincronizados, ruido no correlacionado entre canales e instancias, y ausencia correcta de portadora ultrasónica de 150 kHz).

Sin embargo, el sondeo cuantitativo revela **cinco desviaciones de fidelidad física/documental relevantes** que deben conocerse antes de ampliar el catálogo:

1. **Punto de 3% THD de FG456 demasiado temprano y margen FG9 excedido (+6.10 a +7.15 dB vs. ~+5.2 dB):** En A827 / 15 ips / Bias Normal, `FG456` alcanza 3% THD a apenas **`+0.76 dB` sobre 0 VU**, y `FG9` a **`+7.46 dB`** (`Δin = +6.70 dB`). Además, la prueba automatizada `ReelTapeMachinesProcessor.test.ts` (líneas 133–166) **enmascaró ambos desvíos** porque su barrido arranca en `relDb = 2.0`, fijando artificialmente `FG456` en `2.0 dB` y produciendo un falso `diffDb = 5.5 dB` dentro del rango esperado `[4.2, 6.2]`.
2. **Inversión armónica H2 vs. H3 (dominancia excesiva de 2.º armónico):** Por la asimetría fija elevada (`coreAsymBias = 0.082 + 0.048 = 0.130` en A827 + FG456) dentro de la misma `fastTanh`, `H2` domina drásticamente a niveles bajos y nominales (`H2/H3 = 20.12` a `-20 VU`, `6.54` a `-10 VU`, `2.01` a `0 VU`, `1.83` al punto 3% THD). En cinta abierta profesional con polarización AC simétrica, **H3** domina la saturación magnética y define el MOL.
3. **Caída pronunciada en agudos en A827 @ 15 ips y *bilinear cramping* a 48 kHz:** `A827 / 15 ips / FG456` cae a **`-8.24 dB` @ 16 kHz**, **`-13.47 dB` @ 18 kHz** y **`-22.51 dB` @ 20 kHz** a 48 kHz SR (`-13.65 dB` @ 20 kHz a 96 kHz SR: **8.86 dB de error adicional por compresión bilineal cerca de Nyquist**). Un Studer A827 calibrado especifica `±2 dB` de 30 Hz a 20 kHz @ 15 ips.
4. **Curvas NAB / CCIR / AES subdimensionadas y etiquetado impreciso de "NAB 30 ips":** El código usa `highshelf` / `lowshelf` acotados a `1.5–2.85 dB` (HF) y `1.1–1.55 dB` (LF) en lugar de redes RC polo-cero reales de `3180 µs / 50 µs / 35 µs / 17.5 µs`, y etiqueta como `[VERIFIED]` `"NAB (3180µs/50µs @15, 3180µs/17.5µs @30)"`, cuando el estándar profesional a 30 ips es **IEC2 / AES (`∞ / 17.5 µs`)**, sin realce LF de 3180 µs.
5. **Etapas de electrónica/transformador y ruido de modulación simplificadas:** A80 RC no tiene modelado de saturación/dispersión de transformadores (solo `lowshelf @ 75 Hz +0.16 dB` + Butterworth `26.5 kHz`), `trackWidthMm` no interviene en fórmulas DSP, el *scrape flutter* es una senoide pura determinista y `modHiss` reutiliza `ch.hissLpState` (correlacionando muestra a muestra el siseo estático con el ruido de modulación).

---

# PARTE 1 — AUDITORÍA TÉCNICA DE FIDELIDAD SONORA

## 1. Arquitectura DSP Actual

### 1.1 Estructura general y flujo de señal (`processChannelPipeline`)
Clase principal: `ReelTapeMachinesDsp` (líneas 462–1337 de `src/dsp/effects/ReelTapeMachinesProcessor.ts`), con procesamiento estéreo/mono (`process`, `processMonoBlended`) y sin asignaciones dinámicas en audio.

Orden exacto por canal (`L` y `R` independientes con semillas PRNG decorrelacionadas):

1. **Entrada y calibración:** `sampleIn * inputGain * calDriveGain`, donde `calDriveGain = 10^((-18 - calibrationDb) / 20)`. Valores menores de `calibrationDb` (`-24 dB`) empujan más flujo hacia la cinta (`+6 dB`), compensados inversamente al final por `calInvGain`.
2. **Electrónica de grabación:**
   - `recElecHpf`: *highpass* Butterworth 2.º orden (`13.0 Hz` A827 / `10.5 Hz` A80 RC).
   - `recElecWarm`: *lowshelf* (`115 Hz, +0.25 dB` A827 / `75 Hz, +0.16 dB` A80 RC).
3. **Pre-énfasis de EQ y pre-bias:**
   - `recEqLow`: *lowshelf* `50 Hz` (`+1.55 dB` NAB 15 ips / `+1.10 dB` NAB 30 ips / `0 dB` CCIR).
   - `recEqHigh`: *highshelf* `Q = 0.65` (`3183 Hz +2.85 dB` NAB 15 / `6800 Hz +1.80 dB` NAB 30 / `4547 Hz +2.35 dB` CCIR 15 / `9095 Hz +1.50 dB` CCIR 30).
   - `preBiasHf`: *highshelf* `7500 Hz, Q = 0.65` (`LOW: +1.15 dB`, `NORMAL: 0 dB`, `HIGH: -0.45 dB`).
4. **Núcleo magnético sobremuestreado (4x FIR *halfband* fase lineal; 2x opcional):**
   - `HB_COEFFS_S1_K12` + `HB_COEFFS_S2_K6`. Latencia FIR: `33` muestras base en 4x (`25` en 2x).
   - *Passband* medido de `HB_S1` @ 48 kHz: `12–18 kHz = 0.00 dB`, `20 kHz = -0.18 dB`, `21 kHz = -0.84 dB`, `22 kHz = -2.39 dB`.
   - `evalCoreSample` (líneas 1022–1088):
     - Shelf recíproco de flujo LF (Faraday): `fFlux = 52 Hz @15 / 72 Hz @30`, `fluxK = lfFluxWeight * (is30 ? 0.88 : 1.0)`.
     - Compresión *slew* HF suave: `compressedNormDx = slewScale * fastTanh(normDx / slewScale)`, mezclado `0.62 * xFlux + 0.38 * nextSlew`.
     - Envolvente de magnetización `modFluxEnv` (constante de tiempo 8 ms) para ruido de modulación.
     - Memoria de histéresis Jiles-Atherton reducida (`c = jaReversibility`, `kPin = jaPinning`, `alpha = jaAlpha`, `magIrr` acotado a `±1.25`).
     - Amortiguamiento *eddy* de 1 polo (`eddyCornerHz = 12.8 kHz @15 / 18.5 kHz @30` escalado por `hfSatCeilingMult` y `bias`).
     - Curva de transferencia asimétrica principal con pendiente unitaria en pequeña señal:
       `shaped = ((fastTanh(hInst * kh + asym) - tanhAsym) * invSech2CoreBias) / kh`
       más término aditivo `hystDelta = (magTotal - eddy) * hystMix` (`0.135` FG456 / `0.105` FG9) ponderado por `|h| / (1 + |h|)`.
     - Shelf recíproco inverso de post-flujo (ganancia lineal `= 1.000`).
5. **Bloqueo DC:** Filtro de 1 polo a `4.0 Hz`.
6. **Piso de ruido analógico aditivo (`generateChannelAnalogNoise`):**
   - Ruido rosa 1/f Paul Kellet (electrónica térmica/flicker) + ruido blanco filtrado 1 polo LP (`8.8 kHz @15 / 11.5 kHz @30`) para siseo de óxido + ruido de modulación `ch.hissLpState * (ch.modFluxEnv * modNoiseGain)`.
   - Escalado por `nrLinearScale` (`noiseReductionDb`, `-80..0 dB`, default `-24 dB`, silencio exacto en `<= -79.5 dB`). **Es atenuación aditiva estilo VTM, NO compansión Dolby/dbx.**
   - `automuteGate`: puerta histéresis opcional (`Hiss Automute`, apertura `-72 dBFS` / cierre `-80 dBFS`, *hold* `100 ms`). Medición verificada: silencio temprano `-91.3 dBFS` → cerrado `-145.1 dBFS` (con `NR = 0 dB`).
7. **Transporte (`processTransportModulation`):**
   - Línea de retardo fraccionario con interpolación cúbica de Hermite de 4 puntos, centro `3.0 ms` (`144` muestras @ 48 kHz).
   - Latencia total reportada @ 48 kHz: **`177` muestras (`3.688 ms`)** en 4x OS; **`169` muestras** en 2x OS (`setMaxOversamplingFactor(2)`).
   - Modulación: `wow` (`0.78`) + `wowDrift` (`0.22` a `0.53 × wowHz`) + `flutter` (offset R `0.35 rad`) + `scrape` (offset R `0.595 rad`), más AM coherente `1 + amDepth * (0.65 * modFlutter + 0.35 * modWow)`.
8. **Etapa de cabezal reproductor (`reproHeadStage`):**
   - `headSubDipFilter` (peaking `Q = 1.35`).
   - `headBumpFilter` (peaking).
   - `bassAlignmentFilter` (*lowshelf* en `bumpHz * 1.15`, `Q = 0.72`, `±6 dB`).
   - `gapSpacingLpf` (2.º orden LP `Q = 0.68`, combinando `gapCutoffHz = 0.443 * v / reproGap` y `spacingCutoffHz = 0.11 * v / (baseSpacing * hfThicknessFactor)`, acotado a `8500..0.45*SR`).
   - `biasEraseShelf` (*highshelf* `8200 Hz, Q = 0.62`: `HIGH = -biasHfSlopeDb * (is30 ? 0.74 : 1.0)`, `LOW = +0.45 dB`).
9. **De-énfasis de reproducción y salida:**
   - `reproEqLow` / `reproEqHigh` (inverso exacto de `recEqLow` / `recEqHigh`).
   - `reproElecLpf`: Butterworth 2.º orden (`20.5 kHz` A827 / `26.5 kHz` A80 RC).
   - Ganancia final: `calInvGain * outputTrimGain`.

### 1.2 Controles existentes y sincronización (`ReelTapeGroupManager.ts`)
- Controles preservados íntegramente: `inputGainDb`, `outputGainDb`, `ioLink`, `machine`, `tapeType`, `speed`, `bias`, `calibrationDb`, `calibrationType`, `bassAlignmentDb`, `wowFlutterPct`, `noiseReductionDb`, `hissAutomute`, `vuBallistics`, `groupId`, `mix`.
- `ReelTapeGroupManager`: **8 grupos**, **12 parámetros sincronizados** (`machine`, `tapeType`, `speed`, `bias`, `inputGainDb`, `outputGainDb`, `ioLink`, `calibrationDb`, `calibrationType`, `bassAlignmentDb`, `wowFlutterPct`, `noiseReductionDb`); `mix`, `bypassed`, `hissAutomute` y `vuBallistics` permanecen independientes por instancia. Incluye respaldo/restauración independiente al entrar/salir de un grupo y enlace inverso `I/O Link` acotado a `±24 dB`.
- `vuBallistics`: estrictamente visual (aislamiento bit-exacto verificado). Constantes actuales de 1 polo:
  - `FAST` (`25 ms` rise / `45 ms` fall): medido `t50 = 23.6 ms`, `t90 = 73.1 ms`, `t99 = 145.6 ms`, *overshoot* `0.00%`, `steady = 0.683`.
  - `MID` (`95 ms` / `145 ms`): medido `t50 = 76.9 ms`, `t90 = 254.5 ms`, `t99 = 511.6 ms`, *overshoot* `0.00%`, `steady = 0.664`.
  - `SLOW` (`165 ms` / `260 ms`): medido `t50 = 130.5 ms`, `t90 = 433.5 ms`, `t99 = 806.1 ms`, *overshoot* `0.00%`, `steady = 0.663`.
  - **Observación:** El estándar ANSI C16.5 / IEC 60268-17 para un medidor VU analógico es integración de 2.º orden con tiempo de subida al 99% de **`300 ms`** y sobreoscilación de **`1.0–1.5%`**. Ninguno de los tres modos actuales reproduce esa balística exacta.
- **Separación REC / PLAY:** En `processChannelPipeline()` las etapas REC y PLAY se ejecutan de manera continua en una única pasada de inserción (patrón esperado para un procesador en tiempo real tipo VTM). Si en el futuro C.A.S.E. incorpora flujos de cinta de carrete abierto en dos pasadas (impresión + lectura independiente), deberá separarse el modelo en dos bloques `recordPass` / `reproPass`.

---

## 2. Evaluación de Fidelidad — Studer A827 (2" / 16 pistas)

| Parámetro | Referencia documentada (Studer A827) | Modelo DSP actual (`REEL_TAPE_MACHINES[0]`) | Evaluación |
|---|---|---|---|
| Formato y velocidades | 2" multipista (configurable 16/24T; NRG 16T), 15 / 30 ips (y 7.5 opcional) | 2" 16 pistas, 15 / 30 ips | `VERIFIED` (formato) |
| Ancho de pista | ~1.78 mm (16T) / ~1.0 mm (24T) | `trackWidthMm: 1.78` almacenado, **no usado en fórmulas** | `APPROXIMATION` |
| Respuesta en frecuencia | 15 ips: `30 Hz – 20 kHz ±2 dB`; 30 ips: `50 Hz – 20 kHz ±2 dB` | **15 ips FG456 (48 kHz):** `20 Hz: -0.88`, `56 Hz: +1.75`, `12 kHz: -2.98`, `16 kHz: -8.24`, `18 kHz: -13.47`, `20 kHz: -22.52 dB` | **`INCORRECT`** (sin compensación REC HF + *cramping* bilineal) |
| Head bump | Pronunciado en multipista, `f_30 = 2 × f_15` | `56 Hz (+1.65 dB, Q=1.25)` @ 15 ips; `112 Hz (+1.05 dB)` @ 30 ips + `subDip 26/52 Hz (-0.6/-0.36 dB)` | `APPROXIMATION` |
| Pérdida gap / espaciado | Gap + espaciado + espesor (`sin(πg/λ)/(πg/λ) · e^(-2πd/λ)`) | `gapCut = 64.9 kHz`, `spacingCut = 14.5 kHz` (`combined = 14.1 kHz`) en **2 polos LP simple** @ 15 ips FG456 | `APPROXIMATION` |
| Electrónica / carácter | Estado sólido discreto, puncheante, más limpia que A800 | `recElecHpf 13 Hz`, `lowshelf 115 Hz +0.25 dB`, `reproElecLpf 20.5 kHz`, `evenBias 0.048` mezclado en cinta | `APPROXIMATION` (sin etapa propia) |
| Wow & Flutter (25%) | `≤0.04%` @ 15 ips, `≤0.03%` @ 30 ips (DIN *peak weighted*) | `±0.0585%` pico (`~0.041%` RMS) wow + `±0.0308%` pico flutter @ 15 ips; `±0.0421%` / `±0.0262%` @ 30 ips | `APPROXIMATION` |
| Ruido de fondo (`NR = 0 dB`) | ~62–64 dB RMS unweighted (24T); ~64–71 dB (8/16T) rel. pico | `-85.43 dBFS` (`-65.43 dB` rel. 0 VU) @ 15 ips FG456; `-84.13 dBFS` (`-64.13 dB`) @ 30 ips | `APPROXIMATION` (nota: 30 ips da **`+1.3 dB` más ruido** pese a `baseTapeNoiseDb -1.1 dB`, por mayor ancho de banda `hissCornerHz 11.5 vs 8.8 kHz`!) |

**Hallazgo específico en A827:**  
1. A 15 ips con FG456, la caída en agudos no es propia de un A827 alineado (`-8.24 dB @ 16 kHz` y `-22.51 dB @ 20 kHz` a 48 kHz; **`-13.65 dB @ 20 kHz` incluso a 96 kHz**). En la máquina real, el amplificador de grabación compensa las pérdidas de gap/espaciado/espesor para lograr respuesta plana `±2 dB` a 20 kHz; aquí el `gapSpacingLpf` y `reproElecLpf` carecen de compensación REC equivalente y además sufren fuerte *bilinear cramping* cerca de Nyquist a 48 kHz (**8.86 dB de diferencia a 20 kHz entre 48 y 96 kHz**).
2. A 30 ips, `A827` tiene **`1.30 dB` más ruido RMS medido** que a 15 ips (`-64.13` vs. `-65.43 dB rel. 0 VU`) porque la ampliación del filtro paso bajo del ruido (`8.8 → 11.5 kHz`) añade más energía total de banda ancha que el descuento de `-1.1 dB` aplicado en `baseTapeNoiseDb`. En A827 real, 30 ips suele mejorar ~1–2 dB el SNR neto respecto a 15 ips (sobre todo ponderado/AES).

---

## 3. Evaluación de Fidelidad — Studer A80 RC (`A80 RC-2-1/2"`, ½" / 2 pistas)

| Parámetro | Referencia documentada (`A80 RC-2-1/2"`) | Modelo DSP actual (`REEL_TAPE_MACHINES[1]`) | Evaluación |
|---|---|---|---|
| Formato y velocidades | ½" 2 pistas de *mastering* (no ¼"), 15 / 30 ips | ½" 2 pistas, 15 / 30 ips (`A80 RC-2-1/2"`) | `VERIFIED` |
| Ancho de pista | ~5.0–5.3 mm | `trackWidthMm: 5.3` (no referenciado en fórmulas DSP) | `APPROXIMATION` |
| Respuesta en frecuencia | 15 ips: `30 Hz – 18/20 kHz ±2 dB`; 30 ips: `30 Hz – 20 kHz ±2 dB` | **15 ips FG456:** `46 Hz: +1.00`, `16 kHz: -2.04`, `18 kHz: -2.41`, `20 kHz: -3.68 dB`. **30 ips GP9:** `92 Hz: +0.59`, `16 kHz: -0.52`, `20 kHz: -2.00 dB` | `APPROXIMATION` (cercana a spec real) |
| Head bump | Más contenido y grave que multipista 2" | `46 Hz (+0.95 dB, Q=1.05)` @ 15 ips; `92 Hz (+0.55 dB)` @ 30 ips; `subDip 22/44 Hz (-0.25/-0.15 dB)` | `APPROXIMATION` |
| Gap / espaciado | Cabezal de *mastering* más preciso | `gapCut = 102.3 kHz`, `spacingCut = 22.9 kHz` (`combined = 22.4 kHz`) @ 15 ips FG456 | `APPROXIMATION` |
| Transformadores / electrónica | Transformadores de audio balanceados (dispersión/saturación iron-core sutil) | **Ausente:** solo `lowshelf 75 Hz +0.16 dB`, `reproElecLpf 26.5 kHz` (Butterworth) y `evenBias 0.026` en la `fastTanh` de cinta | **`APPROXIMATION` (brecha notable)** |
| Diferencial SNR vs. A827 | ½" 2T (`5.3 mm` vs `1.78 mm` → ganancia teórica de pista `10·log10(5.3/1.78) ≈ +4.74 dB`, más efecto de electrónica) | `noiseFloorOffsetDb = -2.8 dB` → medido **`-2.15 dB` @ 15 ips FG456** y **`-2.70 dB` @ 30 ips FG456** | `APPROXIMATION` |
| Wow & Flutter (25%) | `≤0.04%` @ 15 y 30 ips (DIN *peak weighted*) | `±0.0433%` pico wow / `±0.0228%` pico flutter @ 15 ips; `±0.0312%` / `±0.0194%` @ 30 ips (`flutterScale = 0.74`) | `APPROXIMATION` |

**Evaluación clave:** A80 RC suena y mide coherentemente más limpio, extendido en agudos (`+6.2 dB` más abierto a 16 kHz que A827 en 15 ips FG456), con menos *head bump* y ~2.2–2.7 dB menos ruido que A827. Su principal carencia frente a la unidad física es la **ausencia de una etapa dedicada de transformador** (dispersión de fase en extremos e histéresis/saturación suave de núcleo de hierro separada de la cinta).

---

## 4. Comparación FG456 (ref. Ampex 456) vs. FG9 (ref. Quantegy GP9)

### 4.1 Propiedades magnéticas de referencia (hojas de datos vs. código)

| Propiedad | Ampex/Quantegy 456 (Literatura) | Código `FG456` | Quantegy GP9 (Literatura) | Código `FG9` |
|---|---|---|---|---|
| Coercividad ($H_c$) | ~320–330 Oe (25.5–26.4 kA/m) | `320 Oe` | ~350–370 Oe (28–29.5 kA/m) | `370 Oe` |
| Retentividad ($B_{rs}$) | ~1460–1500 G | `1500 G` | ~1500–1600 G | `1600 G` |
| Espesor de óxido | ~12.7–14.0 µm (0.50–0.55 mil) | `12.7 µm` | ~17.3–17.7 µm | `17.7 µm` |
| Clase operativa | +6 dB · 370 nWb/m | `+6 dB · 370 nWb/m` | +9 dB · 520 nWb/m | `+9 dB · 520 nWb/m` |
| Ref. publicada 3% THD | `+12.3 dB` (en banco ref. fabricante) | `refSaturationScale: 2.08` | `+17.5 dB` (`Δ ≈ +5.2 dB` en mismo banco) | `refSaturationScale: 4.75` (`20·log10 = +7.17 dB`) |

### 4.2 Mediciones reales del DSP — Punto de 3% THD @ 1 kHz (dB rel. 0 VU, NAB)

| Máquina | Velocidad | Bias | FG456 `in` | FG456 `out` | FG456 comp | FG456 `H2/H3` | FG9 `in` | FG9 `out` | FG9 comp | FG9 `H2/H3` | **`Δin` (GP9−456)** | **`Δout` (GP9−456)** |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A827 | 15 ips | LOW | -2.71 | -3.06 | -0.35 | 2.39 | +4.44 | +3.90 | -0.54 | 1.33 | **+7.15 dB** | **+6.96 dB** |
| A827 | 15 ips | NORMAL | **+0.76** | **+0.32** | -0.44 | **1.83** | **+7.46** | **+6.85** | -0.61 | **1.11** | **+6.70 dB** | **+6.53 dB** |
| A827 | 15 ips | HIGH | +2.74 | +2.24 | -0.50 | 1.55 | +9.17 | +8.52 | -0.65 | 1.00 | **+6.43 dB** | **+6.27 dB** |
| A827 | 30 ips | LOW | -2.47 | -2.77 | -0.29 | 2.34 | +4.55 | +4.08 | -0.47 | 1.31 | **+7.02 dB** | **+6.85 dB** |
| A827 | 30 ips | NORMAL | +0.97 | +0.60 | -0.37 | 1.80 | +7.55 | +7.03 | -0.53 | 1.10 | **+6.58 dB** | **+6.43 dB** |
| A827 | 30 ips | HIGH | +2.93 | +2.51 | -0.43 | 1.53 | +9.25 | +8.69 | -0.56 | 0.99 | **+6.31 dB** | **+6.18 dB** |
| A80 RC | 15 ips | LOW | -1.70 | -2.15 | -0.44 | 1.77 | +5.27 | +4.61 | -0.66 | 0.94 | **+6.97 dB** | **+6.76 dB** |
| A80 RC | 15 ips | NORMAL | +1.72 | +1.17 | -0.55 | 1.33 | +8.20 | +7.47 | -0.72 | 0.77 | **+6.48 dB** | **+6.30 dB** |
| A80 RC | 15 ips | HIGH | +3.64 | +3.03 | -0.61 | 1.12 | +9.85 | +9.09 | -0.76 | 0.69 | **+6.21 dB** | **+6.06 dB** |
| A80 RC | 30 ips | LOW | -1.49 | -1.87 | -0.38 | 1.74 | +5.35 | +4.78 | -0.57 | 0.93 | **+6.84 dB** | **+6.65 dB** |
| A80 RC | 30 ips | NORMAL | +1.91 | +1.43 | -0.47 | 1.31 | +8.27 | +7.64 | -0.63 | 0.77 | **+6.36 dB** | **+6.21 dB** |
| A80 RC | 30 ips | HIGH | +3.81 | +3.28 | -0.53 | 1.10 | +9.91 | +9.25 | -0.66 | 0.68 | **+6.10 dB** | **+5.97 dB** |

**Interpretación crítica:**
1. **Diferencial real mayor al objetivo:** En las 12 combinaciones, `Δin` oscila entre **`+6.10` y `+7.15 dB`** (`+6.70 dB` nominal en A827 15 ips), superando en **~1.5 dB** el objetivo de `~+5.2 dB` declarado en el encabezado y comentarios del propio código.
2. **Error silencioso en la prueba automatizada:** `src/tests/dsp/ReelTapeMachinesProcessor.test.ts:133` barre `for (let relDb = 2; relDb <= 20; relDb += 0.5)`. Como `FG456` llega a 3% THD en `+0.76 dB` (`< 2.0 dB`), la prueba selecciona `2.0 dB` como mínimo y calcula `7.5 - 2.0 = 5.5 dB`, ocultando tanto el **margen real `+6.70 dB`** como la **saturación prematura de `FG456`**.
3. **Headroom absoluto de FG456 demasiado bajo:** En el código, el comentario de la línea 238 indica `"~+6..+7.5 dB over 0 VU reaches ~3% THD"`, pero en realidad `FG456` alcanza **2.73% THD ya a `0 VU`** y **5.93% THD a `+6 VU`** en A827 / 15 ips / Bias Normal.

### 4.3 Barrido armónico @ 1 kHz (A827, 15 ips, Bias Normal, NAB)

| Entrada (rel. 0 VU) | FG456 comp | FG456 THD | FG456 H2 | FG456 H3 | FG456 `H2/H3` | FG9 comp | FG9 THD | FG9 H2 | FG9 H3 | FG9 `H2/H3` |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `-20 dB` | -0.02 dB | 0.263% | 0.262% | 0.013% | **20.12** | -0.01 dB | 0.106% | 0.106% | 0.004% | **27.29** |
| `-10 dB` | -0.05 dB | 0.834% | 0.824% | 0.126% | **6.54** | -0.02 dB | 0.338% | 0.336% | 0.038% | **8.73** |
| `0 dB` | -0.37 dB | **2.730%** | 2.443% | 1.217% | **2.01** | -0.12 dB | 1.108% | 1.041% | 0.380% | **2.74** |
| `+3 dB` | -0.71 dB | 3.986% | 3.226% | 2.336% | 1.38 | -0.23 dB | 1.622% | 1.438% | 0.750% | 1.92 |
| `+6 dB` | -1.32 dB | 5.925% | 4.026% | 4.326% | 0.93 | -0.45 dB | 2.435% | 1.948% | 1.460% | 1.33 |
| `+9 dB` | -2.37 dB | 8.905% | 4.600% | 7.556% | 0.61 | -0.85 dB | 3.769% | 2.540% | 2.779% | 0.91 |
| `+12 dB` | -3.97 dB | 13.153% | 4.668% | 12.083% | 0.39 | -1.57 dB | 5.972% | 3.109% | 5.079% | 0.61 |
| `+15 dB` | -6.14 dB | 18.306% | 4.162% | 17.251% | 0.24 | -2.76 dB | 9.412% | 3.453% | 8.680% | 0.40 |
| `+18 dB` | -8.72 dB | 23.327% | 3.330% | 21.858% | 0.15 | -4.52 dB | 14.135% | 3.389% | 13.468% | 0.25 |
| `+21 dB` | -11.53 dB | 27.183% | 2.508% | 25.044% | 0.10 | -6.82 dB | 19.506% | 2.929% | 18.594% | 0.16 |

**Conclusión sobre diferencias reales FG456 vs. FG9:** Sí son **claramente distintas** y NO son un simple cambio de volumen:
- **SMPTE IMD (60 Hz + 7 kHz, relación 4:1, A827 15 ips):**
  - `+0 VU`: FG456 `18.68%` (`±60: 10.18%`, `±120: 8.49%`) vs. FG9 `6.31%` (`±60: 4.06%`, `±120: 2.25%`).
  - `+6 VU`: FG456 `46.87%` vs. FG9 `16.31%`.
  - `+9 VU`: FG456 `72.31%` vs. FG9 `26.63%`.
- **Diferencia HF (A827 15 ips, pequeña señal):** a `16 kHz`, FG456 cae `-8.24 dB` vs. FG9 `-3.73 dB` (`+4.51 dB` más extendida FG9).
- **Pero:** el predominio de `H2` sobre `H3` en niveles bajos y nominales (en ambas cintas, agravado en `FG456` por `asymRemanence = 0.082`) **no coincide con la física de cinta magnética con polarización AC simétrica**.

---

## 5. Evaluación de Velocidades (15 / 30 ips) y Curvas EQ (NAB / CCIR)

### 5.1 Velocidades (15 vs. 30 ips)
- **Duplicación física de longitud de onda (`λ = v/f`):** Verificada. `A827` desplaza `headBump` de `56 Hz` (`+1.75 dB`) a `112 Hz` (`+1.10 dB`); `A80 RC` de `46 Hz` (`+1.00 dB`) a `92 Hz` (`+0.59 dB`).
- **Extensión HF:** A 30 ips, `A827 FG456` mejora de `-8.24 dB` a `-0.77 dB` @ 16 kHz (`+7.47 dB`).
- **Headroom en medios @ 1 kHz:** Al pasar de 15 a 30 ips, el punto 3% THD solo sube **`+0.09 a +0.24 dB`** (`speedHeadroomMult = 1.08` FG456 / `1.07` FG9). En cinta real, el aumento de velocidad incrementa principalmente el **SOL en agudos** y desplaza el *head bump*, manteniendo un MOL @ 1 kHz casi comparable (o ligeramente distinto por reducción de *self-demagnetization* en medias/altas).
- **Inconsistencia menor en ruido:** Como se documentó en la §2, a 30 ips el ruido RMS medido sube **`+0.67 a +1.30 dB`** (A827 FG456: `-65.43` → `-64.13 dB rel. 0 VU`) por el cambio de `hissCornerHz` de `8.8` a `11.5 kHz`.

### 5.2 Curvas EQ: NAB vs. CCIR (IEC1) / AES (IEC2)
- **Estándares reales documentados:**
  - **NAB @ 15 ips:** `3180 µs` (`50 Hz`) LF / `50 µs` (`3183 Hz`) HF.
  - **CCIR / IEC1 @ 15 ips:** `∞` (plana LF) / `35 µs` (`4547 Hz`) HF.
  - **IEC2 / AES @ 30 ips:** `∞` (plana LF) / `17.5 µs` (`9095 Hz`) HF. *(No existe un estándar NAB oficial de 30 ips con `3180 µs` de realce LF; es una convención informal/mixta en algunos plugins).*
- **Comportamiento real en el código (líneas 899–903):**
  - NAB 15 ips: `50 Hz +1.55 dB` + `3183 Hz +2.85 dB` (inverso exacto en repro).
  - NAB 30 ips: `50 Hz +1.10 dB` + `6800 Hz +1.80 dB`.
  - CCIR 15 ips: `0 dB` LF + `4547 Hz +2.35 dB`.
  - CCIR 30 ips: `0 dB` LF + `9095 Hz +1.50 dB`.
- **Consecuencia medida (96 kHz SR, sin *aliasing* Nyquist, A827 FG456 15 ips @ `+6 VU`):**
  - `50 Hz` (3% THD @ 48 kHz): NAB `-3.02 dB` vs. CCIR `-1.61 dB` (NAB satura `1.41 dB` antes por su realce LF).
  - `3500 Hz` @ `+6 VU`: NAB `6.125% THD` (`out +4.01 dB`) vs. CCIR `5.217% THD` (`out +4.32 dB`).
  - `1000 Hz` @ `+6 VU`: NAB `5.920% THD` vs. CCIR `6.268% THD`.
  - `8000 Hz` @ `+6 VU`: NAB `2.525% THD` vs. CCIR `2.392% THD`.
  - `10000 Hz` @ `+6 VU`: NAB `1.375% THD` vs. CCIR `1.326% THD`.
- **Evaluación:** El par inverso `recEq / reproEq` mantiene respuesta lineal idéntica en pequeña señal (`0.00 dB` de diferencia medida entre NAB y CCIR a `-20 VU`), lo cual es correcto para una máquina calibrada. Sin embargo, las amplitudes de pre-énfasis (`1.5–2.85 dB`) son **mucho menores que las curvas RC físicas de 3180/50/35/17.5 µs**, suavizando excesivamente la diferencia de saturación dependiente de frecuencia entre NAB y CCIR/AES.

### 5.3 Bias (Low / Normal / High) y Bass Alignment
- **Bias (A827, 15 ips, FG456, 14 kHz, `-20 VU`):** `LOW = -3.45 dB`, `NORMAL = -4.94 dB`, `HIGH = -6.68 dB`. Orden físico correcto (mayor *overbias* → mayor auto-borrado HF y mayor headroom LF/MF: 3% THD @ 1 kHz pasa de `-2.71` → `+0.76` → `+2.74 dB`).
- **Bass Alignment (`±6 dB`, A827, 15 ips, FG456, 60 Hz):** `-6 → -2.06 dB` (y `-6.84 dB @ 20 Hz`), `0 → +1.75 dB` (`-0.88 dB @ 20 Hz`), `+6 → +5.57 dB` (`+5.08 dB @ 20 Hz`). Funciona como un control limpio de contorno LF alrededor de `1.15 × bumpHz`.

---

## 6. Evaluación del Transporte

Valores analíticos exactos calculados a partir de las líneas 852–886 (`wfCurve = (pct/100)^1.35 * mach.flutterScale`):

| Máquina | Velocidad | Ajuste | Wow pico (%) | Flutter pico (%) | Scrape pico (%) | AM coherente (±dB) |
|---|---|---:|---:|---:|---:|---:|
| A827 | 15 ips | 25% | ±0.0585% | ±0.0308% | ±0.0115% | ±0.035 dB |
| A827 | 15 ips | 50% | ±0.1491% | ±0.0785% | ±0.0294% | ±0.088 dB |
| A827 | 15 ips | 100% | ±0.3800% | ±0.2000% | ±0.0750% | ±0.223 dB |
| A827 | 30 ips | 25% | ±0.0421% | ±0.0262% | ±0.0115% | ±0.035 dB |
| A827 | 30 ips | 100% | ±0.2736% | ±0.1700% | ±0.0750% | ±0.223 dB |
| A80 RC | 15 ips | 25% | ±0.0433% | ±0.0228% | ±0.0085% | ±0.026 dB |
| A80 RC | 15 ips | 100% | ±0.2812% | ±0.1480% | ±0.0555% | ±0.166 dB |
| A80 RC | 30 ips | 25% | ±0.0312% | ±0.0194% | ±0.0085% | ±0.026 dB |
| A80 RC | 30 ips | 100% | ±0.2025% | ±0.1258% | ±0.0555% | ±0.166 dB |

- **Fortalezas:** Diferenciación clara por máquina (`A80 RC = 0.74×`) y velocidad (`30 ips` reduce wow a `0.72×` y flutter a `0.85×`), interpolación cúbica de Hermite de 4 puntos suave, retardo cero de variación al 0% (`waveformDiff === 0`), fase L/R correlacionada en wow con leve desfase mecánico en flutter (`0.35 rad`) y scrape (`0.595 rad`), y AM sutil de contacto.
- **Limitaciones:**
  1. **Naturaleza puramente sinusoidal:** `wow`, `wowDrift` (`0.53 × wowHz`), `flutter` y `scrape` (`185/230 Hz`) son osciladores deterministas. En cinta física, el **scrape flutter** es ruido de banda estrecha estocástico inducido por fricción guía-cinta/rodillo (no un tono FM fijo), y el wow presenta deriva irregular de tensión/bobina según el radio del carrete.
  2. **AM no dependiente de longitud de onda:** La modulación de amplitud (`amGain`) afecta por igual a graves y agudos; físicamente, las variaciones microscópicas de contacto producen mucha mayor AM en longitudes de onda cortas (agudos).
  3. **Scrape independiente de velocidad en amplitud:** `scrapePeakSpeedRatio` no se escala con 30 vs. 15 ips (aunque sí cambia su frecuencia `1.28×`).

---

## 7. Matriz de Evaluación (`VERIFIED` / `APPROXIMATION` / `PENDING` / `INCORRECT`)

| Aspecto | Fidelidad Física | Fidelidad Documental | Percepción Sonora | Evidencia / Nota |
|---|---|---|---|---|
| Formatos A827 (2" 16T) y A80 RC (½" 2T), 15/30 ips | `VERIFIED` | `VERIFIED` | `VERIFIED` | Coincide con specs Studer; A80 RC es variante ½" 2T específica |
| Sin portadora ultrasónica 150 kHz / sin Dolby-dbx | `VERIFIED` | `VERIFIED` | `VERIFIED` | `noiseReductionDb` correctamente documentado como atenuación aditiva VTM |
| Sobremuestreo 4x FIR fase lineal + PDC | `VERIFIED` | `VERIFIED` | `VERIFIED` | Alias @ 8 kHz para tono 10 kHz: **`-93.6` a `-96.2 dBc`**; PDC `177` / `169` muestras |
| Sincronización 8 grupos / 12 keys / I/O Link | N/A | `VERIFIED` | `VERIFIED` | `ReelTapeGroupManager.ts` limpio y desacoplado |
| Aislamiento del medidor VU respecto al audio | `VERIFIED` | `VERIFIED` | `VERIFIED` | Audio bit-exacto entre FAST/MID/SLOW |
| Balística VU (ANSI C16.5 / IEC 60268-17) | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | 1 polo (`146/512/806 ms`, `0%` overshoot) vs. 2.º orden (`300 ms`, `1–1.5%` overshoot) |
| Respuesta HF de A827 @ 15 ips FG456 | **`INCORRECT`** | **`INCORRECT`** | `APPROXIMATION` | `-8.24 dB @ 16 kHz`, `-22.51 dB @ 20 kHz` (48 kHz) / `-13.65 dB` (96 kHz) vs. `±2 dB` spec |
| Datos de hoja FG456 / FG9 (Oe, G, µm) | `VERIFIED` | `VERIFIED` | N/A | Coinciden con fichas Quantegy (`PENDING` tolerancia 12.7 vs 14.0 µm de 456) |
| Margen 3% THD FG456 vs. FG9 (`Δ ≈ +5.2 dB`) | **`INCORRECT`** | **`INCORRECT`** | `APPROXIMATION` | Medido **`+6.10` a `+7.15 dB`** (`+6.70 dB` A827 15 NRM); test enmascarado por `relDb >= 2.0` |
| Headroom absoluto de FG456 al 3% THD | **`INCORRECT`** | **`INCORRECT`** | `APPROXIMATION` | Medido **`+0.76 dB` sobre 0 VU** (A827 15 NRM) vs. `+6..+7.5 dB` comentado |
| Balance armónico H2 vs. H3 | **`INCORRECT`** | `APPROXIMATION` | `APPROXIMATION` | `H2/H3 = 20.1` @ `-20 VU`, `2.01` @ `0 VU`, `1.83` @ 3% THD (en cinta AC-biased domina H3) |
| Diferencia perceptual FG456 vs. FG9 (no solo volumen) | `APPROXIMATION` | `VERIFIED` | `VERIFIED` | IMD SMPTE `46.87%` vs `16.31%` @ `+6 VU`; distinta compresión y HF |
| Histéresis Jiles-Atherton reducida | `APPROXIMATION` | `VERIFIED` | `APPROXIMATION` | Delta aditivo (`0.135/0.105`) sobre `fastTanh` estática |
| Convención NAB @ 30 ips (`3180µs / 17.5µs`) | `APPROXIMATION` | **`INCORRECT`** | `APPROXIMATION` | Oficialmente 30 ips es IEC2/AES (`∞ / 17.5 µs`); etiquetado `[VERIFIED]` |
| Magnitud de pre-énfasis NAB/CCIR | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | Shelving `1.5–2.85 dB` HF vs. redes RC reales mucho más pronunciadas |
| Electrónica / transformadores A80 RC y A827 | `APPROXIMATION` | `VERIFIED` | `APPROXIMATION` | Sin etapa dedicada de saturación/dispersión de transformador ni op-amp |
| Uso físico de `trackWidthMm` (`1.78` vs `5.3`) | `PENDING` | `APPROXIMATION` | `APPROXIMATION` | Declarado en struct, no referenciado en fórmulas; offset fijo `-2.8 dB` |
| Ruido 15 vs. 30 ips (RMS total) | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | 30 ips mide **`+0.67 a +1.30 dB` más ruido** RMS que 15 ips por esquina LP más alta |
| Decorrelación ruido estático vs. modulación | `APPROXIMATION` | `APPROXIMATION` | `APPROXIMATION` | `modHiss` reutiliza `ch.hissLpState` (correlación muestra a muestra) |
| Transporte Wow / Flutter / Scrape / AM | `APPROXIMATION` | `VERIFIED` | `APPROXIMATION` | Senoides deterministas; scrape real es ruido de banda estrecha; AM independiente de `λ` |
| Mediciones B-H directas en hardware físico | `PENDING` | `VERIFIED` | `PENDING` | No hay capturas de banco en A827 / A80 RC físicos |

---

## 8. Deficiencias Detectadas (Priorizadas)

1. **[Alta] Calibración de 3% THD FG456/FG9 y prueba ciega (`ReelTapeMachinesProcessor.test.ts:133`):** `FG456` satura demasiado pronto (`+0.76 dB` sobre 0 VU) y el margen real respecto a `FG9` es `+6.70 dB` (no `+5.2 dB`), enmascarado porque el barrido del test comienza en `+2.0 dB`.
2. **[Alta] Exceso de `H2` por `coreAsymBias` elevado:** Una sola `fastTanh` combina asimetría de cinta y electrónica generando `H2` dominante desde pequeña señal (`H2/H3 = 20.1` @ `-20 VU`), lo que se percibe más como un preamplificador asimétrico que como cinta abierta AC-biased bien alineada.
3. **[Alta] Caída severa en agudos en A827 @ 15 ips + *bilinear cramping* a 48 kHz:** `-8.24 dB @ 16 kHz` y `-22.51 dB @ 20 kHz` @ 48 kHz (vs. `-13.65 dB` @ 96 kHz). Un modelo de `gapSpacingLpf` / `reproElecLpf` sin compensación de alineación REC ni corrección de frecuencia/sobremuestreo oscurece excesivamente el modo A827 15 ips FG456 respecto a la máquina real.
4. **[Media] Etiquetado documental y magnitud de NAB / CCIR / AES:** Corregir la referencia `"NAB 30 ips = 3180/17.5 µs"` (separar claramente `NAB`, `IEC1/CCIR` y `IEC2/AES`), y evaluar si el pre-énfasis acotado (`1.5–2.85 dB`) debe acercarse más a curvas RC reales para reflejar fielmente cómo el estándar EQ altera la saturación por frecuencia.
5. **[Media] Transformadores y etapas electrónicas separadas:** A80 RC requiere una etapa propia de dispersión/saturación de transformador (no solo LPF Butterworth) para diferenciarse físicamente de una electrónica sin transformador.
6. **[Media] Ruido de modulación acoplado al mismo estado LP del hiss estático (`ch.hissLpState`)** y aumento neto del ruido RMS al pasar de 15 a 30 ips.
7. **[Baja] Scrape flutter puramente sinusoidal y AM plana en frecuencia**, más balística VU de 1 polo en vez de ANSI/IEC de 2.º orden (`300 ms`, `1–1.5%` overshoot).
8. **[Baja] `trackWidthMm` no conectado** a ninguna fórmula acústica (ruido, *headroom* o *crosstalk*).

*(Nota estricta: ninguna de estas deficiencias debe modificarse en esta tarea READ-ONLY.)*

---

# PARTE 2 — INVESTIGACIÓN Y PROPUESTA DE AMPLIACIÓN

## 9. Nuevas Máquinas Candidatas (Distintas de A827 y A80 RC)

Se seleccionaron candidatas con **arquitectura electrónica, topología de transporte o formato de cabezal genuinamente distintos** de los actuales **Studer A827** (2" 16T sólido discreto) y **Studer A80 RC** (½" 2T mastering servo con transformadores):

| Candidata | Formato / Rol | Arquitectura documentada | Velocidades | Wow & Flutter (doc.) | Diferencia sonora clave respecto a A827 / A80 RC | Estado documental |
|---|---|---|---|---|---|---|
| **Ampex ATR-102** (½" 2T) | Mastering / Mix bus | Estado sólido modular con transformadores de audio (opción *transformerless* en mods); transporte **sin *pinch roller*** (doble capstan servo) | 3.75 / 7.5 / 15 / 30 ips | `~0.02–0.03%` WRMS @ 15/30 ips | Respuesta `20 Hz – 20 kHz ±2 dB` @ 30 ips; graves más planos/profundos, altísima estabilidad de fase y menos *head bump* agresivo que Studer | **Bien documentada** |
| **Studer A800 (MkIII)** (2" 24T) | Multipista clásico | Estado sólido discreto con **transformadores de entrada/salida**, primer multipista con control por microprocesador (1978) | 7.5 / 15 / 30 ips | `≤0.03%` @ 30 ips, `≤0.04%` @ 15 ips (DIN) | *Head bump* más grueso y "pegamento" medio-grave más denso que A827 (sucesor más limpio/rápido) | **Bien documentada** |
| **MCI JH-24** (2" 16/24T) | Multipista americano | Estado sólido **sin transformadores** (*transformerless*) en REC y REPRO, reducción activa de *crosstalk* | 15 / 30 ips (±20% varispeed) | `<0.03%` @ 30 ips, `<0.04%` @ 15 ips (DIN) | Transitorios más rápidos, agudos más abiertos y linealidad de fase superior frente a Studer con transformadores | **Bien documentada** |
| **Otari MTR-90 (MkII)** (2" 24T) | Multipista comercial | Activo balanceado **sin transformadores** de serie (transformador opcional); transporte *pinch-rollerless* | 15 / 30 ips (7.5/15 opc.) | `±0.04%` @ 30 ips, `±0.05%` @ 15 ips (DIN) | Carácter más firme/seco y utilitario, transitorios nítidos, menor grosor de transformador que A800/A827 | **Bien documentada** |
| **Ampex 351** (¼" mono/2T) | Vintage años 50–60 | **Válvulas** (REC, PLAY, oscilador bias/borrado) con transformadores de entrada/salida | 3.75 / 7.5 o 7.5 / 15 ips (no 30 ips stock) | `≤0.15%` RMS @ 15 ips, `≤0.20%` @ 7.5 ips | Coloración valvulada real, mayor compresión/saturación de etapa activa, ancho de banda limitado (`30 Hz–15 kHz ±2 dB` @ 15 ips) y mayor *flutter* | **Bien documentada (formatos/specs)** |
| **Telefunken M15A** (¼"/½" 2T) | Broadcast / Mastering alemán | Transistores discretos, motor DC sin escobillas cuarzo-referenciado, tradición CCIR/DIN | 7.5 / 15 o 15 / 30 ips | `≤0.03%` @ 15/30 ips (DIN) | Muy precisa y neutral (`±1 dB` 80 Hz–18 kHz @ 30 ips, `±1.5 dB` 30 Hz–16 kHz @ 15 ips), carácter europeo analítico | **Parcial (faltan curvas de transformador/cabezal)** |
| **Ampex AG-440 (B/C)** (¼"/½" 2T) | Estudio / Transición años 60–70 | Sucesor en estado sólido del 350/351, tarjetas modulares y opciones con transformador | 3.75 / 7.5 / 15 ips (algunos 30 ips) | `<0.06–0.08%` RMS @ 15 ips, `<0.05%` @ 30 ips | Puente sonoro entre coloración 351 y limpieza ATR-102 | **Requiere más investigación (variantes B/C/transformador)** |

---

## 10. Nuevas Formulaciones de Cinta Candidatas (Distintas de 456 y GP9)

| Formulación | Clase operativa | Coercividad ($H_c$) | Retentividad ($B_{rs}$) | Espesor óxido / total | Diferencia sonora vs. FG456 (+6) / FG9 (+9) | Estado documental |
|---|---|---|---|---|---|---|
| **BASF / RTM SM468** *(ex-Agfa PEM468)* | **+3 dB** (archivo / clásica) | `~380 Oe` (30.0 kA/m) | `~1400 G` (140 mT) | `~14.5 µm` / `~50 µm` (`Φrs = 1990 nWb/m`) | Coercividad alta pero menor retentividad/flujo que GP9: transición más contenida, baja *print-through*, carácter europeo clásico de archivo | **Bien documentada** |
| **BASF / RTM SM911** | **+6 dB** | `~320 Oe` (25.5 kA/m) | `~1450 G` (145 mT) | `16.0 µm` / `50.0 µm` (`Φrs = 2320 nWb/m`) | Alternativa directa europea a 456, con capa más gruesa (`16 vs 12.7–14 µm`) y respuesta más equilibrada/suave | **Bien documentada (solapa con FG456)** |
| **BASF / RTM SM900** | **+9 dB** | `~370 Oe` (29.5 kA/m) | `~1540 G` (154 mT) | Base `30 µm` / total `50 µm` (`Φrs = 2320 nWb/m`) | Equivalente europea de GP9; muy alto *headroom* y ruido bajo | **Bien documentada (alto solape con FG9)** |
| **Quantegy / Ampex 499** *(Grand Master Gold)* | **+9 dB** (520 nWb/m) | `390 Oe` (31.1 kA/m) | `1600 G` (160 mT) | Pendiente confirmar hoja exacta (`~16–18 µm` en lit.) | Mayor coercividad que GP9 (`390 vs 370 Oe`): exige más bias, rodilla aún más firme/dura | **Parcial (solapa bastante con GP9; falta thickness exacto)** |
| **3M / Scotch 250** | **+6 dB** (alta salida vintage) | `~380 Oe` (30.2 kA/m) | `~1200 G` (120 mT) | `~17.3 µm` (0.68 mil; `~1450 nWb/m RMS`) | **Firma muy distinta:** coercividad alta pero *retentividad baja* (`1200 vs 1500–1600 G`) → compresión de medios/saturación vintage característica de los 70 | **Bien documentada** |
| **Ampex 406** | **+3 dB** (intermedia) | `~290–330 Oe` (rango lit.) | `~1150–1300 G` (rango lit.) | `~12.7 µm` (0.50 mil) | Saturación más temprana y blanda que 456 (+3 dB menos techo), muy útil para empujar batería/guitarras sin exceso de drive | **Requiere más investigación (hoja oficial 3% THD / MOL)** |
| **3M / Scotch 996** | **+9 dB** | *Discrepancia en fuentes secundarias web* | *Discrepancia en fuentes secundarias web* | Total `~38–50 µm` | Clásico de los 90 de altísimo nivel; candidata interesante para rock/pop pero requiere ficha primaria verificada | **Requiere más investigación (no usar sin ficha oficial)** |

*(Nota metodológica: se descartó deliberadamente cualquier dato inconsistente detectado en fuentes secundarias web, como valores erróneos de escala de coercividad para 3M 996 / Ampex 499.)*

---

## 11. Nuevas Calibraciones y Opciones de Configuración

1. **Separación correcta de estándares EQ (`NAB`, `IEC1/CCIR`, `IEC2/AES`):**
   - Corregir la ambigüedad actual de "NAB @ 30 ips" ofreciendo:
     - **15 ips:** `NAB (3180 µs / 50 µs)` vs. `CCIR / IEC1 (∞ / 35 µs)`.
     - **30 ips:** `AES / IEC2 (∞ / 17.5 µs)` (con opción explícita etiquetada como *Legacy / Custom* si se conserva una variante con 3180 µs por compatibilidad).
   - Opcionalmente evaluar pre-énfasis RC más fieles a las constantes reales (preservando la compatibilidad sonora actual como modo por defecto).
2. **Nivel de flujo operativo explícito (sin romper `Calibration -24..-12 dBFS`):**
   - Presets de alineación de flujo: `185 nWb/m (Ref 0)`, `250 nWb/m (+3)`, `320 nWb/m (+5 DIN/IEC)`, `355 nWb/m (+6)`, `510/520 nWb/m (+9)`, mapeados de forma transparente a `calibrationDb` / flujo interno.
3. **Velocidad `7.5 ips` (`0.1905 m/s`):**
   - Solo si se incorporan máquinas que la soporten de fábrica (p. ej. **Ampex 351**, **Studer A800**, **Ampex ATR-102**). Aporta un cambio físico enorme: `head bump` desplazado a la mitad (`~23–28 Hz` o `~45–55 Hz`), roll-off HF pronunciado y mayor *wow & flutter*.
4. **Overbias continuo (`-2 .. +6 dB` @ 10 kHz) como modo avanzado opcional:**
   - Conservando los 3 pasos simples `LOW / NORMAL / HIGH`, permitir ajuste fino de sobrepolarización para calibrar explícitamente el equilibrio brillo / compresión HF / distorsión H3.
5. **Desacoplo conceptual REC / PLAY (avanzado / opcional):**
   - Permitir simular desajuste deliberado de EQ (p. ej. cinta grabada en **NAB** reproducida en **CCIR**, generando ~`+2.5 dB` @ 10 kHz y caída LF verificados en literatura) sin romper el modo calibrado síncrono actual.

---

## 12. Características de Transporte y Reproducción (Sin Envejecimiento)

Respetando la restricción de **no introducir envejecimiento, desgaste, estiramiento ni desmagnetización permanente**:

- **Topología de transporte por máquina:** Diferenciar **con *pinch roller*** (Studer A827/A800, Ampex 351) frente a ***pinch-rollerless* servo doble-capstan** (Ampex ATR-102, Otari MTR-90) en espectro de *wow* y estabilidad de fase.
- ***Scrape flutter* estocástico de banda estrecha:** Reemplazar o complementar la senoide fija (`185/230 Hz`) por ruido filtrado pasa-banda modulado suavemente alrededor de la resonancia guía-cabezal.
- **AM de contacto dependiente de longitud de onda:** Aplicar la modulación de amplitud principalmente sobre HF (un pequeño *highshelf* dinámico o *tilt*) en vez de una ganancia plana en todo el espectro.
- ***Crosstalk* sutil dependiente de geometría (`trackWidthMm` / *guard band*):** Específico por formato (2" 24T > 2" 16T > ¼" 2T > ½" 2T) y sensible a baja frecuencia, con control opcional `0..100%` o implícito muy sutil.
- **Micro-desfase de azimut (estático y sutil):** Ajuste opcional de ±arcmin (no desgaste) para aportar anchura/coherencia analógica de fase entre L y R.
- **Desacoplo de ruido de modulación respecto al siseo estático:** Usar una fuente PRNG filtrada independiente para `modHiss` (evitando reutilizar `ch.hissLpState`).

---

## 13. Comparación de Diferencias Sonoras y Redundancias

| Opción | ¿Aporta diferencia sonora real frente a lo existente? | Riesgo de redundancia |
|---|---|---|
| **Ampex ATR-102 (½" 2T)** | **Sí (alta):** transporte sin *pinch roller*, graves planos profundos, gran apertura y estabilidad | Bajo (complementa a A80 RC en *mastering*) |
| **MCI JH-24 (2" 16/24T)** | **Sí (alta):** *transformerless* rápido y abierto frente a Studer con transformadores | Bajo |
| **Ampex 351 (¼" válvula, 7.5/15 ips)** | **Sí (muy alta):** saturación valvulada + techo HF `15 kHz` + carácter vintage | Nulo |
| **Studer A800 (2" 24T)** | **Moderada-Alta:** más grueso/pegamento que A827 (si se modela su transformador y *head bump* mayor) | Medio (si no se separa etapa de transformador respecto a A827) |
| **Otari MTR-90 (2" 24T)** | **Moderada:** similar en rol a MCI JH-24 (*transformerless* + *pinch-rollerless*) | Medio-Alto frente a MCI JH-24 |
| **Scotch 250 (+6, baja retentividad)** | **Sí (alta):** menor `Brs` (`1200 G`) + mayor `Hc` (`380 Oe`) = compresión de medios única | Bajo |
| **BASF/RTM SM468 (+3, archivo)** | **Sí (alta):** llena el hueco **+3 dB** (menor flujo, más compresión temprana) | Bajo |
| **Velocidad 7.5 ips** | **Sí (muy alta):** cambio drástico de *head bump*, techo HF y *feel* | Nulo |
| **BASF/RTM SM911 (+6)** | Baja-Moderada | **Alto** frente a FG456 (320 Oe / 1450 G vs 320 Oe / 1500 G) |
| **BASF/RTM SM900 (+9)** | Baja-Moderada | **Alto** frente a FG9 (370 Oe / 1540 G vs 370 Oe / 1600 G) |
| **Quantegy 499 (+9)** | Baja | **Alto** frente a FG9 (ambas +9 dB / 520 nWb/m / 1600 G) |

---

## 14. Recomendación de Ampliación Ordenada por Valor Técnico y Sonoro

### Fase 0 — Correcciones de fidelidad base (ANTES de añadir modelos nuevos)
*(Propuesta únicamente — NO implementada en esta auditoría)*
1. **Recalibrar 3% THD FG456 vs. FG9 y corregir el barrido de `ReelTapeMachinesProcessor.test.ts`** (arrancar desde `-6 dB`, no `+2 dB`), ajustando el diferencial real a `~+5.2 dB` y elevando el headroom nominal de `FG456` si se desea alinear a su clase `+6 dB`.
2. **Separar `H2` (electrónica/asimetría) de `H3` (cinta AC-biased)** para que la cinta realice compresión impar (H3) dominante en vez de `H2/H3 = 20.1` a `-20 VU`.
3. **Corregir *bilinear cramping* / falta de compensación HF en A827 @ 15 ips** (evaluar `gapSpacingLpf` y `reproElecLpf` a frecuencia sobremuestreada o compensación de alineación REC para respetar `±2 dB` hasta 18–20 kHz cuando esté calibrada).
4. **Corregir documentación EQ (`IEC2/AES` @ 30 ips vs. `NAB` @ 15 ips)** y desacoplar `modHiss` de `ch.hissLpState` + corregir inversión de ruido RMS 15 vs. 30 ips.
5. **Añadir modelo dedicado de transformador** para diferenciar A80 RC (y futuras A800/ATR-102/351) frente a arquitecturas *transformerless* (MCI JH-24).

### Fase 1 — Ampliaciones **bien documentadas** (prioridad máxima, máximo valor y mínima redundancia)
1. **Máquinas:**
   - **#1 Ampex ATR-102 (½" 2T):** Complemento ideal de *mastering* junto a Studer A80 RC.
   - **#2 MCI JH-24 (2" 16/24T):** Alternativa americana *transformerless* claramente opuesta a Studer.
   - **#3 Ampex 351 (¼" válvula, 7.5 / 15 ips):** Máximo contraste tonal (válvulas + transformadores + formato vintage).
   - **#4 Studer A800 MkIII (2" 24T):** Solo una vez exista etapa de transformador separada respecto a A827.
2. **Formulaciones de cinta:**
   - **#1 RTM / BASF SM468 (+3 dB):** Llena el nivel de compresión temprana (+3 dB) con especificaciones oficiales claras.
   - **#2 3M / Scotch 250 (+6 dB, baja retentividad 1200 G):** Diferencia magnética real frente a 456/GP9.
3. **Calibraciones / opciones:**
   - Separación limpia **NAB (15)** / **CCIR-IEC1 (15)** / **AES-IEC2 (30)** y presets de flujo (`185 / 250 / 320 / 355 / 520 nWb/m`).
   - Velocidad **7.5 ips** (cuando se añadan máquinas que la soporten).
   - Balística VU real ANSI C16.5 / IEC 60268-17 (2.º orden, `300 ms`, `~1–1.5%` *overshoot*) como opción o ajuste del modo `MID`/`SLOW`.
   - *Scrape flutter* estocástico de banda estrecha + AM dependiente de frecuencia/longitud de onda.

### Fase 2 — Opciones que **requieren más investigación** antes de modelar
- **Ampex 406 (+3 dB):** Faltan hojas oficiales verificadas de `3% THD` / `MOL` a 15 ips para distinguirla cuantitativamente de SM468.
- **3M / Scotch 996 (+9 dB):** Existen discrepancias de unidades en literatura secundaria web; requiere datasheet original 3M antes de fijar parámetros magnéticos.
- **Telefunken M15A y Ampex AG-440 (B/C):** Requieren documentación específica de cabezales/transformadores y variantes de velocidad para evitar extrapolaciones.
- **Quantegy 499 / RTM SM911 / RTM SM900:** Documentadas, pero pospuestas por **alta redundancia sonora** frente a FG456 y FG9 mientras no exista un modelo de histéresis B-H más fino que capture diferencias sutiles de rodilla.

---

## Nota de Seguimiento — Remediación Física (Fase 0) Implementada

*(Los hallazgos y mediciones anteriores se conservan íntegros como registro histórico de la auditoría READ-ONLY.)*

Las deficiencias principales de la **Fase 0** fueron corregidas y verificadas cuantitativamente en `docs/CASE_REEL_TAPE_MACHINES_FIDELITY_REMEDIATION.md`:

- **FG456 / FG9 3% THD:** `FG456` pasó de `+0.76 dB` a `+10.09 dB` rel. 0 VU y el margen hacia `FG9` (`+15.31 dB`) pasó de `+6.70 dB` a **`+5.22 dB`** (con prueba corregida barriendo desde `-6.0 dB`).
- **H2 / H3:** Dominancia impar AC-biased restaurada (`H2/H3 = 0.13` FG456 / `0.06` FG9 al 3% THD; antes `1.83` / `1.11`).
- **Bilinear cramping / HF:** Filtros `MatchedLowpass2Pole` (Vicanek) y `recAlignZero` redujeron la brecha 48 vs. 96 kHz @ 20 kHz en A827 15 ips de `8.86 dB` a **`2.08 dB`** (`-22.52` → `-8.96 dB` @ 48 kHz).
- **Estándares EQ:** Separación correcta de `NAB` (`3180/50 µs`), `CCIR_IEC1` (`∞/35 µs`) y `AES_IEC2` (`∞/17.5 µs` @ 30 ips), con inverso algebraico exacto (`0.000000 dB`) y diferencia real `+2.53 dB` @ 10 kHz.
- **Transformadores:** `ReelTapeTransformerStage` dedicado (A827: entrada únicamente / salida `null`; A80 RC: entrada y salida).
- **Ruido de modulación:** Generador PRNG y filtro desacoplados (`r = 0.01289`) y normalización RMS de 30 ips por debajo de 15 ips (`-1.00` a `-1.13 dB`).
- **Pendientes explícitos (no implementados en Fase 0):** Mapeo exacto `nWb/m → NOMINAL_0VU_INTERNAL`, curvas B-H directas de cintas y transformadores físicos, curva exacta en banco de A827 15 ips, balística VU ANSI C16.5 de 2.º orden, y *scrape flutter* estocástico / AM dependiente de longitud de onda.

