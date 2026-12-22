# C.A.S.E. — Prueba controlada de conexión, desconexión e intercambio — R504 + MTR 6-4-2

**Resultado final:** `CONTROLLED_EXCHANGE_PARTIALLY_VALIDATED`  
**Alcance de esta ejecución:** Validación funcional por **software** en Node.js (bundle `esbuild` CJS con stub mínimo para `?worker&url`) contra los módulos reales de producción. **No sustituye pruebas físicas con hardware real ni verificación de navegador WebAudio/`jsdom`.**  
**Código de producción modificado:** Ninguno (intervención estrictamente de validación).

---

## 1. Resumen de escenarios (orden de ejecución 1–10)

| # | Escenario | Estado | Evidencia medida |
| --- | --- | :---: | --- |
| 1 | Seleccionar ARIA R504 sin mixer externo | `PASS` | `activeRecorderId: 'aria-r504'`, `activeMixerId: null`, `activeConnectionProfileId: null`, `dedicatedSystem: 'aria-r504'`, `ariaR504HeadStages: 8`, `headId: 'aria-r504-head'`, `getAriaR504Mtr642Mixer() === null`. |
| 2 | Verificar funcionamiento autónomo | `PASS` | Grabación de tono 440 Hz (amp `0.25`, 120 bloques de 128 muestras): pico monitor `1.123357` (`+1.01 dB`); reproducción off-tape: RMS `0.246489` (`-12.16 dB`). Sin overrides de línea activos; `userCh0InputSource: 'mic'`. |
| 3 | Conectar MTR 6-4-2 mediante perfil válido existente | `PASS` | `selectMixerForRecorder(bay, 'mtr-642', { transportState: 'STOP' })` → `accepted: true`, `code: 'ALLOWED'`, `profileId: 'ARIA_R504_MTR_642_CONNECTION_PROFILE'`, `resolutionStatus: 'ok'`. |
| 4 | Verificar activación de `Mtr642MixerUnit` | `PASS` | `mixerId: 'mtr-642'`, `isDisposed: false`, **misma instancia** `AriaR504System` (`===`), overrides de línea `[true, true, true, true]`, preferencia autónoma `CH 1 inputSource: 'mic'` preservada, `6/6` INSERTS en `PENDING`. |
| 5 | Verificar los 6 canales de mixer y correspondencia con los 4 canales físicos del R504 | `PASS` | 6 canales en `Mtr642MixerUnit`, 8 enlaces activos en perfil. Matriz 4×4 de envío `MTR TAPE LINE OUT 1..4 → R504 LINE IN 1..4` con diagonal `0.069789` RMS y diafonía `0.000000` en canales no asignados. Retornos `R504 LINE OUT 1..4 → MTR CH 3..6` medidos en `stereoOutL` = `0.099455` RMS exactos por cada pista. |
| 6 | Desconectar MTR 6-4-2 | `PASS` | En `STOP`: `accepted: true`, `activeMixerId: null`, instancia previa `isDisposed() === true`, `getAriaR504Mtr642Mixer() === null`. |
| 7 | Verificar restauración completa del funcionamiento autónomo | `PASS` | **Misma instancia** `AriaR504System`, overrides `[false, false, false, false]`, `bridgeZeroed: true` (`lastTapeLineOut` y `lastR504LineOut` en `0`), reproducción off-tape restaurada con RMS `0.246433` (`-12.17 dB`, variación `-0.01 dB` frente al escenario 2). |
| 8 | Reconectar MTR 6-4-2 | `PASS` | Nueva instancia limpia `Mtr642MixerUnit` (`freshMtrInstance: true`, `!==` respecto a la previa), `isDisposed: false`, misma instancia `AriaR504System`, perfil `ARIA_R504_MTR_642_CONNECTION_PROFILE`. |
| 9 | Guardar sesión y restaurarla | `PASS` | Serialización JSON (`18,785` bytes) e hidratación vía `normalizeLoadedSession(JSON.parse(...))` completadas con `restoredMachineId: 'aria-r504'`. |
| 10 | Verificar recuperación de identidad del mixer, perfil y estados | `PASS` | `activeMixerId: 'mtr-642'`, `profileId: 'ARIA_R504_MTR_642_CONNECTION_PROFILE'`, `resolutionStatus: 'ok'`, CH2 `eqMidDb: 4.5`, `eqHighDb: -2`, `gainDb: 12`, `pan: -0.65`, `fader: 0.72`, `assignGroup12: true`, R504 `memoryStopEnabled: true`, `footswitchClosed: false` (reseteo seguro), `6/6` INSERTS en `PENDING`. |

