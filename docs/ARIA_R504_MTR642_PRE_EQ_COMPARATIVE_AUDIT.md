# C.A.S.E. — Auditoría Técnica Comparativa de Preamplificadores y Ecualización
## ARIA STUDIOTRACK IIII R504 (1984) + MTR 6-4-2 (1984)
### Investigación de fidelidad histórica, implementación DSP y separación de identidades

> **Alcance estricto:** Auditoría técnica **exclusivamente de lectura**. **No se ha modificado código fuente, DSP, parámetros, configuraciones, routing, sesiones, documentación previa ni pruebas.**
>
> **Estado de documentación primaria:** Ambos equipos se mantienen en `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL` (sin esquema eléctrico, BOM ni mediciones en banco examinadas).
>
> **Taxonomía obligatoria aplicada (sin mezclar etiquetas por celda):**
> - `VERIFIED_CONTEMPORARY` — Dato respaldado por prensa técnica o documentación contemporánea (1984–1986) auditada en las fuentes base del repositorio.
> - `VERIFIED_IMPLEMENTATION` — Hecho comprobado directamente en el código fuente o mediante medición ejecutada sobre el DSP en esta auditoría.
> - `APPROXIMATION` — Parámetro operativo o curva matemática implementada a falta de dato físico medido/publicado.
> - `INFERRED` — Deducción técnica derivada de norma física o arquitectura confirmada (no medición directa de fábrica).
> - `PENDING` — Dato físico/esquemático no localizado o pendiente de medición en laboratorio.
> - `DEFECT` — Defecto verificable en implementación DSP, integración, cableado UI↔DSP, persistencia o etiquetado.
> - `NOT_APPLICABLE` — Bloque, parámetro o característica inexistente en la unidad correspondiente.

---

## 1. Resumen ejecutivo

La auditoría comparativa directa entre la documentación contemporánea del repositorio y el código DSP efectivo en C.A.S.E. (tras las correcciones de integración de `ARIA_R504_PRE_EQ_INTEGRATION_CORRECTIONS.md`) arroja un diagnóstico claro y diferenciado para las tres etapas evaluadas:

| Etapa | Identidad separada | Fidelidad histórica verificable | Estado operativo DSP | Veredicto resumido |
| :--- | :---: | :--- | :--- | :--- |
| **`PRE R504`** (`PreampAriaR504`) | **Sí** (aislado de MTR 6-4-2 y de otras máquinas) | **Parcial:** solo `MIC` de baja impedancia (`VERIFIED_CONTEMPORARY`), ausencia de LED `OVERLOAD` y existencia de entradas `MIC`/`LINE` + control `INPUT` | Mayormente `APPROXIMATION` / `PENDING`; `setInputMode()` y `trimDb = 0 dB` ya cableados | **Parcialmente representado con defectos concretos:** ruido 100 % correlacionado (`r = +1.000000`), `extSourceScale = 1.85` sin enforcement de `LINE IN` en emparejamiento con MTR 6-4-2, e identidad DSP interna nula entre `MIC` y `LINE`. |
| **`PRE MTR`** (`PreampMtr642`) | **Sí** (aislado de R504, MM30 y otras consolas) | **Parcial:** jack `50 kΩ` y atenuación `LINE -30 dB` en CH 1–2 (`VERIFIED_CONTEMPORARY`), carácter cualitativo de ruido/headroom | Funcionalmente operativo con aproximaciones (`42 dB`, `knee = 1.35`, ruido) | **Representado con aproximaciones y defectos concretos:** ruido 100 % correlacionado entre los 6 canales (`r = +1.000000`, además reiniciado en `reset()`), penalización de **+10.63 dB** de ruido en CH 1–2 `LINE` a ganancia unitaria (`gainDb = 30`), paso de `tape-return` por `PRE` mientras `TAPE CUE` toma señal cruda, y fuga de ruido en la cola de render offline al emparejarse con R504. |
| **`EQ MTR`** (`EqMtr642`) | **Sí** (exclusivo de MTR 6-4-2; jamás atribuido al R504) | **Alta en frecuencias (`80 Hz / 2 kHz / 12 kHz`) y rango aproximado (`±15–18 dB`)**; topología/Q reales `PENDING` | Cascada RBJ biquad (`lowshelf`, `peaking`, `highshelf`) con `Q = 0.65` (`APPROXIMATION`) | **Bien alineado cualitativamente pero con defectos de estado y etiquetado:** la respuesta en magnitud/fase es simétrica (`0.0000 dB`) y ancha (`2.013 octavas` en MID), pero desactivar el EQ (`active = false`) **no limpia `z1/z2`** y produce un transitorio espurio medido de **`+3.432356`** al reactivar; además `gainRangeDb = 18` está etiquetado `'VERIFIED'` sin matizar el rango publicado `±15–18 dB`. |

**Conclusión de separación arquitectónica:** **NO existe contaminación cruzada** entre las identidades de ambas unidades. El R504 no posee EQ convencional por canal (`topology: 'none'`, `hasEq: false`), no hereda `50 kΩ` ni el pad `-30 dB` de la MTR 6-4-2, conserva inmutable el cabezal `aria-r504-head`, separa su EQ de cinta `70 µs` en `MagneticTapeStage` y separa `Aria NR` en `src/dsp/noise-reduction/AriaNR.ts`.

**Hallazgos nuevos críticos detectados en esta auditoría:**
1. **`muteOfflineTailSources()` (`AudioEngineOfflineMixdownService.ts:548-572`)** silencia únicamente `outputLevel = 0` del R504 cuando está emparejado con MTR 6-4-2, dejando los 6 `PreampMtr642` activos y correlacionados. Esto genera un piso de ruido residual de **`3.5259e-4` RMS (`-69.05 dBFS`, pico `6.1093e-4`)** tras el escalado `×2.5`, muy por encima del umbral de recorte de cola `silenceThresh = 0.000125` (`-78 dBFS`).
2. **`EqMtr642` (`EqMtr642.ts:63,80-83`)** congela sin limpiar los registros `z1/z2` al pasar a `active = false`, causando un salto transitorio de **`+3.432356`** en la primera muestra tras reactivarse con `+0.02 dB`.
3. **`processAriaR504WithMtr642Sample()` (`MixerConnectionProfiles.ts:209-214`)** rutea `MTR TAPE LINE OUT 1..4 → ARIA R504 LINE IN 1..4` sin forzar `inputSource = 'line'`, por lo que cambiar un canal del R504 a `mic` aplica **`+5.342 dB` (`1.85×`)** a una señal de línea proveniente de la MTR.
4. **`Mtr642MixerView.tsx:260-276` vs. `Mtr642MixerUnit.ts:285-291`:** en CH 3–6, el knob `AUX 1` controla `tapeCueLevel` (monitorización estéreo `cueL/cueR`) y no `aux1Send`, que permanece en `0` sin control en UI, impidiendo enviar `TAPE CUE` a `AUX 1 OUT` / `PHONES AUX 1` desde la interfaz.

---

## 2. Arquitectura real de cada unidad

### 2.1 ARIA STUDIOTRACK IIII R504 (1984)

Grabador rack multipista de 4 pistas sobre Compact Cassette (`3¾ ips` / `9.525 cm/s`, pitch `±10 %`, CrO₂ / Type II `70 µs`).

- **Cadena real implementada por canal (`src/machines/ariaR504/AriaR504System.ts`):**
  - **En `REC` (líneas 655–709):**
    `inputs.chIn[i]` → `× extSourceScale` (`1.85` en `mic`, `1.0` en `line`) → `PreampAriaR504.processSample(x, true)` → `× levelToGain(ch.inputLevel)` *(post-PRE)* → suma opcional de `bounceBus` (`SEND`) → loop individual RCA `U-Joint` (`UniversalDspProcessorInstance`) → `AriaNREncoder` → `MagneticTapeStage.processRecordSample` (`70 µs`, `hfSplitterHz = 13000 Hz`) → `AriaR504RecordHeadStage` → `SparseTapeMedium` (con `eraseResidualDb = -68 dB`).
  - **En `PLAY` / `SEND` (líneas 612–650):**
    `SparseTapeMedium` (`cubicHermiteRead`) → diafonía adyacente (`-50 dB`) → `AriaR504PlaybackHeadStage` → `MagneticTapeStage.processPlaybackSample` (`70 µs`) → `AriaNRDecoder` → loop individual RCA `U-Joint` → `× levelToGain(ch.outputLevel)` → `lineOut[i]`, `VU`, `chMonitorSignals[i]`, y (`PLAY`) `mixL/R` con paneo de potencia constante o (`SEND`) `bounceBus` mono centrado.
- **Lo que el R504 NO tiene (preservado fielmente):**
  - **NO tiene EQ convencional por canal** (`ARIA_R504_HARDWARE_CONFIG.equalizer.topology === 'none'`, `controls.hasEq === false`).
  - **NO tiene LED `OVERLOAD` por canal** (`hasOverloadLed === false`).
  - **NO comparte** `PreampMtr642`, `EqMtr642`, `50 kΩ` ni el pad `-30 dB` de la MTR 6-4-2.
