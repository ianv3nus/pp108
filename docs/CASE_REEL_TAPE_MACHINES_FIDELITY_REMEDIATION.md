# C.A.S.E. — CASE REEL TAPE MACHINES: Remediación de Fidelidad Física (Fase Previa a la Ampliación)

**Alcance:** Remediación exclusiva de `case-reel-tape` (`src/dsp/effects/ReelTapeMachinesProcessor.ts`, descripción textual en `src/dsp/effects/UniversalProcessorDescriptors.ts` y pruebas en `src/tests/dsp/ReelTapeMachinesProcessor.test.ts`).  
**Documento de referencia:** `docs/CASE_REEL_TAPE_MACHINES_FIDELITY_AND_EXPANSION_AUDIT.md`.  
**No incluido (respetando restricciones):** No se añadieron máquinas (ATR-102, JH-24, Ampex 351, A800), formulaciones (SM468, Scotch 250) ni velocidad 7.5 ips. No se modificó ningún otro efecto, ROM, `ReelTapeGroupManager`, contrato de parámetros ni UI.

---

## 1. Resumen Antes vs. Después (Mediciones Cuantitativas Reales)

| Métrica | Antes (Auditoría) | Después (Remediación) | Estado |
|---|---|---|---|
| **FG456 @ 3% THD (A827, 15 ips, NRM, 1 kHz)** | **`+0.76 dB`** rel. 0 VU (prematuro) | **`+10.09 dB`** rel. 0 VU *(coherente con `+12.3 dB` @ 185 nWb/m desplazado a 250 nWb/m = 0 VU)* | `APPROXIMATION` *(mapeo exacto `nWb/m → 0 VU` sigue `PENDING`)* |
| **FG9 @ 3% THD (A827, 15 ips, NRM, 1 kHz)** | `+7.46 dB` rel. 0 VU | **`+15.31 dB`** rel. 0 VU | `APPROXIMATION` |
| **Margen `Δin` FG456 → FG9 (15 ips NRM)** | `+6.70 dB` *(enmascarado por test ≥ +2 dB)* | **`+5.22 dB`** *(A827 30 ips: `+5.16 dB`; A80 15 ips: `+5.23 dB`; A80 30 ips: `+5.15 dB`)* | `VERIFIED` objetivo / `APPROXIMATION` curva |
| **Balance `H2 / H3` al 3% THD (A827 15 ips NRM)** | FG456 **`1.83`** (`H2 > H3`) / FG9 **`1.11`** | FG456 **`0.13`** (`H2=0.37%`, `H3=2.98%`) / FG9 **`0.06`** (`H2=0.19%`, `H3=2.99%`) | `APPROXIMATION` *(consistente con polarización AC simétrica)* |
| **Balance `H2 / H3` @ -20 VU (FG456)** | **`20.12`** (`THD = 0.263%`) | **`3.77`** (`THD = 0.015%`, `H2 = 0.015%`, `H3 = 0.004%`) | `APPROXIMATION` |
| **A827 15 ips FG456 @ 16 kHz (48 / 96 kHz)** | `-8.24 dB` / `-7.96 dB` | **`-4.34 dB`** / **`-3.73 dB`** *(44.1 kHz: `-4.71 dB`)* | `APPROXIMATION` |
| **A827 15 ips FG456 @ 20 kHz (48 / 96 kHz)** | **`-22.52 dB`** / **`-13.65 dB`** *(brecha 8.86 dB)* | **`-8.96 dB`** / **`-6.88 dB`** *(brecha **2.08 dB**; +13.56 dB mejor @ 48 kHz)* | `APPROXIMATION` *(curva exacta banco A827 `PENDING`)* |
| **A80 RC 15 ips FG456 @ 16 kHz (48 kHz)** | `-2.04 dB` | **`-1.83 dB`** *(96 kHz: `-1.53 dB`; 44.1 kHz: `-2.21 dB`)* | `APPROXIMATION` |
| **Error ida/vuelta `recEq + reproEq` (NAB)** | Shelf genérico acotado (`1.5–2.85 dB`) | **`0.000000 dB`** exacto de 20 Hz a 20 kHz en 44.1 / 48 / 96 kHz | `VERIFIED` |
| **Pre-énfasis HF @ 10 kHz (NAB vs. CCIR-IEC1)** | `2.85` vs `2.35 dB` (`Δ ≈ 0.5 dB`) | **`+10.16 dB`** vs **`+7.63 dB`** (`Δ = +2.53 dB`, estándar `~2.5 dB`) | `VERIFIED` |
| **Convención EQ 30 ips** | Etiquetada `"NAB 3180µs / 17.5µs"` | Resuelve correctamente a **`AES_IEC2` (`∞ / 17.5 µs`)** | `VERIFIED` |
| **Etapa de transformador dedicada** | Ausente (mezclada en `fastTanh` de cinta) | `ReelTapeTransformerStage` independiente: **A827 IN only / OUT `null`**, **A80 RC IN+OUT** | `VERIFIED` arq. / `APPROXIMATION` B-H |
| **Correlación Hiss estático vs. Ruido modulación** | Compartían `ch.hissLpState` (`r ≈ 1.0`) | **`r = 0.01289`** (PRNG y filtro independientes) | `VERIFIED` |
| **Ruido RMS 15 → 30 ips (NR = 0 dB, A827 FG456)** | `-85.43` → `-84.13 dBFS` (**`+1.30 dB` más ruido**) | `-87.60` → **`-88.60 dBFS`** (**`-1.00 dB` menos ruido**) | `APPROXIMATION` |
| **Alias 10 kHz @ +12 VU (bin 8 kHz)** | `-93.6 dBc` | **`-96.4 dBc`** | `VERIFIED` |
| **Pruebas automatizadas** | Loop ciego desde `+2.0 dB` | **`14/14 PASS`** (bisección desde `-6.0 dB` + 5 pruebas nuevas `H`) | `VERIFIED` |

