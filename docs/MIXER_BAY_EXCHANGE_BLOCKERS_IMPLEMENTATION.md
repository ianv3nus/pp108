# C.A.S.E. — Implementación de correcciones selectivas de bloqueadores — MIXER BAY Exchange Readiness

**Estado final:** `BLOCKERS_RESOLVED`  
**Documento de referencia (sin modificar):** `/docs/MIXER_BAY_EXCHANGE_READINESS_AUDIT.md` (veredicto original: `NOT_READY`)

---

## 1. Cinco problemas originales

Derivados de la auditoría integral de preparación para el intercambio de mixers en `/docs/MIXER_BAY_EXCHANGE_READINESS_AUDIT.md`:

1. **C1 — Compatibilidad MT44 + MTR 6-4-2 no respaldada por DSP:** el perfil `yamaha-mt44 + mtr-642` figuraba autorizado en configuración y UI sin ruta DSP real ni validación de niveles/trims.
2. **C2 — Ausencia de bloqueo de intercambio según estado del transporte:** no existía una política centralizada para impedir cambios de mixer durante `PLAY`, `RECORD`, `PUNCH`, mixdown offline/realtime o estados distintos de `STOP`.
3. **C3 — Falta de fuente única de verdad y fallbacks silenciosos:** el estado de `MIXER BAY` duplicaba lógica entre `MixerBaySession`, `MachineSessionExtensions`, `Session` y `localStorage['case.mixerBay.v1']`, con fallback silencioso a `'mtr-642'` y `yamahaMm30State` sin validación de esquema ni rangos.
4. **C4 — Identidad errónea de Yamaha PB44:** el patchbay pasivo complementario `yamaha-pb44` aparecía listado como grabador independiente compatible en UI y registro (`compatibleRecorderIds`).
5. **C5 — Reenvío incondicional de `ariaR504MixerBay`:** el payload `ariaR504MixerBay` podía propagarse hacia `AudioEngine` / `WorkletProcessorCore` con la máquina equivocada y sin memoización referencial para sincronización diferencial.

---

## 2. Archivos y componentes modificados

### Producción y estado
- `src/machines/modular/MixerConnectionProfiles.ts`
- `src/machines/modular/MixerRegistry.ts`
- `src/machines/modular/MixerBaySession.ts`
- `src/session/MachineSessionExtensions.ts`
- `src/session/Session.ts`
- `src/dsp/tape/TapeCoreKernel.ts`
- `src/engine/AudioEngineOfflineMixdownService.ts`
- `src/engine/WorkletProcessorCore.ts`
- `src/engine/AudioEngine.ts`
- `src/ui/modular/MixerBayModal.tsx`
- `src/app/App.tsx`

### Pruebas
- `src/tests/machines/AriaR504FullIntegration.test.ts` (actualizado)
- `src/tests/machines/AriaR504Mtr642Integration.test.tsx` (actualizado)
- `src/tests/machines/MixerBayBlockers.test.ts` (nuevo)

### Archivos DSP preservados sin modificación
No se modificaron `Mtr642MixerUnit.ts`, `Mm30MixerUnit.ts`, `PreampMtr642.ts`, `EqMtr642.ts`, `PreampAriaR504.ts`, `AriaR504System.ts`, `YamahaMt44System.ts` ni `/docs/MIXER_BAY_EXCHANGE_READINESS_AUDIT.md`.

---

## 3. Solución implementada por problema

### C1 — MT44 + MTR 6-4-2
- Se retiró la autorización runtime de `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE` (`authorized: false`, `integrationStatus: 'PENDING_DSP_INTEGRATION'`).
- Se agregó `unavailableReason` explícito y todos sus enlaces se marcaron `status: 'PENDING'`.
- `resolveConnectionProfile('yamaha-mt44', 'mtr-642')` devuelve `null`.
- Se añadieron `findConnectionProfile()` y `listDocumentedProfilesForRecorder()` para conservar la documentación histórica en consulta.
- `MixerRegistry.ts` restringió `compatibleRecorderIds` de `'mtr-642'` a `['aria-r504']` y conservó `'yamaha-mt44'` únicamente en `documentedRecorderIds`.
- `selectMixerForRecorder()` rechaza cambiar un `yamaha-mt44` a `'mtr-642'` (`PENDING_INTEGRATION`) o desacoplar su sistema fijo (`FIXED_SYSTEM_LOCKED`).
- `MixerBayModal.tsx` muestra el estado explícito `PENDIENTE DSP`, deshabilita el selector e informa `unavailableReason` y el detalle de enlaces pendientes.

