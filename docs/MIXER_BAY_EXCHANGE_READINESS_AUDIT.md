# C.A.S.E. — AUDITORÍA INTEGRAL DE PREPARACIÓN PARA EL INTERCAMBIO DE MIXERS (POST-CORRECCIONES)
## MIXER BAY — COMPATIBILIDAD, CONMUTACIÓN, PERSISTENCIA Y AISLAMIENTO DSP

> **Naturaleza de la intervención:** Auditoría técnica integral **estrictamente de solo lectura** sobre código de producción, DSP, routing, sesiones, configuración, interfaz y pruebas. El único archivo creado/actualizado por esta auditoría es este informe (`/docs/MIXER_BAY_EXCHANGE_READINESS_AUDIT.md`).
>
> **Trazabilidad histórica:** Este documento actualiza y sustituye el diagnóstico previo `NOT_READY` de la auditoría anterior de MIXER BAY, incorporando la verificación en código y pruebas del cierre de los bloqueadores MB-01 a MB-08 documentado en:
> - `/docs/MIXER_BAY_EXCHANGE_BLOCKERS_IMPLEMENTATION.md` (veredicto: `BLOCKERS_RESOLVED`)
> - `/docs/MIXER_BAY_CONTROLLED_EXCHANGE_VALIDATION.md` (veredicto: `CONTROLLED_EXCHANGE_PARTIALLY_VALIDATED`)
> - `/docs/MIXER_BAY_BROWSER_INTEGRATION_VALIDATION.md` (veredicto: `BROWSER_INTEGRATION_PARTIALLY_VALIDATED`)
>
> **Restricciones preservadas sin cambios:**
> - **D5** de la MTR 6-4-2 permanece `PENDING_HARDWARE_VERIFICATION`.
> - Los **6 puntos INSERT TRS** de la MTR 6-4-2 permanecen `PENDING` y deshabilitados en DSP, perfil y UI.
> - Las correcciones D1, D2, D3, D4 y D6 de MTR 6-4-2, el perfil de cabezales `aria-r504-head`, `PreampMtr642`, `PreampAriaR504`, Aria NR y la arquitectura fija `MT44 + MM30 + PB44` no fueron modificados.
> - No se crearon mixers nuevos (RM602, Allen & Heath 621, AD045, TASCAM M-16 no existen en el repositorio).

---

## 1. Resumen ejecutivo

Tras las correcciones selectivas de bloqueadores (C1–C5), los ocho defectos críticos/altos/medios iniciales (**MB-01 a MB-08**) quedaron **verificados como resueltos** en código y en pruebas Node/DSP:

- **Perfil inválido bloqueado:** `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE` pasó a `authorized: false` y `integrationStatus: 'PENDING_DSP_INTEGRATION'`; ya no existe ruta UI/motor para activar una conexión falsa MT44 + MTR 6-4-2.
- **Seguridad de transporte centralizada:** `evaluateMixerExchangeSafety()` gobierna de forma unificada `MixerBaySession`, `AudioEngine`, `WorkletProcessorCore` y `MixerBayModal` (solo permite conmutar en `STOP` sin punch ni mixdown activo).
- **Fuente única de verdad en sesión:** `App.tsx` deriva `mixerBayState` desde `snapshot.session.machineExtensions?.mixerBay`; `localStorage` ya no sobrescribe la sesión al arrancar ni al cambiar de máquina.
- **Cero fallbacks silenciosos:** Valores ausentes, no registrados o con perfiles inválidos/no autorizados producen estados explícitos (`'detached'`, `'missing-mixer'`, `'invalid-profile'`, `'pending-integration'`).
- **Tipado/normalización de `MM30` y clasificación de `PB44`:** `yamahaMm30State` se valida/limita en `normalizeMm30SessionState()`; `yamaha-pb44` fue reclasificado como `unitRole: 'accessory-patchbay'` y excluido de grabadores modulares.
- **Gating y memoización en motor:** `ariaR504MixerBay` y `ariaR504Extension` se restringen estrictamente a `machineId === 'aria-r504'`; `getAriaR504MixerBayState()` memoiza la referencia normalizada.

Sin embargo, el intercambio **general** entre múltiples mixers reales todavía **no** está disponible: únicamente existe **un par modular con DSP real conmutable** (`aria-r504` ↔ `mtr-642` / `null`). Además persisten cuatro defectos/limitaciones menores–medios (**MB-09 a MB-12**), el matiz operativo de suma en `PHONES` (`STEREO OUTPUT` + `TAPE CUE`) y la falta de ejecución real en navegador/WebAudio (`AudioNode` counters), `vitest`/`jsdom` y banco físico.

**Veredicto obligatorio final:** **`READY_WITH_RESTRICTIONS`**

---

## 2. Inventario real de mixers

Distinción estricta entre **disponibilidad técnica en C.A.S.E.**, **DSP funcional**, **UI operativa** y **perfil registrado**:

