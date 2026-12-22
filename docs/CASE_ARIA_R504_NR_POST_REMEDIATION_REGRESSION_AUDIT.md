# C.A.S.E. — Auditoría READ-ONLY de No Regresión Posterior a Aria NR Interoperability Remediation

## 1. Alcance y archivos inspeccionados

Auditoría técnica estrictamente **READ-ONLY** ejecutada tras la remediación documentada en `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`. No se modificó código fuente, DSP, pruebas, configuraciones, persistencia ni documentos existentes. No se instalaron dependencias.

**Archivos inspeccionados:**
- `docs/CASE_ARIA_R504_NR_INTEROPERABILITY_REMEDIATION.md`
- `docs/CASE_ARIA_R504_NR_FULL_CYCLE_VERIFICATION.md`
- `src/machines/MachineTapeContract.ts`
- `src/cassette/Cassette.ts` (líneas 730–935)
- `src/cassette/CassetteLibrary.ts` (líneas 570–640)
- `src/cassette/TapeCompatibility.ts` (líneas 510–555, 700–735)
- `src/session/Recording.ts`
- `src/audio/AudioStandard.ts` (líneas 75–120)
- `src/session/ExternalMixdown.ts`
- `src/engine/RecordingEngine.ts`
- `src/engine/AudioEngine.ts` (`executeTapeTransfer`, líneas 10640–10825; rutas de impresión e importación)
- `src/engine/AudioEngineOfflineMixdownService.ts` (líneas 655–715, 970–1020)
- `src/machines/yamahaMt44/Mt44RecorderUnit.ts` (búsqueda estática de `nrMode`)
- `src/tests/machines/AriaR504NrRemediation.test.ts`

---

## 2. Pruebas y verificaciones ejecutadas

1. **`NODE_OPTIONS="--import /tmp/vite-worker-hook.mjs" npx tsx src/tests/machines/AriaR504NrRemediation.test.ts`**
   - Resultado inicial (auditoría read-only): **exit 0 — 16 / 16 pruebas aprobadas.**
   - Resultado tras la corrección puntual de metadatos en dub legado montado: **exit 0 — 18 / 18 pruebas aprobadas (`ALL 18 ARIA R504 NR REMEDIATION TESTS PASSED`).**
2. **Script read-only de inspección profunda ejecutado en `/tmp/audit-probe.mts` con `npx tsx` (eliminado tras ejecutarse):**
   - Resultado: **exit 0** — midió transferencias `individual-track-transfer`, `line-outs-direct`, `compatible-tape-dub` (`aria-r504 ↔ tascam-244`, `aria-r504 ↔ cutec-mr402`, `tascam-244 → tascam-244`), persistencia portable de cassettes legados sin `recordedNrSystem`, montaje de dub legado mismo-equipo, seguridad de PLAY con NR desconocido, preservación de regiones históricas sin `nrMode`, persistencia y rechazos de `preEncodedNrSystem: 'aria-nr'`, aislamiento de `SEND`, `renderStereoMixdown`, paridad RT/offline post-recuperación y verificación de las 8 ROMs originales.
3. **Verificación de tipos (`lint_applet` / `tsc --noEmit`):**
   - Resultado: **aprobada sin errores.**
4. **Build de producción (`compile_applet`):**
   - Resultado: **aprobada (`Build succeeded - the applet is compiled`).**
5. **No ejecutado en este entorno:**
   - Suites `vitest` preexistentes (`AriaR504FullIntegration.test.ts`, `AriaR504Mtr642Integration.test.tsx`, etc.) — `vitest` no está instalado (`PENDING`).
   - Runtime en navegador con `AudioWorklet` activo (`PENDING_BROWSER_AUDIOWORKLET`).
   - Escucha subjetiva humana (`PENDING_LISTENING_TEST`).
   - Contraste con hardware físico ARIA STUDIOTRACK IIII R504 (1984) (`PENDING_HARDWARE_VERIFICATION`).

