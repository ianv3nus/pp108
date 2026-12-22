# C.A.S.E. — Remediación de ARIA R504: Cadena Aria NR REC/PLAY

## Alcance

Remediación funcional estrictamente acotada a **ARIA STUDIOTRACK IIII R504 (1984)** (`aria-r504` / `aria-nr`) para corregir la omisión de `AriaNREncoder` en las seis rutas de impresión de `src/engine/AudioEngine.ts` y sus helpers compartidos en `src/machines/MachineTapeContract.ts` y `src/engine/RecordingEngine.ts`.

No se modificaron los otros ocho modelos ROM (`TEAC 144`, `TASCAM 244`, `TASCAM 246`, `FOSTEX 250`, `Fostex X-15`, `Yamaha MT44 System`, `Clarion XD-5500 + XA-5500`, `CUTEC MR402`), ni el algoritmo de `AriaNREncoder`/`AriaNRDecoder`, ni `MIXER BAY` (`MTR 6-4-2`, `Yamaha MM30`), ni `PhysicalTapeHeadCoupler`, ni el perfil `aria-r504-head` (`PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`).

## Causas raíz resueltas

1. `src/machines/MachineTapeContract.ts`:
   - `resolveDefaultRecordNrForMachine()` devolvía `'none'` para `noiseReduction.system === 'aria-nr'`. Ahora devuelve `'aria-nr'`.
   - `createRecordNrEncoderForSystem()` devolvía `null` para `'aria-nr'`. Ahora instancia `new AriaNREncoder(sampleRate)`.
2. `src/engine/AudioEngine.ts`:
   - `createActiveRecordNrEncoder()` devolvía `null` para `'aria-nr'`. Ahora instancia `new AriaNREncoder(this.session.sampleRate)`.
   - `getActiveMachineNrSystemForCompatibility()` devolvía `'none'` para `'aria-nr'`. Ahora devuelve `'aria-nr'`.
3. `src/engine/RecordingEngine.ts`:
   - `validateBouncePlan()` exigía `session.recordingMode === 'sync'` para `aria-r504` (el R504 opera por pista `PLAY`/`SEND`/`REC`, sin conmutador `sync` de Tascam). Se añadió `isAriaR504` junto a `isYamaha`, `isClarion` y `isCutec`.

## Estado de las seis rutas de impresión