- **Sistemas independientes de la ecualización de canal:**
  - `70 µs` CrO₂ / Type II reside exclusivamente en `MagneticTapeStage` (`AriaR504System.ts:209-215, 274-280`).
  - `Aria NR` reside exclusivamente en `src/dsp/noise-reduction/AriaNR.ts` (sin bypass y sin estar embebido en el cabezal).
  - El cabezal `aria-r504-head` (`AriaR504HeadStage.ts`) permanece congelado (`deepFreeze`) y exclusivo.

### 2.2 MTR 6-4-2 (1984)

Mezcladora externa independiente británica (MTR Ltd.), arquitectura `6 entradas → 4 grupos → 2 buses estéreo`, revisión original de **1984** (separada de la `Series 2` de febrero de 1986).

- **Cadena real implementada por canal (`src/machines/mtr642/Mtr642MixerUnit.ts:260-310`):**
  - **Fuente:** CH 1–2 (`i = 0, 1`) leen `inputs.channelInputs[i]` (`line` con pad `-30 dB` o `mic` sin pad). CH 3–6 (`i = 2..5`) leen `inputs.tapeReturns[i - 2]` cuando `inputSource === 'tape-return'`, o `inputs.channelInputs[i]` cuando `inputSource === 'mic'`.
  - **PRE (`PreampMtr642`):** `× linePadLinear` (`-30 dB` solo CH 1–2 en `line`) → `× linearGain` (`0..42 dB`) → `+ noise` → `tanh(driven / 1.35) * 1.35` (si `|driven| >= 0.001`).
  - **INSERTS:** 6 slots TRS confirmados por prensa contemporánea (*HSR* jun. 1984 + dic. 1986), mantenidos estrictamente deshabilitados y fuera del flujo DSP (`insertStatus = 'PENDING'`).
  - **EQ (`EqMtr642`):** `lowshelf (80 Hz)` → `peaking (2 kHz)` → `highshelf (12 kHz)` en serie (`Q = 0.65`, `±18 dB`).
  - **Medición `PPI`:** LED rojo post-EQ / pre-fader, umbral `NOMINAL_0VU_INTERNAL * 2.5 = 0.25` (`~+7.96 dB` sobre `0 VU`).
  - **`AUX 1`:** CH 1–2 con selector `PRE` (`eqOut`) / `POST` (`postFader`) × `fader105mmToGain(aux1Send)`; CH 3–6 con `TAPE CUE` tomado **directamente de `inputs.tapeReturns[i - 2]`** (pre-PRE, pre-EQ, pre-fader) × `tapeCueLevel` hacia `cueL/cueR` (`monitorPan`), y multiplicado además por `aux1Send` hacia `aux1Out`/`phonesAux1Out`.
  - **Fader (`105 mm`):** `fader105mmToGain(c) = pow(c / 0.75, 1.7)` (`0` si `c <= 0.002`).
  - **`AUX 2`:** fijo post-fader mono × `aux2Send`, con retorno `AUX 2 RETURN` asignable a `GROUP 1/2`, `GROUP 3/4` y/o `STEREO MIX`.
  - **Asignación:** `assignGroup12`, `assignGroup34` y `assignStereoMix` operan como **tres booleanos independientes** (ver defecto de fidelidad frente a *OTT* mayo 1985 en §5/§9).
  - **Monitorización:** switch `monitorPlayback2Track` alterna `finalStL/R + cueL/R` vs. `twoTrackInL/R` en `monitorOutL/R` y `phonesOutL/R`.

---

## 3. Auditoría del PRE R504 (`PreampAriaR504`)

Evaluación punto por punto de los 10 criterios solicitados sobre `src/dsp/preamps/PreampAriaR504.ts`, `src/machines/ariaR504/AriaR504System.ts`, `src/machines/ariaR504/AriaR504Config.ts`, `src/dsp/tape/TapeCoreKernel.ts`, `src/engine/AudioEngine.ts` y `src/engine/AudioEngineOfflineMixdownService.ts`:

1. **Separación funcional `MIC` y `LINE`:**
   - Metadatos correctamente separados tras la corrección previa: `micInputImpedanceClass = 'low-z'` (`VERIFIED_CONTEMPORARY`), `micInputImpedanceOhms = null` (`PENDING`), `lineInputImpedanceOhms = null` (`PENDING`).
   - En el **DSP interno** de `PreampAriaR504.processSample()`, `MIC` y `LINE` producen salida **idéntica bit a bit** (`maxAbsDiff = 0` medido sobre 10 000 muestras a 1 kHz / 0.25 pico). La única diferencia audible es `extSourceScale` en `AriaR504System.ts:663`.
2. **Estado independiente de `MIC`/`LINE` por canal:**
   - Correcto. `AriaR504System` instancia 4 objetos independientes `PreampAriaR504`, llama a `preamps[i].setInputMode(chState.inputSource === 'mic' ? 'mic' : 'line')` en `applyState()` (línea 270) y expone `setChannelInputSource()` (líneas 291–295).
3. **Correspondencia entre controles de sesión y parámetros DSP:**
   - Correcto tras eliminar la herencia fantasma de `40 dB` de Cutec MR-402: `AudioEngine.ts:17668` escribe `trimDb: 0`, `TapeCoreKernel.ts:1992-1993` mapea `inputSelect` y escribe `trimDb: 0`, y `AriaR504System.ts:273` llama `setTrimDb(0, true)`.
   - `trimRangeDb = 40` permanece en `PreampAriaR504.ts:53-57` etiquetado `'PENDING'` solo como cota de clamp del método `setTrimDb()` (medido: `setTrimDb(99, true)` → `40`, `setTrimDb(-10, true)` → `0`).
4. **Posición y comportamiento del control `INPUT`:**
   - En `AriaR504System.ts:666`, `ch.inputLevel` actúa **después** de `PreampAriaR504.processSample()` (`extIn = preamped * levelToGain(ch.inputLevel)`). La ubicación real en el esquema de 1984 sigue siendo `PENDING`.
   - Ley de escala: `levelToGain(x) = pow(x / 0.75, 1.65)` (unitaria en `0.75`, mute en `<= 0.002`).
5. **Ubicación de la ganancia respecto de la etapa `PRE`:**
   - `extSourceScale` (`1.85` en `mic` vs. `1.0` en `line`, es decir **`+5.342 dB`** medidos en `AriaR504System`) se aplica **antes** de `PreampAriaR504.processSample()` (`line 664`). Esto reduce el headroom disponible antes de `railLimit` en `5.34 dB` al seleccionar `mic`.
6. **Coherencia de niveles internos y externos:**
   - `NOMINAL_0VU_INTERNAL = 0.1`, `lineNominalVolts = 0.316`, `maxInputVolts = 3.16` → `lineToMaxRatio = 10` → `railLimit = 1.0`.
   - En `TapeCoreKernel.ts:5676`, las salidas del R504 se multiplican por `internalToAudioScale = 2.5` hacia audio externo (`0 VU = 0.25` peak en bus de salida; `railLimit = 1.0` → `2.5`, clip digital si no se atenúa aguas abajo).
   - `micNominalVolts = 0.001` se almacena en la configuración (`PreampAriaR504.ts:38-42`) pero **no participa en el cálculo DSP** (`PreampAriaR504.ts:124-127` solo usa `maxInputVolts / lineNominalVolts`).
7. **Ruido, saturación, headroom y comportamiento dinámico:**
   - **Ruido (`DEFECT`):** Las 4 instancias arrancan con la misma semilla literal `private noiseSeed = 1984504` (`PreampAriaR504.ts:105`). Medición directa en `AriaR504System`: RMS por canal **`1.0424e-5` (`-99.64 dBFS`)**, correlación de Pearson **`r = +1.000000`** entre CH 1–2 y CH 1–4.
   - **Acoplamiento AC (2× HPF 1.er orden @ `1.2 Hz`):** medición exacta por ciclos enteros:
     - `1.2 Hz`: **`-6.0206 dB` (`+90.00°`)**
     - `5 Hz`: `-0.4864 dB` (`+26.99°`)
     - `20 Hz`: `-0.0312 dB` (`+6.87°`)
     - `50 Hz`: `-0.0050 dB` (`+2.75°`)
     - `100 Hz`: `-0.0013 dB` (`+1.38°`)
     - `1000 Hz`: `0.0000 dB` (`+0.14°`)
   - **Coloración armónica y limitación (`railLimit = 1.0`, `knee = 0.8`, `ceil = 0.98`, medición 1 kHz):**
     - `amp = 0.01`: `peak = 0.01002`, `h1Gain = 0.000 dB`, `h2 = -96.8 dBc`, `h3 = -101.5 dBc`, `THD = 0.0026 %`
     - `amp = 0.1` (`0 VU`): `peak = 0.10008`, `h1Gain = 0.000 dB`, `h2 = -89.6 dBc`, `h3 = -112.5 dBc`, `THD = 0.0033 %`
     - `amp = 0.316`: `peak = 0.31616`, `h1Gain = 0.000 dB`, `h2 = -79.9 dBc`, `h3 = -94.9 dBc`, `THD = 0.0103 %`
     - `amp = 1.0`: `peak = 0.94482`, `h1Gain = -0.191 dB`, `h2 = -75.1 dBc`, `h3 = -35.0 dBc`, `THD = 2.1191 %`
     - `amp = 2.0`: `peak = 0.98119`, `h1Gain = -4.485 dB`, `h2 = -97.5 dBc`, `h3 = -12.9 dBc`, `THD = 23.1794 %`
     - `amp = 3.0`: `peak = 0.98160`, `h1Gain = -7.787 dB`, `h2 = -102.2 dBc`, `h3 = -10.9 dBc`, `THD = 30.8502 %`
   - *(Observación menor)*: en `amp = 2.0` y `3.0`, el pico medido supera ligeramente `ceil = 0.98` (`0.98160`) por el desplazamiento DC infinitesimal que introduce el término asimétrico cuadrático `0.08 * norm^2 * railLimit` al pasar luego por el HPF de salida.
