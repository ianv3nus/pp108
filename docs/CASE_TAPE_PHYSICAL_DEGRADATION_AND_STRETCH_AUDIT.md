# C.A.S.E. — Auditoría de Desgaste Acumulativo y Estiramiento Físico de Cintas
**Modo:** `READ-ONLY` (sin cambios en código de producción, DSP, perfiles, persistencia, transporte, routing, UI, sesiones, pruebas ni documentación previa)
**Fecha de auditoría:** 2026-12-19
**Repositorio:** `sesionesultravioleta-crypto/pp99` (nota: el contenedor no incluye directorio `.git`)

---

## Resumen Ejecutivo

C.A.S.E. **no** modela el estiramiento físico progresivo de la cinta magnética ni un desgaste magnético acumulativo completo derivado del uso real. La arquitectura sí posee una estructura de datos persistente por cassette (`magneticState`, `mechanicalState`, `chemicalState`, `shellState`, `defects`, `history`), simulación **manual** de envejecimiento químico/print-through y defectos físicos localizados (desde el diálogo técnico), contadores automáticos de pasadas de escritura/borrado y metros de *shuttle* (`FF`/`RW`), y un acoplamiento mecánico parcial que eleva el *wow & flutter* a partir de `frictionCoefficient`. Sin embargo, la reproducción y grabación normales **no** degradan la cinta de forma progresiva, `coercivityRetention` **no** actúa en reproducción (sólo en grabación), `binderIntegrity` no llega al DSP, el renderizado offline omite el *wow & flutter* del soporte, y el *AudioWorklet* no recibe en vivo el nuevo `mediumWowFlutterPercent` tras cada evento de *shuttle*.

---

## A. Estado General

| Dominio evaluado | Estado | Síntesis |
| :--- | :--- | :--- |
| Desgaste magnético acumulativo por uso automático | **`NOT_IMPLEMENTED`** | `cumulativeWritePasses` y `cumulativeErasePasses` se incrementan automáticamente en `RecordingEngine.ts`, pero nunca reducen `coercivityRetention`, nivel, HF, saturación ni piso de ruido. |
| Envejecimiento magnético / print-through manual | **`PARTIALLY_IMPLEMENTED`** | `applyStorageAging()` reduce `coercivityRetention` y `binderIntegrity` y graba eco *print-through* destructivo en `SparseTapeMedium`, pero sólo por disparo manual en `TechnicalAuditDialog.tsx`. `coercivityRetention` sólo afecta grabación, no reproducción. |
| Deterioro mecánico acumulativo por uso automático | **`PARTIALLY_IMPLEMENTED`** | Sólo `FAST_FORWARD`, `REWIND`, `ZERO_RETURN` y `SEARCH_MEMORY` llaman a `applyTransportStress(..., false)` cuando se supera `1.0 m`, aumentando `cumulativeShuttleMeters` y `frictionCoefficient` (y el *wow & flutter* en hilo principal). `PLAY` y `RECORD` no acumulan estrés; `tensionAnomaly` está fijado a `false`. |
| Estiramiento físico progresivo de la cinta | **`NOT_IMPLEMENTED`** | Cero implementación de elongación, *creep*, deformación longitudinal o cambio de `totalLengthMeters`/`durationMinutes` por uso. Sólo existe un consejo textual estático en `CompactCassetteLibrary.ts`. |
| Variaciones de velocidad / estabilidad temporal por desgaste | **`PARTIALLY_IMPLEMENTED`** | `frictionCoefficient` (y `tensionAnomalies`, `guideRollersSmooth`, `housingIntact`) aumentan el pico DIN de *wow & flutter* hasta `0.35%` mediante `computeCassetteAdditionalWowFlutterPercent()`, pero sin deriva lenta acumulativa de velocidad ni sincronización offline/worklet en vivo. |
| Historial persistente por cinta independiente de sesión/máquina | **`PARTIALLY_IMPLEMENTED`** | El estado existente (`magneticState`, `mechanicalState`, `chemicalState`, `shellState`, `defects`, `history`) se serializa/restaura completo en paquetes portátiles y al montar cintas en otras máquinas, pero faltan `playCount`, `rewindCount`, `fastForwardCount`, tiempo acumulado de transporte y campos de estiramiento. |
| Diferencias reales entre cinta nueva y usada en audio | **`PARTIALLY_IMPLEMENTED`** | Existen diferencias audibles para: (a) `defects` localizados (salvo en Aria R504), (b) `coercivityRetention` **sólo al grabar**, (c) *print-through* manual escrito en el medio, y (d) *wow & flutter* adicional por fricción/carcasa (sólo en tiempo real cuando llega al worklet). No existe diferencia automática entre una cinta reproducida 1 vez y 1000 veces. |

