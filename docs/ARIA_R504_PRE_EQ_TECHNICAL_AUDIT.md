# C.A.S.E. — Auditoría Técnica Profunda de PRE y EQ
## ARIA STUDIOTRACK IIII R504 (1984)

> **Alcance estricto:** Auditoría técnica de solo lectura sobre la implementación DSP actual frente a la evidencia histórica y forense. **No se ha modificado código fuente, parámetros DSP, configuraciones, perfiles, routing ni pruebas.**

> **Documentos de referencia:**
> - `/docs/ARIA_R504_HEAD_RESEARCH.md`
> - `/docs/ARIA_R504_PHYSICAL_RECONSTRUCTION.md`
> - `/docs/ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md`

---

## Taxonomía de Evidencia Aplicada

`VERIFIED_PRIMARY` | `VERIFIED_CONTEMPORARY` | `INFERRED` | `APPROXIMATION` | `PENDING` *(más `VERIFIED` cuando aparece literalmente en código, precisando su alcance real en la columna de evidencia)*.

---

## 1. Arquitectura `PRE MIC` Actual

### 1.1 Implementación examinada
- **`src/dsp/preamps/PreampAriaR504.ts`** (líneas 19–220): instancia dedicada creada vía `createChannelPreamp(this.sampleRate, ARIA_R504_HARDWARE_CONFIG.preamp)` (`src/dsp/preamps/TascamPreamp.ts:49-51`).
- **`src/machines/ariaR504/AriaR504System.ts`** (líneas 181–186, 636–639): cuatro instancias independientes de `PreampAriaR504`, una por canal.

### 1.2 Flujo efectivo real en modo `mic`
1. La entrada externa se multiplica por `extSourceScale = 1.85` (~`+5,34 dB`, `AriaR504System.ts:636`).
2. Entra a `this.preamps[i].processSample(inputs.chIn[i] * 1.85, true)` (`AriaR504System.ts:637`).
3. **Hallazgo crítico de cableado:** `AriaR504System.ts` **nunca llama** a `setInputMode('mic')` ni a `setTrimDb(...)` en `PreampAriaR504`.
   - Por lo tanto, `this.inputMode` permanece bloqueado en `'line'` (`PreampAriaR504.ts:91`).
   - `this.trimDb` permanece bloqueado en **`0 dB`** (`gainLinear = 1.0`, `PreampAriaR504.ts:92-93`). El rango `trimRangeDb = 40` no se ejercita en audio en tiempo real ni offline.
4. Dentro de `PreampAriaR504.processSample`:
   - HPF de acoplamiento AC de entrada (`fc = 1,2 Hz`, 1.er orden).
   - Ruido referido a entrada (`1.8e-7` RMS aprox.) + ganancia (`1.0`, fija) + ruido post-etapa (`1.8e-5` RMS aprox.).
   - Coloración polinómica asimétrica (`harmonicColor = 0.008`: `gained + 0.008 * (0.08 * norm² * railLimit - 0.09 * norm² * gained)`).
   - Limitación suave `tanh` sobre `knee = 0.8 * railLimit`, techo `0.98 * railLimit` (`railLimit = NOMINAL_0VU_INTERNAL * 10`).
   - HPF de acoplamiento AC de salida (`fc = 1,2 Hz`, 1.er orden).
5. **El control físico `INPUT` (`ch.inputLevel`) se aplica *después* del preamplificador** (`const extIn = preamped * levelToGain(ch.inputLevel)`, `AriaR504System.ts:638`). En consecuencia, subir o bajar `INPUT` no modifica el ruido referido a entrada, la coloración ni la saturación interna de `PreampAriaR504`.

### 1.3 Inconsistencia crítica de impedancia y semilla de ruido
- **Impedancia `50000 Ω` (`PENDING`) vs. baja impedancia documentada (`VERIFIED_CONTEMPORARY`):** tanto `PreampAriaR504.ts:23-27` como `AriaR504Config.ts:328` declaran `inputImpedanceOhms: 50000` (`PENDING`). *One Two Testing* (abril de 1984, `#6517`) documenta explícitamente **`"mic input (low impedance)"`**. El valor `50 kΩ` no respalda una entrada de micrófono de baja impedancia (y no debe confundirse con los `50 kΩ` verificados del jack del MTR 6-4-2). No se propone ningún valor sustituto en Ω hasta medición física o esquema.
- **Semilla de ruido idéntica en los 4 canales (`PreampAriaR504.ts:95`):** `private noiseSeed = 1984504;` es idéntico en las cuatro instancias, generando ruido **totalmente correlacionado** entre los canales 1–4 cuando graban simultáneamente.