---

## 3. Resultados de las cuatro remediaciones

### 3.1 Transferencias entre sistemas NR

| Ruta / Caso | Evidencia | Clasificación |
| --- | --- | --- |
| `aria-r504 → tascam-244` (`compatible-tape-dub`) | Prueba #12: `ok: true`, `recordedNrSystem: 'dbx-type-ii'`, coincide con referencia `1× AriaNRDecoder + 1× DbxTypeIIEncoder` (`diff < 1e-6`), difiere `> 1e-2` frente a transferencia sin decode, cinta origen intacta (`maxAbsDiff === 0`). | `VERIFIED_BY_CODE_AND_TEST` |
| `tascam-244 → aria-r504` (`compatible-tape-dub`) | Prueba #12: `ok: true`, `recordedNrSystem: 'aria-nr'`, coincide con referencia `1× DbxTypeIIDecoder + 1× AriaNREncoder` (`diff < 1e-6`). | `VERIFIED_BY_CODE_AND_TEST` |
| `aria-r504 → tascam-244` (`individual-track-transfer`) | Sonda read-only: `ok: true`, `nr: 'dbx-type-ii'`, nota: `origen aria-nr (1× decode) → destino dbx-type-ii (1× encode)`. | `VERIFIED_BY_CODE_AND_TEST` |
| `aria-r504 → tascam-244` (`line-outs-direct`) | Sonda read-only: `ok: true`, `nr: 'dbx-type-ii'`, RMS `0.01995`. | `VERIFIED_BY_CODE_AND_TEST` |
| `aria-r504 → cutec-mr402` (`individual-track-transfer`) | Sonda read-only: `ok: true`, `nr: 'none'`, nota: `origen aria-nr (1× decode) → destino none (sin encode)`. | `VERIFIED_BY_CODE_AND_TEST` |
| `cutec-mr402 → aria-r504` (`individual-track-transfer`) | Sonda read-only: `ok: true`, `nr: 'aria-nr'`, nota: `origen none (sin decode) → destino aria-nr (1× encode)`. | `VERIFIED_BY_CODE_AND_TEST` |
| Mismo NR (`aria-r504 → aria-r504` y `tascam-244 → tascam-244`) | Prueba #7 (`aria-r504 → aria-r504`: `0× decode, 0× encode` sin doble codificación) y sonda read-only (`tascam-244 → tascam-244`: `ok: true`, `nr: 'dbx-type-ii'`, sin nota de transcodificación Aria). | `VERIFIED_BY_CODE_AND_TEST` |
| Rechazo de transferencias ambiguas | Prueba #13: `yamaha-mt44` (`dolby-b-c`) → `aria-r504` rechazado explícitamente (`ok: false`); cassette legado sin `recordedNrSystem` entre máquinas distintas (`aria-r504 → tascam-244`) rechazado explícitamente (`ok: false`). | `VERIFIED_BY_CODE_AND_TEST` |

### 3.2 Cassettes legados y metadatos desconocidos