---

## B. Matriz de Características

| Característica | Estado | Archivos / símbolos concretos | Qué hace realmente el código | Evidencia verificada | Qué falta |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Pérdida progresiva de HF por uso acumulado | **`NOT_IMPLEMENTED`** | `src/dsp/tape/MagneticTapeStage.ts`, `src/dsp/tape/Mt44MagneticTapeProcessor.ts` | La respuesta HF depende de la formulación estática (`TapeProfiles.ts`), bias, EQ (70/120 µs), contacto cabezal-cinta y `defects` (`spacingLossSeverity`). No existe término dependiente de pasadas ni horas de uso. | Inspección de `MagneticTapeStage.ts` y `Mt44MagneticTapeProcessor.ts`; `coercivityRetention` no altera filtros HF ni `hfContourDb`. | Acoplamiento de desgaste acumulado a pérdida HF en grabación y/o reproducción. |
| Alteración de sensibilidad magnética / nivel por `coercivityRetention` | **`PARTIALLY_IMPLEMENTED`** | `src/dsp/tape/MagneticTapeStage.ts:154-156,252,335,562-575`; `src/dsp/tape/Mt44MagneticTapeProcessor.ts:178-247,387,513,555-588` | Multiplica `sensGain` (y `molT`/`solT` en MT44) **exclusivamente en la ruta de grabación**. En `processPlaybackSample()` no se lee `coercivityRetention`. | Ejecución `npx tsx`: con `coercivityRetention=1.0` vs `0.25`, `MagneticTapeStage` dio `recMaxDiff=0.054349` y **`pbMaxDiff=0`**; `Mt44MagneticTapeChannel` dio `recMaxDiff=0.000031` y **`pbMaxDiff=0`**. | Degradación automática de `coercivityRetention` por uso; efecto físico sobre material ya grabado o reproducción si se desea modelar desmagnetización. |
| Cambios progresivos de saturación / histéresis por desgaste | **`PARTIALLY_IMPLEMENTED`** | `src/dsp/tape/Mt44MagneticTapeProcessor.ts:178-247`; `src/dsp/tape/MagneticTapeStage.ts` | En `Mt44MagneticTapeChannel`, `coercivityRetention` escala `molT`/`solT` y sensibilidad al grabar. En `MagneticTapeStage` sólo escala `sensGain` sin cambiar techos `molCeiling`/curva ni histéresis. Ningún motor altera estos parámetros por uso automático. | Inspección de ambos procesadores y prueba `tsx` anterior. | Modelo acumulativo conectado a pasadas reales y paridad en `MagneticTapeStage`. |
| Degradación de recubrimiento / ligante (`binderIntegrity`) | **`PARTIALLY_IMPLEMENTED`** | `src/cassette/CassetteAging.ts:11-91`; `src/cassette/Cassette.ts:893-894`; `src/ui/dialogs/TechnicalAuditDialog.tsx:322` | Sólo `applyStorageAging()` (disparo manual) reduce `binderIntegrity` (piso `0.45`). Se usa para mostrar estado y calcular `conservationScore` / `estimatedNoiseFloorDbfs` en `getTapeMediumPhysicalSpec()`. | Búsqueda en `src/dsp/`, `src/engine/`, `src/machines/`: `binderIntegrity` no se pasa ni consume en ningún procesador DSP ni en mixdown offline. | Conexión del estado del ligante a ruido, *shedding*, fricción/stick-slip o dropouts reales. |
| Ruido relacionado con desgaste | **`DOCUMENTED_ONLY`** / **`PARTIALLY_IMPLEMENTED`** | `src/cassette/Cassette.ts` (`getTapeMediumPhysicalSpec` → `estimatedNoiseFloorDbfs`); `src/dsp/tape/TapeProfiles.ts:52-53` | `estimatedNoiseFloorDbfs` es un valor informativo de metadatos. `TapeProfiles.ts` define `noiseFloorInternal` y `modulationNoiseCoeff` estáticos por formulación. `dropoutSusceptibility` y `frictionCoeff` en `TapeProfiles.ts` no tienen ningún consumidor en DSP ni motor. | `grep -rnIE 'dropoutSusceptibility|frictionCoeff\b' src/` sólo devuelve definiciones en `TapeProfiles.ts` y passthrough en `CompactCassetteLibrary.ts`. | Integración DSP real de ruido dependiente de desgaste o pasadas. |
| Print-through por envejecimiento en almacenamiento | **`PARTIALLY_IMPLEMENTED`** | `src/cassette/CassetteAging.ts:11-91`; `src/engine/AudioEngine.ts:20541`; `src/ui/dialogs/TechnicalAuditDialog.tsx:392` | `applyStorageAging()` escanea hasta `maxScanSeconds ?? 60` s (paso de `8` muestras) y escribe ecos pre/post destructivos directamente en `SparseTapeMedium`. Sólo ocurre por acción manual en la UI técnica. | Verificado en `CassetteAging.ts` y referenciado por `src/tests/cassette/TapePhysicsAndDefects.test.ts:109`. | Activación temporal/automática basada en antigüedad si aplica; cobertura más allá de 60 s no es por defecto. |
| Defectos físicos localizados (`TapeDefect[]`) | **`PARTIALLY_IMPLEMENTED`** | `src/dsp/noise/TapeDefectProcessor.ts:21-106`; `src/cassette/CassetteAging.ts:130-137`; `src/dsp/tape/TapeCoreKernel.ts:4121`; `ClarionXd5500RecorderUnit.ts:836`; `ClarionXa5500StereoDeck.ts:706,716`; `CutecMr402System.ts:1309`; `FostexX15System.ts:1208`; `Mt44RecorderUnit.ts:895` | 7 tipos (`dropout-brief`, `hf-partial-loss`, `severe-loss`, `crease`, `edge-damage`, `contact-issue`, `localized-wear`) que atenúan ganancia, incrementan `spacingLossSeverity`, suman `azimuthLossDb` (`edge-damage`) e inyectan `transientThump` (`crease`). **Sólo se añaden manualmente** desde `TechnicalAuditDialog.tsx:470` (o si `applyTransportStress` recibiera `tensionAnomaly=true`, lo cual no ocurre). **Excepción:** `AriaR504System.ts` no acepta ni evalúa `TapeDefect[]`. | `grep` en `src/machines/ariaR504/` da 0 coincidencias para `evaluateTapeDefectsAtPosition|TapeDefect|defects`. `TapeCoreKernel.ts:2698` no pasa `defects` a `ariaR504System.setCassetteProfile`. | Generación automática por desgaste/anomalías de tensión y soporte de `defects` en `AriaR504System`. |
| Estiramiento físico / elongación / *creep* longitudinal | **`NOT_IMPLEMENTED`** | Única mención: `src/cassette/CompactCassetteLibrary.ts:1287` | Texto estático informativo: `'C-46 o C-60 recomendado (evitar C-90 y C-120 por mayor estiramiento mecánico).'` `totalLengthMeters` y `durationMinutes` nunca aumentan por uso. | `grep` global en `src/` sin lógica de `stretch`, `elongat`, `creep`, `deform` ni `fatigue`. | Modelo completo de elongación, deformación y deriva de duración/pitch por uso o tensión. |
| Desgaste mecánico por `FF` / `RW` / `ZERO_RETURN` / `SEARCH_MEMORY` | **`PARTIALLY_IMPLEMENTED`** | `src/engine/AudioEngine.ts:2430-2444,4943-4957`; `src/cassette/CassetteAging.ts` (`applyTransportStress`) | Cuando `this.lastShuttleMeters > 1.0`, invoca `applyTransportStress(this.cassette, this.lastShuttleMeters, false)`. Incrementa `cumulativeShuttleMeters` y `frictionCoefficient = Math.min(1.6, 1.0 + cumulativeShuttleMeters * 0.00015)`. | Ejecución `npx tsx`: 500 m de estrés cambian `shuttle: 0→500`, `frict: 1→1.075`, `wf: 0→0.0105%`; dejan intactos `len`, `dur`, `coerc`, `binder`, `anomalies` y `defects`. | `tensionAnomaly` siempre es `false` (no crea `crease` ni incrementa `tensionAnomalies`). No distingue `RW` vs `FF` ni incrementa contadores de ciclos. |
| Desgaste mecánico / estrés por `PLAY` o `RECORD` repetidos | **`NOT_IMPLEMENTED`** | `src/engine/AudioEngine.ts:2430-2444,4943-4957` | `applyTransportStress()` no se llama en estados `PLAY` ni `RECORD`. Tampoco existe `playCount`, `playbackCount` ni acumulador de tiempo de transporte. | Inspección directa de ambos bloques en `AudioEngine.ts` y `grep` global. | Contadores de reproducción, tiempo acumulado en `PLAY`/`RECORD` y desgaste asociado. |
| Contadores de escritura y borrado (`cumulativeWritePasses`, `cumulativeErasePasses`) | **`PARTIALLY_IMPLEMENTED`** | `src/engine/RecordingEngine.ts:184,244,401`; `src/case/PortastudioCase.ts:101-111` | `cumulativeErasePasses` suma `+4` en pre-borrado 4CH y `+1` en *bounce*; `cumulativeWritePasses` suma `+1` en `commitRecordedRegion`. | Búsqueda en `src/`: ningún cálculo DSP lee estos contadores; sólo aparecen en metadatos (`getTapeMediumPhysicalSpec`) y firma de workspace (`PortastudioCase.ts`). | Efecto DSP o mecánico real derivado de las pasadas registradas. |
| Aumento de *wow & flutter* por fricción/anomalías/carcasa | **`PARTIALLY_IMPLEMENTED`** | `src/cassette/Cassette.ts:834-841`; `src/engine/TransportEngine.ts:339-344,597-603` | `computeCassetteAdditionalWowFlutterPercent()` suma penalizaciones de fricción, rodillos, anomalías y carcasa (tope `0.35%`) y `TransportEngine` las suma a `cfg.wowFlutterPeakDinPercent.value` modulando la velocidad instantánea con dos senoides fijas (`0.65 Hz` y `5.8 Hz`). | Ejecución `npx tsx`: 500 m de *shuttle* elevan el adicional de `0%` a `0.0105%`. | Sincronización al `AudioWorklet` tras *shuttle* y aplicación en mixdown offline. No hay deriva lenta acumulativa de velocidad. |