---

## 2. Arquitectura `PRE LINE` Actual

- **Misma instancia y misma topología DSP:** `PreampAriaR504` ejecuta exactamente el mismo código de filtrado AC (`1,2 Hz`), ruido (`1.8e-7` / `1.8e-5`), coloración (`0.008`), saturación `tanh` y ganancia (`trimDb = 0 dB`, `gainLinear = 1.0`).
- **Única diferencia real respecto a `MIC` en runtime:** `extSourceScale = 1.0` en lugar de `1.85` (`AriaR504System.ts:636`).
- **Parámetros declarados (`APPROXIMATION`):** `lineNominalVolts = 0.316 V` (~`-10 dBV`), `maxInputVolts = 3.16 V` (`+10 dBV`), `inputImpedanceOhms = 50000` (`PENDING`). Ninguno procede de hoja de datos o manual de servicio del R504.

---

## 3. Comparación entre `PRE MIC` y `PRE LINE`

| Aspecto | `PRE MIC` (runtime real) | `PRE LINE` (runtime real) | Evidencia histórica |
| :--- | :--- | :--- | :--- |
| Clase DSP instanciada | `PreampAriaR504` | `PreampAriaR504` (idéntica) | Topología real `PENDING` |
| `inputMode` interno real | `'line'` *(nunca se llama `setInputMode`)* | `'line'` | — |
| `trimDb` interno real | `0 dB` *(nunca se llama `setTrimDb`)* | `0 dB` | Rango real de `INPUT` `PENDING` |
| `trimDb` en `session.mixer` | **`40 dB`** (`AudioEngine.ts:17666`) | **`0 dB`** (`AudioEngine.ts:17666`) | **Desalineación fantasma** entre metadata de sesión y motor real |
| Escalado previo al PRE | `extSourceScale = 1.85` (`+5,34 dB`) | `1.0` (`0 dB`) | Diferencia física MIC/LINE `PENDING` (típicamente mayor) |
| Impedancia declarada | `50000 Ω` (`PENDING`) | `50000 Ω` (`PENDING`) | **Inconsistente para MIC:** *OTT* abr. 1984 dice `"low impedance"` |
| HPF AC / color / ruido | `1,2 Hz` / `0.008` / semilla fija `1984504` | Idéntico | Todo `APPROXIMATION` |
| Nivel `INPUT` (`ch.inputLevel`) | Aplicado **post-PRE** (`levelToGain`) | Aplicado **post-PRE** (`levelToGain`) | Posición física real `PENDING` |

---

## 4. Auditoría de EQ de Cinta (`70 µs`)

### 4.1 Verificación técnica de la implementación actual
- **Constante de tiempo:** `70 µs` (`VERIFIED_CONTEMPORARY` + etiqueta frontal CrO₂), pasada explícitamente como argumento `70` en `AriaR504System.ts:262, 332, 385`.
- **Frecuencia de esquina:** `2274 Hz` (`AriaR504Config.ts:311`; teórica $1/(2\pi \cdot 70\times 10^{-6}) = 2273{,}6\text{ Hz}$, clasificada correctamente como `INFERRED` de IEC II, **no** medición del circuito RC real del R504).
- **Implementación en `MagneticTapeStage.ts`:**
  - `playback70usFilter.setParameters('highshelf', 2274, 0.707, -1.5, true)` (`MagneticTapeStage.ts:74`).
  - Se aplica **exclusivamente en reproducción** (`processPlaybackSample`, líneas 568–570), junto con `contourFilter` (`highshelf @ 3800 Hz`, `+0.8 dB` para `tdk-sa`, `TapeProfiles.ts:73`).
  - En grabación (`processRecordSample`, líneas 249–312) **no** existe red complementaria de preénfasis `70 µs` (solo `biasTiltFilter @ 5500 Hz`, que da `0 dB` cuando `deltaBias = 0`, más `hfSplitterLp` y saturación MOL/SOL).

### 4.2 Hallazgo crítico de configuración ignorada (`stageConfig = undefined`)
- En **`AriaR504System.ts:199-204`**, las cuatro instancias de cinta se construyen así:
  ```ts
  new MagneticTapeStage(this.sampleRate, undefined, 0) // ... 1, 2, 3
  ```