### C2 — Bloqueo de intercambio según transporte
- Se creó la política centralizada en `MixerBaySession.ts`: `MixerExchangeTransportState`, `MixerExchangeGuardContext`, `MixerExchangeGuardCode`, `MixerExchangeGuardResult` y `evaluateMixerExchangeSafety(ctx)`.
- Se aplica en cuatro capas:
  1. `MixerBaySession.ts`: `selectMixerForRecorder()` rechaza intercambios cuando la guardia no lo permite y devuelve `MixerSwitchResult` con código explícito.
  2. `AudioEngine.ts`: añade `offlineMixdownActiveCount` (gestionado con `try/finally` en `renderStereoMixdown` y `renderStereoMixdownAsync`), `getMixerExchangeGuardContext()`, `isMixerExchangeAllowed()` y `applyMixerBayChange(nextBayRaw, immediate)`.
  3. `WorkletProcessorCore.ts`: detecta cambio de topología (`wasPaired !== nextPaired`) y rechaza swaps si `evaluateMixerExchangeSafety` bloquea según `this.transport.getState()` y `this.ariaR504PunchInRec`.
  4. `MixerBayModal.tsx` y `App.tsx`: reciben `transportGuard={engine.getMixerExchangeGuardContext()}`, muestran banner `data-testid="mixer-bay-transport-lock"` y deshabilitan controles de intercambio fuera de `STOP`.
- En `AudioEngineOfflineMixdownService.ts`, `ariaR504MixerBaySnapshot` se captura una sola vez al inicio de `prepareOfflineMixdownContext()` y se reutiliza en `muteOfflineTailSources()` tanto para mixdown síncrono como asíncrono.

### C3 — Fuente única de verdad y eliminación de fallbacks silenciosos
- `MixerBaySession.ts` concentra `normalizeAriaR504State`, `normalizeMtr642State` (forzando los seis `insertStatus: 'PENDING'`), `normalizeMm30SessionState` (validación estricta y clamping de los 4 canales, echo, GEQ de 7 bandas, master y phones) y `normalizeMixerBayState`.
- Se eliminó todo fallback silencioso a `'mtr-642'`:
  - `activeMixerId` ausente → `activeMixerId: null`, `resolutionStatus: 'detached'`.
  - Mixer no registrado → `activeMixerId: null`, `unresolvedMixerId`, `resolutionStatus: 'missing-mixer'`.
  - Perfil inválido/no coincidente → `activeMixerId: null`, `resolutionStatus: 'invalid-profile'`.
  - Perfil documentado pero no autorizado (`authorized: false`) → `activeMixerId: null`, `resolutionStatus: 'pending-integration'`.
- `MachineSessionExtensions.ts` delega `normalizeAriaR504SystemSessionExtension` y `normalizeMixerBaySessionState` a las funciones compartidas de `MixerBaySession.ts`.
- `Session.ts` usa `createDefaultMixerBayState('aria-r504')` en sesiones nuevas y pasa `activeMixerId: null` al cargar sesiones legacy de `aria-r504` sin `machineExtensions.mixerBay`.
- `App.tsx` deriva el estado de `MIXER BAY` directamente de `snapshot.session.machineExtensions?.mixerBay` mediante `useMemo` (sin `useState` inicializado desde `localStorage`) y solo persiste en `localStorage['case.mixerBay.v1']` tras una transición aceptada con `resolutionStatus` `'ok' | 'detached'`.

### C4 — Clasificación correcta de Yamaha PB44
- Se retiró `'yamaha-pb44'` de `compatibleRecorderIds` en `MixerRegistry.ts` y de `SUPPORTED_MODULAR_RECORDERS` en `MixerBayModal.tsx`.
- Se añadió en `yamaha-mm30.complementaryAccessoryIds` y en `YAMAHA_PB44_MM30_CONNECTION_PROFILE` con `unitRole: 'accessory-patchbay'` e `integrationStatus: 'ACCESSORY_PATCHBAY'`.
- La UI muestra la nota de solo lectura `data-testid="yamaha-pb44-companion-note"` cuando está seleccionado `yamaha-mt44`.