---

## C. Historial y Persistencia

### 1. Estructura real por cinta (`CassetteState`, `src/cassette/Cassette.ts:17-58, 151-157, 753-786`)
- **`magneticState`**: `{ coercivityRetention: 1.0, cumulativeWritePasses: 0, cumulativeErasePasses: 0 }`
- **`mechanicalState`**: `{ frictionCoefficient: 1.0, cumulativeShuttleMeters: 0, tensionAnomalies: 0 }`
- **`chemicalState`**: `{ storageYears: 0, ambientTempC: 21, relativeHumidityPct: 45, binderIntegrity: 1.0 }`
- **`shellState`**: `{ housingIntact: true, guideRollersSmooth: true, label, writeProtected: false }`
- **`defects`**: `TapeDefect[]`
- **`generations`**: `Generation[]`
- **`history`**: `CassetteHistory` (registro de eventos como `'aged'`)

**Campos ausentes:** no existen `playCount`/`playbackCount`, `rewindCount`, `fastForwardCount`, tiempo acumulado en `PLAY`/`RECORD`, ni ningún campo de estiramiento/elongación (`stretch`, `elongation`, `creep`).

### 2. Ciclo de actualización, guardado, recuperación y cambio de máquina
- **Actualización automática en ejecución:**
  - `RecordingEngine.ts`: actualiza `cumulativeErasePasses` (`:184`, `:401`) y `cumulativeWritePasses` (`:244`).
  - `AudioEngine.ts`: en `FAST_FORWARD`, `REWIND`, `ZERO_RETURN`, `SEARCH_MEMORY` (`:2430-2444`, `:4943-4957`) llama a `applyTransportStress(this.cassette, this.lastShuttleMeters, false)` y actualiza **sólo** `this.transport.setMediumWowFlutterPercent(...)` en el hilo principal.