| Unidad / Mixer | Tipo arquitectónico | Registrado en `MixerRegistry` | DSP funcional | UI operativa | Perfil en `MixerConnectionProfiles` | Estado de intercambio |
| --- | --- | --- | --- | --- | --- | --- |
| **MTR 6-4-2 (1984)** (`mtr-642`) | Mixer externo independiente / companion | Sí (`MixerRegistry.ts:61-82`) | Sí (`Mtr642MixerUnit.ts`) | Sí (`Mtr642MixerView.tsx`, `Mtr642RearPanel.tsx`, `MixerBayModal.tsx`) | `ARIA_R504_MTR_642_CONNECTION_PROFILE` (`ACTIVE`, `authorized: true`); `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE` (`PENDING_DSP_INTEGRATION`, `authorized: false`) | **Modular real solo con `aria-r504`** (conectable / desconectable). |
| **Yamaha MM30 (1983)** (`yamaha-mm30`) | Mixer companion acoplado en sistema fijo | Sí (`MixerRegistry.ts:38-60`) | Sí (`Mm30MixerUnit.ts`) | Sí (dentro de vista Yamaha MT44) | `YAMAHA_MT44_MM30_CONNECTION_PROFILE` (`FIXED_SYSTEM`, `authorized: true`); `YAMAHA_PB44_MM30_CONNECTION_PROFILE` (`ACCESSORY_PATCHBAY`, `authorized: true`) | **No intercambiable dinámicamente**; acoplado de forma fija en `YamahaMt44System.ts`. |
| **Yamaha PB44 (1983)** (`yamaha-pb44`) | Patchbay pasivo complementario | No (listado en `complementaryAccessoryIds` de `yamaha-mm30`, `MixerRegistry.ts:58`; ausente en `MachineRegistry.ts`) | Sí (`Pb44PatchbayUnit.ts`, enrutado fijo) | Integrado en sistema Yamaha MT44 | `YAMAHA_PB44_MM30_CONNECTION_PROFILE` (`unitRole: 'accessory-patchbay'`) | **No es mixer ni grabador independiente**. |
| **Clarion XA-5500** (`ClarionXa5500MixerUnit`) | Subunidad interna integrada | No (`MixerRegistry.ts:5`: `'yamaha-mm30' \| 'mtr-642'`) | Sí (`ClarionXa5500MixerUnit.ts`) | Integrado en `clarion-5500` | Ninguno | **Parte fija de la máquina** (`clarion-5500`). |
| **Mezclador interno ARIA R504** | Sección integrada del grabador | No | Sí (`AriaR504System.ts`) | Sí (`AriaR504View` / `MixerBayModal`) | Operación autónoma (`activeMixerId: null`) | **Integrado en máquina**; convive sin doble procesamiento cuando se acopla `mtr-642`. |
| **RM602 / Allen & Heath 621 / AD045 / TASCAM M-16** | Futuras consolas mencionadas en comentarios | No (`MixerRegistry.ts:9`) | No | No | No | **No implementados** (solo comentario de extensibilidad). |

---

## 3. Estado de Mixer Bay

Componentes centrales auditados:

- **`src/machines/modular/MixerRegistry.ts` (líneas 1–106):** `VERIFIED_IMPLEMENTATION`
  - Define `RegisteredMixerId = 'yamaha-mm30' | 'mtr-642'` (`:5`).
  - Separa `compatibleRecorderIds` (autorizados en runtime) de `documentedRecorderIds` (históricos) y `complementaryAccessoryIds` (`'yamaha-pb44'` en `yamaha-mm30`, `:56-58`).
  - `mtr-642` declara `compatibleRecorderIds: ['aria-r504']` y `documentedRecorderIds: ['aria-r504', 'yamaha-mt44']` (`:79-80`).
  - `documentedInsertCount: 6`, `insertCertainty: 'PENDING'` (`:74-75`).
- **`src/machines/modular/MixerConnectionProfiles.ts` (líneas 1–295):** `VERIFIED_IMPLEMENTATION`
  - Perfiles explícitos y congelados (`Object.freeze`) con `authorized`, `integrationStatus` (`'ACTIVE' | 'FIXED_SYSTEM' | 'PENDING_DSP_INTEGRATION' | 'ACCESSORY_PATCHBAY'`) y `unitRole` (`'recorder' | 'accessory-patchbay'`).
  - `findConnectionProfile()` devuelve perfiles autorizados y pendientes (`:177-186`); `resolveConnectionProfile()` solo devuelve `p.authorized === true` (`:188-197`).
  - `processAriaR504WithMtr642Sample()` (`:231-294`) implementa el único puente DSP modular real con retardo de 1 muestra en `lastR504LineOut` para evitar lazos algebraicos instantáneos y `setPairedLineInputOverride(i, true)` temporal en bloque `try/finally`.
- **`src/machines/modular/MixerBaySession.ts` (líneas 1–626):** `VERIFIED_IMPLEMENTATION`
  - Centraliza `evaluateMixerExchangeSafety()`, `normalizeMixerBayState()`, `normalizeMm30SessionState()`, `normalizeAriaR504State()`, `parseMixerBayState()` y `serializeMixerBayState()`.
  - Sin fallbacks silenciosos a `'mtr-642'`.
