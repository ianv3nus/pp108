# C.A.S.E. — Remediación de Interoperabilidad NR: ARIA STUDIOTRACK IIII R504 (1984)

## 1. Alcance

Resolución quirúrgica de los **cuatro hallazgos `PARTIAL`** documentados en `docs/CASE_ARIA_R504_NR_FULL_CYCLE_VERIFICATION.md`, sin alterar:

- El algoritmo DSP `AriaNR` (`src/dsp/noise-reduction/AriaNR.ts`).
- Los 8 modelos ROM originales (`teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `fostex-x15`, `yamaha-mt44`, `clarion-5500`, `cutec-mr402`).
- `MIXER BAY` (`MTR 6-4-2`, `Yamaha MM30`), cabezales, enrutamiento, perfiles de cinta ni el estado documental de `aria-r504-head` (`PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`).
- Sin migraciones destructivas de persistencia, detección heurística de NR, desgaste artificial ni nuevas dependencias npm.

---

## 2. Resumen de remediación por hallazgo

| # | Hallazgo | Cambios aplicados | Estado resultante |
| --- | --- | --- | --- |
| 1 | Transferencias directas (`compatible-tape-dub` / `individual-track-transfer`) entre máquinas con NR distinto (`ARIA R504 ↔ TASCAM 244`) | `src/machines/MachineTapeContract.ts` añade `RecordNrDecoderLike` y `createRecordNrDecoderForSystem()`. `src/engine/AudioEngine.ts` (`executeTapeTransfer`) ahora decodifica 1× el sistema NR explícito de origen antes de codificar 1× el sistema NR de destino en transferencias cruzadas que involucran `aria-r504`, preserva `0× decode / 0× encode` en copias mismo-sistema (`aria-r504 → aria-r504`), mantiene intacta la cinta original y **rechaza explícitamente** transferencias ambiguas (`dolby-b-c` o cassette legado sin `recordedNrSystem` entre máquinas distintas). | `VERIFIED_BY_CODE_AND_TEST` |
| 2 | Cassettes legados sin `recordedNrSystem` recibían `dbx-type-ii` por el formato físico `'tascam-244-special-4-track'` | `src/cassette/Cassette.ts` exporta `RecordedNrResolutionStatus` (`'explicit' \| 'unknown-legacy'`), `ResolvedRecordedNrSystem` (`NoiseReductionSystemType \| 'unknown'`) y `resolveCassetteRecordedNr()`, y actualiza `getTapeMediumPhysicalSpec()` para no inferir NR desde la geometría física. `src/cassette/TapeCompatibility.ts` expone `recordedNrSystemStatus` y emite un aviso explícito en `consequences` cuando falta `recordedNrSystem`. En transferencias mismo-equipo legadas (`aria-r504 → aria-r504`) se preserva `recordedNrSystem: undefined` sin fabricar metadatos. | `VERIFIED_BY_CODE_AND_TEST` |
| 3 | `RecordingRegion.nrMode` carecía de `'aria-nr'` y el historial registraba `"DBX OFF"` | `src/session/Recording.ts` exporta `RecordingRegionNrMode` incluyendo `'aria-nr'` (compatible hacia atrás). `src/engine/RecordingEngine.ts` (`commitRecordedRegion`, `executeMagneticBounce`, `rerecordExternalMixdownToTrackPair`) y `src/engine/AudioEngine.ts` (`seedDemoCassetteContent`, `configureActiveSessionForMountedPermanentReference`, `executeTapeTransfer`, `importFloat32ToTrack`) asignan `nrMode: 'aria-nr'` y registran `"Aria NR ON"` (o la nota de fuente precodificada), nunca `"DBX OFF"`. | `VERIFIED_BY_CODE_AND_TEST` |
| 4 | Importaciones externas sin bandera explícita para audio precodificado con Aria NR | `src/audio/AudioStandard.ts` y `src/session/ExternalMixdown.ts` añaden `preEncodedNrSystem?: 'aria-nr'` opcional y persistente. `AudioEngine.importFloat32ToTrack()` y `AudioEngine.importExternalMixdownToTrackPair()` omiten `AriaNREncoder` únicamente cuando la bandera se declara explícitamente en `aria-r504` (dejando constancia en `sourceAssets`, historial y `calibrationNote`), y **rechazan explícitamente** la importación con esa bandera en máquinas que no son Aria R504. No se realiza detección heurística. | `VERIFIED_BY_CODE_AND_TEST` |

---

## 3. Archivos modificados

- `src/machines/MachineTapeContract.ts`
- `src/cassette/Cassette.ts`
- `src/cassette/TapeCompatibility.ts`
- `src/session/Recording.ts`
- `src/audio/AudioStandard.ts`
- `src/session/ExternalMixdown.ts`
- `src/engine/RecordingEngine.ts`
- `src/engine/AudioEngine.ts`
- `src/tests/machines/AriaR504NrRemediation.test.ts`
- `docs/CASE_ARIA_R504_NR_FULL_CYCLE_VERIFICATION.md`
- `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md` (nuevo)

---

## 4. Verificación ejecutada

1. **Suite automatizada `AriaR504NrRemediation.test.ts` (`npx tsx` con stub temporal para imports `?worker`/`?url`/`?raw`, eliminado tras ejecutar):**
   - **16 / 16 pruebas aprobadas** (`ALL 16 ARIA R504 NR REMEDIATION TESTS PASSED`).
   - Pruebas #1–#11 originales intactas y aprobadas.
   - Prueba #12: transcodificación `compatible-tape-dub` `aria-r504 → tascam-244` (`diff < 1e-6` frente a referencia `1× AriaNRDecoder + 1× DbxTypeIIEncoder`, difiere `> 1e-2` de dub sin decodificación; cinta origen intacta) y `tascam-244 → aria-r504` (`diff < 1e-6` frente a `1× DbxTypeIIDecoder + 1× AriaNREncoder`).
   - Prueba #13: rechazo explícito de `yamaha-mt44` (`dolby-b-c`) → `aria-r504`, rechazo explícito de transferencia legado sin `recordedNrSystem` entre máquinas distintas, y preservación de `recordedNrSystem: undefined` en dub legado `aria-r504 → aria-r504`.
   - Prueba #14: `resolveCassetteRecordedNr()`, `getTapeMediumPhysicalSpec()` y `analyzeCassetteBundleCompatibility()` devuelven `'unknown'` / `'unknown-legacy'` sin mutar el cassette ni inferir `dbx-type-ii`.
   - Prueba #15: `nrMode === 'aria-nr'` y ausencia total de `"DBX OFF"` en `seedDemoCassetteContent`, `importFloat32ToTrack`, `importExternalMixdownToTrackPair`, `bounceTracks`, `executeTapeTransfer` montado, `recallPermanentReferenceCassette` y round-trip de `normalizeLoadedSession()`.
   - Prueba #16: `preEncodedNrSystem: 'aria-nr'` omite `AriaNREncoder` en `aria-r504` (`diff < 1e-6` frente a impresión sin encoder; difiere `> 1e-3` frente a recodificación), persiste el metadato y lanza error explícito en `tascam-244`.
2. **Compilación (`compile_applet`):** aprobada (`Build succeeded - the applet is compiled`).
3. **Verificación de tipos (`lint_applet` / `tsc --noEmit`):** aprobada sin errores.

---

## 5. Pendientes honestos fuera de alcance de este entorno

- `PENDING_BROWSER_AUDIOWORKLET`: validación runtime en navegador con `AudioWorklet` activo.
- `PENDING_LISTENING_TEST`: escucha subjetiva humana.
- `PENDING_HARDWARE_VERIFICATION`: contraste con hardware físico ARIA STUDIOTRACK IIII R504 (1984).
- `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`: estado documental de `aria-r504-head` sin cambios.
- Suites `vitest` preexistentes no ejecutadas (`vitest` no está instalado en este entorno).