- **Actualización manual:**
  - `AudioEngine.simulateStorageAging()` (`:20541`), `addPhysicalDefectAtCurrentPosition()` (`:20584`) y `removePhysicalDefect()` (`:20627`) invocados desde `TechnicalAuditDialog.tsx`.
- **Persistencia en librería y paquetes portátiles:**
  - `SessionPersistence.ts:658` delega en `normalizeStoredCassetteBundle()` preservando el objeto `CassetteState`.
  - Verificación `npx tsx` sobre `exportPortableCassettePackage()` → `parsePortableCassettePackage()` confirmó conservación íntegra de:
    - `magneticState`: `{ coercivityRetention: 0.88, cumulativeWritePasses: 7, cumulativeErasePasses: 3 }`
    - `mechanicalState`: `{ frictionCoefficient: 1.075, cumulativeShuttleMeters: 500, tensionAnomalies: 0 }`
    - `chemicalState`: `{ storageYears: 0, ambientTempC: 21, relativeHumidityPct: 45, binderIntegrity: 0.72 }`
- **Continuidad entre máquinas:**
  - `AudioEngine.insertCassetteBundle()` (`:13577-13655`) clona profundamente `effectiveBundle.state` (`JSON.parse(JSON.stringify(...))`) en `:13615` y aplica `this.transport.setMediumWowFlutterPercent(computeCassetteAdditionalWowFlutterPercent(this.cassette))` en `:13634-13636`. Así, el desgaste registrado en una máquina viaja con la cinta hacia otra máquina compatible.
  - **Brecha de detección de cambios en `PortastudioCase.ts:81-113`:** `computeWorkspaceSignature()` incluye `writePasses`, `erasePasses`, `defects`, `shell` y `generations`, pero **omite** `coercivityRetention`, `frictionCoefficient`, `cumulativeShuttleMeters`, `tensionAnomalies` y `chemicalState`. Si una cinta sólo acumula fricción por *shuttle* sin cambiar otros campos, la firma del workspace no refleja ese cambio.
