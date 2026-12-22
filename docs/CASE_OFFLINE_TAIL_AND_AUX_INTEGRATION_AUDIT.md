# C.A.S.E. — AUDITORÍA DE INTEGRACIÓN Y NO REGRESIÓN
## Offline Effect Tail Remediation + AUX Contract Remediation
### Investigación READ-ONLY — Sin modificaciones de producción

**Fecha:** 2026-12-19  
**Rama/Estado:** Workspace local sin `.git` (verificación por alcance de llamadas de herramienta; cero archivos de producción, pruebas o documentos previos modificados).  
**Documentos auditados:**
- `docs/CASE_LEGACY_FX_OFFLINE_TAIL_REMEDIATION.md`
- `docs/CASE_AUX_CONTRACT_REMEDIATION.md`

---

## 1. Resultado de integración de ambas remediaciones

**VEREDICTO: INTEGRACIÓN LIMPIA — SIN CONFLICTOS NI REGRESIONES DETECTADAS EN CÓDIGO, TIPOS, BUILD NI ASERCIONES `tsx` READ-ONLY.**

Ambas intervenciones conviven de forma completamente ortogonal y desacoplada:

- **Aislamiento de dependencias:** `src/engine/AudioEngineOfflineMixdownService.ts` no importa ni lee ninguno de los campos o helpers contractuales nuevos (`auxSendFormat`, `auxCompositeBusFormat`, `auxRoutingAvailability`, `auxBusOwnership`, `hasAvailableGeneralAuxSend`, `hasHardwareConfigGeneralAuxSend`).
- **Sin ciclos de importación:** `src/machines/Machine.ts` actúa como módulo hoja puro; `MachineHardwareConfig.ts`, `RomCatalog.ts`, los validadores y los componentes de UI consumen los helpers de forma descendente.
- **Compatibilidad de colas offline con AUX:** El estimador `estimateActiveEffectTailSeconds()` y `renderStereoMixdown()` siguen funcionando tanto con AUX general (`tascam-244`, `fostex-250`, `yamaha-mt44` + `yamaha-mm30`) como con el lazo interno cerrado de `clarion-5500` (`xdSendLoopToXaEcho === true`, `xa5500.echo` leído directamente desde la extensión de sesión).
- **Cobertura de verificación honesta:** Los resultados confirman estabilidad estática, de tipos, de empaquetado y de ejecución DSP/routing en Node (`tsx` + `node:assert/strict`). No sustituyen la ejecución con runner Vitest (no instalado), verificación en navegador, ejecución real en `AudioWorklet`, escucha subjetiva ni contrastación contra hardware físico.

---

## 2. Matriz de pruebas ejecutadas y resultados

Se distingue estrictamente el tipo de verificación para evitar falsas equivalencias:

| Verificación | Tipo | Alcance exacto | Resultado |
| --- | --- | --- | --- |
| `lint_applet` (`tsc --noEmit`) | Build / Typecheck | Todo el proyecto TypeScript | **PASS** (exit 0, 0 errores) |
| `compile_applet` (`vite build`) | Build / Empaquetado | Bundle de producción Vite | **PASS** (`Build succeeded`) |
| Suite `OfflineEffectTailParity.test.ts` vía Vitest | Prueba automatizada (Vitest) | Archivo `src/tests/engine/OfflineEffectTailParity.test.ts` | **NO EJECUTADA** (Vitest no está instalado en el entorno; no se instalaron paquetes) |
| Suite `AuxContractsRemediation.test.ts` vía Vitest | Prueba automatizada (Vitest) | Archivo `src/tests/machines/AuxContractsRemediation.test.ts` | **NO EJECUTADA** (Vitest no está instalado en el entorno) |
| Estimador offline (38 casos) | Aserción `tsx` + `node:assert/strict` | `estimateActiveEffectTailSeconds()` cubriendo `reverse-delay`, `reverse-reverb`, 6 FX activos (`boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `yamaha-spx90`, `boss-ps3`), `alesis-midiverb2`, IDs obsoletos, `digitech-whammy`, bypassed y FX previos | **PASS** (38/38 aserciones) |
| Interacciones cruzadas estimador | Aserción `tsx` + `node:assert/strict` | Clarion `xa5500.echo` (`1.5 s`), Yamaha MT44+MM30 (`2.5 s`) vs MTR 6-4-2 (`0 s`), invariancia `fostex-250` + `boss-dm2` con `auxLoopbackState` `false`/`true` (`5.36 s`) | **PASS** |
| Mixdown offline real a 48 kHz (directo) | Ejecución `tsx` sobre `renderStereoMixdown()` | `tascam-244` (Dry, `boss-dm2`, `reverse-reverb`), `fostex-250` (Dry, `boss-dm2` loopback OFF/ON, `digitech-whammy`), `clarion-5500` (Dry) | **PASS** (ver tabla en §3) |
| Contratos AUX + consumidores | Aserción `tsx` + `node:assert/strict` | FOSTEX 250, YAMAHA MT44/MM30, Clarion XD/XA-5500, `RomEffectCompatibility`, `UniversalModuleRegistry`, `CaseAutomation`, `UniversalRoutingEngine`, `RoutingGraphValidator`, `Clarion5500System.getInterconnectState()` | **PASS** |
| SSR de diálogo de módulos | Ejecución `tsx` (`renderToStaticMarkup`) | `UniversalModulesManagerDialog` con `hostMachineId: 'clarion-5500'` | **PASS** (`1 Aux interno cerrado` y `lazo interno cerrado` presentes) |
| Conteos de catálogo y Mixer Bay | Aserción `tsx` | `UNIVERSAL_PROCESSOR_CATALOG.length === 57`, `Object.keys(LEGACY_HIDDEN_DESCRIPTORS).length === 16`, 4 combinaciones Mixer Bay (`2` R504 + `2` MT44), `mtr-642` (`6` inserts, `PENDING`) | **PASS** |
| Búsqueda de IDs obsoletos | Inspección estática (`grep`) | `alesis-midiverb-ii` y `digitech-whammy-ips` en `src/` excluyendo `src/tests/` | **PASS** (0 ocurrencias en producción) |
| Umbral compartido `OFFLINE_TAIL_SILENCE_THRESHOLD` | Inspección estática (`grep` + lectura) | `src/engine/AudioEngineOfflineMixdownService.ts` | **PASS** (definido una sola vez en `:109`, reutilizado en `:149, 164, 174, 199, 263, 884`) |
| UI interactiva en navegador | Pendiente navegador | Flujos visuales de `ChannelStrip244`, `MasterCuePanel244`, `CompatibilityLabPanel`, `UniversalModulesManagerDialog` | **PENDIENTE** |
| Procesamiento real en `AudioWorklet` | Pendiente AudioWorklet | `tascam244Worklet` y ciclo de vida en navegador con `AudioContext` | **PENDIENTE** |
| Validación auditiva / hardware físico | Pendiente escucha / hardware | Comparación perceptual (+3,01 dB FOSTEX 250, decaimiento de colas, timbre BBD/reverb, MTR 6-4-2 real) | **PENDIENTE** |

> **Nota de transparencia sobre `AudioEngine.ts` en Node:** No se instanció `new AudioEngine()` en `tsx` porque `src/engine/AudioEngine.ts:386` usa el import específico de Vite `./worklets/tascam244Worklet.ts?worker&url`. En su lugar se invocó directamente `renderStereoMixdown()` y `estimateActiveEffectTailSeconds()` de `src/engine/AudioEngineOfflineMixdownService.ts` con un `OfflineMixdownHost` completo, `SparseTapeMedium`, `TransportEngine` y `UniversalRoutingEngine` reales.

---

## 3. Rutas de procesamiento verificadas

### 3.1 Estimación de colas offline (`AudioEngineOfflineMixdownService.ts`)

Valores exactos devueltos por `estimateActiveEffectTailSeconds()` (en segundos):

- **`reverse-delay`:** `windowMs=80, fb=0` → `0.2`; `windowMs=360, fb=0` → `0.76`; `windowMs=850, fb=0` → `1.74`; `windowMs=360, fb=0.35` → `3.64`; `windowMs=850, fb=0.35` → `8.54`.
- **`reverse-reverb`:** corto (`120 ms, diff=0.2`) → `0.2106`; por defecto (`420 ms, diff=0.7`) → `0.577`; largo (`850 ms, diff=0.9`) → `1.0511`.
- **`boss-dm2`:** `intensity=0` → `0.25`; `intensity=0.45` → `2.77`; `intensity=0.88` → `10` (clamp); bypassed → `0`.
- **`ibanez-ad9`:** `repeat=0` → `0.28`; `repeat=0.42` → `2.92`.
- **`boss-dd3`:** `fb=0.42, hold=0` → `3.64`; `hold=1` → `10` (clamp).
- **`line6-dl4`:** digital (`model=0`) → `4.8`; ping-pong (`model=3`) → `3.61`; looper (`model=6`) → `9.9`.
- **`yamaha-spx90`:** plate → `3.1779`; room → `1.9391`; gate → `2.9152`; reverse → `0.7981`; symphonic → `0`.
- **`boss-ps3`:** modo 1 → `0.7785`; modo 3 → `10` (clamp); modo 7 → `1.318`; modo 10 → `0`.
- **`alesis-midiverb2`:** reverb (`p=4`) → `0.8062`; plate (`p=2`) → `3.3395`; bloom (`p=3`) → `2.8267`.
- **IDs obsoletos y `digitech-whammy`:** `alesis-midiverb-ii` → `0`; `digitech-whammy-ips` → `0`; `digitech-whammy` → `0`.
- **FX fuera de alcance / sin cola:** `studio-plate-reverb (decay=0.9)` → `3.72`; `bbd-delay (240 ms, fb=0.42)` → `0.744`; `boss-oc2` → `0`; `proco-rat` → `0`.

### 3.2 Renderizado offline real (`renderStereoMixdown()`, 48 kHz, tono 440 Hz 1,5 s @ 0.4)

| Caso | `estTail` (s) | `tailAdded` (s) | Muestras totales | Muestras cola | Peak L / R | RMS L / R | Duración (s) |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: |
| `tascam-244` Dry | 0 | 0 | 96000 | 0 | 2.26778 / 2.26778 | 1.38061 / 1.38061 | 2.0000 |
| `tascam-244` + `boss-dm2` | 5.36 | 4.2611 | 300533 | 204533 | 2.68816 / 2.68816 | 0.81162 / 0.81162 | 6.2611 |
| `tascam-244` + `reverse-reverb` | 0.577 | 0.0468 | 98248 | 2248 | 3.84661 / 3.41353 | 2.00681 / 1.89514 | 2.0468 |
| `fostex-250` Dry (`monmix=0, busAssign=off`) | 0 | 0 | 96000 | 0 | 0 / 0 | 0 / 0 | 2.0000 |
| `fostex-250` + `boss-dm2` (loopback OFF, `ret=0.5`) | 5.36 | 3.9847 | 287267 | 191267 | 0.60652 / 0.60652 | 0.24834 / 0.24834 | 5.9847 |
| `fostex-250` + `boss-dm2` (loopback ON, `ret=0.5`) | 5.36 | 3.9847 | 287267 | 191267 | 1.66767 / 1.66767 | 0.55366 / 0.55366 | 5.9847 |
| `fostex-250` + `digitech-whammy` | 0 | 0 | 96000 | 0 | 1.01372 / 1.01372 | 0.44797 / 0.44797 | 2.0000 |
| `clarion-5500` Dry | 0 | 0 | 96000 | 0 | 1.07881 / 0.60445 | 0.61837 / 0.34650 | 2.0000 |

Observaciones clave:
- En `fostex-250`, el caso Dry queda en `0 / 0` porque la sesión por defecto inicia con `monmixLevel: 0` y `busLAssign/busRAssign: 'off'`, lo que demuestra además que toda la señal observada en `fostexDm2LoopOff` (`0.60652`), `fostexDm2LoopOn` (`1.66767`) y `fostexWhammy` (`1.01372`) atraviesa efectivamente la ruta AUX → slot FX → retorno.
- `fostexDm2LoopOff` y `fostexDm2LoopOn` mantienen `L === R` exacto (duplicación dual-mono preservada) e idéntica duración de cola (`3.9847 s`), aumentando nivel al activar loopback sin pérdida ni duplicación anómala de la cola.
- `digitech-whammy` en ruta AUX procesa audio normalmente en offline pero aporta `0 s` de cola (coherente con su exclusión de `TIME_FX_TYPES`).

### 3.3 Contratos AUX y preservación DSP

- **FOSTEX 250:** `auxSends = 1`, `auxReturns = 2`, `auxSendFormat = 'mono'`, `auxCompositeBusFormat = 'stereo'`, `auxRoutingAvailability = 'general'`, `auxBusOwnership = 'integrated'`, sin campo `auxReturnFormat` inventado en `SignalArchitectureSpec` ni en `RomCatalog`. `src/mixer/Channel.ts:668–705` conserva dual-mono (`auxL = auxAmp; auxR = auxAmp;`); `src/dsp/tape/TapeCoreKernel.ts:4769–4773` ejecuta `processMachineAuxInsert` antes de `this.aux.processSample` (`:4775–4781`) y `:4849` emite `emitIndexedSourceSignal(SOURCE_IDX_AUX_1, auxLSum, auxRSum, 'stereo')`, manteniendo intacta la diferencia documentada de +3,01 dB.
- **YAMAHA MT44 / MM30:** `auxBusOwnership = 'external-mixer'`, `auxSendFormat = 'mono'`, `auxCompositeBusFormat = 'stereo'`, descripción ROM explícita atribuyendo Echo/AUX al MM30 y no al grabador MT44. `src/machines/yamahaMt44/Mt44RecorderUnit.ts` no contiene lógica de preamp, EQ, faders ni AUX/Echo (solo subcadenas no relacionadas como `requestedPitchFraction` y `headBumpFreqHz`). `src/machines/yamahaMt44/Mm30MixerUnit.ts:1105–1150` conserva `SOURCE_IDX_AUX_1` en `'mono'` (`:1118`) y `processMachineAuxInsert` (`:1126–1132`). `estimateActiveEffectTailSeconds()` devuelve `2.5 s` con `yamaha-mm30` y `0 s` con `mtr-642`.
- **Clarion XD-5500 + XA-5500:** `auxSends = 1`, `auxRoutingAvailability = 'internal-closed'`, `machine-aux-bus:aux-bus` con `availableInSignalPath = false`, `hasAvailableGeneralAuxSend` y `hasHardwareConfigGeneralAuxSend` devuelven `false`. `RomEffectCompatibility` rechaza `aux-send`/`fx-return` pero conserva `insert` (`ch-1:post-eq`) y `master-bus`. `CaseAutomation` omite y rechaza `bus:aux-bus-1:*`. `UniversalRoutingEngine` omite el nodo `machine-aux-send` y las conexiones por defecto `conn-send-machine-aux-fx1/fx2`. `RoutingGraphValidator` rechaza conexiones manuales desde `machine-aux-send`. `Clarion5500System.getInterconnectState()` confirma `xdSendLoopToXaEcho === true`, y no hay referencias a `processMachineAuxInsert` ni `SOURCE_IDX_AUX_1` en `src/machines/clarion5500/`.
- **MTR 6-4-2 y Mixer Bay:** Las 4 combinaciones autorizadas (`2` `aria-r504` + `2` `yamaha-mt44`) permanecen intactas. `mtr-642` mantiene `documentedInsertCount === 6` y `insertCertainty === 'PENDING'`.

---

## 4. Rutas inspeccionadas sin prueba ejecutable

- **Componentes interactivos de UI (salvo SSR puntual de `UniversalModulesManagerDialog`):**
  - `src/ui/mixer/ChannelStrip244.tsx`
  - `src/ui/mixer/MasterCuePanel244.tsx`
  - `src/ui/dialogs/CompatibilityLabPanel.tsx`
- **Camino RT en `AudioWorklet`:**
  - `src/engine/worklets/tascam244Worklet.ts` y la instancia completa de `AudioEngine` con `AudioContext`.
  - Comportamiento en tiempo real de `PASSIVE_TAIL_TYPES` (`src/routing/UniversalRoutingEngine.ts:925–980`) e `idleGrace` para `digitech-whammy`.
- **Procesamiento DSP de `yamaha-mt44` + `mm30` / `mtr-642` en `renderStereoMixdown()` completo:** Se verificaron el estimador offline (`2.5 s` vs `0 s`), el contrato y el código fuente de `Mm30MixerUnit.ts` / `Mt44RecorderUnit.ts`, pero no se ejecutó un mixdown completo MT44 con audio BBD Echo grabado.
- **Render offline de `clarion-5500` con `xa5500.echo.mode !== 'off'`:** Se verificó el estimador (`1.5 s`) y el render Dry (`peakL=1.07881, peakR=0.60445`), pero no una cola Echo audible end-to-end del par XD/XA-5500.
- **MTR 6-4-2 inserts físicos (`Mtr642MixerUnit.ts:648, 1304, 1514`, `Mtr642Types.ts:29, 78, 153`, `MixerBaySession.ts:297`, `MixerConnectionProfiles.ts:154`):** Inspección estática confirmando `PENDING`/deshabilitados y `MONITOR OUTPUT L/R (input mix + tape cue or 2 TRACK IN)` en `:697`.

---

## 5. Discrepancias o riesgos encontrados

1. **[BAJA — Preexistente] Estimación de cola sin validar conectividad de slot (`src/engine/AudioEngineOfflineMixdownService.ts:339–342`):**  
   `estimateActiveEffectTailSeconds()` recorre todos los `routing.processorSlots` con `!slot.bypassed && TIME_FX_TYPES.has(slot.processorType)` sin comprobar si existe una conexión habilitada hacia ese slot ni si la máquina expone `machine-aux-send`. En Clarion los slots por defecto están en `'bypass'` (sin cola espuria) y `trimAndMergeOfflineTail()` recorta cualquier cola silenciosa excedente, pero un slot no conectado y no bypassed podría alargar el render temporal antes del recorte.
2. **[BAJA — Documentada/Intencional] Asimetría `digitech-whammy` RT vs offline:**  
   `digitech-whammy` continúa en `PASSIVE_TAIL_TYPES` (`src/routing/UniversalRoutingEngine.ts:950`, solo `idleGrace` RT) mientras permanece excluido de `TIME_FX_TYPES` en `AudioEngineOfflineMixdownService.ts`. Coherente con la remediación previa; el render offline en FOSTEX 250 confirmó `estTail = 0` y `tailAdded = 0`.
3. **[BAJA — Decisión reservada al usuario] `UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR` en Clarion:**  
   Debido a que el módulo declara `minAuxSends: 1` (interpretado como bus AUX general), Clarion ahora es rechazado explícitamente (`lazo interno cerrado`) en `UniversalModuleRegistry.ts`. Desacoplar o no el oscilador de `minAuxSends` queda reservado a decisión del usuario.
4. **[INFORMATIVA — Diferida por alcance] +3,01 dB en bus AUX dual-mono de FOSTEX 250:**  
   No se modificó ni compensó; permanece exactamente como fue documentada en la auditoría previa.
5. **[INFORMATIVA — Entorno] Ausencia de `.git` y de `vitest`:**  
   Impide inspeccionar `git diff` y ejecutar las suites Vitest de forma nativa (`npm test`).

---

## 6. Posibles regresiones clasificadas por severidad

- **Críticas:** Ninguna encontrada.
- **Altas:** Ninguna encontrada.
- **Medias:** Ninguna encontrada.
- **Bajas:** Ninguna regresión introducida por la combinación de ambas remediaciones. Las observaciones listadas en §5 son preexistentes, intencionales o decisiones reservadas al usuario.

---

## 7. Confirmación de modo READ-ONLY (cero cambios de producción)

Se confirma que durante esta auditoría:
- **No se modificó** ningún archivo de código de producción (`src/**` excepto lectura), ninguna prueba (`src/tests/**`), ningún documento previo (`docs/*.md`), ni `package.json`/dependencias.
- **No se instaló** Vitest ni ningún otro paquete.
- **Único archivo creado:** `docs/CASE_OFFLINE_TAIL_AND_AUX_INTEGRATION_AUDIT.md`.
- Nota: el contenedor no dispone de directorio `.git`, por lo que la integridad se confirma por el alcance estricto de las herramientas ejecutadas en esta sesión.

---

## 8. Limitaciones de validación

- No se ejecutaron `OfflineEffectTailParity.test.ts` ni `AuxContractsRemediation.test.ts` mediante Vitest porque el paquete no está instalado.
- No se realizó instancia completa de `AudioEngine` en Node por el import `?worker&url` de Vite en `src/engine/AudioEngine.ts:386`; se probó directamente la ruta de servicio `renderStereoMixdown()` / `estimateActiveEffectTailSeconds()`.
- No hubo verificación en navegador real ni en `AudioWorklet` real (`tascam244Worklet.ts`).
- No se realizaron pruebas de escucha perceptual ni contrastación frente a equipos físicos (Fostex 250, Yamaha MT44/MM30, Clarion XD-5500/XA-5500, MTR 6-4-2).
- La ausencia de `.git` impidió ejecutar `git status` / `git diff`.

---

## 9. Siguiente paso mínimo recomendado

Antes de decidir sobre los puntos reservados (+3,01 dB en FOSTEX 250, desacoplar `UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR` de `minAuxSends` en Clarion, y verificación física de los 6 inserts `PENDING` de MTR 6-4-2), realizar una única pasada manual corta en navegador sobre el servidor local verificando:
1. Que Clarion no muestre `machine-aux-send` ni targets `bus:aux-bus-1:*`, mantenga activo el Echo interno XA-5500 y muestre `1 Aux interno cerrado` en el gestor de módulos.
2. Que FOSTEX 250 y YAMAHA MT44+MM30 exporten un mixdown offline con cola audible (`boss-dm2` / `mm30.echo`) y sin errores de consola en `AudioWorklet`.
3. Opcionalmente, en un entorno de desarrollo con `vitest`, correr `OfflineEffectTailParity.test.ts`, `AuxContractsRemediation.test.ts` y `Stage6UniversalModulesArchitecture.test.ts` para cierre formal en CI.
