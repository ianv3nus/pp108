# C.A.S.E. — Verificación READ-ONLY de Ciclo Completo: ARIA STUDIOTRACK IIII R504 (Aria NR)

## 1. Alcance y archivos inspeccionados

Verificación técnica estrictamente **READ-ONLY** de la remediación Aria NR de **ARIA STUDIOTRACK IIII R504 (1984)** (`aria-r504` / `aria-nr`) documentada en `docs/CASE_ARIA_R504_NR_REC_PLAY_REMEDIATION.md`. No se modificó código de producción, DSP, pruebas, configuraciones, persistencia ni documentación existente. No se instalaron dependencias.

**Archivos inspeccionados:**
- `docs/CASE_ARIA_R504_NR_REC_PLAY_REMEDIATION.md`
- `src/machines/ariaR504/AriaR504Config.ts`
- `src/machines/ariaR504/AriaR504System.ts`
- `src/machines/MachineTapeContract.ts`
- `src/dsp/noise-reduction/AriaNR.ts`
- `src/dsp/tape/TapeCoreKernel.ts` (`processAriaR504Block`, líneas 6172–6320)
- `src/cassette/Cassette.ts` (líneas 735–929)
- `src/cassette/CassetteFormat.ts` (líneas 354, 470–510)
- `src/cassette/CassetteLibrary.ts` (líneas 570–638)
- `src/cassette/TapeCompatibility.ts` (líneas 515–560, 615–640)
- `src/session/Session.ts` (líneas 880–935)
- `src/engine/AudioEngine.ts` (`seedDemoCassetteContent`, `createPermanentReferenceCassetteBundle`, `duplicatePermanentReferenceToEditable`, `executeTapeTransfer`, `insertCassetteBundle`, `exportPortableCassetteJson`, `bounceTracks`, `importExternalMixdownToTrackPair`, `importFloat32ToTrack`)
- `src/engine/AudioEngineOfflineMixdownService.ts` (líneas 655–715, 820–895, 920–990)
- `src/engine/RecordingEngine.ts` (`validateBouncePlan`, líneas 285–320)
- `src/tests/machines/AriaR504NrRemediation.test.ts`

---

## 2. Flujo REC / NR / PLAY comprobado