- **`src/ui/modular/MixerBayModal.tsx` (líneas 1–693):** `VERIFIED_IMPLEMENTATION`
  - Evalúa `evaluateMixerExchangeSafety(transportGuard)` (`:55`) y deshabilita controles de cambio cuando `!safety.allowed` (`:497`, `:545`, `:577`).
  - Muestra explícitamente `'PENDIENTE DSP'` (`:567`) para perfiles no autorizados (`yamaha-mt44 + mtr-642`) y mensajes de resolución pendiente para `resolutionStatus` distinto de `'ok'` / `'detached'` (`:532-540`).
  - Bloquea la desconexión cuando `isYamahaMt44Selected` (`:545`).
- **`src/app/App.tsx` (líneas 370–412, 1834–1852, 5277–5281):** `VERIFIED_IMPLEMENTATION`
  - `mixerBayState` se calcula con `useMemo` a partir de `snapshot.session.machineExtensions?.mixerBay` (`:370-387`).
  - `handleUpdateMixerBayState()` delega en `engine.applyMixerBayChange(next)` y solo persiste en `localStorage` (`'case.mixerBay.v1'`) si `res.accepted` y `resolutionStatus` es `'ok'` o `'detached'` (`:390-411`). `localStorage` no sobreescribe la sesión al cargar ni al cambiar de máquina.

---

## 4. Matriz de compatibilidad máquina–mixer

Distinción entre **compatibilidad histórica**, **compatibilidad funcional en C.A.S.E.** y **disponibilidad técnica de intercambio**:

| Combinación | Compatibilidad histórica | Disponibilidad técnica en C.A.S.E. | Clasificación | Notas / Evidencia |
| --- | --- | --- | --- | --- |
| `aria-r504` + `null` (autónomo) | Sí (operación estándar R504) | Activo y conmutable | `VERIFIED_COMPATIBLE` | `MixerBaySession.ts`, S1/S2/S6/S7 validados. |
| `aria-r504` + `mtr-642` | Sí (E&MM jul 1984 / HSR jun 1984) | Activo y conmutable (`STOP`) | `VERIFIED_COMPATIBLE` | `ARIA_R504_MTR_642_CONNECTION_PROFILE` (`authorized: true`, `ACTIVE`). 6 INSERTS `PENDING` y D5 `PENDING_HARDWARE_VERIFICATION`. |
| `yamaha-mt44` + `yamaha-mm30` | Sí (Yamaha Producer Series 1983) | Acoplado fijo (no conmutable) | `PARTIALLY_COMPATIBLE` | `YAMAHA_MT44_MM30_CONNECTION_PROFILE` (`FIXED_SYSTEM`, `authorized: true`). DSP operativo pero `YamahaMt44System.ts` no permite desconectar/reemplazar MM30. |
| `yamaha-mt44` + `mtr-642` | Sí (E&MM jul 1984) | Bloqueado explícitamente (`authorized: false`) | `PENDING_EVIDENCE` | `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE` (`PENDING_DSP_INTEGRATION`): falta ruta DSP modular y calibración eléctrica `mt-lvl-trim` (`-10 dB TRIM`). |
| `yamaha-mt44` + `null` | No aplica como consola independiente de mezcla modular en este modelo | Deshabilitado en UI y motor | `INCOMPATIBLE` | `YamahaMt44System.ts` acopla MM30 de forma fija. |
| `aria-r504` + `yamaha-mm30` | No documentada | Sin perfil; rechazado | `INCOMPATIBLE` | Ausente en `MIXER_CONNECTION_PROFILES` y `compatibleRecorderIds`. |
| `yamaha-pb44` + `yamaha-mm30` | Sí (accesorio pasivo 1983) | Accesorio fijo dentro de MT44 | `NOT_IMPLEMENTED` (como grabador modular) | `unitRole: 'accessory-patchbay'`, `integrationStatus: 'ACCESSORY_PATCHBAY'`. No es grabador independiente. |
| `clarion-5500` + mixers externos | No documentada | Subunidad fija interna | `INCOMPATIBLE` | `ClarionXa5500MixerUnit` no está en `MixerRegistry`. |
| `aria-r504` / `yamaha-mt44` + RM602 / A&H 621 / AD045 / TASCAM M-16 | Pendiente / fuera de alcance | No existen en repositorio | `NOT_IMPLEMENTED` | Solo referencia en comentario `MixerRegistry.ts:9`. |

---

## 5. Auditoría de intercambio

Ciclo validado sobre la única pareja modular real (`aria-r504` ↔ `mtr-642` / `null`):

1. **Autónomo → Conectado (`null → mtr-642`):** `VERIFIED_COMPATIBILITY`. `TapeCoreKernel.ts:2037-2045` instancia `Mtr642MixerUnit` solo cuando no existe o está `isDisposed()`, y aplica `bay.mtr642State`.
2. **Conectado → Desconectado (`mtr-642 → null`):** `VERIFIED_COMPATIBILITY`. `TapeCoreKernel.ts:2049-2052` ejecuta `reset()`, `dispose()` y asigna `null`, restaurando `AriaR504System` autónomo con el mismo `AriaR504System` y cero residuos.
3. **Reconexión (`null → mtr-642`):** `VERIFIED_COMPATIBILITY`. Crea una instancia nueva y aislada de `Mtr642MixerUnit` (pico de fuga de instancia previa = `0`).
4. **Bloqueo en estados inseguros:** `VERIFIED_IMPLEMENTATION`. `evaluateMixerExchangeSafety()` bloquea `PLAY`, `RECORD`, `PUNCH`, mixdown offline (`offlineMixdownActiveCount > 0`, `AudioEngine.ts:607, 17654, 20043-20079`) y transitorios; `WorkletProcessorCore.ts:2050-2058` revalida en el hilo de audio (`transport.getState()` y `this.ariaR504PunchInRec`).
5. **Intercambio entre dos mixers reales distintos (`A → B`) en una misma máquina:** `NOT_IMPLEMENTED` (`aria-r504` solo soporta `null ↔ mtr-642`; `yamaha-mt44` no soporta desacoplar `yamaha-mm30`).