- **Consecuencia real:** `ARIA_R504_HARDWARE_CONFIG.tapeStage` **no se pasa al constructor**.
  - `ARIA_R504_HARDWARE_CONFIG.tapeStage.hfSplitterHz = 13000` (`AriaR504Config.ts:310`) queda **completamente ignorado**.
  - `MagneticTapeStage.ts:59` cae silenciosamente al valor por defecto **`hfSplitterHz = 3200 Hz`**.
  - Los demás valores (`playbackEqCornerHz = 2274`, `playbackEqShelfDb = -1.5`, `solDriveScale = 1.45`, `noiseScale = 1.0`) coinciden numéricamente con los defaults internos de `MagneticTapeStage.ts:60-63`, heredados de la calibración base genérica (incluso el comentario de línea 73 dice literalmente *"balancing record pre-emphasis & Permalloy head response"*).

### 4.3 Relación con la velocidad `3¾ ips` y posibles duplicaciones
- `AriaR504System.ts:560` llama a `setTapeSpeedRatio(speedRatio)`, pero `MagneticTapeStage.ts:140-142` solo aplica cambios de contorno/SOL/ruido cuando `tapeSpeedRatio < 0.75`. Con el pitch del R504 (`±10 %` → `0.9..1.1`), esos ajustes no actúan (`0 dB`, `1.0×`).
- **Sin duplicación:** la EQ `70 µs` existe únicamente en `MagneticTapeStage` (no se repite en `AriaR504HeadStage` ni en `AriaNR`).
- **Balance tonal neto en señal plana (`tdk-sa`):** `-1.5 dB` (`playback70usFilter @ 2274 Hz`) + `+0.8 dB` (`contourFilter @ 3800 Hz`) = atenuación residual neta en agudos (~`-0.7 dB` aprox. en banda alta, sin contar pérdidas de cabezal). Este balance no procede de medición del R504.

---

## 5. Auditoría de `Aria NR` (Separación Funcional)

- **Archivo:** `src/dsp/noise-reduction/AriaNR.ts` (líneas 1–257).
- **Separación confirmada:** `AriaNR` vive como módulo independiente (`electronics-nr`). **No** está mezclado dentro de `AriaR504HeadStage` (`embeddedInHeadStage: false`) ni dentro de `MagneticTapeStage`. **No** es Dolby/dbx ni un EQ convencional de canal.
- **Mecanismo actual (`APPROXIMATION`):**
  - Crossover complementario de 1.er orden (`approxSplitFreqHz = 1850 Hz`, `low + high === x` exactamente).
  - Codificador (`REC`): `y = low + high * (1 + alpha)`, con `alpha` máximo de `~1.66` (`approxMaxBoostDb = 8.5 dB`) en niveles bajos que decrece suavemente a `0` en niveles altos (`approxKneeLevel = 0.045`, ataque `4,5 ms`, recuperación `48 ms`). Usa `boostedHighPreview` para igualar el dominio de envolvente del decodificador.
  - Decodificador (`PLAY`): `y = low + high / (1 + alpha)` rastreando `|high|` de la señal recibida.
- **Ubicación y simetría:**
  - `REC`: `AriaNREncoder` actúa **antes** de `MagneticTapeStage` y `AriaR504RecordHeadStage` (`AriaR504System.ts:647-648`).
  - `PLAY`: `AriaNRDecoder` actúa **después** de `AriaR504PlaybackHeadStage` y `MagneticTapeStage` (`AriaR504System.ts:591-593`).
  - Esta ubicación refleja correctamente la arquitectura física de un sistema complementario en cinta. No obstante, las pérdidas de cabezal, el ruido y el shelf `-1.5 dB @ 2274 Hz` modifican ligeramente `|high|` antes del decodificador, causando una desviación de seguimiento moderada a niveles intermedios (no contrastable aún sin mediciones reales de `Aria NR`).
- **Paridad realtime/offline:** idéntica (ambos usan `AriaR504System`).
- **Estado de parámetros:** `originalIcOrTopology`, `transitionFrequencyHz`, `compressionThresholdDb`, `compressionRatio`, `attackTimeMs`, `releaseTimeMs` y `boostCurveDb` siguen correctamente en **`PENDING` (`null`)**.