---

## 2. Validación de audio

| Comprobación | Estado | Valores medidos / Observación |
| --- | :---: | --- |
| Señal de entrada y salida (autónoma y emparejada) | `PASS` | Standalone rec peak `1.123357` (`+1.01 dB`), playback RMS `0.246489` (`-12.16 dB`); emparejada grupo 1–4 `0.069789` RMS, retornos 3–6 `0.099455` RMS. |
| Correspondencia de canales (4 envíos + 4 retornos) | `PASS` | Envío: `[[0.069789,0,0,0],[0,0.069789,0,0],[0,0,0.069789,0],[0,0,0,0.069789]]`. Retornos CH 3..6 (`stereoOutL`): `0.099455` RMS en las 4 pistas. |
| Ganancia y panorama de MTR 6-4-2 | `PASS` | PRE `gainDb` `30 → 42 dB`: delta medido **`+11.96 dB`**. Fader `0.75 → 0.40`: **`-9.28 dB`**. Pan `-1`: L `0.035358` / R `0.000000`. Pan `+1`: L `0.000000` / R `0.035358`. |
| PRE y EQ originales de MTR 6-4-2 | `PASS` | `eqHighDb +9` @ 12 kHz: **`+4.49 dB`**. `eqMidDb +9` @ 2 kHz: **`+9.00 dB`**. `eqLowDb +9` @ 80 Hz: **`+4.41 dB`**. |
| Ausencia de doble procesamiento / sin escala `MIC` en ruta emparejada | `PASS` | Con preferencia de usuario `inputSource: 'mic'` en R504 emparejado: `pairedRms = 0.086704` vs referencia explícita en modo `line`: `0.086704` (**delta `0.0000 dB`**). La preferencia `'mic'` del usuario permanece intacta al desconectar. |
| Ausencia de rutas residuales tras desconectar | `PASS` | Tras inyectar señal fuerte y valores no-cero en `ariaR504BridgeState` (`[0.7,...]` y `[0.6,...]`) y desconectar en `STOP`: instancia previa `isDisposed: true`, `currentMtrNull: true`, `lastTapeLineOut` y `lastR504LineOut` en `0` exacto, overrides en `[false, false, false, false]`. |
| Ausencia de audio de instancias anteriores | `PASS` | Nueva instancia `M2` alimentada con silencio durante 64 muestras tras desechar `M1`: pico máximo de fuga **`0`** (finito y exacto). |
| Paridad realtime / offline — **R504 autónomo** | `PASS` | Determinismo offline `maxDiff = 0`. Steady RMS offline `0.531629` (`peak 0.752801`) vs realtime `0.531629` (`peak 0.752801`): **delta `0.0000 dB`**. |
| Paridad realtime / offline — **R504 + MTR 6-4-2 (`tapeCueEnabled: false`)** | `PASS` | Determinismo offline `maxDiff = 0`. Steady RMS offline (`STEREO OUTPUT`) `0.641869` vs realtime (`PHONES OUTPUT`) `0.642689`: **delta `0.0111 dB`**. |
| Paridad realtime / offline — **R504 + MTR 6-4-2 con defaults (`tapeCueEnabled: true` + `assignStereoMix: true`)** | `INSUFFICIENT_EVIDENCE` *(diferencia de bus documentada)* | Offline (`STEREO OUTPUT`, sin `TAPE CUE`): `0.641869` RMS (`peak 0.901656`). Realtime `outputs` (`PHONES OUTPUT = (finalSt + cue) * phonesGain` en `TapeCoreKernel.ts:5745-5781`): `1.156751` RMS (`peak 1.630633`, **+5.1159 dB**). No se modificó el código DSP ni se trata de un error de intercambio; se documenta porque en uso normal el operador escucha `STEREO MIX + TAPE CUE` sumados por `PHONES` cuando ambos están activos en CH 3–6, mientras que el mixdown offline renderiza `STEREO OUTPUT`. |
| Conservación del procesamiento dedicado R504 | `PASS` | `dedicatedSystem: 'aria-r504'`, `ariaR504HeadStages: 8`, `headId: 'aria-r504-head'`, preferencia de entrada `'mic'` preservada, `offlineMixdownFlagReset: true`. |