### C5 — Propagación condicional y memoización de `ariaR504MixerBay`
- `AudioEngine.ts` y `WorkletProcessorCore.ts` condicionan el `initState` de R504, `ariaR504Extension` y `ariaR504MixerBay` exclusivamente a `this.hardwareConfig.identity.machineId === 'aria-r504'`.
- `AudioEngine.getAriaR504MixerBayState()` memoiza la referencia devuelta (`cachedAriaR504MixerBayRef`) invalidándola únicamente cuando cambia el bay o el estado de R504 (resolviendo MB-08).
- `TapeCoreKernel.applyAriaR504MixerBayState()` verifica que `activeConnectionProfileId` (si está definido y no es `null`) coincida con el `profileId` resuelto de `ARIA_R504_MTR_642_CONNECTION_PROFILE` antes de emparejar `Mtr642MixerUnit`.

---

## 4. Decisión sobre MT44 + MTR 6-4-2 y justificación

Se adoptó la **Opción B (integración insuficientemente respaldada)**.

- `YamahaMt44System` opera con acoplamiento interno fijo `mm30 ↔ pb44 ↔ mt44`.
- El perfil `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE` mantiene `mt-lvl-trim` (`MTR TAPE LINE OUT ↔ MT44 -10 dB TRIM`) y todos sus enlaces en estado `PENDING`.
- No existe evidencia de calibración ni circuito DSP existente para trims/impedancias entre ambas unidades; inventar esos valores violaría las reglas de fidelidad histórica y ausencia de fallbacks silenciosos.
- Se retiró la autorización efectiva en runtime y se conservó el perfil como documentación pendiente.

---

## 5. Tabla de política de bloqueo de transporte

| Condición / estado | `allowed` | Código | Comportamiento |
| --- | :---: | --- | --- |
| `STOP` sin punch ni mixdown | Sí | `OK` | Permite conectar/desconectar o cambiar mixer válido |
| `PLAY` | No | `BLOCKED_PLAY` | Rechaza el cambio y conserva el mixer activo |
| `RECORD` | No | `BLOCKED_RECORD` | Rechaza el cambio y conserva el mixer activo |
| `PUNCH` activo | No | `BLOCKED_PUNCH` | Rechaza el cambio y conserva el mixer activo |
| Mixdown offline activo | No | `BLOCKED_OFFLINE_MIXDOWN` | Rechaza el cambio y usa un único snapshot al inicio |
| Mixdown realtime activo | No | `BLOCKED_REALTIME_MIXDOWN` | Rechaza el cambio y conserva el mixer activo |
| Otros estados no-`STOP` (p. ej. `PAUSE`, `FF`, `RW`) | No | `BLOCKED_TRANSPORT_ACTIVE` | Rechaza el cambio y conserva el mixer activo |

---

## 6. Fuente única de verdad y persistencia

- La fuente autoritativa en runtime es `session.machineExtensions.mixerBay` (normalizado siempre por `normalizeMixerBayState`).
- `localStorage['case.mixerBay.v1']` ya no sobrescribe la sesión al iniciar ni al cambiar de máquina hacia `aria-r504`.
- Solo se actualiza `localStorage` cuando `engine.applyMixerBayChange(next)` acepta el cambio y `resolutionStatus` es `'ok'` o `'detached'`.
- Las sesiones legacy de `aria-r504` sin `mixerBay` se hidratan explícitamente con `activeMixerId: null` y `resolutionStatus: 'detached'`, nunca forzando `'mtr-642'`.

---

## 7. Clasificación corregida de Yamaha PB44

- **Rol real:** patchbay pasivo complementario (`unitRole: 'accessory-patchbay'`, `integrationStatus: 'ACCESSORY_PATCHBAY'`).
- **Excluido de:** selectores de grabadores independientes (`SUPPORTED_MODULAR_RECORDERS`) y `yamaha-mm30.compatibleRecorderIds`.
- **Conservado en:** `yamaha-mm30.complementaryAccessoryIds` y `YAMAHA_PB44_MM30_CONNECTION_PROFILE` (`authorized: true`), visible como nota informativa de solo lectura junto a `yamaha-mt44`.

---

## 8. Condiciones para propagar `ariaR504MixerBay`

El estado `ariaR504MixerBay` solo se propaga y aplica en DSP cuando se cumplen simultáneamente todas las condiciones siguientes:

1. La máquina activa es exactamente `'aria-r504'` (`hardwareConfig.identity.machineId === 'aria-r504'`).
2. Si existe cambio de topología (`wasPaired !== nextPaired`), `evaluateMixerExchangeSafety()` permite la transición (`STOP`, sin punch ni mixdown).
3. El perfil de conexión está resuelto y autorizado (`ARIA_R504_MTR_642_CONNECTION_PROFILE`), y `activeConnectionProfileId` (si es no-nulo) coincide exactamente con su `profileId`.
4. `AudioEngine.getAriaR504MixerBayState()` devuelve una referencia memoizada estable cuando ni el bay ni el estado de `aria-r504` han cambiado.