8. **Ausencia de herencias accidentales de otros modelos:**
   - Verificado por búsqueda en código: `PreampAriaR504.ts` y `AriaR504System.ts` no importan ni heredan lógica de `Preamp244`, `Preamp246`, `Preamp144`, `Cutec`, `Fostex`, `Clarion` ni `Mm30`. La única referencia residual histórica es el comentario explicando la eliminación del `40 dB` de Cutec en `AriaR504System.ts:272` y `AudioEngine.ts:17667`.
9. **Correspondencia realtime vs. offline:**
   - Ambos caminos usan `TapeCoreKernel.processAriaR504Block()` (`TapeCoreKernel.ts:5668-5785`) y `AriaR504System.processSample()`. Paridad exacta durante el programa principal.
   - La única divergencia offline ocurre en `muteOfflineTailSources()` cuando se empareja con MTR 6-4-2 (documentado en §9, `DEFECT-07`).
10. **Identidad aislado vs. emparejado con MTR 6-4-2 (`DEFECT`):**
    - Aislado, el usuario selecciona `MIC` o `LINE` en el panel frontal.
    - Emparejado con MTR 6-4-2 (`MixerConnectionProfiles.ts:209-214`), la conexión física modelada es **`MTR TAPE LINE OUT 1..4 → ARIA R504 LINE IN 1..4`**, pero el código no fuerza `inputSource = 'line'`. Medición directa en `processAriaR504WithMtr642Sample`: con `r504.inputSource = 'line'`, pico = `0.10001`; con `'mic'`, pico = **`0.18499` (`1.8497×` = `+5.342 dB`)**.

---

## 4. Auditoría del PRE MTR (`PreampMtr642`)

Evaluación sobre `src/dsp/preamps/PreampMtr642.ts`, `src/machines/mtr642/Mtr642MixerUnit.ts` y `src/ui/mtr642/Mtr642MixerView.tsx`:

1. **Parámetros verificados contemporáneamente (`HSR` jun. 1984 `#4046`):**
   - `inputImpedanceOhms = 50000` (`50 kΩ` jack de alta impedancia) — `VERIFIED_CONTEMPORARY`. *(Nota: en `PreampMtr642.ts` es metadato documental; no modela carga de fuente ni impedancia dependiente de frecuencia.)*
   - `ch12LinePadDb = -30` — `VERIFIED_CONTEMPORARY`. En `Mtr642MixerUnit.ts:199` se aplica correctamente **solo** a CH 1–2 (`(i === 0 || i === 1) && ch.inputSource === 'line'`).
   - Medición directa del pad en `PreampMtr642`: `gainDb = 0`, `linePad = true` → **`0.031623` (`-30.000 dB`)**. Con `gainDb = 30` (`x = 0.1`): **`0.998175` (`-0.016 dB`)** debido a la compresión suave `tanh(0.1 / 1.35) * 1.35`.
2. **Penalización de ruido en CH 1–2 `LINE` a ganancia unitaria (`DEFECT`):**
   - `createDefaultMtr642SessionState()` (`Mtr642MixerUnit.ts:59`) fija `gainDb = 30` por defecto en CH 1–2 (`line`) para compensar el pad de `-30 dB`.
   - En `PreampMtr642.ts:76-78`, el ruido se multiplica por `(1 + this.gainDb * 0.08)` **sin distinguir** si la ganancia compensa un pad pasivo de entrada o si proviene de alta ganancia de micrófono.
   - Medición directa (`N = 200 000` muestras):
     - `gainDb = 0`: RMS **`1.8438e-5` (`-94.69 dBFS`)**
     - `gainDb = 30` (CH 1–2 `LINE` default, unidad): RMS **`6.2689e-5` (`-84.06 dBFS`)** → **`+10.63 dB`** exactos (`3.4000×`) por encima de `gainDb = 0`.
     - `gainDb = 42` (máximo): RMS **`8.0390e-5`** → **`+12.79 dB`** vs. `gainDb = 0`.
   - En `Mtr642MixerUnit` en configuración por defecto (todo `assignStereoMix = true`, `fader = 0.75`, `pan = 0`): CH 1 sola aporta `4.4400e-5` RMS en `stereoOutL`, frente a `1.3059e-5` RMS de CH 3 sola (`3.4000×` exacto). Esto contradice parcialmente la observación cualitativa contemporánea (*HSR* dic. 1986 `#1255`: *"noise only really rears its ugly head when a lot of mic gain is employed, whereas line inputs and close-miking present no problems"*).
3. **Correlación de ruido entre los 6 canales y reinicio en `reset()` (`DEFECT`):**
   - Todas las instancias en `PreampMtr642.ts:43` inicializan `private prng = 0x9e3779b9` y `reset()` (líneas 70–72) lo devuelve al mismo literal.
   - Medición directa: correlación de Pearson **`r = 1.000000`** entre CH 1–2, **`r = 1.000000`** entre CH 1–6 y **`r = 1.000000`** antes vs. después de `reset()`.
   - Suma en bus estéreo L/R con los 6 canales por defecto (`N = 100 000`):
     - RMS medido: **`1.4089e-4` (`-77.02 dBFS`)**, pico `2.4437e-4` (`6.1093e-4` tras `×2.5`).
     - RMS teórico correlacionado: `1.4081e-4`.
     - RMS teórico descorrelacionado: `6.7896e-5`.
     - **Exceso por correlación coherente: `+6.34 dB`**.
4. **Saturación suave y curva de THD (`knee = 1.35`, sin bypass de linealidad superior):**
   - `PreampMtr642.ts:83-84` aplica `Math.tanh(driven / 1.35) * 1.35` inmediatamente desde `|driven| >= 0.001`.
   - Continuidad en el umbral `0.001`: `x = 0.000999 → 0.0009990000`; `x = 0.001001 → 0.0010009998` (salto despreciable de `~2e-10`).
   - Medición THD @ 1 kHz (`gainDb = 0`, sin pad, sin ruido):
     - `amp = 0.0005`: `peak = 0.00050`, `h1Gain = 0.000 dB`, `THD = 0.0000 %`
     - `amp = 0.01`: `peak = 0.01000`, `h1Gain = 0.000 dB`, `h3 = -106.8 dBc`, `THD = 0.0005 %`
     - `amp = 0.1` (`0 VU`): `peak = 0.09982`, `h1Gain = -0.012 dB`, `h3 = -66.8 dBc`, `THD = 0.0457 %`
     - `amp = 0.5`: `peak = 0.47833`, `h1Gain = -0.290 dB`, `h3 = -39.1 dBc`, `THD = 1.1054 %`
     - `amp = 1.0`: `peak = 0.84995`, `h1Gain = -1.072 dB`, `h3 = -27.9 dBc`, `THD = 4.0295 %`
     - `amp = 1.35`: `peak = 1.02815`, `h1Gain = -1.812 dB`, `h3 = -23.5 dBc`, `THD = 6.7063 %`
     - `amp = 2.0`: `peak = 1.21736`, `h1Gain = -3.367 dB`, `h3 = -18.5 dBc`, `THD = 12.0348 %`
   - Puramente armónicos impares (`h2 = -240.0 dBc`, simetría impar de `tanh`).
5. **Comportamiento de CH 3–6 en `tape-return` vs. `TAPE CUE`:**
   - En `Mtr642MixerUnit.ts:263-268`, en modo `tape-return`, la señal off-tape **pasa por `PreampMtr642`** (agregando ruido `1.8438e-5` RMS y soft-clipping). La equivalencia esquemática real entre el retorno de cinta y la etapa `PRE` sigue `PENDING` (`ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md:129`).
   - En cambio, `TAPE CUE` (`line 285`) lee directamente `inputs.tapeReturns[i - 2]` (pre-PRE, pre-EQ, pre-fader). Comprobado en probe: con `EQ HIGH +18 dB`, `assignStereoMix = false`, `aux1Send = 0` y `tapeCueLevel = 0.75`, `monitorOutL = 0.070605` (coincide con `0.1 × cos(π/4) = 0.070711`, afectado solo por `tanh` ausente), mientras `aux1Out = 0` y `phonesAux1Out = 0`.