---

## 6. Confirmación de Ausencia de EQ Convencional por Canal

Se verificó por búsqueda directa en `src/machines/ariaR504/`, `src/ui/ariaR504/`, `src/dsp/preamps/PreampAriaR504.ts` y `src/dsp/noise-reduction/AriaNR.ts`:
- **Cero** referencias a `eqLow`, `eqMid`, `eqHigh`, `Equalizer`, `ChannelEq`, `EqMtr`, `Preamp244`, `Preamp246` o `Mm30`.
- `AriaR504Config.ts:338-348, 393` declara explícitamente `equalizer: { topology: 'none', circuitModel: 'none' }` y `hasEq: false`.
- **Confirmado:** el R504 aislado **no** ha heredado EQ convencional de TASCAM 244/246, Yamaha MM30, MTR 6-4-2 ni de otros Portastudios.

---

## 7. Diagrama de Señal de Grabación (Implementación Efectiva Real)

```text
  inputs.chIn[i] (canal en modo 'rec')
          │
          ▼
  × extSourceScale  (mic: 1.85 ≈ +5.34 dB | line: 1.0)         [AriaR504System.ts:636]
          │
          ▼
  PreampAriaR504.processSample(x, true)                        [PreampAriaR504.ts:178]
    ├─ HPF entrada 1.2 Hz (APPROX)
    ├─ ruido in (1.8e-7, semilla fija 1984504)
    ├─ ganancia = 1.0 (trimDb = 0 dB FIJO; setTrimDb NO llamado)
    ├─ ruido post (1.8e-5, semilla fija 1984504)
    ├─ coloración asimétrica (0.008, APPROX) + tanh limit
    └─ HPF salida 1.2 Hz (APPROX)
          │
          ▼
  × levelToGain(ch.inputLevel)  (INPUT aplicado POST-PRE!)     [AriaR504System.ts:638]
          │
          ├──► (+ bounceSum si hay canales en 'send')          [AriaR504System.ts:641]
          ▼
  U-Joint EFFECT SEND/RETURN (bypass si uJointBridged)         [AriaR504System.ts:642-644]
          │
          ▼
  AriaNREncoder (fijo; split 1850 Hz, max +8.5 dB, APPROX)     [AriaR504System.ts:647]
          │
          ▼
  MagneticTapeStage.processRecordSample()                      [AriaR504System.ts:648]
    ├─ stageConfig = undefined → hfSplitterLp = 3200 Hz (¡NO 13000 Hz!)
    ├─ biasTiltFilter @ 5500 Hz (0 dB nominal)
    ├─ saturación MOL/SOL 2× oversampling (tdk-sa, APPROX)
    └─ (SIN preénfasis 70 µs complementario en REC)
          │
          ▼
  AriaR504RecordHeadStage (core loss 18.5 kHz, APPROX)         [AriaR504System.ts:648]
          │
          ▼
  SparseTapeMedium write (erase residual -68 dB, APPROX)       [AriaR504System.ts:656/664]
```

---

## 8. Diagrama de Señal de Reproducción (Implementación Efectiva Real)

```text
  SparseTapeMedium read (cubicHermiteRead)                     [AriaR504System.ts:562]
          │
          ▼
  applyTrackCrosstalk (-50 dB adyacente, VERIFIED_CONTEMP.)    [AriaR504System.ts:570]
          │
          ▼
  AriaR504PlaybackHeadStage                                    [AriaR504System.ts:591]
    ├─ headBump (0 dB, bypassed)
    ├─ Wallace sinc causal (g = 1.5 µm, f_null = 63.5 kHz, APPROX)
    ├─ core loss 20.5 kHz (APPROX)
    └─ azimuth tilt (0 dB nominal)
          │
          ▼
  MagneticTapeStage.processPlaybackSample()                    [AriaR504System.ts:592]
    ├─ contourFilter highshelf @ 3800 Hz (+0.8 dB tdk-sa, APPROX)
    ├─ playback70usFilter highshelf @ 2274 Hz (-1.5 dB, APPROX/INFERRED)
    └─ + ruido base y de modulación de cinta
          │
          ▼
  AriaNRDecoder (fijo; split 1850 Hz, 1/(1+alpha), APPROX)     [AriaR504System.ts:593]
          │
          ▼
  U-Joint EFFECT SEND/RETURN (bypass si uJointBridged)         [AriaR504System.ts:600-602]
          │
          ▼
  × levelToGain(ch.outputLevel)                                [AriaR504System.ts:603-604]
          │
          ├──► LINE OUT RCA (individual) + VU Meter
          ├──► Si 'send': suma mono a bounceBus (PAN ignorado/centrado)
          └──► Si 'play': equalPowerPan(OUT-PAN) → MIXDOWN / MONITOR L/R
               (× internalToAudioScale = 2.5 en TapeCoreKernel.ts:5750-5767)
```