- **Sincronización en vivo con `AudioWorklet`:**
  - Tras ejecutar `applyTransportStress()` en `AudioEngine.ts:2438-2441` y `:4951-4954`, **no** se envía mensaje `cassetteProfile` al worklet (`WorkletProcessorCore.ts:2144-2156`). El worklet sólo recibe el nuevo `mediumWowFlutterPercent` cuando ocurre un envío posterior de `cassetteProfile` (ej. montar cinta, cambio de formulación o acción manual de envejecimiento/defecto).

---

## D. Integración DSP (Tiempo Real vs Mixdown Offline)

| Señal / parámetro de desgaste | Hilo principal (`AudioEngine.transport`) | `AudioWorklet` (`WorkletProcessorCore` / `TapeCoreKernel`) | Mixdown offline (`AudioEngineOfflineMixdownService.ts`) |
| :--- | :--- | :--- | :--- |
| `coercivityRetention` | No aplica audio | Se recibe (`:1692`, `:2148`). **Sólo afecta grabación** (`MagneticTapeStage` y `Mt44MagneticTapeChannel`); `0` efecto en reproducción. | Se pasa en `offKernel.setCassetteProfile(...)` (`:699`, `:706`). Mismo alcance: sólo grabación. |
| `TapeDefect[]` | No aplica audio | Evaluado vía `evaluateTapeDefectsAtPosition()` en `TapeCoreKernel`, `ClarionXd5500`, `ClarionXa5500`, `CutecMr402`, `FostexX15`, `Mt44RecorderUnit`. **Omitido en `AriaR504System`.** | Se pasa en `offKernel.setCassetteProfile(...)` (misma omisión en Aria R504). |
| `mediumWowFlutterPercent` (`frictionCoefficient`, rodillos, anomalías, carcasa) | **Sí** se actualiza tras *shuttle* (`:2439`, `:4952`) y al montar cinta (`:13634`). | **Parcial:** se aplica cuando llega `cassetteProfile` (`:1697-1699`, `:2153-2155`), pero **no se reenvía durante/tras *shuttle* en vivo**. | **NO implementado.** `AudioEngineOfflineMixdownService.ts` no tiene ninguna referencia a `WowFlutter`, `friction`, `binder`, `Shuttle`, `Pass`, `chemicalState` ni `mechanicalState`, y nunca llama a `offTransport.setMediumWowFlutterPercent()`. |
| `binderIntegrity` | Solo metadatos / UI | No conectado | No conectado |
| `cumulativeWritePasses` / `cumulativeErasePasses` | Solo metadatos / firma | No conectado | No conectado |
| `dropoutSusceptibility` / `frictionCoeff` (`TapeProfiles.ts`) | No conectado | No conectado | No conectado |
| Estiramiento físico / deriva de duración | No existe | No existe | No existe |