---

## 6. Aislamiento DSP

- **Preservación de la selección MIC/LINE del R504:** `VERIFIED_IMPLEMENTATION`. En `processAriaR504WithMtr642Sample()` (`MixerConnectionProfiles.ts:260-281`) se activa `setPairedLineInputOverride(i, true)` en un bloque `try/finally` sin mutar el estado almacenado por el usuario (`'mic'` permanece intacto y no se aplica `extSourceScale = 1.85` a señales de línea provenientes de MTR). Medición validada: `pairedRms: 0.086704` vs `explicitLineRefRms: 0.086704` (`0.0000 dB`).
- **Ausencia de doble procesamiento / contaminación entre unidades:** `VERIFIED_COMPATIBILITY`. El retorno hacia `mtr-642` usa `recorderOut.lineOut[0..3]` (individuales) y no `mixdownOut`.
- **Gating por máquina en `AudioEngine` y `WorkletProcessorCore`:** `VERIFIED_IMPLEMENTATION`. `AudioEngine.ts:17764, 17842` (`isAriaActive = this.hardwareConfig.identity.machineId === 'aria-r504'`) y `WorkletProcessorCore.ts:2021, 2043` impiden que mensajes `ariaR504Extension`/`ariaR504MixerBay` afecten a otras máquinas.
- **Clonado en hilo de audio (`MB-12`):** `PARTIAL_IMPLEMENTATION` (riesgo bajo). `Mtr642MixerUnit.ts:191, 195` y `AriaR504System.ts:255, 259` invocan `structuredClone(next)` dentro de `applyState()`/`exportState()`. Solo ocurre en cambios de estado, pero no es ideal para actualizaciones frecuentes en tiempo real.

---

## 7. Liberación de recursos

- **`Mtr642MixerUnit`:** `PARTIAL_IMPLEMENTATION` (`MB-11`). En `TapeCoreKernel.ts:2049-2052` y `:2713-2716` se llama a `reset()`, `dispose()` y se nulifica la referencia; sin embargo `Mtr642MixerUnit.dispose()` (`:222`) solo marca `this.disposed = true`, confiando en que el llamador ejecute `reset()` antes. En 10 ciclos de conexión/desconexión (`ID_NO_FALLBACK_NO_ACCUMULATION`), 9/9 instancias previas quedaron `disposed`, se mantuvo la misma instancia de `AriaR504System` y `ariaR504HeadStages` se mantuvo constante en `8`.
- **Otras unidades (`Mm30MixerUnit`, `YamahaMt44System`, `ClarionXa5500MixerUnit`, `Pb44PatchbayUnit`):** `PARTIAL_IMPLEMENTATION` (`MB-11`). No exponen método `dispose()` (verificado por grep: ninguna coincidencia `dispose(` en sus archivos). `TapeCoreKernel.dispose()` (`:2683-2695`) recurre a `reset()`.
- **Conteo real de `AudioNode` en navegador:** `PENDING`. No se pudo ejecutar en Chromium/WebAudio en este entorno.

---

## 8. Integridad de routing

- **R504 + MTR 6-4-2 (8 enlaces activos):** `VERIFIED_COMPATIBILITY`.
  - Grabación: `MTR TAPE LINE OUT 1..4 → ARIA R504 LINE IN 1..4` (`rec-1..rec-4`, `ACTIVE`). Matriz 4×4 medida con diagonal `0.069789` RMS y diafonía `0.000000`.
  - Retorno off-tape: `ARIA R504 LINE OUT 1..4 → MTR TAPE RETURN CH 3..6` (`ret-1..ret-4`, `ACTIVE`). Retornos medidos en `0.099455` RMS por canal.
  - Retardo de 1 muestra únicamente en `bridgeState.lastR504LineOut` (`MixerConnectionProfiles.ts:248, 288-291`).
- **Entradas auxiliares y 2-TRACK no conectadas (`MB-09`):** `DEFECT` (severidad `MEDIUM`). En `TapeCoreKernel.ts:5735-5744`, `aux2ReturnIn`, `twoTrackInL` y `twoTrackInR` se pasan como literales `0`, dejando sin fuente externa el retorno AUX 2 y el modo `monitorPlayback2Track`.
- **INSERTS TRS de MTR 6-4-2:** `PENDING` (por diseño, sin ruteo ni DSP en `Mtr642MixerUnit.ts:270` y `Mtr642Types.ts:43`).
- **Telemetría PPI no enrutada a UI (`MB-10`):** `PARTIAL_IMPLEMENTATION` (`LOW`). `Mtr642MixerUnit.fillTelemetry()` (`:378-380`) está implementado pero no se invoca desde `TapeCoreKernel.fillTelemetrySnapshot()` (`:2898-2961`), por lo que `Mtr642MixerView.tsx:9, 24, 364` recibe el valor por defecto `ppiLeds = [false × 6]`.