---

## 2. Problemas Originales, Causas y Cambios Realizados

### 2.1 Saturación prematura de FG456 y margen FG456 → FG9
- **Causa:** Dos factores combinados:
  1. `coreAsymBias = tape.asymRemanence + mach.electronicsEvenBias` (`0.082 + 0.048 = 0.130` en A827 + FG456) inyectaba una fuerte distorsión cuadrática `H2` proporcional a `|x|` desde pequeña señal, llevando el THD total a 3% en apenas `+0.76 dB`.
  2. La razón `refSaturationScale` (`4.75 / 2.08 = +7.17 dB`) superaba el diferencial publicado (`~+5.2 dB`), enmascarado porque `ReelTapeMachinesProcessor.test.ts` iniciaba su búsqueda en `relDb = 2.0`.
- **Cambio:**
  - Se retiró `electronicsEvenBias` del núcleo magnético (movido a la etapa dedicada de transformador).
  - Se redujo `asymRemanence` a una asimetría residual de polarización AC físicamente realista (`0.014` FG456 / `0.007` FG9).
  - Se recalibraron `refSaturationScale` a **`3.85` (FG456)** y **`8.54` (FG9)** sin compensaciones de volumen artificiales.
  - Se amplió la prueba a bisección desde **`-6.0 dB`** a `+24.0 dB`.
- **Resultado:** `FG456` alcanza 3% THD a **`+10.09 dB`** y `FG9` a **`+15.31 dB`** en A827 / 15 ips / Normal (`Δ = +5.22 dB`, y `+5.15..+5.23 dB` en todas las combinaciones máquina/velocidad).
- **Matiz físico verificado (30 ips vs. 15 ips @ 1 kHz):** A 30 ips, el punto 3% THD a 1 kHz mide `~0.7 dB` por debajo de 15 ips (`+9.37` vs `+10.09 dB`) porque `AES-IEC2` (`17.5 µs`, `9.1 kHz`) atenúa **menos** el 3.er armónico (`3 kHz`) en reproducción que `NAB` (`50 µs`, `3.18 kHz`).

### 2.2 Dominancia excesiva de H2 vs. H3
- **Causa:** Misma mezcla de asimetría fija de electrónica y cinta dentro de la única `fastTanh`.
- **Cambio:** Separación estructural entre la **curva magnética impar dominante (AC-biased)** y la **etapa independiente de transformador** (`ReelTapeTransformerStage`).
- **Resultado:** Al 3% THD, **`H3` domina claramente** (`FG456: H3=2.98% vs H2=0.37%`; `FG9: H3=2.99% vs H2=0.19%`). En la prueba de IMD de dos tonos (`60 Hz + 7 kHz`), **`IMD3 (7120 Hz)` supera limpiamente a `IMD2 (7060 Hz)`**.