6. **Defecto UI↔DSP en `AUX 1` de CH 3–6 (`DEFECT`):**
   - `Mtr642MixerView.tsx:260-276` enlaza el knob verde `AUX 1` de CH 3–6 a `ch.tapeCueLevel`, no a `ch.aux1Send`. Ningún control de `Mtr642MixerView.tsx` ni `MixerBayModal.tsx` modifica `ch.aux1Send` en CH 3–6.
   - Sin embargo, `Mtr642MixerUnit.ts:290` multiplica `cueSig * fader105mmToGain(ch.aux1Send)` para alimentar `aux1Out` y `phonesAux1Out`. Con el valor por defecto `aux1Send = 0`, el envío de cinta hacia `AUX 1 OUT` y `PHONES AUX 1` queda permanentemente mudo desde la UI.
7. **Ausencia de herencias ajenas:**
   - Verificado: `PreampMtr642.ts` y `Mtr642MixerUnit.ts` no importan ni heredan lógica de Yamaha MM30, Aria R504, Tascam 244/246/144, Fostex, Clarion ni Allen & Heath.

---

## 5. Auditoría del EQ MTR (`EqMtr642`)

Evaluación sobre `src/dsp/equalizers/EqMtr642.ts`, `src/dsp/filters/BiquadFilter.ts` y `src/machines/mtr642/Mtr642MixerUnit.ts`.

### 5.1 Arquitectura y fórmulas RBJ
- Cascada serie lineal de tres `BiquadFilter` (Transposed Direct Form II):
  - `LOW`: `'lowshelf'`, `80 Hz`, `Q = 0.65`, `±18 dB`
  - `MID`: `'peaking'`, `2000 Hz`, `Q = 0.65`, `±18 dB`
  - `HIGH`: `'highshelf'`, `12000 Hz`, `Q = 0.65`, `±18 dB`
- Independencia confirmada: cero código compartido con `Eq244`, `Eq246`, `Eq144` o `Mm30`.

### 5.2 Barrido exacto de magnitud (dB) y fase (°) a `48 kHz` (ciclos enteros, `amp = 0.05`)

| Frecuencia | FLAT | LO `+18` | LO `-18` | MID `+18` | MID `-18` | HI `+18` | HI `-18` | ALL `+18` | ALL `-18` |
| ---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `20 Hz` | `0.000 (0.0°)` | `+17.641 (-24.9°)` | `-17.641 (+24.9°)` | `+0.008 (+2.2°)` | `-0.008 (-2.2°)` | `0.000 (+0.1°)` | `0.000 (-0.1°)` | `+17.649 (-22.6°)` | `-17.649 (+22.6°)` |
| `40 Hz` | `0.000 (0.0°)` | `+15.729 (-50.4°)` | `-15.729 (+50.4°)` | `+0.032 (+4.3°)` | `-0.032 (-4.3°)` | `0.000 (+0.3°)` | `0.000 (-0.3°)` | `+15.761 (-45.9°)` | `-15.761 (+45.9°)` |
| `80 Hz` | `0.000 (0.0°)` | `+9.000 (-70.3°)` | `-9.000 (+70.3°)` | `+0.126 (+8.6°)` | `-0.126 (-8.6°)` | `0.000 (+0.5°)` | `0.000 (-0.5°)` | `+9.126 (-61.2°)` | `-9.126 (+61.2°)` |
| `160 Hz` | `0.000 (0.0°)` | `+2.270 (-50.4°)` | `-2.270 (+50.4°)` | `+0.486 (+16.6°)` | `-0.486 (-16.6°)` | `0.000 (+1.0°)` | `0.000 (-1.0°)` | `+2.757 (-32.8°)` | `-2.757 (+32.8°)` |
| `315 Hz` | `0.000 (0.0°)` | `+0.374 (-25.3°)` | `-0.374 (+25.3°)` | `+1.683 (+29.8°)` | `-1.683 (-29.8°)` | `+0.002 (+2.0°)` | `-0.002 (-2.0°)` | `+2.059 (+6.5°)` | `-2.059 (-6.5°)` |
| `500 Hz` | `0.000 (0.0°)` | `+0.121 (-15.6°)` | `-0.121 (+15.6°)` | `+3.566 (+40.7°)` | `-3.566 (-40.7°)` | `+0.004 (+3.1°)` | `-0.004 (-3.1°)` | `+3.691 (+28.3°)` | `-3.691 (-28.3°)` |
| `1000 Hz` | `0.000 (0.0°)` | `+0.026 (-7.7°)` | `-0.026 (+7.7°)` | `+9.122 (+50.9°)` | `-9.122 (-50.9°)` | `+0.017 (+6.3°)` | `-0.017 (-6.3°)` | `+9.166 (+49.5°)` | `-9.166 (-49.5°)` |
| `2000 Hz` | `0.000 (0.0°)` | `+0.006 (-3.8°)` | `-0.006 (+3.8°)` | **`+18.000 (0.0°)`** | **`-18.000 (0.0°)`** | `+0.077 (+12.8°)` | `-0.077 (-12.8°)` | `+18.084 (+9.0°)` | `-18.084 (-9.0°)` |
| `4000 Hz` | `0.000 (0.0°)` | `+0.002 (-1.9°)` | `-0.002 (+1.9°)` | `+8.976 (-50.9°)` | `-8.976 (+50.9°)` | `+0.430 (+26.8°)` | `-0.430 (-26.8°)` | `+9.408 (-26.0°)` | `-9.408 (+26.0°)` |
| `6000 Hz` | `0.000 (0.0°)` | `+0.001 (-1.2°)` | `-0.001 (+1.2°)` | `+5.092 (-46.0°)` | `-5.092 (+46.0°)` | `+1.384 (+42.2°)` | `-1.384 (-42.2°)` | `+6.477 (-4.9°)` | `-6.477 (+4.9°)` |
| `10000 Hz` | `0.000 (0.0°)` | `0.000 (-0.7°)` | `0.000 (+0.7°)` | `+1.967 (-32.0°)` | `-1.967 (+32.0°)` | `+5.904 (+66.8°)` | `-5.904 (-66.8°)` | `+7.871 (+34.2°)` | `-7.871 (-34.2°)` |
| `12000 Hz` | `0.000 (0.0°)` | `0.000 (-0.5°)` | `0.000 (+0.5°)` | `+1.240 (-26.0°)` | `-1.240 (+26.0°)` | **`+9.000 (+70.3°)`** | **`-9.000 (-70.3°)`** | `+10.240 (+43.8°)` | `-10.240 (-43.8°)` |
| `16000 Hz` | `0.000 (0.0°)` | `0.000 (-0.3°)` | `0.000 (+0.3°)` | `+0.445 (-16.0°)` | `-0.445 (+16.0°)` | `+14.765 (+56.7°)` | `-14.765 (-56.7°)` | `+15.210 (+40.5°)` | `-15.210 (-40.5°)` |
| `20000 Hz` | `0.000 (0.0°)` | `0.000 (-0.1°)` | `0.000 (+0.1°)` | `+0.099 (-7.6°)` | `-0.099 (+7.6°)` | `+17.570 (+26.8°)` | `-17.570 (-26.8°)` | `+17.669 (+19.1°)` | `-17.669 (-19.1°)` |

*Barridos adicionales `MID` (`±12 dB` y `±6 dB` @ `2 kHz`):* `+12.000 dB / -12.000 dB` (`0.00°`) y `+6.000 dB / -6.000 dB` (`0.00°`), con simetría exacta (`max |sum| = 0.0000 dB` en `LO`, `MID` y `HI`).

