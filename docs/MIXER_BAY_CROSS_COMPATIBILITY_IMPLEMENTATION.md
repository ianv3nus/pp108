# C.A.S.E. — Implementación de las dos conexiones cruzadas en MIXER BAY

## 1. Veredicto y matriz final

**Veredicto:** `CROSS_COMPATIBILITY_COMPLETED` *(validación funcional por software DSP/Node/WorkletProcessorCore completada; validación DOM/`jsdom`, navegador real con `AudioWorkletNode` y banco físico permanecen explícitamente pendientes).*

| Portaestudio | MTR 6-4-2 (1984) | Yamaha MM30 (1983) |
| :--- | :--- | :--- |
| **ARIA STUDIOTRACK IIII R504 (1984)** | **IMPLEMENTADO Y VALIDADO** | **IMPLEMENTADO Y VALIDADO** |
| **Yamaha MT44 (1983)** | **IMPLEMENTADO Y VALIDADO** | **IMPLEMENTADO Y VALIDADO** |

### Distinción de niveles de validación
- **Validación funcional por software (Node / Vitest / tsx):** **COMPLETADA** (rutas DSP reales, mapeo de canales/buses, bypass sin doble procesamiento, persistencia JSON, seguridad de transporte en `WorkletProcessorCore` y mixdown offline).
- **Validación de UI en navegador (`jsdom` / React DOM / Chromium):** **PENDING** (`jsdom` no está instalado en este contenedor; no se ejecutaron pruebas `.test.tsx`).
- **Validación de recursos `AudioNode` / `AudioWorkletNode` en navegador:** **PENDING** (sin navegador real en el entorno).
- **Validación física con hardware real:** **PENDING** (D5, 6 inserts TRS de MTR 6-4-2, impedancia `LINE IN` de ARIA R504, `mt-lvl-trim` y curva real en banco del BBD MN3008/MN3101/NE571N).

---

## 2. Estado inicial y hallazgos detectados al retomar

Al retomar el trabajo tras la actualización de UI de `MixerBayModal`, la arquitectura de las dos conexiones cruzadas ya estaba integrada en `MixerRegistry`, `MixerConnectionProfiles`, `MixerBaySession`, `TapeCoreKernel`, `AudioEngine`, `WorkletProcessorCore`, `AudioEngineOfflineMixdownService` y `MixerBayModal`.

Al ejecutar la verificación real con `vitest`, `tsx` y `tsc --noEmit` se detectaron y corrigieron los siguientes defectos reales:

1. **Seguridad de transporte incompleta en `WorkletProcessorCore` (`src/engine/WorkletProcessorCore.ts`):**
   - El caso `ariaR504MixerBay` solo comparaba `getAriaR504Mtr642Mixer() !== null`, omitiendo `yamaha-mm30`. Los cambios `null ↔ yamaha-mm30` y `mtr-642 ↔ yamaha-mm30` no pasaban por `evaluateMixerExchangeSafety` durante `PLAY`/`RECORD`/`PUNCH`.
   - **Corrección:** comparación exacta del mixer activo (`'mtr-642' | 'yamaha-mm30' | null`) antes de permitir cambios topológicos.
2. **Rama duplicada en `analyzeOfflineMixdownReadiness` (`src/engine/AudioEngineOfflineMixdownService.ts`):**
   - Una segunda rama `else if (machineId === 'aria-r504')` quedaba sombreada por la nueva rama añadida para MM30, impidiendo emitir los avisos de canales `ARIA R504` en modo `REC` o `SEND`.
   - **Corrección:** fusión en una única rama `aria-r504` que emite tanto avisos externos de `yamaha-mm30`/`mtr-642` (cuando están acopladas) como los avisos de canales `REC`/`SEND` del R504.