### 2.3 Caída excesiva de agudos y *bilinear cramping* (44.1 / 48 / 96 kHz)
- **Causa:** `gapSpacingLpf` (`14.1 kHz`) y `reproElecLpf` (`20.5 kHz`) usaban transformada bilineal estándar (`BiquadFilter`) a 1× tasa base sin compensación de alineación REC HF.
- **Cambio:**
  - Se implementó `MatchedLowpass2Pole` (discretización cerrada tipo Vicanek que preserva la magnitud analógica en DC, frecuencia interior y Nyquist sin forzar un cero artificial en `fs/2`, **cero oversampling adicional**). Se acotó `fcPole <= 0.44 * fs` para eliminar el abombamiento en banda media para cortes súper-Nyquist (`26–44 kHz`).
  - Se añadió un filtro `recAlignZero` + `recAlignHf` que modela el trimmer de alineación HF de grabación de los magnetófonos Studer (`15 kHz` A827 / `21 kHz` A80 RC a 15 ips; `1.85×` a 30 ips).
- **Resultado:** En A827 15 ips FG456 @ 20 kHz, la caída pasó de **`-22.52 dB` a `-8.96 dB` @ 48 kHz**, y la brecha 48 vs. 96 kHz bajó de **`8.86 dB` a `2.08 dB`**. A 16 kHz la diferencia entre 48 y 96 kHz es **`0.61 dB`** (`-4.34` vs `-3.73 dB`), manteniendo `30 ips > 15 ips (+3.89 dB)`, `A80 RC > A827 (+3.36 dB @ 18 kHz)` y `Bias LOW > NORMAL > HIGH`.

### 2.4 Estándares de ecualización (`NAB`, `CCIR-IEC1`, `AES-IEC2`)
- **Causa:** Curvas shelving genéricas pequeñas (`1.5–2.85 dB`) y etiquetado impropio `"NAB (3180 µs / 17.5 µs @ 30 ips)"`.
- **Cambio:**
  - Nuevas exportaciones `REEL_TAPE_EQ_STANDARDS`, `ReelTapeEqStandardId` y `resolveReelTapeEqStandard(speedIps, calType)`:
    - `15 ips + NAB` → **`NAB` (`3180 µs / 50 µs`)**.
    - `15 ips + CCIR` → **`CCIR_IEC1` (`∞ / 35 µs`)**.
    - `30 ips` → **`AES_IEC2` (`∞ / 17.5 µs`)** (sin realce LF ficticio).
  - Implementación mediante `MatchedShelf1Pole` con **inverso algebraico exacto (`setInverseOf`)** en reproducción (`b0_inv = 1/b0`, `b1_inv = a1/b0`, `a1_inv = b1/b0`).
- **Resultado:** Cancelación exacta **`0.000000 dB`** en señal pequeña en 44.1 / 48 / 96 kHz y diferencia real **`+2.53 dB` @ 10 kHz** entre NAB (`+10.16 dB`) y CCIR-IEC1 (`+7.63 dB`). En excitación caliente @ 3500 Hz, NAB genera mayor THD (`2.174%` vs `1.897%`).

### 2.5 Etapa dedicada de transformador (`ReelTapeTransformerStage`)
- **Respaldo técnico:** Documentación de servicio Studer:
  - **Studer A827:** Entrada acoplada por transformador; **salida balanceada electrónicamente SIN transformador**.
  - **Studer A80 RC-2-1/2":** **Entrada Y salida acopladas por transformador**.
- **Cambio:** Clase `ReelTapeTransformerStage` independiente del núcleo magnético: HPF de acoplamiento, shelf sutil de calidez de hierro, integrador de flujo Faraday de 1 polo (satura LF más que HF) con saturación impar dominante + asimetría residual propia (`0.008–0.011`) y LPF de devanado `MatchedLowpass2Pole`. `A827.outputTransformer = null`.
- **Resultado aislado (@ `+12 VU`):**
  - `A827 IN`: `50 Hz THD = 0.185%` (`H3 = 0.173%`, `H2 = 0.066%`) | `1 kHz THD = 0.006%`.
  - `A827 OUT`: **`null` (sin transformador ficticio)**.
  - `A80 RC IN`: `50 Hz THD = 0.339%` | `1 kHz THD = 0.005%`.
  - `A80 RC OUT`: `50 Hz THD = 0.351%` | `1 kHz THD = 0.004%`.