### 5.3 Propiedades medidas y anomalías
- **Ancho de banda `MID` (`+18 dB`, cruce `+9 dB`):** `f1 = 988.9 Hz`, `f2 = 3991.1 Hz`, `BW = 3002.3 Hz`, **`2.013 octavas`**. Coherente cualitativamente con *"very wide EQ bandwidths"* de Ian Gilby (*HSR* jun. 1984).
- **Interacción entre bandas:** cascada estrictamente aditiva en dB (`ALL +18` vs. suma de las 3 curvas solo: error máximo **`0.0010 dB`**). En `2 kHz`, `ALL +18` suma `+18.084 dB` (por cola de `HI +0.077 dB` y `LO +0.006 dB`). *Nota:* en un EQ analógico de un solo op-amp (topología Baxandall/Wien compartida), las bandas reales pueden interactuar de forma distinta — permanece `PENDING`.
- **Linealidad por nivel:** `MID +18 @ 2 kHz` arroja exactamente `+18.00251 dB (-0.017°)` para `amp = 0.01`, `0.2` y `1.0` *(con el muestreo de `measureSteadySin`)* — sin saturación propia del EQ (todo el headroom analógico lo determina únicamente `PreampMtr642` antes del EQ).
- **Transición de bypass con estado residual (`DEFECT`):**
  - En `EqMtr642.ts:63`, cuando `|lowDb|, |midDb|, |highDb| <= 0.01`, `this.active` pasa a `false` y `processSample()` retorna `x` directamente (`line 81`) **sin ejecutar `reset()` sobre los biquads**.
  - Medición directa: tras alimentar `LOW +18 dB` con `0.5`, pasar a `(0, 0, 0)` devuelve `0` (estado congelado) y reactivar con `(0.02, 0, 0)` y entrada `0` descarga un pico espurio de **`+3.432356` (+10.71 dBFS)** en la primera muestra.
- **Conmutación inmediata de coeficientes (`DEFECT` menor):** `Mtr642MixerUnit.ts:202` llama siempre a `this.eqs[i].setBands(..., true)` (`immediate = true`), anulando el suavizado interno de `BiquadFilter` durante movimientos en vivo de perillas.
- **Etiquetado de `gainRangeDb` (`DEFECT` menor de certeza):** `EqMtr642.ts:30` marca `gainRangeDb: param(18, 'VERIFIED', ...)`, pero la propia reseña contemporánea presenta una ligera variación textual (`~±15–18 dB`, *"around 18 dB"*).

---

## 6. Comparación entre documentación y DSP

### 6.1 Coherencia y desfases detectados entre docs existentes y código actual
*(Propuestas de actualización cruzada únicamente — **ningún documento existente fue modificado** en esta auditoría.)*

| Documento existente | Línea / Sección | Afirmación actual en doc | Estado real en código actual | Acción documental sugerida (futura) |
| :--- | :--- | :--- | :--- | :--- |
| `ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md` | §15, línea 353 | Reporta `PreampAriaR504.ts: inputImpedanceOhms: 50000` | Eliminado tras Turno 2; ahora separado en `micInputImpedanceClass: 'low-z'`, `micInputImpedanceOhms: null`, `lineInputImpedanceOhms: null` | Añadir nota cruzada apuntando a `ARIA_R504_PRE_EQ_INTEGRATION_CORRECTIONS.md` |
| `ARIA_R504_PHYSICAL_RECONSTRUCTION.md` | §10.1, líneas 235, 246, 248 | `playbackEqCornerHz` marcado `'VERIFIED'`, `inputImpedanceOhms: 50000`, `trimRangeDb: 40 ('APPROXIMATION')` | En código: `playbackEqCornerHz` ya es `'APPROXIMATION'`, `50000` eliminado, `trimRangeDb` ya es `'PENDING'` | Añadir nota cruzada de actualización (sin reescribir el histórico) |
| `Mtr642MixerUnit.ts` | líneas 28–32 | Comentario dice *"la existencia de 6 inserciones... no está confirmada"* | *HSR* jun. 1984 (`#4046`) + dic. 1986 (`#1255`) **sí confirman** 6 `INSERT` TRS (`tip=send, ring=return`); solo el tap y la normalización siguen `PENDING` | Actualizar comentario y `MixerRegistry.ts:70-71` (manteniendo inserts deshabilitados) |
| `Mtr642MixerUnit.ts` | línea 72 y líneas 298–309 | `assignStereoMix` es un botón independiente adicional a `1-2` y `3-4` | *OTT* mayo 1985 confirma solo 2 botones (`1-2`, `3-4`), y con ambos `"out"` la señal va a L/R mixdown | Documentar diferencia de UX/routing respecto a 1984/1985 |

### 6.2 Comparación directa: `PRE R504` vs. `PRE MTR` vs. `EQ MTR`

- **`PRE R504` vs. `PRE MTR`:** son etapas completamente distintas y no intercambiables sin contrato explícito de nivel/impedancia.
  - `PRE R504`: `MIC` de baja impedancia (`Ω` `PENDING`), `LINE` (`Ω` `PENDING`), acoplamiento AC doble (`1.2 Hz`), coloración armónica mixta (`h2` + `h3`), limitación suave a partir de `0.8 × railLimit`, `trimDb = 0` efectivo, `extSourceScale = 1.85` fuera del preamp.
  - `PRE MTR`: jack `50 kΩ` (`VERIFIED_CONTEMPORARY`), pad `-30 dB` exclusivo en CH 1–2 `LINE`, ganancia `0..42 dB`, sin HPF de acoplamiento AC, saturación `tanh` simétrica impar (`h3` desde `0.001`), ruido escalado por `1 + gainDb × 0.08` (penaliza CH 1–2 `LINE`).
- **`EQ MTR`:** exclusivo de MTR 6-4-2 (`80 Hz / 2 kHz / 12 kHz`, `±18 dB`, `Q = 0.65`). No tiene equivalente en R504; su papel nunca debe confundirse con la ecualización de cinta `70 µs` (`MagneticTapeStage`) ni con `Aria NR`.

---

## 7. Separación de identidades y compatibilidad

| Verificación | Resultado | Evidencia |
| :--- | :---: | :--- |
| ¿`PreampAriaR504` importa/hereda de `Preamp244`/`246`/`144`/`Cutec`/`Fostex`/`Mm30`/`Mtr642`? | **NO (limpio)** | Inspección completa de `src/dsp/preamps/PreampAriaR504.ts` y `AriaR504System.ts` |
| ¿`PreampMtr642` o `EqMtr642` importan/heredan de `Mm30`/`Tascam`/`AriaR504`? | **NO (limpio)** | Inspección completa de `src/dsp/preamps/PreampMtr642.ts`, `src/dsp/equalizers/EqMtr642.ts` y `Mtr642MixerUnit.ts` |
| ¿Existe EQ convencional en R504? | **NO (limpio)** | `AriaR504Config.ts:340-350, 395`: `topology: 'none'`, `hasEq: false` |
| ¿El R504 conserva `70 µs` solo en cinta y `Aria NR` separado? | **SÍ (limpio)** | `MagneticTapeStage` (`70 µs`, `hfSplitterHz = 13000`) y `src/dsp/noise-reduction/AriaNR.ts` |
| ¿`aria-r504-head` permanece exclusivo e inmutable? | **SÍ (limpio)** | `AriaR504HeadProfile.test.ts` (10/10 en ejecución por shim, incluyendo `TypeError` real en mutación) |
| ¿`50 kΩ` y `-30 dB` permanecen exclusivamente en MTR 6-4-2? | **SÍ (limpio)** | `PreampMtr642.ts:28-29`; R504 declara `micInputImpedanceOhms: null`, `lineInputImpedanceOhms: null` |
| ¿Compatibilidad `MixerBay` rechaza combinaciones no autorizadas? | **SÍ (limpio)** | `selectMixerForRecorder(bay, 'yamaha-mm30')` rechazado para `aria-r504`; `mtr-642` rechazado para `tascam-244` |
| ¿Desconectar MTR 6-4-2 deja al R504 sin estado residual MTR? | **SÍ (limpio)** | `TapeCoreKernel.ts:2027-2033`: `reset()`, `dispose()`, `null` y limpia `bridgeState` |
| ¿Emparejamiento R504 + MTR 6-4-2 protege `LINE IN` de `extSourceScale`? | **NO (`DEFECT`)** | `MixerConnectionProfiles.ts:209-214` no fuerza `inputSource = 'line'` |

---

## 8. Matriz de parámetros y clasificación