| # | Ruta en `AudioEngine.ts` | Problema previo | Corrección aplicada | Estado de codificación |
| --- | --- | --- | --- | --- |
| 1 | `seedDemoCassetteContent()` | `createActiveRecordNrEncoder()` devolvía `null`; `cacheKey` omitía `useAriaNr`; `resolvedNr` e historial sobreescribían `recordedNrSystem` a `'none'` / `"sin NR"`. | Usa `AriaNREncoder` existente; incluye `useAriaNr` en `cacheKey`, historial (`"Aria NR"`) y `resolvedNr` (`'aria-nr'`). | 1× `AriaNREncoder` → `MagneticTapeStage(70µs)` → `AriaR504RecordHeadStage('post-tape')`. |
| 2 | `createPermanentReferenceCassetteBundle()` | Lógica inline duplicada omitía `'aria-nr'` y grababa `recordedNrSystem: 'none'` sin encoder. | Delega `refNr = resolveDefaultRecordNrForMachine(refCfg)`. | 1× `PreampAriaR504(trim=0)` → `AriaNREncoder` → `MagneticTapeStage(70µs)` → `AriaR504RecordHeadStage('post-tape')`, `recordedNrSystem: 'aria-nr'`. |
| 3 | `executeTapeTransfer()` | Ruta analógica no aplicaba `applyAriaR504Extension` al kernel fuente (`srcKernel`) y ruta destino carecía de `AriaNREncoder`. En lectura de flujo magnético crudo (`compatible-tape-dub` / `individual-track-transfer`) hacia `aria-r504`, añadir el encoder sin guarda habría generado doble codificación. | Configura `srcKernel.applyAriaR504Extension(...)` en `PLAY` (`powerOn: true`, `footswitchClosed: false`) cuando la fuente es `aria-r504` en ruta analógica. En ruta cruda, omite `AriaNREncoder` si la cinta origen ya es `recordedNrSystem === 'aria-nr'` (o `originMachineId === 'aria-r504'` sin etiqueta). | Analógica: 1× decode → 1× encode. Cruda R504→R504: 0× encode adicional (conserva `recordedNrSystem: 'aria-nr'`). |
| 4 | `bounceTracks()` | `validateBouncePlan` bloqueaba por falta de modo `sync`; faltaba rama `isAriaR504`, cayendo a `setChannelState` (no-op para `AriaR504System`). | Añadido `isAriaR504` en `validateBouncePlan` y rama dedicada en `bounceTracks`: `powerOn: true`, `footswitchClosed: false`, `outputLevel: 0.75`, pistas fuente en `'play'` con `pan: -1` (suma mono en `rendered.left / 2.5 * targetRecLevelGain`), luego 1× `AriaNREncoder`. | 1× decode fuente → 1× encode destino (sin doble codificación ni feedback). |
| 5 | `importExternalMixdownToTrackPair()` | `createActiveRecordNrEncoder()` devolvía `null`. | Corregido automáticamente vía `createActiveRecordNrEncoder()`. Buffers `leftChannel`/`rightChannel` externos permanecen inmutables. | 1× `AriaNREncoder` por pista del par estéreo. |
| 6 | `importFloat32ToTrack()` | `createActiveRecordNrEncoder()` devolvía `null`; `options.setInputSelectTape` no cambiaba `channels[trackIndex].mode` a `'play'`. | Corregido automáticamente vía `createActiveRecordNrEncoder()`; añadida rama `else if (isAriaR504)` para cambiar el canal importado a `'play'`. El `Float32Array` origen no se muta. | 1× `AriaNREncoder` por pista importada. |

## Correspondencia Encoder / Decoder, monitorización y estabilidad

- **Cadena REC en tiempo real (`AriaR504System.ts`):** `PreampAriaR504(trimDb=0)` → `INPUT LEVEL` (+ `bounceBus` si `sendCount > 0`) → U-Joint Loop → `AriaNREncoder` → `MagneticTapeStage(70µs)` → `AriaR504RecordHeadStage('post-tape')` → `SparseTapeMedium`.
- **Cadena PLAY en tiempo real (`AriaR504System.ts`):** `cubicHermiteRead` → `applyTrackCrosstalk(-50 dB)` → `AriaR504PlaybackHeadStage` → `MagneticTapeStage(70µs)` → `AriaNRDecoder` → U-Joint Loop → `OUTPUT LEVEL`.
- **Monitorización de entrada en REC:** `recMonitor = afterLoop * levelToGain(ch.outputLevel)`, estrictamente pre-NR, pre-cinta y pre-cabezal de grabación. No se decodifica ni se codifica dos veces.
- **Estabilidad de cinta:** dos pasadas secuenciales de reproducción sobre `SparseTapeMedium` producen `maxAbsDiff === 0` tanto en la salida como en el contenido de la cinta (`coercivityRetention === 1.0`, sin desgaste acumulativo, envejecimiento, estiramiento progresivo ni desmagnetización automática).
- **Paridad tiempo real / offline:** `Tascam244DspKernel.processBlock` y `renderKernelOffline` (quantum de 128 muestras) son idénticos bit a bit (`maxAbsDiff === 0`) para `aria-r504`.
- **Rendimiento:** sin nuevas asignaciones por bloque en el camino de audio en tiempo real (`AriaNREncoder` reutiliza su estado escalar y `createMachineTapePrintChannel` usa el bucle por muestra existente).

## Resultados de pruebas ejecutadas