---

## 3. Validación de seguridad

| Condición bloqueada | Capa verificada | Estado | Resultado |
| --- | --- | :---: | --- |
| `PLAY` | `MixerBaySession` + `WorkletProcessorCore` | `PASS` | Rechazado (`BLOCKED_PLAY`); `Mtr642MixerUnit` conserva la misma referencia viva (`isDisposed: false`). |
| `RECORD` | `MixerBaySession` + `WorkletProcessorCore` | `PASS` | Rechazado (`BLOCKED_RECORD`); `Mtr642MixerUnit` conserva la misma referencia viva (`isDisposed: false`). |
| `PUNCH` (`PLAY` + `footswitchClosed` + pista `rec`) | `MixerBaySession` + `WorkletProcessorCore` + `AudioEngine` | `PASS` | Rechazado (`BLOCKED_PUNCH`); mixer original activo e intacto. |
| Mixdown offline activo | `MixerBaySession` + `AudioEngine` (`offlineMixdownActiveCount = 1`) | `PASS` | Rechazado (`BLOCKED_OFFLINE_MIXDOWN`); `activeMixerId` permanece `'mtr-642'`. |

---

## 4. Identidad y persistencia

| Comprobación | Estado | Evidencia |
| --- | :---: | --- |
| R504 nunca pierde su identidad autónoma | `PASS` | Confirmado en escenarios 1, 2, 4, 7 y 8 (`dedicatedSystem: 'aria-r504'`, `inputSource: 'mic'` intacto). |
| MTR conserva sus PRE y EQ propios | `PASS` | Confirmado en `A1` (`+11.96 dB` PRE, `+4.49/+9.00/+4.41 dB` EQ en 12 kHz / 2 kHz / 80 Hz) y en `S10` (persistencia). |
| Desconectar MTR no reinicializa `AriaR504System` | `PASS` | Identidad referencial exacta (`===`) verificada en conexión (`S4`), desconexión (`S7`), reconexión (`S8`) y 10 ciclos consecutivos. |
| La sesión no recupera un mixer diferente del guardado | `PASS` | `S10`: `mtr-642` + perfil exacto + parámetros de CH2 recuperados sin alteración. |
| Ausencia de fallback silencioso | `PASS` | `unknown-mixer` → `null` (`missing-mixer`); ausente → `null` (`detached`); perfil inválido → `null` (`invalid-profile`). |
| No acumulación de instancias DSP | `PASS` | 10 ciclos conectar/desconectar: las 9 instancias MTR previas quedaron con `isDisposed() === true`; `ariaR504HeadStages` constante en `8`. |
| No acumulación de `AudioNode`s reales del navegador | `NOT_EXECUTED` | Entorno Node.js sin `window.AudioContext` ni AudioWorklet real de navegador. |

---

## 5. No regresión Yamaha (MT44 + MM30)

| Comprobación | Estado | Evidencia |
| --- | :---: | --- |
| Selección MT44 + perfil fijo MM30 | `PASS` | `resolvedMachineId: 'yamaha-mt44'`, `activeMixerId: 'yamaha-mm30'`, `profileId: 'YAMAHA_MT44_MM30_CONNECTION_PROFILE'` (`FIXED_SYSTEM`). |
| Mixdown offline MT44 + MM30 | `PASS` | `96,000` muestras estéreo finitas generadas sin errores. |
| Rechazo MTR 6-4-2 en MT44 | `PASS` | `resolveConnectionProfile('yamaha-mt44', 'mtr-642') === null`, `authorized: false`, `selectMixerForRecorder` rechazado con `PENDING_INTEGRATION`. |
| Yamaha PB44 sin cambios | `PASS` | Ausente de `compatibleRecorderIds`, presente en `complementaryAccessoryIds`, perfil `YAMAHA_PB44_MM30_CONNECTION_PROFILE` con `unitRole: 'accessory-patchbay'` e `integrationStatus: 'ACCESSORY_PATCHBAY'`. |