*(Nota: la ubicación real del `U-Joint`, de `Aria NR` y de la etapa de suma de `bounce` en el hardware de 1984 sigue siendo `PENDING` sin esquema.)*

---

## 9. Inventario y Clasificación de Parámetros DSP por Evidencia

| Módulo | Parámetro | Valor actual | Tag en código | Clasificación documental real |
| :--- | :--- | :--- | :--- | :--- |
| `PreampAriaR504.ts` | `inputImpedanceOhms` | `50000` Ω | `PENDING` | `PENDING` *(inconsistente para MIC baja Z)* |
| `PreampAriaR504.ts` | `micNominalVolts` / `lineNominalVolts` / `maxInputVolts` | `0.001` / `0.316` / `3.16` V | `APPROXIMATION` | `APPROXIMATION` |
| `PreampAriaR504.ts` | `trimRangeDb` | `40` dB | `APPROXIMATION` | `APPROXIMATION` *(código inactivo en runtime)* |
| `PreampAriaR504.ts` | `harmonicColor` | `0.008` | `APPROXIMATION` | `APPROXIMATION` *(polinomio asimétrico propio)* |
| `PreampAriaR504.ts` | `electronicNoiseInternal` / `inputReferredNoiseInternal` | `1.8e-5` / `1.8e-7` | `APPROXIMATION` | `APPROXIMATION` *(semilla idéntica 4 canales)* |
| `PreampAriaR504.ts` | HPF entrada/salida | `1.2` Hz | *(comentario)* | `APPROXIMATION` |
| `AriaR504System.ts` | `extSourceScale` (`mic`/`line`) | `1.85` / `1.0` | *(comentario)* | `APPROXIMATION` |
| `AriaR504Config.ts` | `tapeStage.hfSplitterHz` | `13000` Hz | `APPROXIMATION` | `APPROXIMATION` *(no usado; runtime = **`3200 Hz`**)* |
| `AriaR504Config.ts` | `tapeStage.playbackEqCornerHz` | `2274` Hz | `VERIFIED` | `INFERRED` *(desde IEC II `70 µs`)* |
| `AriaR504Config.ts` | `tapeStage.playbackEqShelfDb` | `-1.5` dB | `APPROXIMATION` | `APPROXIMATION` *(default heredado de `MagneticTapeStage`)* |
| `AriaR504Config.ts` | `tapeStage.solDriveScale` | `1.45` | `APPROXIMATION` | `APPROXIMATION` *(default heredado de `MagneticTapeStage`)* |
| `AriaR504Config.ts` | `tapeStage.noiseScale` | `1.0` | `APPROXIMATION` | `APPROXIMATION` *(default heredado de `MagneticTapeStage`)* |
| `AriaR504Config.ts` | `eqMicroseconds` | `70` µs | `VERIFIED` | `VERIFIED_CONTEMPORARY` |
| `AriaNR.ts` | `approxSplitFreqHz` | `1850` Hz | `APPROXIMATION` | `APPROXIMATION` |
| `AriaNR.ts` | `approxMaxBoostDb` | `8.5` dB | `APPROXIMATION` | `APPROXIMATION` |
| `AriaNR.ts` | `approxEnvelopeAttackMs` / `ReleaseMs` | `4.5` / `48` ms | `APPROXIMATION` | `APPROXIMATION` |
| `AriaNR.ts` | `approxKneeLevel` | `0.045` | `APPROXIMATION` | `APPROXIMATION` |
| `AriaR504Config.ts` | `equalizer.topology` / `hasEq` | `'none'` / `false` | — | `VERIFIED_CONTEMPORARY` |
| `TapeCoreKernel.ts` | `internalToAudioScale` | `2.5` | *(sin tag)* | `APPROXIMATION` *(escala de bus de salida)* |

---

## 10. Inconsistencias Detectadas (Resumen Ejecutivo)