---

## E. Pruebas

> **Limitación de entorno:** `vitest` no está instalado en el contenedor (`package.json`), por lo que las suites bajo `src/tests/` fueron inspeccionadas estáticamente y las verificaciones dinámicas citadas se ejecutaron con `npx tsx -e` en modo solo lectura.

### Pruebas existentes inspeccionadas (no ejecutadas con Vitest)
- `src/tests/cassette/TapePhysicsAndDefects.test.ts`:
  - Verifica THD/crosstalk, diferencia entre formulaciones `tdk-sa` y `maxell-udxl-ii`, determinismo de `edge-damage` (`evaluateTapeDefectsAtPosition`), envejecimiento **manual** (`applyStorageAging`) generando *print-through* y bajando `coercivityRetention`, y round-trip JSON de cassette/sesión.
  - **No prueba** `applyTransportStress()`, desgaste acumulativo por uso repetido ni estiramiento.
- `src/tests/cassette/UniversalTapeSystemPrompt1.test.ts`:
  - Verifica lectura de `getTapeMediumPhysicalSpec()` tras mutar manualmente `frictionCoefficient = 1.45` (`:58`) y verifica que `computeCassetteAdditionalWowFlutterPercent()` sube y se aplica a `transport.setMediumWowFlutterPercent()` tras mutar manualmente `frictionCoefficient = 2.0` y `tensionAnomalies = 3` (`:358-365`).
  - **No prueba** que el uso real acumule desgaste, ni sincronización de `mediumWowFlutterPercent` al worklet o al mixdown offline.
- `src/tests/machines/Clarion5500SystemIntegration.test.tsx:1081-1268`:
  - Verifica explícitamente (`:1139-1187`) que `coercivityRetention = 0.5` en XD-5500 **no** atenúa cinta ya grabada (`> 0.92`) y **sí** reduce sensibilidad al grabar nuevamente (`0.4–0.62`), y prueba `defects` en XD-5500 y XA-5500 y `simulateStorageAging`.
- `src/tests/machines/YamahaMt44.test.ts:855-902`:
  - Verifica `coercivityRetention = 0.45` en un ciclo grabar+reproducir completo y `severe-loss` en reproducción.
- Búsqueda `grep` en todo `src/tests/`: **0 pruebas** mencionan `applyTransportStress`, `cumulativeShuttleMeters`, `cumulativeWritePasses`, `cumulativeErasePasses` ni `binderIntegrity`.

### Verificaciones dinámicas ejecutadas con `npx tsx -e` (READ-ONLY)
1. `applyTransportStress(cas, 500, false)`:
   - Cambios: `cumulativeShuttleMeters` `0 → 500`, `frictionCoefficient` `1 → 1.075`, `computeCassetteAdditionalWowFlutterPercent()` `0 → 0.0105`.
   - Sin cambios: `totalLengthMeters` (`85.725`), `durationMinutes` (`15`), `coercivityRetention` (`1`), `binderIntegrity` (`1`), `tensionAnomalies` (`0`), `defects.length` (`0`).