3. **Incompatibilidad de tipos heredada (upstream):**
   - `src/app/App.tsx:387`: conversión explícita de `legacyMm30` vía `unknown`.
   - `src/ui/yamahaMt44/Mm30StandaloneMixerView.tsx:35`: lectura de `YAMAHA_MM30_CONFIG.preamp.trimRangeDb.value` (no existía `micLineTrimRangeDb`).
4. **Pruebas desalineadas:**
   - `src/tests/machines/MixerBayCrossCompatibility.test.ts`: llamadas con firma antigua a `createInitialSessionForMachine` y `new AudioEngine(...)`, falta de desestructuración `{ kernel }` en `makeMt44Kernel()`, comparación de bypass MM30 sobre el mismo kernel con salto de fase en vez de dos kernels deterministas, y propagación de `activeConnectionProfileId` antiguo al cambiar `activeMixerId` sin usar `selectMixerForRecorder`.
   - `src/tests/machines/AriaR504FullIntegration.test.ts`: prueba de reproducción autónoma tras desconectar MTR 6-4-2 sin rebobinar a `positionMeters: 0` (leía cinta vacía más allá de `0.03557 m`).
   - `src/tests/machines/MixerBayBlockers.test.ts`: aserciones heredadas C1/C3/C4 actualizadas para reflejar la matriz 2×2 autorizada conservando todos los invariantes de seguridad (`FIXED_SYSTEM_LOCKED`, `mt-lvl-trim: PENDING`, 6 inserts `PENDING`, `yamaha-pb44` como patchbay accesorio y ausencia de fallback silencioso).

---

## 3. Investigación y evidencia documental de cada conexión cruzada

### A. ARIA STUDIOTRACK IIII R504 (1984) + Yamaha MM30 (1983)
- **Capacidades reales preservadas:**
  - `ARIA R504`: 4 pistas físicas, `PreampAriaR504`, `AriaR504System`, Aria NR independiente, cabezal exclusivo `aria-r504-head`, EQ de cinta 70 µs, 4 loops U-Joint y operación autónoma sin mixer.
  - `Yamaha MM30`: 4 canales de entrada independientes, 4 salidas directas `TAPE OUT` pre-fader, **0 buses de grupo** (no se simulan buses de grupo ni controles de MTR 6-4-2), PRE `PreampYamahaMm30`, control `TONE 10 kHz`, EQ gráfico estéreo de 7 bandas (`60 / 150 / 400 / 1k / 2.4k / 6k / 15k Hz`), eco analógico BBD (`MN3008 / MN3101 / NE571N`).
- **Enlace físico/DSP (`ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE`):**
  - Grabación: `MM30 TAPE OUT 1–4` (nominal -10 dB `VERIFIED`, pre-fader) → `ARIA R504 LINE IN 1–4`.
  - Retorno off-tape: `ARIA R504 LINE OUT 1–4` (salidas RCA individuales, no `MIXDOWN OUT`) → `MM30 TAPE IN 1–4`.
  - Durante cada muestra emparejada se aplica `setPairedLineInputOverride(ch, true)` de forma no destructiva (`try/finally`), evitando aplicar la escala `MIC` autónoma del R504 sin sobrescribir la selección `MIC/LINE` guardada por el usuario.
  - Datos pendientes marcados explícitamente como `PENDING`/`APPROXIMATION`: impedancia exacta `LINE IN` del ARIA R504 (opera a ganancia unitaria sin inventar atenuación) y curva medida en banco del BBD MN3008/MN3101/NE571N.