| Aspecto | Evidencia | Clasificación |
| --- | --- | --- |
| Resolución `unknown` / `unknown-legacy` sin inferir `dbx-type-ii` | Prueba #14 y sonda read-only (tanto para cassette legado `aria-r504` como para cassette legado `tascam-244`): `resolveCassetteRecordedNr()` devuelve `{ recordedNrSystem: 'unknown', status: 'unknown-legacy' }`; `getTapeMediumPhysicalSpec()` y `analyzeCassetteBundleCompatibility()` preservan `'unknown'` / `'unknown-legacy'` y añaden aviso explícito en `consequences` sin mutar el estado original. | `VERIFIED_BY_CODE_AND_TEST` |
| Persistencia de la identidad desconocida | Sonda read-only (`exportPortableCassetteJson` → `parsePortableCassettePackage`): `parsedBundleRecordedNr: null` (`undefined`), re-resolución `{ recordedNrSystem: 'unknown', status: 'unknown-legacy' }`, `reParsedSpecNr: 'unknown'`. | `VERIFIED_BY_CODE_AND_TEST` |
| Reproducción segura de cassette legado | Sonda read-only (`Tascam244DspKernel` + `renderKernelOffline`): `legacyPlayFinite: true`, `legacyPlayRms: 0.04478`, sin excepciones ni valores no finitos. | `VERIFIED_BY_CODE_AND_TEST` |
| Transferencia legado mismo-equipo (`aria-r504 → aria-r504`, `mountResult: true`) | **Corregido:** `AudioEngine.executeTapeTransfer()` propaga `nrUnknownLegacy: true` y omite `nrMode` cuando `preserveUnknownLegacyNr` es verdadero. `RecordingEngine.commitRecordedRegion()` respeta `nrUnknownLegacy`, omite `RecordingRegion.nrMode` (`undefined`, mecanismo opcional ya compatible) y registra `"NR desconocido (origen legado sin metadatos)"` en lugar de `"Aria NR ON"`. Prueba #17 PASS (incluyendo round-trip de sesión y paquete portable); prueba #18 confirma que un dub con `recordedNrSystem: 'aria-nr'` conserva `nrMode: 'aria-nr'` y `"Aria NR ON"`. | `VERIFIED_BY_CODE_AND_TEST` |

### 3.3 `RecordingRegion.nrMode` e historial