| Aspecto | Evidencia | Clasificación |
| --- | --- | --- |
| Encoder Aria NR 1× en REC en tiempo real | `AriaR504System.ts:725–727` ejecuta `nrEncoders[i].processSample(afterLoop) → tapeStages[i].processRecordSample → recHeads[i].processRecordSample → SparseTapeMedium`. Verificado en prueba #9 de `AriaR504NrRemediation.test.ts`. | `VERIFIED_BY_CODE_AND_TEST` |
| Encoder Aria NR 1× en las seis rutas de impresión de `AudioEngine.ts` | Pruebas #3–#8 de `AriaR504NrRemediation.test.ts` aprobadas (`diff < 1e-6` frente a referencia 1× en seed demo, referencia permanente, import mono e import estéreo; `diffEnc < 1e-4` en bounce; transferencia analógica decodifica→codifica; dub crudo R504→R504 omite re-codificación). | `VERIFIED_BY_CODE_AND_TEST` |
| Decoder Aria NR 1× en PLAY | `AriaR504System.ts:665–669` ejecuta `cubicHermiteRead → applyTrackCrosstalk(-50 dB) → playHeads[i] → tapeStages[i](70µs) → nrDecoders[i].processSample → U-Joint Loop → OUTPUT LEVEL`. Verificado por prueba #2 (complementariedad encode/decode) y #8–#10. | `VERIFIED_BY_CODE_AND_TEST` |
| Ausencia de doble codificación / doble decodificación (intra-máquina R504) | Verificado en import mono (difiere de 0× y 2×), bounce (`diffByp > 10× diffEnc`), dub crudo R504→R504 y paridad RT/offline (`maxAbsDiff === 0`). | `VERIFIED_BY_CODE_AND_TEST` |
| Diferenciación de monitorización `REC`, `PLAY` y `SEND` | En `REC`, `recMonitor = afterLoop * levelToGain(ch.outputLevel)` (pre-NR/pre-cinta/pre-cabezal, prueba #9 PASS). En `SEND`, la verificación en Node midió `bounceBus = 0.005598` con `mixdownOutL = 0` (aislado del bus estéreo). En `PLAY`, `lineOut[i]` sale decodificado 1×. | `VERIFIED_BY_CODE_AND_TEST` |
| Ausencia de mutación del material almacenado en reproducciones sucesivas | Prueba #9: dos pasadas secuenciales producen `maxAbsDiff === 0` tanto en salida como en `SparseTapeMedium`. | `VERIFIED_BY_CODE_AND_TEST` |
| Escucha subjetiva / comportamiento en `AudioWorklet` de navegador / contraste hardware | No ejecutados en este entorno Node. | `PENDING_BROWSER_AUDIOWORKLET` / `PENDING_LISTENING_TEST` / `PENDING_HARDWARE_VERIFICATION` |

---

## 3. Persistencia y recuperación

| Aspecto | Evidencia observada | Clasificación |
| --- | --- | --- |
| Almacenamiento de `recordedNrSystem: 'aria-nr'` al crear/imprimir | `Cassette.ts:741–745`, `seedDemoCassetteContent()`, `createPermanentReferenceCassetteBundle()` y `executeTapeTransfer()` almacenan `'aria-nr'`. Verificado en ejecución (`preNr: "aria-nr"`, `demoRecordedNr: "aria-nr"`). | `VERIFIED_BY_CODE_AND_TEST` |
| Ida y vuelta de paquete portable de cassette (`exportPortableCassetteJson` → `parsePortableCassettePackage` → `insertCassetteBundle`) | Ejecución real: `preNr: "aria-nr" → pkgNr: "aria-nr" → postNr: "aria-nr"`, `insertOk: true`, `tapeRoundTripMaxDiff: 5.96e-8` (piso de cuantización `pcm24` de 24 bits), `coercivityPre: 1 → coercivityPost: 1`, `extraWowFlutter: 0`. | `VERIFIED_BY_CODE_AND_TEST` |
| Recuperación de sesión (`normalizeLoadedSession(JSON.parse(JSON.stringify(session)))`) | Ejecución real: `sessionMachineId: "aria-r504"`, `sessionAriaModeCh0: "play"`, `mixerBay` normalizado por `Session.ts:906–919`. | `VERIFIED_BY_CODE_AND_TEST` |
| Reapertura y reproducción del cassette recuperado | Paridad RT/offline sobre el cassette re-insertado: `restoredRtRms = 0.006708`, `restoredRtVsOfflineMaxDiff = 0`. | `VERIFIED_BY_CODE_AND_TEST` |
| Sustitución accidental de `aria-nr` por `none` | No ocurre en `CassetteState.recordedNrSystem` ni en `getActiveMachineNrSystemForCompatibility()`. | `VERIFIED_BY_CODE_AND_TEST` |
| **Hallazgo resuelto — `RecordingRegion.nrMode`** | *(Actualizado por `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`.)* `RecordingRegionNrMode` incluye `'aria-nr'`; `seedDemoCassetteContent()`, `configureActiveSessionForMountedPermanentReference()`, `executeTapeTransfer()`, `bounceTracks()`, `importFloat32ToTrack()` e `importExternalMixdownToTrackPair()` persisten `nrMode: 'aria-nr'` y registran `"Aria NR"` (nunca `"DBX OFF"`). Verificado en prueba #15 (`AriaR504NrRemediation.test.ts`). | `VERIFIED_BY_CODE_AND_TEST` |
| **Hallazgo resuelto — sesiones/cassettes antiguos sin `recordedNrSystem`** | *(Actualizado por `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`.)* `resolveCassetteRecordedNr()` y `getTapeMediumPhysicalSpec()` ya no infieren `dbx-type-ii` ni `aria-nr` desde el formato físico `'tascam-244-special-4-track'`; devuelven `'unknown'` / `'unknown-legacy'` de forma no destructiva y `analyzeCassetteBundleCompatibility()` añade advertencia explícita en `consequences`. Verificado en pruebas #13 y #14. | `VERIFIED_BY_CODE_AND_TEST` |

---

## 4. Transferencias

Todas las transferencias de `executeTapeTransfer()` generan un `StoredCassetteBundle` nuevo (`isPermanentReference: false`); no sobrescriben pistas dentro del mismo cassette (eso se realiza mediante `bounceTracks()`).

| Ruta / Dirección | Comportamiento real comprobado | Resultado medido | Clasificación |
| --- | --- | --- | --- |
| `aria-r504` → `aria-r504` (`line-outs-direct`) | Decodifica fuente con `AriaNRDecoder` (`srcKernel.applyAriaR504Extension`), vuelve a codificar 1× con `AriaNREncoder`, conserva cinta origen intacta y `recordedNrSystem: 'aria-nr'`. | Prueba #7 PASS (`ok: true`, `targetNr: 'aria-nr'`, RMS > 1e-3, cinta origen sin mutación). | `VERIFIED_BY_CODE_AND_TEST` |
| `aria-r504` → `aria-r504` (`compatible-tape-dub`) | Lee flujo magnético crudo vía `PhysicalTapeHeadCoupler` (sin decoder) y **omite** `AriaNREncoder` por la guarda `skipTargetAriaEncoder`, conservando `recordedNrSystem: 'aria-nr'`. | Prueba #7 PASS (sin doble codificación). | `VERIFIED_BY_CODE_AND_TEST` |
| `aria-r504` → `tascam-244` (`line-outs-direct`) | Decodifica fuente con `AriaNRDecoder` y codifica destino con `DbxTypeIIEncoder`. | `ok: true`, `targetNr: 'dbx-type-ii'`, `srcOrigNr: 'aria-nr'`, `rms: 0.02137`. | `VERIFIED_BY_CODE_AND_TEST` |
| `tascam-244` → `aria-r504` (`line-outs-direct`) | Decodifica fuente con dbx y codifica destino con `AriaNREncoder`. | `ok: true`, `targetNr: 'aria-nr'`, `rms: 0.00192`. | `VERIFIED_BY_CODE_AND_TEST` |
| `duplicatePermanentReferenceToEditable()` (`permanent-reference-copy`) | Clona estado y chunks sin re-codificar; conserva `recordedNrSystem: 'aria-nr'`. | `ok: true`, `targetNr: 'aria-nr'`. | `VERIFIED_BY_CODE_AND_TEST` |
| **`aria-r504` → `tascam-244` (`compatible-tape-dub`)** | *(Actualizado por `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`.)* Decodifica 1× con `AriaNRDecoder` y codifica 1× con `DbxTypeIIEncoder`, marcando `recordedNrSystem: 'dbx-type-ii'` y dejando intacta la cinta origen. | Prueba #12 PASS (`diff < 1e-6` vs referencia; difiere `> 1e-2` sin decode). | `VERIFIED_BY_CODE_AND_TEST` |
| **`tascam-244` → `aria-r504` (`compatible-tape-dub`)** | *(Actualizado por `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`.)* Decodifica 1× con `DbxTypeIIDecoder` y codifica 1× con `AriaNREncoder`, marcando `recordedNrSystem: 'aria-nr'`. Transferencias ambiguas (`dolby-b-c` o legado sin `recordedNrSystem` entre máquinas distintas) se rechazan explícitamente. | Pruebas #12 y #13 PASS (`diff < 1e-6` vs referencia). | `VERIFIED_BY_CODE_AND_TEST` |

*(Nota sobre `srcTapeMutated`: en la prueba #7 de `AriaR504NrRemediation.test.ts` con `mountResult: false`, la cinta origen tuvo `maxAbsDiff === 0`. En el script adicional se ejecutó `duplicatePermanentReferenceToEditable()` antes de leer `e1.tape`, lo que remonta la copia `pcm24` y explica el piso `5.96e-8` observado allí.)*

---

## 5. Importación y bounce

| Operación | Comportamiento verificado | Clasificación |
| --- | --- | --- |
| `importFloat32ToTrack()` | Codifica exactamente 1× con `AriaNREncoder` (`diff < 1e-6` vs 1×; difiere de 0× y 2×), no muta el `Float32Array` de origen, almacena copia inmutable y cambia `channels[trackIndex].mode` a `'play'` cuando `setInputSelectTape: true`. | `VERIFIED_BY_CODE_AND_TEST` |
| `importExternalMixdownToTrackPair()` | Codifica cada pista del par estéreo 1× con `AriaNREncoder` (`diff < 1e-6` vs 1×; difiere de 0×), y deja inmutables `leftChannel`/`rightChannel`. | `VERIFIED_BY_CODE_AND_TEST` |
| `bounceTracks()` | `RecordingEngine.validateBouncePlan()` admite `isAriaR504`; reproduce fuentes en `'play'` con `pan: -1` (1× `AriaNRDecoder`), suma mono en `rendered.left / 2.5 * targetRecLevelGain` y re-codifica destino 1× con `AriaNREncoder` (`diffEnc < 1e-4`, `diffByp > 10× diffEnc`). | `VERIFIED_BY_CODE_AND_TEST` |
| **Importaciones externas pre-codificadas (`preEncodedNrSystem`)** | *(Actualizado por `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`.)* `importFloat32ToTrack()` e `importExternalMixdownToTrackPair()` admiten bandera explícita y persistente `preEncodedNrSystem: 'aria-nr'` (sin detección heurística): omiten `AriaNREncoder` en `aria-r504`, documentan la procedencia y rechazan explícitamente esa bandera en máquinas no-Aria. | Prueba #16 PASS (`diff < 1e-6` vs sin encoder; throw en `tascam-244`). | `VERIFIED_BY_CODE_AND_TEST` |

---

## 6. Mixdown y exportación

- `AudioEngineOfflineMixdownService.ts:672–701` fuerza `powerOn: true`, `footswitchClosed: false` y convierte canales `'rec'` en `'play'`, conservando el emparejamiento con `mtr-642` o `yamaha-mm30` vía `applyAriaR504MixerBayState()`, y en `834–880` silencia únicamente la lectura de cinta durante el pase de colas.
- En `TapeCoreKernel.ts:6172–6320`, `processAriaR504Block()` ejecuta `AriaR504System` (que en `PLAY` aplica `AriaR504PlaybackHeadStage → MagneticTapeStage(70µs) → AriaNRDecoder` exactamente 1× y **nunca** ejecuta `AriaNREncoder`).
- **Ejecución real (`renderStereoMixdown`):**
  - Standalone: `96000` muestras, RMS `-57.13 dBFS`, Peak `-40.02 dBFS`, `postMixNr: 'aria-nr'`, `tapeMutatedByMixdown: 0`, `coercivityAfterMixdown: 1`.
  - Con `MIXER BAY` (`mtr-642`): `96000` muestras, RMS `-57.13 dBFS`, sin errores ni mutación de cinta. *(Nota: en la configuración por defecto del script el enrutamiento del mixer mantuvo el mismo nivel RMS; la integración específica del mixer está cubierta por `AriaR504Mtr642Integration.test.tsx`, no re-ejecutado aquí por ausencia de runner React/Vitest.)*
- **Paridad matemática RT vs Offline:** `maxAbsDiff === 0` tanto en la cinta recién generada (prueba #10) como en la cinta recuperada desde JSON portable (`restoredRtVsOfflineMaxDiff === 0`).
- **Clasificación:** `VERIFIED_BY_CODE_AND_TEST` (paridad matemática y no mutación); `PENDING_LISTENING_TEST` (validación auditiva humana).

---

## 7. Estabilidad del material

| Propiedad | Evidencia | Clasificación |
| --- | --- | --- |
| Reproducciones consecutivas idénticas | `maxAbsDiff === 0` en salida entre pasada 1 y pasada 2 (`AriaR504NrRemediation.test.ts` #9). | `VERIFIED_BY_CODE_AND_TEST` |
| Inmutabilidad de `SparseTapeMedium` durante reproducción y mixdown | `maxAbsDiff === 0` antes/después de PLAY y antes/después de `renderStereoMixdown()`. | `VERIFIED_BY_CODE_AND_TEST` |
| Guardar/recuperar no degrada el audio ni la identidad NR | `recordedNrSystem` permanece `'aria-nr'`; diferencia máxima `5.96e-8` (solo cuantización `pcm24`). | `VERIFIED_BY_CODE_AND_TEST` |
| Ausencia de desgaste, estiramiento o desmagnetización automática | `NORMAL_COERCIVITY_RETENTION = 1.0`, `getActiveMediumAdditionalWowFlutterPercent() === 0`, `coercivityRetention === 1.0` tras creación, persistencia y mixdown. | `VERIFIED_BY_CODE_AND_TEST` |

---

## 8. No regresión de los otros ocho modelos

- `listRegisteredMachines()` devuelve las **8 ROMs originales** (`teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `fostex-x15`, `yamaha-mt44`, `clarion-5500`, `cutec-mr402`) y `listRegisteredMachinesWithExpansions()` devuelve **9 modelos totales** incluyendo `aria-r504`.
- Prueba #11 de `AriaR504NrRemediation.test.ts` confirma intactos los valores de `resolveDefaultRecordNrForMachine()` y `createRecordNrEncoderForSystem()` de los 8 modelos ROM (`teac-144: dolby-b`, `tascam-244: dbx-type-ii`, `tascam-246: dbx-type-ii`, `fostex-250: dolby-c`, `fostex-x15: dolby-b`, `yamaha-mt44: dolby-b`, `clarion-5500: dolby-b`, `cutec-mr402: none`) y `aria-r504: aria-nr`.
- `MIXER BAY` (`mtr-642`, `yamaha-mm30`) permanece sin cambios funcionales y opera en `renderStereoMixdown`.
- **Clasificación:** `VERIFIED_BY_CODE_AND_TEST` (contratos NR, catálogo 8+1 y normalización); `NOT_VERIFIED` (suites React/Vitest preexistentes como `AriaR504Mtr642Integration.test.tsx`, no ejecutables porque `vitest` no está instalado en este entorno).

---

## 9. Pruebas ejecutadas y resultados concretos

1. **`NODE_OPTIONS="--import /tmp/vite-worker-hook.mjs" npx tsx src/tests/machines/AriaR504NrRemediation.test.ts`**
   - Resultado inicial (auditoría read-only): **exit 0 — 11 / 11 pruebas aprobadas.**
   - Resultado post-remediación (`docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`): **exit 0 — 16 / 16 pruebas aprobadas (`ALL 16 ARIA R504 NR REMEDIATION TESTS PASSED`).**
   - Cubrió: contrato `aria-nr`, complementariedad `AriaNREncoder`/`AriaNRDecoder`, las 6 rutas de impresión (`seedDemoCassetteContent`, `createPermanentReferenceCassetteBundle`, `executeTapeTransfer` analógica + `compatible-tape-dub` R504→R504, `bounceTracks`, `importExternalMixdownToTrackPair`, `importFloat32ToTrack`), estabilidad/monitorización REC, paridad RT/offline (`maxAbsDiff === 0`), no regresión de los 8 modelos ROM y los 4 hallazgos remediados (#12–#16).
2. **Script read-only ad-hoc con `npx tsx`** (verificación de persistencia portable, cassettes legados sin `recordedNrSystem`, transferencias cruzadas R504↔TASCAM 244, `renderStereoMixdown` standalone y con `mtr-642`, aislamiento `SEND`/`bounceBus`, paridad RT/offline post-recuperación y metadatos de `RecordingRegion.nrMode`):
   - Resultado: **exit 0**, todos los valores numéricos registrados arriba.
3. **Pruebas no ejecutadas en este entorno:**
   - Suites `vitest` existentes (`AriaR504FullIntegration.test.ts`, `AriaR504Mtr642Integration.test.tsx`, etc.) — `vitest` no está instalado (`NOT_VERIFIED`).
   - Navegador con `AudioWorklet` activo (`PENDING_BROWSER_AUDIOWORKLET`).
   - Escucha subjetiva real (`PENDING_LISTENING_TEST`).
   - Contraste con hardware físico ARIA STUDIOTRACK IIII R504 (1984) (`PENDING_HARDWARE_VERIFICATION`).

---

## 10. Limitaciones y verificaciones pendientes

1. ~~Transferencia de flujo crudo entre máquinas con NR distinto~~ — **RESUELTO** (`VERIFIED_BY_CODE_AND_TEST`, ver `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`).
2. ~~Cassettes legados sin `recordedNrSystem`~~ — **RESUELTO** (`VERIFIED_BY_CODE_AND_TEST`, ver `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`).
3. ~~Metadato `RecordingRegion.nrMode` e historial de región~~ — **RESUELTO** (`VERIFIED_BY_CODE_AND_TEST`, ver `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`).
4. ~~Importaciones externas pre-codificadas~~ — **RESUELTO** (`VERIFIED_BY_CODE_AND_TEST`, ver `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`).
5. **Documentación de cabezal (`aria-r504-head`):** mantiene `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`.
6. **Validaciones pendientes del entorno:** `PENDING_BROWSER_AUDIOWORKLET`, `PENDING_LISTENING_TEST`, `PENDING_HARDWARE_VERIFICATION`, y ejecución de suites `vitest` cuando el runner esté disponible.

---

## 11. Conclusión ejecutiva

La remediación Aria NR de **ARIA STUDIOTRACK IIII R504** funciona correctamente de extremo a extremo dentro del entorno Node/DSP para el flujo principal **REC / impresión en las 6 rutas → persistencia y recuperación portable → reproducción PLAY → bounce → transferencia analógica y dub R504→R504 / cruzado R504↔TASCAM 244 → mixdown offline**, con **1× encode**, **1× decode**, **monitorización diferenciada (`REC` pre-NR / `SEND` aislado / `PLAY` decodificado)**, **cinta estable sin desgaste** (`maxAbsDiff === 0`, `coercivityRetention === 1.0`), **paridad matemática exacta RT/offline** (`maxAbsDiff === 0`) y **no regresión verificada** en las 8 ROMs originales.

Los **4 hallazgos `PARTIAL`** identificados originalmente fueron resueltos y verificados en `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md` (`16/16` pruebas aprobadas, build y `tsc --noEmit` limpios). Permanecen únicamente las validaciones fuera de alcance de este entorno (`PENDING_BROWSER_AUDIOWORKLET`, `PENDING_LISTENING_TEST`, `PENDING_HARDWARE_VERIFICATION`) y la documentación parcial del cabezal (`PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`).