### B. Yamaha MT44 (1983) + MTR 6-4-2 (1984)
- **Evidencia documental:** publicidad contemporánea *Electronics & Music Maker* (julio 1984) referenciando la MTR 6-4-2 con Yamaha MT-44, junto a `YamahaMt44Config` (4 `LINE IN` 50 kΩ / -10 dB `VERIFIED`, 4 `LINE OUT` 2.5 kΩ / -10 dB `VERIFIED`).
- **Capacidades reales preservadas:**
  - `Yamaha MT44`: grabador independiente de 4 pistas físicas (no 6), velocidad/pitch originales, EQ de cinta 70 µs, Dolby B/C (`Mt44DolbyNe652`), sin PRE/EQ adicionales añadidos al grabador.
  - `MTR 6-4-2`: consola 6→4→2 (CH 1–2 ext + CH 3–6 cinta), 6 `PreampMtr642`, 6 `EqMtr642`, `AUX 1`/`AUX 2`, correcciones DSP D1/D2/D3/D4/D6 intactas. **D5** permanece `PENDING_HARDWARE_VERIFICATION` y los **6 INSERTS TRS** permanecen `PENDING` y deshabilitados.
- **Enlace físico/DSP (`YAMAHA_MT44_MTR_642_CONNECTION_PROFILE`):**
  - Grabación: `MTR TAPE LINE OUT 1–4` (buses de grupo 1–4) → `MT44 LINE IN 1–4` (ganancia operativa 1.0).
  - Retorno off-tape: `MT44 LINE OUT 1–4` → `MTR TAPE RETURN CH 3–6`.
  - Cuando MTR 6-4-2 está montada, **MM30 y PB44 quedan completamente omitidas** (`yamahaMt44System.mm30.reset()` y bypass total en `applyYamahaMt44Extension` y `processYamahaMt44WithMtr642Block`).
  - `mt-lvl-trim` permanece explícitamente `PENDING` de medición física en banco (sin trim arbitrario).
  - `yamaha-mt44 + null` continúa bloqueado con `FIXED_SYSTEM_LOCKED`.
  - `yamaha-pb44` permanece clasificado como `ACCESSORY_PATCHBAY` pasivo complementario (no es un grabador independiente).

---

## 4. Contratos, rutas DSP y archivos modificados en esta intervención

### Contratos reutilizados
- `src/machines/modular/MixerRegistry.ts`: matriz `compatibleRecorderIds` y metadatos preservando `PENDING` y `complementaryAccessoryIds`.
- `src/machines/modular/MixerConnectionProfiles.ts`: perfiles congelados `ARIA_R504_MTR_642_CONNECTION_PROFILE`, `ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE`, `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE`, `YAMAHA_MT44_MM30_CONNECTION_PROFILE`, `YAMAHA_PB44_MM30_CONNECTION_PROFILE`, más `processAriaR504WithMtr642Sample`, `processAriaR504WithMm30Sample`, `processYamahaMt44WithMtr642Sample` y `computeMtr642TrackExternalRecMask`.
- `src/machines/modular/MixerBaySession.ts`: `evaluateMixerExchangeSafety`, `normalizeMixerBayState` (sin fallback silencioso), `selectMixerForRecorder`, serialización/parseo JSON.
- `src/dsp/tape/TapeCoreKernel.ts`: `applyAriaR504MixerBayState`, `applyYamahaMt44MixerBayState`, `processAriaR504Block`, `processYamahaMt44WithMtr642Block`, limpieza en `reset()` y `dispose()`.
- `src/ui/modular/MixerBayModal.tsx`: selector completo 2×2 y vistas duales `aria-r504-mm30-dual-view`, `yamaha-mt44-mtr642-dual-view` y `aria-r504-mtr642-dual-view`.

### Archivos modificados para el cierre
- `src/app/App.tsx` (fix TS de conversión `legacyMm30` vía `unknown`)
- `src/ui/yamahaMt44/Mm30StandaloneMixerView.tsx` (fix TS `YAMAHA_MM30_CONFIG.preamp.trimRangeDb`)
- `src/engine/WorkletProcessorCore.ts` (guardia de seguridad completa para `null`, `mtr-642` y `yamaha-mm30` en `ariaR504MixerBay`)
- `src/engine/AudioEngineOfflineMixdownService.ts` (fusión de la rama duplicada `aria-r504` en `analyzeOfflineMixdownReadiness`)
- `src/tests/machines/AriaR504FullIntegration.test.ts` (rebobinado a 0 antes de probar reproducción autónoma)
- `src/tests/machines/MixerBayBlockers.test.ts` (actualización de C1/C3/C4 a la matriz 2×2 manteniendo bloqueos de seguridad)
- `src/tests/machines/MixerBayCrossCompatibility.test.ts` (corrección de firmas, comparación determinista de bypass MM30, pruebas de TONE/GEQ, 10 ciclos de swap en ambos grabadores y offline mixdown)