---

## 9. Persistencia y restauración

- **Fuente única de verdad en sesión:** `VERIFIED_IMPLEMENTATION`. `App.tsx:370-387` deriva `mixerBayState` desde `snapshot.session.machineExtensions?.mixerBay` y `Session.ts:444-445, 900-904` inicializa y normaliza sesiones nuevas y heredadas de `aria-r504`.
- **Normalización centralizada:** `VERIFIED_IMPLEMENTATION`. `MachineSessionExtensions.ts:773-810` delega en `normalizeAriaR504State` y `normalizeMixerBayState`. `yamahaMm30State` se valida/limita en `normalizeMm30SessionState()`.
- **Escritura controlada en `localStorage`:** `VERIFIED_IMPLEMENTATION`. `App.tsx:394-406` solo escribe `'case.mixerBay.v1'` cuando `res.accepted` y `resolutionStatus` es `'ok'` o `'detached'`.
- **Round-trip JSON validado:** `VERIFIED_COMPATIBILITY`. Escenarios `S9` y `S10` (`18,785` bytes) recuperaron perfil exacto, parámetros modificados de CH2 (`eqMidDb: 4.5`, `eqHighDb: -2`, `gainDb: 12`, `pan: -0.65`, `fader: 0.72`), `memoryStopEnabled: true`, `footswitchClosed: false` y `6/6` inserts `PENDING`.
- **Restauración real en UI de navegador:** `PENDING`.

---

## 10. Integración AudioEngine / Worklet

- **Snapshot atómico en mixdown offline:** `VERIFIED_IMPLEMENTATION`. `AudioEngineOfflineMixdownService.ts:75, 354, 442, 483, 570` captura `ariaR504MixerBaySnapshot` una sola vez al inicio y lo mantiene constante durante renderizado y cola (`muteOfflineTailSources`, `:764, 838`).
- **Bloqueo concurrente durante mixdown:** `VERIFIED_IMPLEMENTATION`. `AudioEngine.ts:607, 17654, 20043-20079` mantiene `offlineMixdownActiveCount` e impide intercambios con `BLOCKED_OFFLINE_MIXDOWN`.
- **Memoización de referencia:** `VERIFIED_IMPLEMENTATION`. `AudioEngine.ts:608, 17664-17706` cachea `cachedAriaR504MixerBayRef` evitando recreación innecesaria de objetos en getters repetidos.
- **Sincronización con Worklet:** `VERIFIED_IMPLEMENTATION`. `WorkletProcessorCore.ts:2042-2076` gestiona `case 'ariaR504MixerBay'` revalidando `machineId === 'aria-r504'` y `evaluateMixerExchangeSafety()`.
- **Interacción real con AudioWorkletNode del navegador:** `PENDING`.

---

## 11. Paridad realtime/offline

Resultados medidos previamente en pruebas controladas Node/`esbuild` (`A4_REALTIME_OFFLINE_PARITY` y prueba aislada de superposición):

| Escenario | Offline | Realtime | Delta | Clasificación |
| --- | --- | --- | --- | --- |
| R504 autónomo | `0.531629` RMS | `0.531629` RMS | **`0.0000 dB`** | `VERIFIED_COMPATIBILITY` |
| R504 + MTR 6-4-2 (`tapeCueEnabled: false`) | `0.641869` RMS | `0.642689` RMS | **`+0.0111 dB`** | `VERIFIED_COMPATIBILITY` |
| R504 + MTR 6-4-2 (`tapeCueEnabled: true` por defecto `0.65` + `assignStereoMix: true`) | `STEREO OUTPUT` `0.641869` RMS (pico `0.901656`) | `PHONES` `1.156751` RMS (pico `1.630633`) | **`+5.1159 dB`** | `APPROXIMATION` / matiz operativo documentado |

**Aclaración técnica sobre `+5.12 dB`:** La prueba aislada de superposición en `Mtr642MixerUnit` (`mixOnly: 0.213741`, `cueOnly: 0.175428`, `both: 0.386011`, `aux1OutRms: 0`, `maxSuperpositionError: 4.47e-8`, `phaseCos: 0.967363`) confirma que es la **suma intencional de monitoreo** (`monSrcL = finalStL + cueL`, `Mtr642MixerUnit.ts:285-289, 363-372`), no un error de intercambio, no doble procesamiento y no relacionado con D5. El mixdown offline renderiza `STEREO OUTPUT` (`stereoOutL/R`), mientras la salida de monitoreo realtime (`monL/R`) usa `phonesOutL/R`. En sesiones donde el usuario mantiene activos simultáneamente `assignStereoMix` y `tapeCueEnabled` en CH 3–6, debe tener en cuenta ese nivel superior en `PHONES` respecto al render final estéreo.

---

## 12. Seguridad ante incompatibilidades