| Unidad | Etapa | Valor documentado | Valor implementado | Clasificación | Evidencia | Diferencia | Riesgo |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| ARIA R504 | PRE R504 — Impedancia `MIC` (clase) | Baja impedancia (`"low impedance"`) | `micInputImpedanceClass = 'low-z'` | `VERIFIED_CONTEMPORARY` | *OTT* abr. 1984 (`#6517`); `PreampAriaR504.ts:23-27` | Ninguna | Bajo |
| ARIA R504 | PRE R504 — Impedancia `MIC` (Ω) | No publicada | `null` | `PENDING` | `PreampAriaR504.ts:28-32` | Sin cifra de fábrica | Medio |
| ARIA R504 | PRE R504 — Impedancia `LINE` (Ω) | No publicada | `null` | `PENDING` | `PreampAriaR504.ts:33-37` | Sin cifra de fábrica | Medio |
| ARIA R504 | PRE R504 — LED `OVERLOAD` por canal | Ausente (solo 4 VU) | `hasOverloadLed = false` | `VERIFIED_CONTEMPORARY` | *OTT* abr. 1984; placa frontal; `PreampAriaR504.ts:22,168-174` | Ninguna | Bajo |
| ARIA R504 | PRE R504 — Topología e ICs | No publicada | Modelo neutro AC + color + tanh | `PENDING` | Sin manual de servicio ni fotos PCB | Desconocido | Alto |
| ARIA R504 | PRE R504 — `micNominalVolts` | No publicada | `0.001` V (no usado en DSP) | `APPROXIMATION` | `PreampAriaR504.ts:38-42, 124-127` | Sin uso real en `processSample()` | Bajo |
| ARIA R504 | PRE R504 — `lineNominalVolts` / `maxInputVolts` | No publicada | `0.316` V / `3.16` V (`railLimit = 1.0`) | `APPROXIMATION` | `PreampAriaR504.ts:43-52, 124-127` | Estimación `-10 dBV` / `+10 dBV` | Medio |
| ARIA R504 | PRE R504 — `trimRangeDb` | No publicada | `40` dB (solo clamp; DSP fijo a `0 dB`) | `PENDING` | `PreampAriaR504.ts:53-57`; `AriaR504System.ts:273` | Cota interna no respaldada | Bajo |
| ARIA R504 | PRE R504 — `extSourceScale` (`MIC` vs `LINE`) | No publicada | `1.85×` (`+5.342 dB`) pre-PRE | `APPROXIMATION` | `AriaR504System.ts:663`; medido `0.18533 / 0.10019` | Muy inferior a diferencia física típica MIC/LINE | Alto |
| ARIA R504 | PRE R504 — Posición control `INPUT` | No confirmada en esquema | Post-PRE (`preamped * levelToGain(inputLevel)`) | `PENDING` | `AriaR504System.ts:666` | Podría ser pre-PRE o realimentación variable | Medio |
| ARIA R504 | PRE R504 — HPF acoplamiento AC | No publicada | 2× 1.er orden `1.2 Hz` (`-6.0206 dB @ 1.2 Hz`) | `APPROXIMATION` | `PreampAriaR504.ts:107-114, 136-141`; medición exacta | Sin esquema de condensadores | Bajo |
| ARIA R504 | PRE R504 — `harmonicColor` | No publicada | `0.008` (`THD = 0.0033 % @ 0 VU`) | `APPROXIMATION` | `PreampAriaR504.ts:63-67, 211-214`; medición THD | Estimación operativa | Bajo |
| ARIA R504 | PRE R504 — Ruido interno (`post` / `inRef`) | No publicada | `1.8e-5` / `1.8e-7` (`RMS 1.0424e-5`) | `APPROXIMATION` | `PreampAriaR504.ts:68-77`; medición | Sin EIN medido | Medio |
| ARIA R504 | PRE R504 — Semilla ruido 4 canales | N/A (implementación) | `noiseSeed = 1984504` idéntica (`r = +1.000000`) | `DEFECT` | `PreampAriaR504.ts:105`; medición de correlación | Suma coherente `+6 dB` vs. `+3 dB` en 4 ch | Alto |
| ARIA R504 | PRE R504 — Diferencia DSP `MIC` vs `LINE` | Dos entradas independientes | Idéntico bit a bit (`maxAbsDiff = 0`) | `VERIFIED_IMPLEMENTATION` | `PreampAriaR504.ts:144-146, 188-229`; probe | Solo cambia `extSourceScale` externo | Medio |
| ARIA R504 | EQ convencional de canal | Ausente | `topology: 'none'`, `hasEq: false` | `NOT_APPLICABLE` | `AriaR504Config.ts:340-350, 395` | Ninguna | Ninguno |
| ARIA R504 | EQ de cinta `70 µs` (sistema) | `70 µs` CrO₂ / Type II | `70 µs`, `hfSplitterHz = 13000 Hz` | `VERIFIED_CONTEMPORARY` | Etiqueta frontal; *OTT* abr. 1984; `AriaR504System.ts:209-215` | Esquina `2274 Hz` es derivada (`INFERRED`) | Bajo |
| ARIA R504 | `playbackEqCornerHz` | `2273.6 Hz` derivada IEC II | `2274 Hz` (en `Config` como `'APPROXIMATION'`) | `INFERRED` | `1 / (2π · 70 µs) = 2273.6 Hz` | `+0.4 Hz` de redondeo | Bajo |
| R504+MTR | Emparejamiento `MTR OUT → R504 LINE IN` | Conexión a `LINE IN 1..4` | No fuerza `inputSource = 'line'` (`+5.342 dB` si `'mic'`) | `DEFECT` | `MixerConnectionProfiles.ts:209-214`; probe | Aplica `extSourceScale` a salida de línea MTR | Alto |
| R504+MTR | `muteOfflineTailSources` emparejado | Silencio de fuente en cola | R504 `outputLevel = 0`, MTR sigue activo (`-69.05 dBFS` ×2.5) | `DEFECT` | `AudioEngineOfflineMixdownService.ts:548-582`; probe | Bloquea el recorte de cola (`0.000125`) | Alto |
| MTR 6-4-2 | PRE MTR — Impedancia jack | `50 kΩ` | `inputImpedanceOhms = 50000` (metadato) | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 (`#4046`); `PreampMtr642.ts:28` | Sin modelado de impedancia/carga | Bajo |
| MTR 6-4-2 | PRE MTR — Pad `LINE` CH 1–2 | `-30 dB` en CH 1–2 | `-30.000 dB` (solo `i = 0, 1` en `line`) | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 (`#4046`); `Mtr642MixerUnit.ts:199`; probe | Ninguna | Ninguno |
| MTR 6-4-2 | PRE MTR — Topología e ICs | No publicada | `null` (`PENDING`) | `PENDING` | `PreampMtr642.ts:30-31` | Sin esquema | Alto |
| MTR 6-4-2 | PRE MTR — `approxMaxGainDb` | No publicada | `42 dB` | `APPROXIMATION` | `PreampMtr642.ts:33` | Rango real `PENDING` | Medio |
| MTR 6-4-2 | PRE MTR — `approxSaturationKnee` | No publicada | `1.35` (`THD = 0.0457 % @ 0 VU`, `4.03 % @ 1.0`) | `APPROXIMATION` | `PreampMtr642.ts:34, 81-84`; probe | Distorsión impar ya presente a `0 VU` | Medio |
| MTR 6-4-2 | PRE MTR — `approxNoiseFloorRms` | Cualitativo (*HSR* dic. 1986) | `3.2e-5` (`RMS = 1.8438e-5 @ 0 dB`) | `APPROXIMATION` | `PreampMtr642.ts:35, 78`; probe | Sin EIN medido | Medio |
| MTR 6-4-2 | PRE MTR — Ruido CH 1–2 `LINE` unity | Sin ruido excesivo en línea | `+10.63 dB` (`3.4000×`) por `gainDb = 30` | `DEFECT` | `Mtr642MixerUnit.ts:59`; `PreampMtr642.ts:78`; probe | Contrasta con CH 3–6 y con *HSR* dic. 1986 | Alto |
| MTR 6-4-2 | PRE MTR — Semilla ruido 6 canales + `reset()` | N/A (implementación) | `prng = 0x9e3779b9` idéntica (`r = +1.000000`) | `DEFECT` | `PreampMtr642.ts:43, 70-72`; probe | Exceso medido **`+6.34 dB`** al sumar 6 ch | Alto |
| MTR 6-4-2 | PRE MTR — Paso de `tape-return` CH 3–6 | Equivalencia `PENDING` | Pasa por `PreampMtr642`; `TAPE CUE` toma entrada cruda | `APPROXIMATION` | `Mtr642MixerUnit.ts:263-268, 285`; probe | Asimetría de ruido/saturación vs. `TAPE CUE` | Medio |
| MTR 6-4-2 | EQ MTR — Frecuencias `LOW / MID / HIGH` | `80 Hz / 2 kHz / 12 kHz` | `80 / 2000 / 12000 Hz` | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 (`#4046`); `EqMtr642.ts:27-29`; probe | Ninguna | Ninguno |
| MTR 6-4-2 | EQ MTR — Rango `gainRangeDb` | `~±15–18 dB` (*"around 18dB"*) | `±18 dB` (etiquetado `'VERIFIED'`) | `DEFECT` | `EqMtr642.ts:30`; `ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md:148` | Etiqueta omite tolerancia textual `±15–18 dB` | Bajo |
| MTR 6-4-2 | EQ MTR — `Q` (`approxMidQ`, `approxShelfQ`) | *"very wide"* (sin cifra) | `0.65` (`MID` BW = `2.013 octavas`) | `APPROXIMATION` | `EqMtr642.ts:31-32`; probe | Curva exacta real `PENDING` | Medio |
| MTR 6-4-2 | EQ MTR — Estado `z1/z2` al pasar a bypass | N/A (implementación) | No resetea `z1/z2`; pico **`+3.432356`** al reactivar | `DEFECT` | `EqMtr642.ts:63, 80-83`; probe | Pop/transitorio severo en automatización | Alto |
| MTR 6-4-2 | EQ MTR — Suavizado de coeficientes | N/A (implementación) | `immediate = true` en `applyState()` | `DEFECT` | `Mtr642MixerUnit.ts:202` | Riesgo de *zipper noise* al mover perillas | Medio |
| MTR 6-4-2 | MTR UI — `AUX 1` knob CH 3–6 | Envío `TAPE CUE` / `AUX 1` | Edita `tapeCueLevel`; `aux1Send` queda en `0` | `DEFECT` | `Mtr642MixerView.tsx:262, 274`; `Mtr642MixerUnit.ts:290`; probe | `AUX 1 OUT` / `PHONES AUX 1` mudo en CH 3–6 | Medio |
| MTR 6-4-2 | MTR Persistencia — `normalizeMixerBaySessionState` | Integridad de sesión | Solo fuerza `insertStatus = 'PENDING'` (sin clamps) | `DEFECT` | `MachineSessionExtensions.ts:859-870` | JSON corrupto conserva rangos inválidos | Medio |
| MTR 6-4-2 | MTR UI — Panel trasero slots `PENDING` | 6 `INSERT` TRS confirmados | 5 slots `PENDING` (CH 3×1, CH 2×2, CH 1×2) | `DEFECT` | `Mtr642RearPanel.tsx:81,90,91,100,101` | Conteo visual inconsistente (inserts inactivos) | Bajo |
| MTR 6-4-2 | MTR Metadatos — `INSERTS` | 6 TRS (`tip=send, ring=return`) | `documentedInsertCount: 0` y comentario *"no confirmada"* | `DEFECT` | `MixerRegistry.ts:70-71`; `Mtr642MixerUnit.ts:28-32` | Desactualizado frente a *HSR* 1984/1986 | Bajo |