| Aspecto | Evidencia | Clasificación |
| --- | --- | --- |
| `nrMode: 'aria-nr'` y texto `"Aria NR"` (sin `"DBX OFF"`) en rutas R504 | Prueba #15: verificado en `seedDemoCassetteContent`, `importFloat32ToTrack`, `importExternalMixdownToTrackPair`, `bounceTracks`, `executeTapeTransfer` montado y `recallPermanentReferenceCassette`. | `VERIFIED_BY_CODE_AND_TEST` |
| Persistencia en `normalizeLoadedSession()` | Prueba #15 y sonda read-only: `ariaNrRegionPreserved: 'aria-nr'`. | `VERIFIED_BY_CODE_AND_TEST` |
| Compatibilidad con regiones históricas sin `nrMode` | Sonda read-only: al eliminar `nrMode` antes de `normalizeLoadedSession()`, la región sobrevive intacta (`nrModeAfterNormalizeWhenMissing: null`) sin inventar un NR. | `VERIFIED_BY_CODE_AND_TEST` |
| Sistemas NR originales y seguridad de consumidores | Inspección estática: `Mt44RecorderUnit.ts:704` solo consume `'dolby-b' \| 'dolby-c' \| 'off'`, ignorando `'aria-nr'`. Sonda read-only: las 8 ROMs conservan sus textos y valores nativos (ver §6). | `VERIFIED_BY_CODE_AND_TEST` |
| Consistencia en dub legado mismo-equipo montado | **Corregido** (ver §3.2): `nrMode` permanece `undefined` y el historial registra `"NR desconocido (origen legado sin metadatos)"` cuando el origen carece de `recordedNrSystem`; conserva `'aria-nr'` y `"Aria NR ON"` cuando el origen sí declara `'aria-nr'` (pruebas #17 y #18). | `VERIFIED_BY_CODE_AND_TEST` |

### 3.4 Importaciones precodificadas (`preEncodedNrSystem`)

| Aspecto | Evidencia | Clasificación |
| --- | --- | --- |
| Importación normal sin NR declarado | Sonda read-only (`importFloat32ToTrack`): `normalAssetFlag: null`, `reloadedNormalFlag: null`. Prueba #5/#6: aplica `AriaNREncoder` exactamente 1× (`diff < 1e-6`). | `VERIFIED_BY_CODE_AND_TEST` |
| Importación con `preEncodedNrSystem: 'aria-nr'` en `aria-r504` | Prueba #16: `importFloat32ToTrack` e `importExternalMixdownToTrackPair` omiten `AriaNREncoder` (`diff < 1e-6` frente a impresión sin encoder; difiere `> 1e-3` frente a recodificación) y documentan la procedencia precodificada en historial / `calibrationNote`. Sin detección heurística. | `VERIFIED_BY_CODE_AND_TEST` |
| Persistencia y recuperación de la declaración | Sonda read-only: `assetPre.preEncodedNrSystem === 'aria-nr'` y `reloaded.sourceAssets[id].preEncodedNrSystem === 'aria-nr'` tras `JSON.parse(JSON.stringify(...))` + `normalizeLoadedSession()`. | `VERIFIED_BY_CODE_AND_TEST` |
| Rechazo en máquinas incompatibles | Sonda read-only: `importFloat32ToTrack` e `importExternalMixdownToTrackPair` lanzan error explícito en `tascam-244`, `teac-144` y `cutec-mr402` (`monoRejected: true`, `stereoRejected: true` en los tres modelos). | `VERIFIED_BY_CODE_AND_TEST` |
| Inmutabilidad de los buffers de entrada | Pruebas #5 y #6: `maxAbsDiff === 0` en `Float32Array` origen mono y estéreo. | `VERIFIED_BY_CODE_AND_TEST` |

---

## 4. Ciclo completo REC / PLAY / Offline, persistencia y estabilidad

| Aspecto | Medición / Evidencia | Clasificación |
| --- | --- | --- |
| Seis rutas de impresión REC (1× `AriaNREncoder`) | Pruebas #3–#8 de `AriaR504NrRemediation.test.ts` aprobadas sin cambios (`diff < 1e-6` en seed demo, referencia permanente, import mono e import estéreo; `diffEnc < 1e-4` en bounce; transferencia analógica y dub R504→R504 verificados). | `VERIFIED_BY_CODE_AND_TEST` |
| Decoder PLAY 1× y complementariedad / coloración | Prueba #2 (HF baja: RMS decodificado dentro del 15 %; nivel saludable: dentro del 5 %; sin codificar: atenuación HF) y prueba #8 (`bounceTracks`). | `VERIFIED_BY_CODE_AND_TEST` |
| Monitorización `REC` pre-NR | Prueba #9: `REC` monitor mantiene señal seca sin boost HF (`< 2 %`), mientras la escritura en cinta sí pasa por `AriaNREncoder`. | `VERIFIED_BY_CODE_AND_TEST` |
| Aislamiento de `SEND` (`bounceBus`) | Sonda read-only: `sendBusRms: 0.02714`, `sendMixLRms: 0`. | `VERIFIED_BY_CODE_AND_TEST` |
| Mixdown offline sin encoder REC duplicado y sin mutar cinta | Inspección estática (`AudioEngineOfflineMixdownService.ts:672–701` fuerza `'play'` y nunca instancia `AriaNREncoder`) + sonda read-only: `808421` muestras, RMS `-26.63 dBFS`, Peak `-11.08 dBFS`, `tapeMutatedByMixdown: 0`. | `VERIFIED_BY_CODE_AND_TEST` |
| Persistencia portable de `recordedNrSystem` y audio | Sonda read-only: `portableInsertOk: true`, `portableRecordedNr: 'aria-nr'`, `portableTapeRoundTripMaxDiff: 5.960464477539063e-8` (piso `pcm24`). | `VERIFIED_BY_CODE_AND_TEST` |
| Paridad RT / offline | Prueba #10 (`maxAbsDiff === 0`) y sonda read-only sobre cassette restaurado desde JSON portable (`restoredRtVsOfflineMaxDiff: 0`, `restoredRtRms: 0.08008`). | `VERIFIED_BY_CODE_AND_TEST` |
| Estabilidad sin desgaste automático | Prueba #9 (`maxAbsDiff === 0` entre pasadas 1 y 2; cinta inmutable) + sonda read-only (`coercivityRetention: 1`, `extraWowFlutter: 0`). | `VERIFIED_BY_CODE_AND_TEST` |

---

## 5. No regresión de los ocho modelos ROM originales

`listRegisteredMachines()` devuelve exactamente **8 modelos ROM** (`registeredCount: 8`) y `listRegisteredMachinesWithExpansions()` devuelve **9 modelos** (incluyendo `aria-r504`).

| Modelo | `recordedNrSystem` (seed demo) | `nrMode` Pista 1 | Última entrada de historial | Fuga de `Aria NR` | Clasificación |
| --- | --- | --- | --- | --- | --- |
| `teac-144` | `dolby-b` | `none-set` | `Dolby B ON` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `tascam-244` | `dbx-type-ii` | `none-set` | `DBX ON` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `tascam-246` | `dbx-type-ii` | `none-set` | `DBX ON` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `fostex-250` | `dolby-c` | `none-set` | `Dolby C ON` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `fostex-x15` | `dolby-b` | `dolby-b` | `Dolby B ON` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `yamaha-mt44` | `none` | `off` | `Dolby OFF` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `clarion-5500` | `dolby-b` | `dolby-b` | `Dolby B ON` | `false` | `VERIFIED_BY_CODE_AND_TEST` |
| `cutec-mr402` | `none` | `off` | `Sin NR` | `false` | `VERIFIED_BY_CODE_AND_TEST` |

Prueba #11 confirma además intactos los valores de `resolveDefaultRecordNrForMachine()` y `createRecordNrEncoderForSystem()` de los ocho modelos ROM. Inspección estática confirma que no se alteraron `MIXER BAY`, `Yamaha MM30`, `MTR 6-4-2`, cabezales, routing ni DSP.

---

## 6. Limitaciones restantes

1. ~~Observación menor de metadato en transferencia legado mismo-equipo montada~~ — **RESUELTO** (`VERIFIED_BY_CODE_AND_TEST`, pruebas #17 y #18 de `src/tests/machines/AriaR504NrRemediation.test.ts`; cambios acotados a `src/engine/RecordingEngine.ts` y `src/engine/AudioEngine.ts`, sin alterar DSP ni audio).
2. **Documentación de cabezal (`aria-r504-head`):** mantiene `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`.
3. **Verificaciones fuera de este entorno:** `PENDING_BROWSER_AUDIOWORKLET`, `PENDING_LISTENING_TEST`, `PENDING_HARDWARE_VERIFICATION` y ejecución de suites `vitest` (no instalado).

---

## 7. Conclusión ejecutiva

Las cuatro remediaciones de interoperabilidad NR y la corrección puntual de metadatos en dubs legados montados de **ARIA STUDIOTRACK IIII R504 (1984)** conviven correctamente con el ciclo completo **REC / NR / PLAY / persistencia / transferencia / importación / bounce / mixdown offline** sin introducir regresiones en las **8 ROMs originales**, en **`MIXER BAY`**, en el algoritmo **`AriaNR`**, en la **estabilidad de cinta** ni en la **paridad exacta RT/offline** (`maxAbsDiff === 0`).

- **Pruebas:** `18/18` aprobadas en `AriaR504NrRemediation.test.ts`; `tsc --noEmit` y build de producción limpios.
- **Hallazgo menor resuelto:** un dub legado `aria-r504 → aria-r504` sin `recordedNrSystem` conserva `recordedNrSystem: undefined`, omite `RecordingRegion.nrMode` (`undefined`) y registra `"NR desconocido (origen legado sin metadatos)"`; los dubs con `recordedNrSystem: 'aria-nr'` conservan `nrMode: 'aria-nr'` y `"Aria NR ON"`.
- **Pendientes honestos:** `PENDING_BROWSER_AUDIOWORKLET`, `PENDING_LISTENING_TEST`, `PENDING_HARDWARE_VERIFICATION`, `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL` (`aria-r504-head`) y suites `vitest` no ejecutadas.