- **Perfiles no autorizados (`yamaha-mt44 + mtr-642`):** `VERIFIED_IMPLEMENTATION`. `resolveConnectionProfile()` retorna `null`; UI marca `PENDIENTE DSP` y deshabilita el botón; `MixerBaySession` devuelve `pending-integration` sin fallback.
- **Mixers desconocidos o IDs corruptos:** `VERIFIED_IMPLEMENTATION`. Producen `missing-mixer` o `invalid-profile` sin revertir silenciosamente a `'mtr-642'`.
- **Estados de transporte activos (`PLAY`, `RECORD`, `PUNCH`, mixdown):** `VERIFIED_IMPLEMENTATION`. Rechazados en `AudioEngine`, `WorkletProcessorCore` y `MixerBayModal`; se conserva la instancia original de `Mtr642MixerUnit` sin `dispose()`.
- **D5 e Inserts TRS:** `VERIFIED_IMPLEMENTATION` (seguridad de alcance). `Mtr642MixerUnit.ts:199` fuerza `ch.insertStatus = 'PENDING'` incluso ante entradas externas manipuladas.

---

## 13. Pruebas y cobertura

### Archivos de prueba relevantes en `/src/tests/machines/` (32 archivos totales)
Incluyen `MixerBayBlockers.test.ts`, `AriaR504FullIntegration.test.ts`, `AriaR504Mtr642Integration.test.tsx`, `AriaR504Mtr642PreEqCorrections.test.ts`, `AriaR504PreEqIntegrationCorrections.test.ts`, `Mtr642DspCorrections.test.ts`, `YamahaMm30AndBbd.test.ts`, `YamahaMt44.test.ts`, `YamahaMt44SystemIntegration.test.tsx`, `YamahaPb44AndSystem.test.ts`, `Clarion5500SystemIntegration.test.tsx`, `InactiveWorkspaceResourceRelease.test.ts`, `MachineArchitectureDecoupling.test.ts`, `PreampEqInterchangeability.test.ts`, entre otros.

### Verificaciones efectivamente ejecutadas (resultados citados de las validaciones previas sobre el código actual)
- **`tsc --noEmit` (`lint_applet`):** **PASS**.
- **Build de producción Vite (`compile_applet`):** **PASS**.
- **Verificación funcional de bloqueadores C1–C5 (`esbuild` CJS + `node`):** **7/7 PASS** (`C1`, `C2.1`, `C2.2`, `C3`, `C4`, `C5 & NR.1`, `NR.2`).
- **Validación controlada R504 + MTR 6-4-2 (`esbuild` CJS + `node`):**
  - `S1–S10`: **PASS** (incluyendo S2 pb RMS `0.246489`, S7 pb RMS `0.246433` delta `-0.01 dB`, S9/S10 JSON `18,785` bytes).
  - `A1–A3`: **PASS** (PRE `30→42 dB`: `+11.96 dB`; fader `0.75→0.40`: `-9.28 dB`; EQ H/M/L `+4.49/+9.00/+4.41 dB`; `0.0000 dB` en línea pareada; `m2FreshInstanceLeakPeak: 0`).
  - `A4`: **PASS** con el matiz documentado de `PHONES` vs `STEREO OUTPUT` (`0.0000 dB` autónomo, `+0.0111 dB` con cue off, `+5.1159 dB` con cue on por defecto).
  - `SEC_LOCK_PLAY_RECORD_PUNCH_OFFLINE`: **PASS**.
  - `ID_NO_FALLBACK_NO_ACCUMULATION` (10 ciclos): **PASS** (9/9 MTR previos `disposed`, `ariaR504HeadStages: 8` constante).
  - `YAMAHA_MT44_MM30_NON_REGRESSION`: **PASS** (`96,000` muestras finitas, MTR 6-4-2 rechazado con `PENDING_INTEGRATION`).

### Verificaciones NO ejecutadas en este entorno (`PENDING`)
- `vitest` y `jsdom` (no instalados en el contenedor).
- Renderizado real en navegador / Preview interactivo y pruebas de eventos DOM/React de `MixerBayModal`.
- Medición real de creación/liberación de `AudioNode` en WebAudio del navegador.
- Validación física en banco de hardware (D5, 6 inserts TRS, impedancia `LINE IN` de R504, `mt-lvl-trim`, topologías internas de preamps y respuesta real `MN3008/MN3101/NE571N`).

---

## 14. Defectos encontrados

### Bloqueadores previos ya resueltos (MB-01 a MB-08)