---

## 9. Defectos concretos encontrados

Ordenados por impacto audible/funcional (ninguno ha sido corregido en esta auditoría de solo lectura):

1. **`DEFECT-01` (Alta) — `PreampMtr642` ruido correlacionado (`r = +1.000000`) y reinicio en `reset()`:**
   - **Ubicación:** `src/dsp/preamps/PreampMtr642.ts:43, 70-72` y `src/machines/mtr642/Mtr642MixerUnit.ts:170-177`.
   - **Causa:** las 6 instancias arrancan con `prng = 0x9e3779b9` y `reset()` las devuelve al mismo valor.
   - **Evidencia:** exceso medido de **`+6.34 dB`** al sumar los 6 canales (`1.4089e-4` vs. `6.7896e-5` teórico descorrelacionado).
2. **`DEFECT-02` (Alta) — `PreampAriaR504` ruido correlacionado (`r = +1.000000`):**
   - **Ubicación:** `src/dsp/preamps/PreampAriaR504.ts:105` y `src/machines/ariaR504/AriaR504System.ts:191-196`.
   - **Causa:** las 4 instancias inicializan `noiseSeed = 1984504` sin diferenciación por canal (`+6 dB` vs. `+3 dB` en 4 pistas).
3. **`DEFECT-03` (Alta) — `muteOfflineTailSources()` no silencia MTR 6-4-2 emparejado con R504:**
   - **Ubicación:** `src/engine/AudioEngineOfflineMixdownService.ts:548-582`.
   - **Causa:** solo fija `outputLevel = 0` en el R504; los 6 `PreampMtr642` siguen emitiendo ruido correlacionado.
   - **Evidencia:** `3.5259e-4` RMS (`-69.05 dBFS`, pico `6.1093e-4`) tras `×2.5`, casi `5×` sobre `silenceThresh = 0.000125` (`-78 dBFS`). Impide el recorte automático de cola offline.
4. **`DEFECT-04` (Alta) — `EqMtr642` conserva estado residual `z1/z2` al pasar a bypass (`active = false`):**
   - **Ubicación:** `src/dsp/equalizers/EqMtr642.ts:63, 80-83`.
   - **Evidencia:** pico espurio medido de **`+3.432356`** en la primera muestra tras pasar de `LOW +18` → `(0, 0, 0)` → `(0.02, 0, 0)`.
5. **`DEFECT-05` (Alta) — `PreampMtr642` penalización de `+10.63 dB` de ruido en CH 1–2 `LINE` a ganancia unitaria:**
   - **Ubicación:** `src/dsp/preamps/PreampMtr642.ts:76-78` y `src/machines/mtr642/Mtr642MixerUnit.ts:59`.
   - **Evidencia:** `gainDb = 30` (para compensar `-30 dB` de pad) escala el ruido por `1 + 30 × 0.08 = 3.4000×` (`-84.06 dBFS` vs. `-94.69 dBFS` en `gainDb = 0`).
6. **`DEFECT-06` (Alta) — Emparejamiento R504 + MTR 6-4-2 permite aplicar `extSourceScale` (`+5.342 dB`) a `LINE IN`:**
   - **Ubicación:** `src/machines/modular/MixerConnectionProfiles.ts:209-214` y `src/machines/ariaR504/AriaR504System.ts:663`.
   - **Evidencia:** aunque el perfil declara `MTR TAPE LINE OUT 1..4 → ARIA R504 LINE IN 1..4`, si el canal está en `'mic'`, `processAriaR504WithMtr642Sample()` aplica `1.85×` (`0.18499` vs. `0.10001`).
7. **`DEFECT-07` (Media) — Knob `AUX 1` de CH 3–6 desconectado de `aux1Send` en la interfaz:**
   - **Ubicación:** `src/ui/mtr642/Mtr642MixerView.tsx:260-276` vs. `src/machines/mtr642/Mtr642MixerUnit.ts:285-291`.
   - **Evidencia:** con `tapeCueLevel = 0.75` y `aux1Send = 0` (default), `monitorOutL = 0.070605` pero `aux1Out = 0` y `phonesAux1Out = 0`.
8. **`DEFECT-08` (Media) — `Mtr642MixerUnit.applyState()` fuerza `immediate = true` en `EqMtr642.setBands()`:**
   - **Ubicación:** `src/machines/mtr642/Mtr642MixerUnit.ts:202`.
   - **Impacto:** salta el suavizado exponencial de `BiquadFilter` en cada actualización de estado.
9. **`DEFECT-09` (Media) — `normalizeMixerBaySessionState()` no valida ni acota los campos numéricos de `mtr642State`:**
   - **Ubicación:** `src/session/MachineSessionExtensions.ts:859-870`.
   - **Impacto:** a diferencia de `normalizeAriaR504SystemSessionExtension()`, acepta `gainDb`, `eq*Db`, `fader`, `pan` o `inputSource` fuera de rango en la sesión persistida (aunque el DSP acota `gainDb` y `eq*Db` en ejecución).
10. **`DEFECT-10` (Baja) — Etiqueta `VERIFIED` imprecisa en `MTR_642_EQ_SPEC.gainRangeDb`:**
    - **Ubicación:** `src/dsp/equalizers/EqMtr642.ts:30`.
    - **Impacto:** no refleja la variación textual `~±15–18 dB` de las síntesis de *HSR* jun. 1984.
11. **`DEFECT-11` (Baja) — Metadatos/comentarios desactualizados de los 6 `INSERT` y 5 slots `PENDING` en panel trasero:**
    - **Ubicación:** `src/machines/mtr642/Mtr642MixerUnit.ts:28-32`, `src/machines/modular/MixerRegistry.ts:70-71` y `src/ui/mtr642/Mtr642RearPanel.tsx:81,90,91,100,101`.
    - **Impacto:** contradicen la confirmación contemporánea de 6 `INSERT` TRS (`tip=send, ring=return`), aunque los 6 permanecen correctamente deshabilitados.
12. **`DEFECT-12` (Baja) — `assignStereoMix` independiente frente a botones `1-2`/`3-4` `"out"` en hardware real:**
    - **Ubicación:** `src/machines/mtr642/Mtr642MixerUnit.ts:72, 298-309`.
    - **Impacto:** permite rutear simultáneamente a `GROUP 1-2`, `GROUP 3-4` y `STEREO MIX`, mientras *OTT* mayo 1985 describe el paso directo a L/R solo cuando ambos pulsadores de grupo están afuera.

---

## 10. Aproximaciones justificadas

A falta de esquemas eléctricos y mediciones en banco, se consideran aproximaciones operativas razonables y claramente acotadas (no defectos):

- **`EqMtr642` (`Q = 0.65`, cascada RBJ `lowshelf / peaking / highshelf`):** ancho de banda de `2.013 octavas` coherente cualitativamente con *"very wide EQ bandwidths"* (*HSR* jun. 1984).
- **`PreampAriaR504` (`lineNominalVolts = 0.316`, `maxInputVolts = 3.16`, `HPF 1.2 Hz`, `harmonicColor = 0.008`, pisos de ruido `1.8e-5` / `1.8e-7`):** mantiene estabilidad numérica, ausencia de DC offset y comportamiento transparente sin inventar ICs ni impedancias.
- **`PreampMtr642` (`approxMaxGainDb = 42`, `approxSaturationKnee = 1.35`, `approxNoiseFloorRms = 3.2e-5`):** proporciona rango de ganancia y compresión progresiva sin clipeo digital abrupto (revisable cuando exista medición real).
- **`Mtr642MixerUnit` (`fader105mmToGain`, `equalPowerPan`, `ppiThreshold = 0.25`):** leyes analógicas suaves estándar en ausencia de taper/umbral de fábrica.
- **`AriaR504Config.tapeStage.playbackEqCornerHz = 2274`:** redondeo de la frecuencia teórica IEC II `70 µs` (`2273.6 Hz`).