Se añadió y ejecutó `src/tests/machines/AriaR504NrRemediation.test.ts` mediante `npx tsx` (no se instalaron dependencias adicionales; `vitest` no está presente en el entorno), con un hook ESM mínimo temporal para resolver la importación Vite `?worker&url` de `AudioEngine.ts`.

**Resultado:** **11 / 11 pruebas aprobadas (`ALL 11 ARIA R504 NR REMEDIATION TESTS PASSED`).**

1. `Contract resolves aria-nr and instantiates AriaNREncoder for aria-r504` — PASS.
2. `AriaNREncoder and AriaNRDecoder are complementary on quiet HF signals` — PASS (realce en encode > 1.4× RMS, atenuación sin encode < 0.7× RMS, seguimiento dentro de < 15% en señal baja y < 5% en nivel nominal saludable).
3. `Route 1 (seedDemoCassetteContent) prints ARIA R504 demo tracks through AriaNREncoder` — PASS (`diff < 1e-6` frente a referencia codificada, `diff > 1e-2` frente a referencia sin NR, `recordedNrSystem === 'aria-nr'`).
4. `Route 2 (createPermanentReferenceCassetteBundle) encodes ARIA R504 reference with AriaNREncoder` — PASS (`diff < 1e-6`, `recordedNrSystem === 'aria-nr'`).
5. `Route 6 (importFloat32ToTrack) encodes once, preserves source buffer, and switches channel to play` — PASS (`diff < 1e-6` vs 1×, difiere de 0× y 2×, buffer origen intacto, `mode === 'play'`).
6. `Route 5 (importExternalMixdownToTrackPair) encodes stereo pair once and leaves source unmutated` — PASS (`diff < 1e-6` en L/R, buffers externos intactos).
7. `Route 3 (executeTapeTransfer) encodes once on analog transfer and avoids double-encoding on compatible-tape-dub` — PASS (cinta origen intacta, `recordedNrSystem === 'aria-nr'`, dub crudo sin doble codificación).
8. `Route 4 (bounceTracks) decodes ARIA source once and encodes target once with AriaNREncoder` — PASS (`diffEnc < 1e-4`, `diffByp > 10× diffEnc` y `> 1e-3`).
9. `Tape playback is deterministic with zero wear and REC monitoring is pre-NR/pre-tape` — PASS (`maxAbsDiff === 0` entre pasadas y en `SparseTapeMedium`; monitorización REC plana pre-NR).
10. `RT kernel block processing matches renderKernelOffline identically for ARIA R504` — PASS (`maxAbsDiff === 0`, audio no silencioso).
11. `All 8 ROM models keep unchanged NR defaults and session normalization remains valid` — PASS (`8` ROMs, `9` modelos totales, persistencia de `aria-r504` íntegra, `coercivityRetention === 1.0`).

## Limitaciones pendientes y elementos no verificados

- **`RecordingRegion.nrMode`:** la unión de tipos en `src/session/Recording.ts` solo admite `'off' | 'dolby-b' | 'dolby-c' | 'dbx-type-ii'`. Para evitar migraciones destructivas de persistencia, `CassetteState.recordedNrSystem` almacena `'aria-nr'` y `RecordingRegion.nrMode` permanece `undefined` (o `'off'` en transferencia) para regiones R504.
- **Identificación de material externo pre-codificado:** `importFloat32ToTrack()` e `importExternalMixdownToTrackPair()` tratan las fuentes externas como señal de línea sin codificación Aria NR. Si el usuario importa un archivo previamente codificado fuera de C.A.S.E., no existe aún bandera explícita para omitir `AriaNREncoder`.
- **`aria-r504-head`:** mantiene su estado documental `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`; no se inventaron parámetros magnéticos ni de cabezal.
- **Verificación no realizada en este entorno:** no se ejecutó escucha subjetiva humana, ni pruebas en navegador real con `AudioWorklet` activo ni contraste contra una unidad física ARIA R504 de 1984.