---

## 6. Pruebas ejecutadas vs. NO ejecutadas

### Ejecutadas (validación funcional por software)
- Suite controlada secuencial en Node.js (bundle `esbuild` CJS con stub mínimo para `?worker&url`), ejecutando escenarios `S1–S10`, `A1–A3`, `SEC`, `ID` y `YAMAHA_MT44_MM30_NON_REGRESSION`.
- Suite dedicada de paridad realtime/offline en Node.js (`standalone_r504`, `paired_r504_mtr642` con `tapeCueEnabled: true` y `paired_r504_mtr642` con `tapeCueEnabled: false`).

### NO ejecutadas (fuera de alcance del entorno actual)
- **Hardware físico real:** no se midieron niveles eléctricos reales, ruido térmico, impedancias, respuesta de cabezales ni conmutación física de una ARIA R504 o MTR 6-4-2 real.
- **AudioNode / AudioWorklet del navegador:** Node.js no provee `window.AudioContext`, por lo que no se verificó la cuenta real de `AudioNode`s ni la latencia de AudioWorklet en Chrome/Firefox/Safari.
- **Pruebas DOM/React (`vitest` / `jsdom`):** no instalados en este contenedor; no se ejecutó renderizado interactivo de `MixerBayModal.tsx`.

---

## 7. Restricciones confirmadas

- **D5** permanece intacto en estado **`PENDING_HARDWARE_VERIFICATION`**.
- Los **seis INSERTS TRS de MTR 6-4-2** permanecen en estado **`PENDING`** y deshabilitados (`6/6` verificados en runtime y tras persistencia).
- No se modificaron PRE, EQ, cabezales, cinta, Aria NR, PB44, perfiles de conexión ni correcciones DSP D1/D2/D3/D4/D6.
- No se modificó ningún archivo de código de producción ni `/docs/MIXER_BAY_EXCHANGE_READINESS_AUDIT.md`.

---

## 8. Archivos involucrados (solo lectura / validación)

- `src/machines/modular/MixerConnectionProfiles.ts`
- `src/machines/modular/MixerRegistry.ts`
- `src/machines/modular/MixerBaySession.ts`
- `src/machines/ariaR504/AriaR504Config.ts`
- `src/machines/ariaR504/AriaR504System.ts`
- `src/dsp/heads/AriaR504HeadStage.ts`
- `src/machines/mtr642/Mtr642MixerUnit.ts`
- `src/machines/mtr642/Mtr642Types.ts`
- `src/dsp/tape/TapeCoreKernel.ts`
- `src/engine/WorkletProcessorCore.ts`
- `src/engine/AudioEngine.ts`
- `src/engine/AudioEngineOfflineMixdownService.ts`
- `src/session/Session.ts`
- `src/session/MachineSessionExtensions.ts`
- `src/cassette/Cassette.ts`
- `src/engine/TransportEngine.ts`

---

## 9. Veredicto final

**`CONTROLLED_EXCHANGE_PARTIALLY_VALIDATED`**

Justificación: el ciclo completo de conexión, desconexión, reconexión, seguridad por estado de transporte, aislamiento de canales, restauración autónoma, identidad, no acumulación de instancias DSP, persistencia y no regresión Yamaha MT44 + MM30 quedó **validado por software** con mediciones consistentes. El veredicto no se eleva a `CONTROLLED_EXCHANGE_VALIDATED` porque: (1) la verificación de `AudioNode`s reales en navegador y la UI React/`jsdom` no pudieron ejecutarse en este entorno Node.js, (2) queda documentada la diferencia de `+5.1159 dB` entre la salida de monitoreo realtime (`PHONES` = `STEREO MIX + TAPE CUE`) y el bus offline (`STEREO OUTPUT`) cuando `tapeCueEnabled` permanece activo por defecto en CH 3–6 (reduciéndose a `0.0111 dB` al desactivar `tapeCueEnabled`), y (3) no se realizó validación física con hardware real.