---

## 5. Pruebas ejecutadas y resultados

### Suites Vitest ejecutadas (Node)
- `src/tests/machines/MixerBayCrossCompatibility.test.ts`: **6/6 PASS**
- `src/tests/machines/AriaR504FullIntegration.test.ts`: **PASS**
- `src/tests/machines/AriaR504Mtr642PreEqCorrections.test.ts`: **6/6 PASS**
- `src/tests/machines/Mtr642DspCorrections.test.ts`: **PASS**
- `src/tests/machines/YamahaMm30AndBbd.test.ts`: **5/5 PASS**
- `src/tests/machines/YamahaMt44.test.ts`: **15/15 PASS**
- `src/tests/machines/MachineTapeContract.test.ts`: **4/4 PASS**
- `src/tests/machines/InactiveWorkspaceResourceRelease.test.ts`: **1/1 PASS**
- `src/tests/machines/MachineArchitectureDecoupling.test.ts`: **7/7 PASS**
- `src/tests/machines/PreampEqInterchangeability.test.ts`: **8/8 PASS**
- `src/tests/machines/CaseArchitecture.test.ts`: **4/4 PASS**
- `src/tests/machines/MixerBayBlockers.test.ts`: **C1–C4 PASS**; **C5 NO EJECUTABLE en Node puro** (`ReferenceError: window is not defined` al invocar `engine.play()` sin `jsdom`/WebAudio).

### Suites NO ejecutadas por entorno
- `src/tests/machines/YamahaMt44SystemIntegration.test.tsx`: **PENDING** (`jsdom` no instalado).
- `src/tests/machines/AriaR504Mtr642Integration.test.tsx`: **PENDING** (`jsdom` no instalado).
- Pruebas en navegador Chromium con inspección real de `AudioWorkletNode` y `AudioNode`: **PENDING**.

---

## 6. Mediciones DSP, aislamiento y coste de CPU (48 kHz, bloque 128, 2.00 s audio)

| Combinación | Tiempo (ms) | Audio (s) | CPU (%) | `lineL` RMS | `trk0` RMS | `trk1..3` RMS |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **ARIA R504 + MTR 6-4-2** | 908.76 | 2.00 | 45.44% | 0.28222 | 0.16800 | 0.000000 |
| **ARIA R504 + Yamaha MM30** | 492.99 | 2.00 | 24.65% | 0.49257 | 0.65108 | 0.000000 |
| **Yamaha MT44 + Yamaha MM30** *(input default `tape`)* | 463.70 | 2.00 | 23.19% | 0.00000 | 0.00000 | 0.000000 |
| **Yamaha MT44 + Yamaha MM30** *(CH1 `mic-line`, +12 dB)* | — | — | — | 0.49268 | 0.69675 | 0.000000 |
| **Yamaha MT44 + MTR 6-4-2** | 461.31 | 2.00 | 23.07% | 0.28969 | 0.17973 | 0.000000 |

### Correspondencia discreta de canales y buses (cero crosstalk medido)
- **ARIA R504 + Yamaha MM30 (4→4 directo):**
  - `CH1` → `0.32654, 0.00000, 0.00000, 0.00000`
  - `CH2` → `0.00000, 0.32654, 0.00000, 0.00000`
  - `CH3` → `0.00000, 0.00000, 0.32654, 0.00000`
  - `CH4` → `0.00000, 0.00000, 0.00000, 0.32654`