---

## 9. Pruebas ejecutadas y resultados reales

### Verificación funcional en Node (bundle `esbuild` CJS con stub mínimo para `?worker&url`)
Se ejecutaron 7 bloques de aserciones reales contra el código fuente compilado del proyecto (`MixerConnectionProfiles`, `MixerRegistry`, `MixerBaySession`, `MachineSessionExtensions`, `Session`, `TapeCoreKernel`, `WorkletProcessorCore`, `AudioEngine`, `Mtr642MixerUnit`, `AriaR504System`, `Mm30MixerUnit`):

- `PASS: C1: MT44 + MTR 6-4-2 documented but NOT authorized for runtime connection`
- `PASS: C2.1: evaluateMixerExchangeSafety & selectMixerForRecorder transport lock matrix`
- `PASS: C2.2: WorkletProcessorCore blocks swap in PLAY, allows in STOP, protects machine identity`
- `PASS: C3: zero silent fallback to mtr-642, strict yamahaMm30State validation, legacy session handling`
- `PASS: C4: Yamaha PB44 classified as accessory-patchbay, not independent recorder`
- `PASS: C5 & NR.1: AudioEngine memoization, transport lock, mixdown lock, kernel profile guard, DSP non-regression`
- `PASS: NR.2: Offline mixdown snapshot (paired & standalone) produces finite stereo output`
- **Resultado:** `SUMMARY: 7 passed, 0 failed.`

Durante esta ejecución se detectaron y corrigieron tres inconsistencias en el archivo nuevo `src/tests/machines/MixerBayBlockers.test.ts`:
- Importación de `ARIA_R504_HARDWARE_CONFIG` desde `AriaR504Config` (en lugar de `AriaR504HardwareConfig` inexistente).
- Firma real del constructor `new WorkletProcessorCore(SR, () => undefined, 85.725, 'aria-r504', { projectSampleRate: SR })` y campos `calibrationTrimDb` / `writeProtected` de `cassetteProfile`.
- `await engine.play()` en la prueba C5.

### Compilación y verificación estática
- `lint_applet` (`tsc --noEmit`): **PASSED** (sin errores).
- `compile_applet` (build de producción Vite): **PASSED** (`Build succeeded - the applet is compiled`).

---

## 10. Pruebas NO ejecutadas y motivo

- **`vitest` y `jsdom` no están instalados en este entorno.** Por lo tanto, no se ejecutaron mediante runner Vitest los archivos `src/tests/machines/MixerBayBlockers.test.ts`, `src/tests/machines/AriaR504FullIntegration.test.ts` ni `src/tests/machines/AriaR504Mtr642Integration.test.tsx`.
- En particular, no se ejecutó el renderizado DOM React de `MixerBayModal.tsx` bajo `jsdom`.
- La validación de `AudioEngine.play()` en Node se realizó activando `engine.transport.pressPlay()` / `pressStop()` directamente porque Node carece de `window.AudioContext`.

---

## 11. Limitaciones remanentes

- **MT44 + MTR 6-4-2** permanece en estado `PENDING_DSP_INTEGRATION` hasta contar con evidencia técnica verificable de niveles, trims e impedancias y su ruta DSP real.
- `aux2ReturnIn` y `twoTrackIn` en MTR 6-4-2 continúan en `0` y los LEDs PPI en `fillTelemetry` continúan sin conectar según lo registrado en la auditoría previa.
- Hallazgos menores de baja prioridad (`MB-11`, `MB-12`) documentados en la auditoría quedan fuera del alcance de estas cinco correcciones selectivas.
- Las pruebas React/DOM completas deben ejecutarse en un entorno donde `vitest` y `jsdom` estén instalados.

---

## 12. Confirmación de invariantes DSP preservados

Se confirma explícitamente que:

- **D5** permanece intacto en estado **`PENDING_HARDWARE_VERIFICATION`** sin inferencias eléctricas ni cambios.
- Los **seis INSERTS TRS de MTR 6-4-2** permanecen en estado **`PENDING`** y deshabilitados (además reforzados en `normalizeMtr642State` para impedir reactivación accidental vía persistencia).
- Las correcciones DSP verificadas **D1, D2, D3, D4 y D6** y la identidad sonora de ARIA R504, MTR 6-4-2, Yamaha MT44 y MM30 no fueron modificadas.