1. **`MagneticTapeStage` recibe `undefined` como `stageConfig`** (`AriaR504System.ts:199-204`), descartando silenciosamente `ARIA_R504_HARDWARE_CONFIG.tapeStage` y ejecutando `hfSplitterLp = 3200 Hz` en vez de `13000 Hz`.
2. **`PreampAriaR504.setInputMode()` y `setTrimDb()` nunca se invocan** en `AriaR504System.ts`, dejando `inputMode = 'line'` y `trimDb = 0 dB` fijos y aplicando `ch.inputLevel` post-preamplificador.
3. **Desalineación entre `session.mixer` y el motor real:** `AudioEngine.ts:17666` sincroniza `trimDb = 40` cuando `inputSource === 'mic'`, mientras el audio real usa `trimDb = 0` + `extSourceScale = 1.85`.
4. **Impedancia `50000 Ω` (`PENDING`) contradictoria** con la evidencia contemporánea de entrada **`MIC` de baja impedancia** (*OTT* abr. 1984 `#6517`).
5. **Ruido correlacionado en los 4 preamplificadores:** semilla fija idéntica `1984504` en las 4 instancias de `PreampAriaR504`.
6. **Divergencia en `PAN` de bounce:** `AriaR504System.ts:615` usa suma mono sin PAN (guía 2008), frente a la descripción textual de 1984 (`SEND` izq. / `REC` der.). *(Documentada como pendiente de prueba física.)*
7. **Etiqueta `VERIFIED` en `playbackEqCornerHz = 2274`:** la constante de `70 µs` es `VERIFIED_CONTEMPORARY`, pero `2274 Hz` es un cálculo teórico (`INFERRED` de IEC II), no una medición de red RC del R504.

---

## 11. Parámetros Heredados o sin Respaldo

- **`playbackEqShelfDb = -1.5 dB` y `solDriveScale = 1.45`:** valores por defecto genéricos de `MagneticTapeStage.ts` (calibrados originalmente para cabeza Permalloy / TASCAM según el comentario de la línea 73).
- **`hfSplitterHz = 3200 Hz` efectivo en runtime:** fallback por defecto de `MagneticTapeStage.ts:59` al recibir `undefined`.
- **`tdk-sa` (`TapeProfiles.ts:57-76`):** perfil explícitamente documentado como aproximación calibrada sobre referencia `TASCAM 244 / TEAC 144` (p. ej. `hfContourDb = +0.8 dB`, `mol = +4.5 dB`, `sol = -3.5 dB`).
- **Coloración polinómica de `PreampAriaR504` y `extSourceScale = 1.85`:** aproximaciones operativas sin respaldo de circuito del R504.

---

## 12. Diferencias entre Realtime y Offline

- **Paridad de ruta DSP:** **ALTA.** Tanto el modo en tiempo real (`WorkletProcessorCore` → `TapeCoreKernel.processAriaR504Block`) como el mixdown offline (`AudioEngineOfflineMixdownService` → `offKernel.processAriaR504Block`) ejecutan el **mismo** `AriaR504System.processSample()` y el **mismo** `internalToAudioScale = 2.5`.
- **Diferencias intencionales del render offline (`AudioEngineOfflineMixdownService.ts:414-422, 548-559`):**
  - Fuerza `mode: 'play'` en canales armados y `footswitchClosed: false` para reproducir cinta sin sobrescribir.
  - Al silenciar las colas de efectos (`muteOfflineTailSources`), pone `outputLevel = 0` en lugar de usar `setOfflineTapeReadMuted(true)` (el resultado silencia correctamente el hiss de cinta hacia las salidas).
- **Sin diferencias ocultas** de EQ, PRE ni Aria NR entre realtime y offline.

---

## 13. Archivos y Funciones Involucrados