| ID | Estado actual | Clasificación | Evidencia de resolución |
| --- | --- | --- | --- |
| MB-01 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE` con `authorized: false`, `PENDING_DSP_INTEGRATION` (`MixerConnectionProfiles.ts:83-113`); UI `'PENDIENTE DSP'` (`MixerBayModal.tsx:567`). |
| MB-02 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | `evaluateMixerExchangeSafety()` unificado en `MixerBaySession`, `AudioEngine`, `WorkletProcessorCore.ts:2051-2057`, `MixerBayModal.tsx:55`; snapshot offline único (`AudioEngineOfflineMixdownService.ts:354, 442`). |
| MB-03 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | `App.tsx:370-387` deriva `mixerBayState` de sesión; `localStorage` solo escribe en `'ok' \| 'detached'` (`App.tsx:394-406`). |
| MB-04 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | Sin fallback silencioso a `'mtr-642'`; estados explícitos `'detached'`, `'missing-mixer'`, `'invalid-profile'`, `'pending-integration'`. |
| MB-05 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | `yamahaMm30State` tipado y normalizado en `normalizeMm30SessionState()`. |
| MB-06 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | `yamaha-pb44` clasificado como `accessory-patchbay` (`MixerConnectionProfiles.ts:154`) y `complementaryAccessoryIds` (`MixerRegistry.ts:58`). |
| MB-07 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | Gating estricto `machineId === 'aria-r504'` en `AudioEngine.ts:17764, 17842` y `WorkletProcessorCore.ts:2021, 2043`. |
| MB-08 | **RESUELTO** | `VERIFIED_IMPLEMENTATION` | Memoización `cachedAriaR504MixerBayRef` en `AudioEngine.ts:608, 17669-17706`. |

### Defectos y hallazgos abiertos (MB-09 a MB-12 + pendientes)

| ID | Unidad / Ubicación | Clasificación | Comportamiento actual | Evidencia | Riesgo / Consecuencia | Prioridad | Corrección recomendada (sin implementar) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **MB-09** | `TapeCoreKernel.ts:5739-5741` | `DEFECT` | `aux2ReturnIn`, `twoTrackInL` y `twoTrackInR` se pasan como literal `0`. | Grep + inspección directa de líneas `5735-5744`. | Retorno AUX 2 y monitoreo `2-TRACK` no reciben señal externa cuando está acoplada MTR 6-4-2. | `MEDIUM` | Enrutar buffers reales de retorno auxiliar y bus 2-track o documentar explícitamente dichos puertos como no cableados en UI. |
| **MB-10** | `TapeCoreKernel.ts:2898-2961`, `Mtr642MixerUnit.ts:378-380`, `Mtr642MixerView.tsx:9,24,364` | `PARTIAL_IMPLEMENTATION` | `Mtr642MixerUnit.fillTelemetry()` no se llama en el snapshot de telemetría. | Grep en `src/` sin coincidencias de llamada. | Los LEDs rojos `PPI` por canal en UI permanecen apagados (`[false × 6]`). | `LOW` | Añadir slot de telemetría MTR 6-4-2 en `TapeCoreKernel.fillTelemetrySnapshot()` y pasarlo a `Mtr642MixerView`. |
| **MB-11** | `Mtr642MixerUnit.ts:222`, `Mm30MixerUnit.ts`, `YamahaMt44System.ts`, `ClarionXa5500MixerUnit.ts` | `PARTIAL_IMPLEMENTATION` | `Mtr642MixerUnit.dispose()` solo fija `disposed = true`; las otras tres unidades carecen de `dispose()`. | Grep de `dispose(`. | Riesgo bajo de fuga si un futuro llamador olvida llamar `reset()` antes de `dispose()`. | `LOW` | Invocar `this.reset()` dentro de `Mtr642MixerUnit.dispose()` y estandarizar `dispose()` en el resto de unidades antes de abrir intercambio general. |
| **MB-12** | `Mtr642MixerUnit.ts:191,195`, `AriaR504System.ts:255,259` | `PARTIAL_IMPLEMENTATION` | `structuredClone` se ejecuta en `applyState()`/`exportState()`. | Inspección por grep. | Asignaciones innecesarias si se emiten cambios de parámetros de alta frecuencia en tiempo real. | `LOW` | Usar copia superficial tipada / buffers prealocados para el camino de actualización en caliente. |
| **OP-01** | `Mtr642MixerUnit.ts:65,73,363-372`, `TapeCoreKernel.ts:5745-5748` | `APPROXIMATION` | Por defecto CH 3–6 tienen `assignStereoMix: true` y `tapeCueEnabled: true` (`0.65`), sumando `+5.12 dB` en `PHONES` respecto a `STEREO OUTPUT` offline. | Prueba `A4` y superposición (`error 4.47e-8`). | Posible sorpresa de nivel entre monitoreo en tiempo real y render offline si no se advierte al usuario. | `LOW` | Aclarar en UI que `PHONES` suma `STEREO MIX + TAPE CUE` (o definir si `tapeCueEnabled` debe iniciar desactivado tras evidencia adicional). |
| **ENV-01** | Entorno de pruebas | `PENDING` | Sin navegador real, `vitest`, `jsdom` ni contadores `AudioNode` en WebAudio. | Diagnóstico de entorno del contenedor. | La integración DOM/React y la estabilidad de `AudioNode` bajo sesiones largas en navegador no están probadas dinámicamente. | `MEDIUM` | Ejecutar suite `vitest`/`jsdom` y prueba manual/automatizada en navegador con inspección de `AudioWorklet` y `AudioNode`. |
| **HW-01** | MTR 6-4-2 / ARIA R504 / MT44 / MM30 | `PENDING` | D5 (`PENDING_HARDWARE_VERIFICATION`), 6 INSERTS TRS (`PENDING`), impedancia `LINE IN` R504 (`PENDING`), `mt-lvl-trim` (`PENDING`), topologías internas `PreampMtr642`/`PreampAriaR504` (`PENDING`/`APPROXIMATION`), `MN3008/MN3101/NE571N` (`PENDING`). | `Mtr642Types.ts:43`, `Mtr642MixerUnit.ts:28-31`, `MixerConnectionProfiles.ts:72,105`. | Fidelidad analógica fina pendiente de verificación física. | `MEDIUM` (no bloquea swap R504+MTR) | Mantener marcas `PENDING` hasta contar con mediciones reales de banco. |

---

## 15. Limitaciones

1. **Una sola máquina modular real:** Solo `aria-r504` soporta acoplar/desacoplar un mixer externo real (`mtr-642`). No existe todavía ningún grabador que permita conmutar entre **dos** mixers independientes distintos (`Mixer A ↔ Mixer B`).
2. **Yamaha MT44 acoplado de forma fija:** `YamahaMt44System.ts` contiene `mm30` y `pb44` de forma inseparable; cambiar esa relación requiere una intervención arquitectónica independiente que no corresponde a esta auditoría.
3. **Sin pruebas en navegador ni `vitest`/`jsdom`:** Las evidencias dinámicas actuales provienen de compilación `tsc`, build Vite y ejecución Node/`esbuild` del kernel/motor/DSP.
4. **Incertidumbres físicas abiertas:** D5, los 6 inserts TRS y `mt-lvl-trim` permanecen pendientes de evidencia física.
5. **Aviso de errores externos en Preview:** Los errores previos `TypeError: Cannot set property fetch of #<Window> which has only a getter` fueron trazados exclusivamente a una extensión de Chrome (`chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/...`), no al código de la aplicación.

---

## 16. Correcciones necesarias antes de habilitar el intercambio general

Antes de elevar el veredicto de `READY_WITH_RESTRICTIONS` a `READY_FOR_MIXER_EXCHANGE` (intercambio general entre múltiples grabadores y consolas):

1. **Desacoplar al menos un segundo par real** (p. ej. habilitar una ruta DSP modular para `yamaha-mt44 + mtr-642` una vez verificado `mt-lvl-trim`, o implementar un segundo mixer externo real para `aria-r504`) y probar el ciclo `Mixer A → null → Mixer B → Mixer A`.
2. **Resolver `MB-09`:** Conectar `aux2ReturnIn` y `twoTrackInL/R` reales o reflejar explícitamente su estado no conectado.
3. **Resolver `MB-10` y `MB-11`:** Conectar telemetría `ppiPeakLeds` a UI y estandarizar `dispose()` con `reset()` interno en todas las unidades de mixer/sistema.
4. **Mitigar `MB-12`:** Reemplazar `structuredClone` en rutas de actualización frecuente del hilo de audio.
5. **Ejecutar `ENV-01`:** Correr `vitest`/`jsdom` completo y pruebas reales en navegador (UI React, restauración de sesión y conteo de `AudioNode` en varios ciclos).
6. **Mantener rigor histórico (`HW-01`):** No habilitar `mt-lvl-trim`, D5 ni los 6 inserts TRS sin evidencia primaria/medición de banco.

---

## 17. Evaluación final de preparación

### Veredicto obligatorio: **`READY_WITH_RESTRICTIONS`**

**Justificación:** Los bloqueadores críticos/altos/medios de la auditoría anterior (**MB-01 a MB-08**) están resueltos y verificados en código y en pruebas Node/DSP, permitiendo operar con seguridad el intercambio controlado de la única pareja modular implementada. Sin embargo, no corresponde otorgar `READY_FOR_MIXER_EXCHANGE` porque el intercambio entre dos mixers distintos en una misma máquina no está implementado aún, persisten MB-09..MB-12 y faltan pruebas en navegador/`vitest`/`jsdom` y verificación física.

#### Combinaciones habilitadas bajo este veredicto
- `aria-r504` autónomo (`activeMixerId: null`).
- `aria-r504` + `mtr-642` (conexión, desconexión, reconexión y persistencia de sesión), **exclusivamente en `STOP` sin punch ni mixdown activo**.
- `yamaha-mt44` + `yamaha-mm30` (+ accesorio pasivo `yamaha-pb44`) **como sistema fijo no conmutable**.

#### Combinaciones NO habilitadas
- `yamaha-mt44` + `mtr-642` (`PENDING_DSP_INTEGRATION`, `authorized: false`).
- `yamaha-mt44` + `null`.
- `aria-r504` + `yamaha-mm30`.
- `yamaha-pb44` como grabador modular independiente.
- Cualquier mixer no implementado (RM602, Allen & Heath 621, AD045, TASCAM M-16).

#### Restricciones activas obligatorias
- **Sin hot-swap** durante `PLAY`, `RECORD`, `PUNCH`, mixdown offline/realtime ni transitorios.
- **D5** permanece `PENDING_HARDWARE_VERIFICATION`.
- Los **6 INSERTS TRS** de la MTR 6-4-2 permanecen `PENDING` y deshabilitados.
- Tener presente la suma intencional en `PHONES` (`STEREO MIX + TAPE CUE`, `+5.12 dB` con `tapeCueEnabled` activo por defecto) frente al render offline `STEREO OUTPUT`.