- **Yamaha MT44 + MTR 6-4-2 (4 grupos hacia 4 pistas físicas):**
  - `GRP1` → `0.20235, 0.00000, 0.00000, 0.00000`
  - `GRP2` → `0.00000, 0.20235, 0.00000, 0.00000`
  - `GRP3` → `0.00000, 0.00000, 0.20235, 0.00000`
  - `GRP4` → `0.00000, 0.00000, 0.00000, 0.20235`
- **BBD MN3008 activo en ARIA R504 + MM30:** pulso temprano `0.38359` RMS, cola retardada en bloques 15–45 `0.38023` RMS.
- **Bypass MM30/PB44 con MTR 6-4-2 en Yamaha MT44:** diferencia máxima frente a mutación extrema de GEQ (±12 dB) y BBD (level 1, repeat 0.9) = **`-Infinity dB`** (bit-idéntico en dos kernels deterministas).
- **Ciclos repetidos de intercambio (10× en cada grabador):** 10/10 instancias reemplazadas quedaron con `isDisposed() === true`, referencias nulas tras desconexión y cero instancias duplicadas.
- **Guardias de transporte en `WorkletProcessorCore`:**
  - `R504 MM30 → MTR` bloqueado en `PLAY`: `true`
  - `R504 MM30 → null` bloqueado en `PLAY`: `true`
  - `R504 MM30 → null` permitido en `STOP`: `true`
  - `MT44 MM30 → MTR` bloqueado en `PLAY`: `true`
  - `MT44 MM30 → MTR` permitido en `STOP`: `true`
  - `MT44 MTR → MM30` bloqueado en `RECORD`: `true`

---

## 7. Estado de hallazgos MB-09 a MB-12 y pendientes

| ID | Estado | Nota |
| :--- | :--- | :--- |
| **MB-09** | **Abierto (no bloqueante)** | En `processAriaR504Block` (rama MTR) y `processYamahaMt44WithMtr642Block`, `aux2ReturnIn`, `twoTrackInL` y `twoTrackInR` siguen pasándose como `0`. No afecta la matriz 2×2 ni la ruta principal de grabación/retorno. |
| **MB-10** | **Abierto (no bloqueante)** | `Mtr642MixerUnit.fillTelemetry()` sigue sin conectarse a `TapeCoreKernel.fillTelemetrySnapshot()`. Los LEDs `PPI` en UI permanecen apagados sin afectar el audio. |
| **MB-11** | **Resuelto en MM30 y MTR 6-4-2** | Tanto `Mtr642MixerUnit.dispose()` como `Mm30MixerUnit.dispose()` ejecutan `this.reset()` antes de marcar `this.disposed = true`. Otras unidades fuera del alcance (`ClarionXa5500MixerUnit`, `YamahaMt44System`) no se modificaron. |
| **MB-12** | **Abierto (no bloqueante)** | `structuredClone` permanece en rutas de actualización no críticas de estado. Fuera del alcance de esta intervención. |
| **ENV-01** | **PENDING** | Sin `jsdom` ni navegador real para validar DOM/React y `AudioNode` nativos. |
| **HW-01** | **PENDING** | D5 (`PENDING_HARDWARE_VERIFICATION`), 6 INSERTS TRS (`PENDING`), impedancia `LINE IN` de R504 (`PENDING`), `mt-lvl-trim` (`PENDING`), curva real en banco `MN3008/MN3101/NE571N` (`PENDING`). |

---

## 8. Conclusión de cierre

Las cuatro combinaciones de la matriz `MIXER BAY` (**ARIA R504 + MTR 6-4-2**, **ARIA R504 + Yamaha MM30**, **Yamaha MT44 + Yamaha MM30** y **Yamaha MT44 + MTR 6-4-2**) disponen de rutas DSP reales, independientes y verificadas por software, con persistencia JSON completa, mixdown offline, aislamiento de canales/buses, limpieza determinista de recursos y bloqueo seguro durante estados de transporte activos.