### 2.6 Desacoplo del ruido de modulación y normalización 15 / 30 ips
- **Causa:** `modHiss` reutilizaba `ch.hissLpState` (mismo PRNG y filtro que el siseo estático); además, al abrir `hissCornerHz` de `8.8` a `11.5 kHz` a 30 ips sin compensación de potencia en banda de reproducción, 30 ips resultaba más ruidosa que 15 ips.
- **Cambio:** Tres generadores PRNG y filtros estrictamente independientes (`elecPrngState` + Paul Kellet, `hissPrngState` + `hissLpState`, `modPrngState` + `modNoiseLpState`), máscara diagnóstica `setNoiseIsolationMask`, y normalización RMS de `15/30 ips` referenciada a salida de reproducción.
- **Resultado:** Correlación hiss vs. modulación **`r = 0.01289`**; **`30 ips` mide `0.99–1.13 dB` más silenciosa** que `15 ips` en todas las combinaciones máquina/cinta.

### 2.7 Separación conceptual REC / PLAY
- `processChannelPipeline()` se dividió explícitamente en `processRecordPass(ch, sampleIn)` y `processReproPass(ch, tapeSig, channelPhaseOffsetRad)`, preservando el funcionamiento síncrono en tiempo real y dejando limpia la frontera arquitectónica para futuras extensiones.

---

## 3. Impacto sobre CPU y Rendimiento

- **Sobremuestreo:** Se mantuvo **exactamente** el mismo esquema 4x FIR *halfband* (`177` muestras de latencia @ 48 kHz; `169` en 2x). **NO** se añadió sobremuestreo extra para los filtros de EQ, transformadores ni pérdidas de cabezal.
- **Benchmark medido** (`A80 RC` doble transformador, 4x OS, 10 s estéreo @ 48 kHz en Node/TSX): **`981.4 ms` (`9.81%` de 1 núcleo CPU)**, cero asignaciones en el bucle de audio.
- *(Nota: en C.A.S.E. el procesamiento corre en AudioWorklet nativo V8 JIT; se preservó el diseño zero-allocation y el cacheado de coeficientes en `configure()`.)*

---

## 4. Validación y Estado por Requisito

Ejecución verificada de `src/tests/dsp/ReelTapeMachinesProcessor.test.ts` (**14/14 PASS**), `compile_applet` (OK) y `lint_applet` (`tsc --noEmit` OK):

| Área | Estado | Pendientes honestos |
|---|---|---|
| Saturación FG456 / FG9 y margen `~+5.2 dB` | `APPROXIMATION` (`Δ` `VERIFIED`) | Mapeo oficial `nWb/m → NOMINAL_0VU_INTERNAL` |
| H2 / H3 y dominancia impar AC-biased | `APPROXIMATION` | Curvas B-H directas en hardware físico |
| *Bilinear cramping* 44.1 / 48 / 96 kHz y HF | `APPROXIMATION` | Curva exacta ±2 dB @ 20 kHz medida en banco A827 físico |
| Estándares `NAB` / `CCIR-IEC1` / `AES-IEC2` | `VERIFIED` | N/A (inverso exacto `0.000000 dB`) |
| Transformador dedicado (A827 IN / A80 RC IN+OUT) | `VERIFIED` arq. / `APPROXIMATION` B-H | Caracterización en banco de transformadores Studer reales |
| Ruido de modulación desacoplado y 15/30 ips | `VERIFIED` desacoplo / `APPROXIMATION` nivel | Scrape flutter estocástico y AM dependiente de `λ` (pospuestos a ampliación) |
| Paridad online/offline y estabilidad sin desgaste | `VERIFIED` | N/A (`maxDiff < 1e-6`) |
| Balística VU ANSI C16.5 (2.º orden, 300 ms) | `PENDING` | No tocada en esta fase para no alterar comportamiento visual actual |

---

## 5. Confirmación de Integridad del Sistema

- **NO** se añadieron máquinas ni formulaciones nuevas.
- **NO** se añadió 7.5 ips ni envejecimiento/desgaste/estiramiento/desmagnetización.
- **NO** se modificó ningún otro efecto universal, ninguna ROM de C.A.S.E., `ReelTapeGroupManager.ts`, `ReelTapeMachinesEditor.tsx` ni `UniversalProcessorCatalog.ts`.
- `compile_applet` y `lint_applet` (`tsc --noEmit`) completaron sin errores.