- `src/dsp/preamps/PreampAriaR504.ts` — `ARIA_R504_PREAMP_HARDWARE_CONFIG`, `PreampAriaR504` (`setInputMode`, `setTrimDb`, `processSample`, `nextNoise`).
- `src/dsp/preamps/TascamPreamp.ts` — `createChannelPreamp` (enrutamiento explícito a `PreampAriaR504`, sin fallback a `Preamp244`).
- `src/machines/ariaR504/AriaR504Config.ts` — `ARIA_R504_HARDWARE_CONFIG` (`tapeStage`, `preamp`, `equalizer`, `noiseReduction`).
- `src/machines/ariaR504/AriaR504System.ts` — constructor (instanciación de `preamps`, `tapeStages`, `nrEncoders`, `nrDecoders`), `applyState`, `processSample`.
- `src/dsp/tape/MagneticTapeStage.ts` — constructor (defaults `3200 / 2274 / -1.5 / 1.45`), `reconfigureBiasAndProfile`, `processRecordSample`, `processPlaybackSample`.
- `src/dsp/tape/TapeProfiles.ts` — `TAPE_PROFILES['tdk-sa']`.
- `src/dsp/noise-reduction/AriaNR.ts` — `ARIA_NR_PROFILE`, `AriaNREncoder`, `AriaNRDecoder`.
- `src/dsp/heads/AriaR504HeadStage.ts` — perfil y etapas REC/PLAY del cabezal exclusivo.
- `src/dsp/tape/TapeCoreKernel.ts` — `processAriaR504Block` (líneas 5668–5780).
- `src/engine/AudioEngine.ts` — `syncSessionMixerFromAriaR504Extension` (líneas 17654–17687).
- `src/engine/AudioEngineOfflineMixdownService.ts` — preparación/mute offline de `aria-r504` (líneas 412–435, 548–572).
- `src/engine/WorkletProcessorCore.ts` — mensajes `ariaR504Extension` y `ariaR504MixerBay`.

---

## 14. Correcciones Técnicamente Justificables *(NO aplicadas en esta fase de auditoría)*

1. **Pasar `ARIA_R504_HARDWARE_CONFIG.tapeStage` al constructor de `MagneticTapeStage`** en `AriaR504System.ts` (o confirmar explícitamente si se desea mantener `3200 Hz` como divisor MOL/SOL — pasar `13000 Hz` altera de forma notable la respuesta de saturación HF y debe decidirse con escucha/pruebas).
2. **Descorrelacionar la semilla `noiseSeed`** por índice de canal en `PreampAriaR504` (higiene DSP básica, sin alterar identidad histórica).
3. **Alinear `PreampAriaR504` con `AriaR504System` y `AudioEngine.syncSessionMixerFromAriaR504Extension`:** eliminar la desalineación fantasma `trimDb = 40` en metadata de sesión frente a `trimDb = 0` en audio real, y conectar coherentemente `setInputMode()` / `setTrimDb()` si se aprueba una revisión DSP futura.
4. **Separar documentalmente `inputImpedanceOhms` de MIC y LINE** (marcando MIC como baja impedancia `PENDING` en Ω, eliminando la asociación con `50000 Ω`).
5. **Ajustar la etiqueta de `playbackEqCornerHz = 2274`** de `VERIFIED` a `INFERRED` (derivada de IEC II `70 µs`).

## 15. Datos que Deben Permanecer `PENDING`

- Topología interna, ICs/transistores, impedancias exactas en Ω (MIC baja Z y LINE), sensibilidades nominales, headroom (1 % THD), EIN, THD, rango real de `INPUT` y ubicación física de `U-Joint` en `PreampAriaR504`.
- Curva exacta, frecuencia de transición, umbral, ratio, ataque, liberación e IC de `Aria NR`.
- Red RC real de grabación/reproducción `70 µs` del R504.
- Frecuencia y corriente del oscilador de bias/borrado.
- Ley y comportamiento eléctrico exacto de `PAN` en bounce (1984 L/R vs. 2008 centro).
- Datos físicos y electromagnéticos del cabezal `aria-r504-head`.

## 16. Riesgos de Alterar la Identidad Sonora del R504

- **Cambiar `hfSplitterHz` de `3200 Hz` a `13000 Hz`** en `MagneticTapeStage` reduciría la compresión SOL en la banda `3.2–13 kHz`, haciendo que la cinta suene significativamente más brillante y menos comprimida en agudos altos — validar antes con pruebas de regresión y escucha.
- **Activar `trimDb = 40 dB` dentro de `PreampAriaR504`** sin recalibrar niveles ni `extSourceScale` multiplicaría por `100×` la ganancia en modo MIC y dispararía la saturación `tanh` y el ruido interno.
- **Quitar o modificar `AriaNR` o el shelf `70 µs`** sin mediciones físicas alteraría arbitrariamente el balance tonal y la relación señal/ruido del sistema frente a las referencias de prueba existentes.