---

## 11. Datos físicos pendientes

Permanecen estrictamente en `PENDING` (prohibido inventarlos o rellenarlos con valores típicos):

- **Ambos equipos:** esquemas eléctricos completos, listas de piezas (BOM), referencias reales de op-amps/transistores (sin atribuir `TL072`, `TL074`, `NE5532`, `4558`, etc.), tensiones de alimentación, `EIN`, `THD`, respuesta en frecuencia/fase medida y headroom real en dBu/dBV.
- **ARIA R504:** impedancia exacta en Ω de `MIC IN` (baja Z) y `LINE IN`, ganancia mín./máx. real del control `INPUT`, ubicación eléctrica de `INPUT` (pre-PRE vs. post-PRE vs. realimentación variable), sensibilidad real `MIC` vs. `LINE`, red RC exacta `70 µs`, parámetros/circuito de `Aria NR`, topología eléctrica de bounce (`PAN` L/R 1984 vs. centro 2008) y posición del `U-Joint`.
- **MTR 6-4-2:** equivalencia de entrada entre CH 1–2 (`LINE -30 dB`) y CH 3–6 (`tape return`), ley real del control `MIC/LINE GAIN`, topología activa/pasiva del EQ 3 bandas (posible interacción en red compartida vs. cascada), factor Q y pendientes reales, simetría boost/cut en extremos, punto eléctrico y normalización interna TRS de los 6 `INSERT` (`CH 1–6`), umbral exacto del LED `PPI` y taper real de los faders.

---

## 12. Pruebas existentes y cobertura faltante

### 12.1 Estado real de ejecución de las suites
> **Nota de entorno:** `vitest` y `jsdom` **no** están instalados en `node_modules` y `src/tests` está excluido de `tsconfig.json`. Las 4 suites se ejecutaron en modo lectura mediante `esbuild` + shim temporal de Vitest en Node 22 (sin modificar archivos del repositorio).

| Suite | Pruebas ejecutadas | Resultado (shim Node) | Cobertura verificada sobre PRE / EQ |
| :--- | :---: | :---: | :--- |
| `src/tests/machines/AriaR504PreEqIntegrationCorrections.test.ts` | `7` | `7 passed, 0 failed` | `hfSplitterHz = 13000` vs. `3200`, `setInputMode()` independiente, `trimDb = 0`, impedancias separadas sin `50 kΩ`, caracterización de ruido `1984504` (`r = +1.0`), integración completa |
| `src/tests/machines/AriaR504FullIntegration.test.ts` | `6` | `6 passed, 0 failed` | `PreampAriaR504` dedicado (sin `Preamp244`), ruta canónica única, `WorkletProcessorCore` standalone y emparejado, offline mixdown básico, persistencia `MixerBay` |
| `src/tests/machines/AriaR504HeadProfile.test.ts` | `10` | `10 passed, 0 failed` | Identidad exclusiva e inmutabilidad `deepFreeze` de `aria-r504-head` (incluyendo `TypeError` real en mutación), separación de `Aria NR` y cinta |
| `src/tests/machines/AriaR504Mtr642Integration.test.tsx` | `14` | `14 passed, 0 failed` *(CJS + `react-dom/server`)* | `MTR` 6 inserts `PENDING`, pad `-30 dB` a `0.01`, `EqMtr642` solo en `MID +12 @ 2 kHz > 8 dB`, `AUX 1 PRE/POST`, `PPI LED`, perfiles de conexión, flujo bidireccional básico y render SSR |

*(Total: **37 passed, 0 failed** bajo shim Node; **NO** validado aún con Vitest nativo ni con interacción DOM/jsdom.)*

### 12.2 Cobertura faltante identificada
- **`EqMtr642`:** sin barrido de `LOW (80 Hz)` ni `HIGH (12 kHz)`, sin verificación de cortes negativos (`-18 dB`), sin prueba de fase/simetría, sin interacción de las 3 bandas simultáneas y **sin prueba de transición `active: true → false → true`** (habría detectado `DEFECT-04`).
- **`PreampMtr642`:** sin prueba de correlación de ruido entre canales ni `reset()` (`DEFECT-01`), sin prueba del piso de ruido CH 1–2 `LINE` (`gainDb = 30`, `DEFECT-05`), sin curva de THD/clipping.
- **Emparejamiento R504 + MTR 6-4-2:** sin prueba que verifique el caso `r504.inputSource = 'mic'` durante el emparejamiento (`DEFECT-06`), sin prueba de **recorte de cola en render offline** (`DEFECT-03`), sin prueba de `AUX 1` en CH 3–6 vía UI (`DEFECT-07`).
- **Persistencia:** sin prueba de restauración con valores fuera de rango en `mtr642State` (`DEFECT-09`).

---

## 13. Recomendaciones ordenadas por prioridad

*(Plan propuesto para una intervención posterior autorizada — **no ejecutado**.)*

### Prioridad 1 — Defectos audibles / funcionales críticos
1. **Descorrelacionar semillas de ruido** en `PreampMtr642` (`DEFECT-01`, incluyendo `reset()` para preservar semilla distinta por canal) y en `PreampAriaR504` (`DEFECT-02`, siguiendo el patrón determinista de `MagneticTapeStage.ts:58` con `channelIndex`).
2. **Corregir `muteOfflineTailSources()` (`DEFECT-03`)** para silenciar también la salida/ruido de `mtr642State` (o deshabilitar `includeNoise` del mixer en la cola offline) cuando `aria-r504` está emparejado con `mtr-642`, restaurando el recorte limpio en `trimAndMergeOfflineTail()`.
3. **Limpiar estado `z1/z2` en `EqMtr642` (`DEFECT-04`)** al transicionar `active: true → false` (o en su defecto mantener bypass real únicamente tras `isIdentityPassThrough()`), eliminando el pico de `+3.432356`.
4. **Separar la compensación de pad `-30 dB` del escalado de ruido en `PreampMtr642` (`DEFECT-05`)** para que CH 1–2 en modo `LINE` a ganancia unitaria no sufran **`+10.63 dB`** adicionales de ruido respecto a CH 3–6.
5. **Forzar ruta de línea (`extSourceScale = 1.0`) o ignorar `mic` en `processAriaR504WithMtr642Sample()` (`DEFECT-06`)** cuando la señal proviene de `MTR TAPE LINE OUT 1..4 → ARIA R504 LINE IN 1..4`.

### Prioridad 2 — Integridad de control, suavizado y persistencia
6. **Corregir el enlace del knob `AUX 1` en CH 3–6 (`DEFECT-07`)** (aclarar/separar `tapeCueLevel` vs. `aux1Send`, o definir cómo escala `TAPE CUE` hacia `aux1Out`).
7. **Evitar `immediate = true` en actualizaciones en vivo de `Mtr642MixerUnit.applyState()` (`DEFECT-08`)** reservándolo para construcción/restauración inicial.
8. **Endurecer `normalizeMixerBaySessionState()` (`DEFECT-09`)** validando tipos y rangos de `mtr642State` (`gainDb`, `eq*Db`, `fader`, `pan`, `inputSource`), manteniendo `insertStatus = 'PENDING'`.

### Prioridad 3 — Rigor documental y pruebas automatizadas
9. **Reetiquetar `MTR_642_EQ_SPEC.gainRangeDb` (`DEFECT-10`)** documentando el rango textual contemporáneo `±15–18 dB`.
10. **Actualizar comentarios y metadatos desactualizados (`DEFECT-11`, `DEFECT-12`)** en `Mtr642MixerUnit.ts`, `MixerRegistry.ts`, `Mtr642RearPanel.tsx` (6 slots `PENDING`, manteniendo los 6 `INSERT` deshabilitados) y añadir notas cruzadas en `ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md` y `ARIA_R504_PHYSICAL_RECONSTRUCTION.md`.
11. **Ampliar la cobertura de tests** para los puntos faltantes de §12.2 e instalar/habilitar ejecución nativa de Vitest cuando corresponda.

### Prioridad 4 — Validación física pendiente (laboratorio)
12. Ejecutar el protocolo de mediciones en banco sobre unidades reales de 1984 (esquemas, ICs, impedancias `MIC`/`LINE`, rango/posición de `INPUT`, curva real del EQ MTR 6-4-2, punto exacto de los 6 `INSERT` TRS y prueba de `PAN` en bounce del R504) antes de sustituir cualquier parámetro `APPROXIMATION` o `PENDING`.