2. `MagneticTapeStage` (`coercivityRetention` `1.0` vs `0.25`, tono `1 kHz` a `48 kHz`):
   - `recMaxDiff = 0.05434941536106426`
   - `pbMaxDiff = 0` (salida idéntica bit a bit en reproducción).
3. `Mt44MagneticTapeChannel` (`coercivityRetention` `1.0` vs `0.25`, tono `1 kHz` a `48 kHz`):
   - `recMaxDiff = 0.00003110996209024936`
   - `pbMaxDiff = 0` (salida idéntica bit a bit en reproducción).
4. Round-trip `exportPortableCassettePackage()` → `parsePortableCassettePackage()`:
   - Preservación exacta de `magneticState`, `mechanicalState` y `chemicalState`.

---

## F. Conclusión

Respondiendo de forma inequívoca a las 6 preguntas de la auditoría:

1. **¿Existe desgaste magnético acumulativo por uso repetido?** **No.** Se cuentan automáticamente pasadas de escritura y borrado (`cumulativeWritePasses`, `cumulativeErasePasses`), pero esos contadores no degradan `coercivityRetention`, nivel, respuesta HF, saturación ni ruido. La única reducción de `coercivityRetention` es manual (`applyStorageAging()`), y sólo afecta la etapa de grabación (no la reproducción).
2. **¿Existe deterioro mecánico acumulativo por uso repetido?** **Parcialmente.** Sólo las operaciones de *shuttle* (`FF`, `RW`, `ZERO_RETURN`, `SEARCH_MEMORY`) incrementan `cumulativeShuttleMeters` y `frictionCoefficient` (cuando superan `1.0 m`). `PLAY` y `RECORD` no acumulan estrés, no se registran anomalías de tensión automáticamente (`tensionAnomaly` siempre es `false`) y no se generan defectos físicos automáticos.
3. **¿Existe estiramiento físico progresivo de la cinta?** **No.** No hay ninguna implementación de elongación, *creep*, deformación longitudinal ni variación de `totalLengthMeters` o `durationMinutes` por uso. Sólo existe un texto informativo estático sobre C-90/C-120 en `CompactCassetteLibrary.ts`.
4. **¿Existen variaciones de velocidad y estabilidad temporal derivadas del desgaste?** **Parcialmente.** `frictionCoefficient`, rodillos, anomalías y carcasa incrementan el pico DIN de *wow & flutter* (tope `0.35%`) en `TransportEngine` (dos senoides fijas a `0.65 Hz` y `5.8 Hz`), pero no existe deriva acumulativa de velocidad, el cambio tras *shuttle* no se reenvía en vivo al `AudioWorklet` y el mixdown offline ignora por completo `setMediumWowFlutterPercent()`.
5. **¿Existe historial persistente de uso de cada cinta independiente de sesión y máquina?** **Parcialmente.** `magneticState`, `mechanicalState`, `chemicalState`, `shellState`, `defects` y `history` persisten en paquetes portátiles y se conservan al montar la cinta en otra máquina compatible (`insertCassetteBundle`). Sin embargo, no existen `playCount`, `rewindCount`, `fastForwardCount`, tiempo acumulado de transporte ni estiramiento, y `PortastudioCase.computeWorkspaceSignature()` omite varios campos de desgaste.
6. **¿Existen diferencias reales de comportamiento entre una cinta nueva y una usada?** **Sí, pero únicamente en escenarios parciales o manuales:** (a) con defectos físicos `TapeDefect[]` añadidos manualmente (excepto en Aria R504), (b) con *print-through* y menor `coercivityRetention` tras ejecutar envejecimiento manual (donde `coercivityRetention` sólo afecta nuevas grabaciones, no la reproducción), y (c) con mayor *wow & flutter* por fricción acumulada en *shuttle* (o mutada manualmente), sujeto a las brechas de sincronización con `AudioWorklet` y ausencia en mixdown offline. Entre una cinta nueva y otra reproducida repetidamente en uso normal no existe diferencia magnética ni de estiramiento.
