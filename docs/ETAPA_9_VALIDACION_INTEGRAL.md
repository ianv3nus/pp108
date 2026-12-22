# C.A.S.E. — ETAPA 9: VALIDACIÓN INTEGRAL DEL PRODUCTO

**Fecha de ejecución:** 2026-12-18  
**Alcance:** Cierre técnico del plan maestro de segmentación y preparación arquitectónica de C.A.S.E. (*Classic Analog Studio Emulator*), validando conjuntamente las Etapas 1 a 8 sin agregar funcionalidades, ampliar catálogos ni modificar la arquitectura DSP consolidada.

**Convención de clasificación de evidencia:**
- `VERIFIED`: Comprobado mediante ejecución real de pruebas automatizadas, inspección de código fuente o compilación/tipado estático.
- `MEASURED`: Dato cuantitativo medido durante una ejecución controlada en este entorno (indicando explícitamente que se trata de medición en Node.js / jsdom, no de hardware físico).
- `APPROXIMATION`: Parámetro o modelo derivado teóricamente o por referencia documental sin medición de banco sobre unidad física.
- `PENDING`: Pendiente de verificación externa (banco físico, interfaz de audio real en navegador o documentación primaria de manual).
- `NOT_APPLICABLE`: Fuera del alcance actual del producto (p. ej. línea futura `TAPE / WIRES / AMP`, cintas de carrete abierto).

---

## 1. Resumen Ejecutivo

- **Suites ejecutadas y aprobadas en la corrida final:** **81 archivos de prueba / 572 pruebas** ejecutadas con resultado **0 fallos** (sobre un inventario total de **142 archivos** en `src/tests/`).
- **Prueba integral transversal nueva:** `src/tests/machines/Stage9IntegralValidation.test.ts` (**3/3 PASS**, `1632 ms`), cubriendo coherentemente las Etapas 1 a 8 en un único flujo extremo a extremo.
- **Defectos reales encontrados durante la validación:** **2 defectos en archivos de prueba** (ninguno en DSP de producción ni en contratos de Etapas 1–8), resueltos mediante parches mínimos localizados y re-verificados.
- **Compilación y tipado estático (`compile_applet` + `lint_applet`):** verificados al cierre de esta etapa (sin errores de TypeScript ni de build Vite).
- **Estado general de cierre:** Arquitectura única, coherente, aislada y lista para segmentación futura en software. Las validaciones electroacústicas sobre hardware físico real permanecen honestamente marcadas como `PENDING`.

---

## 2. Inventario General de Arquitectura y Pruebas

| Subsistema | Etapa | Artefactos clave verificados | Clasificación |
| :--- | :--- | :--- | :--- |
| Núcleo compartido y `AudioContext` único | 1–2 | `src/engine/AudioEngine.ts`, `src/engine/WorkletProcessorCore.ts`, `src/dsp/tape/TapeCoreKernel.ts` | `VERIFIED` |
| Contrato de automatización y MIDI | 3 | `src/session/CaseAutomation.ts`, `src/midi/MidiControllerBridge.ts` | `VERIFIED` |
| 8 ROMs con cabezales fijos inmutables | 4 | `src/machines/rom/RomCatalog.ts`, `src/machines/rom/RomRegistry.ts`, `src/machines/rom/RomTypes.ts` | `VERIFIED` |
| 16 componentes PRE/EQ intercambiables | 5 | `src/machines/components/InterchangeableComponentRegistry.ts` (8 `preamp` + 8 `equalizer`) | `VERIFIED` |
| 5 módulos universales | 6 | `src/modules/BuiltinUniversalModules.ts`, `src/modules/UniversalModuleRegistry.ts`, `src/modules/UniversalModuleHost.ts` | `VERIFIED` |
| Familia Geloso (2 efectos oficiales) | 7 | `src/dsp/effects/GelosoFamilyManifest.ts`, `GelosoG257TubeAmpProcessor.ts`, `GelosoG257TapeProcessor.ts` | `VERIFIED` |
| Biblioteca ampliada Compact Cassette (≥20 perfiles) | 8 | `src/cassette/CompactCassetteLibrary.ts`, `src/cassette/CassetteLibrary.ts`, `src/cassette/Cassette.ts` | `VERIFIED` |
| Ruteo universal y catálogo de efectos (3 niveles) | 1–7 | `src/routing/UniversalRoutingEngine.ts`, `src/dsp/effects/UniversalProcessorCatalog.ts`, `src/dsp/effects/ProcessorRegistry.ts` | `VERIFIED` |
| Persistencia portátil y compatibilidad heredada | 1–8 | `src/session/SessionPersistence.ts`, `src/session/Session.ts` | `VERIFIED` |
| Pruebas en `src/tests/` | — | 141 archivos preexistentes + `Stage9IntegralValidation.test.ts` = **142 archivos** (81 ejecutados en Etapa 9) | `VERIFIED` |

---

## 3. Auditoría de Fronteras Arquitectónicas y Acoplamientos

Comprobaciones estáticas ejecutadas directamente sobre `src/`:

| Auditoría | Resultado | Evidencia | Clasificación |
| :--- | :--- | :--- | :--- |
| Instanciación única de `AudioContext` / `webkitAudioContext` | Exclusivamente en `src/engine/AudioEngine.ts` (líneas 4006, 7967, 7968, 19796) | `grep -rnIE "new AudioContext\|webkitAudioContext" src --exclude-dir=tests` | `VERIFIED` |
| `RomCatalog` / `RomRegistry` sin importaciones de Geloso, `CompactCassetteLibrary` ni `akai-mk20` | Sin coincidencias (`CLEAN`) | `grep -rnIE "Geloso\|CompactCassetteLibrary\|akai-mk20" src/machines/rom/` | `VERIFIED` |
| Familia Geloso aislada de ROMs y de `tape/` | Solo `GelosoFamilyManifest.ts:1` importa `import type { MachineRomDefinition }` para tipado | `grep -rnIE "RomCatalog\|CompactCassetteLibrary\|from '\.\./tape\|from '\.\./\.\./machines" src/dsp/effects/Geloso*` | `VERIFIED` |
| Independencia de Geloso respecto a Nivel 3 y Etapa 6 | `verifyGelosoIndependenceFromLevel3AndStage6(...).ok === true` | `Stage7GelosoFamilyArchitecture.test.ts` y `Stage9IntegralValidation.test.ts` | `VERIFIED` |
| `CompactCassetteLibrary.ts` sin Geloso ni cintas de carrete abierto ni `akai-mk20-oxide` operable | Solo aparece `'akai-mk20-oxide'` en `EXCLUDED_COMPACT_CASSETTE_IDS` (línea 199) y comentarios | `grep -rnIE "Geloso\|akai-mk20\|open-reel\|reel-to-reel\|ReelTape" src/cassette/CompactCassetteLibrary.ts` | `VERIFIED` |
| `akai-mk20-oxide` fuera de selectores UI de usuario | `ProjectManagerDialog.tsx:357` filtra `prof.id !== 'akai-mk20-oxide'`; `CompatibilityLabPanel.tsx:100` solo lo usa como sonda negativa de incompatibilidad Clase D | `grep -rnIE "akai-mk20-oxide" src --exclude-dir=tests` | `VERIFIED` |
| Nombres oficiales literales Geloso (guion ASCII `-`) | Sin guion semirraya Unicode `–` en código de producción (`CLEAN`) | `grep -rnIE "GELOSO G-257 TAPE \(1962–1964\)" src --exclude-dir=tests` | `VERIFIED` |

---

## 4. Validación de las Ocho ROMs y Cabezales Inmutables (Etapa 4)

ROMs verificadas: `teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `fostex-x15`, `yamaha-mt44`, `clarion-5500`, `cutec-mr402`.

- `defaultRomRegistry.canExchangeRomHead(romId) === false` comprobado en las **8 ROMs**.
- Identidad de cabezales fijos (`heads:${romId}`) preservada sin mutación tras intercambio de PRE/EQ, activación de módulos universales o cambio de perfil de cassette.
- Pruebas de etapas de cabezal aisladas ejecutadas: **6/6 archivos PASS** (`Teac144Head60574550`, `Tascam244Head5600064600`, `Fostex250HeadStage`, `YamahaMt44HeadStage`, `ClarionXd5500HeadStage`, `CutecMr402HeadStage`).
- Clasificación: `VERIFIED` en arquitectura y comportamiento DSP en software; `PENDING` para mediciones físicas de banco sobre cabezales reales.

---

## 5. Validación de Componentes PRE/EQ Intercambiables (Etapa 5)

- Registro `defaultComponentRegistry.listComponents()`: ≥16 componentes verificados (8 `'preamp'` + 8 `'equalizer'`).
- Coexistencia transversal verificada en `Stage5ComponentsArchitecture.test.ts` (7/7 PASS), `PreampEqInterchangeability.test.ts` (8/8 PASS) y `Stage9IntegralValidation.test.ts` (intercambio `teac-144` PRE/EQ sobre `tascam-244`).
- Regla explícita de `cutec-mr402`: instalación directa de EQ externo rechazada (`ok === false`) sin autorización de inserto virtual (`connectionMode: 'virtual-external-insert'`), aceptada (`ok === true`) cuando se solicita explícitamente.
- Bypass determinista y preservación de arquitectura original: `VERIFIED`.

---

## 6. Validación de Módulos Universales (Etapa 6)

- 5 IDs integrados verificados en `BUILTIN_UNIVERSAL_MODULE_IDS` y `defaultUniversalModuleRegistry.hasModule(id) === true`.
- `Stage6UniversalModulesArchitecture.test.ts`: **9/9 PASS** en ejecución secuencial (`5962 ms`; prueba #6 `Calibration Oscillator` en `4130 ms`).
- **Observación de rendimiento de pruebas:** en ejecución concurrente con otro proceso pesado de Vitest (`AcceptanceParteVI.test.ts`), la prueba #6 superó el timeout por defecto de `5000 ms` (`7595 ms` por contención CPU). Ejecutada de manera secuencial pasa consistentemente.
- Bloqueo en máquinas no compatibles (`fostex-x15` / `cutec-mr402`) y paridad DSP de `Calibration Oscillator` entre `TapeCoreKernel`, `WorkletProcessorCore` y Mixdown Offline: `VERIFIED`.

---

## 7. Validación de la Familia Geloso (Etapa 7)

Los dos únicos procesadores oficiales conservan sus nombres literales exactos con guion ASCII `-`:
- `GELOSO G-257 TUBE AMP MOD` (`geloso-g257-tube-amp`) — distribución `'case-full'`, latencia `33` muestras.
- `GELOSO G-257 TAPE (1962-1964)` (`geloso-g257-tape`) — distribución `'case-full'`, latencia `177` muestras.

Validaciones aprobadas:
- `Stage7GelosoFamilyArchitecture.test.ts`: **6/6 PASS** (`3216 ms`).
- `GelosoG257TubeAmpProcessor.test.ts`: **6/6 PASS** (`4122 ms`).
- `GelosoG257TapeProcessor.test.ts`: **6/6 PASS** (`3169 ms`).
- Multi-instancia simultánea, automatización con nombres oficiales literales, persistencia portátil JSON, recuperación no destructiva cuando el registro no incluye los procesadores, estabilidad en `WorkletProcessorCore` y render offline 48 kHz: `VERIFIED`.
- Nota documental heredada (sin impacto en producción): `src/tests/dsp/GelosoG257TapeProcessor.test.ts` línea 104 conserva un guion semirraya histórico en el string `describe(...)`.

---

## 8. Validación de la Biblioteca Ampliada de Compact Cassette (Etapa 8)

- ≥20 perfiles Compact Cassette (`mediumType === 'compact-cassette'`, ancho `3.81 mm`), sin `akai-mk20-oxide`, sin cintas de carrete abierto y sin efectos Geloso.
- Separación preservada entre `SELECTABLE_TAPE_FORMULATIONS` (7 entradas base históricas, `SonicFidelityCalibration.test.ts` 7/7 PASS) y la biblioteca ampliada `defaultCompactCassetteLibrary`.
- Compatibilidad comprobada sobre `tascam-244`: `tdk-sa-x` seleccionable (`isSelectable === true`, mapeo DSP base `maxell-udxl-ii`), `tdk-ma` (Metal) bloqueado (`isSelectable === false`), `sony-fecr` (Tipo III) marcado `PENDING_VERIFICATION`.
- Recuperación no destructiva ante perfil ausente (`inspectCassetteProfileAvailability`): `status === 'missing'`, `profile === null`, preservando `requestedProfileId`.
- `Stage8CompactCassetteLibrary.test.ts`: **7/7 PASS** (`1199 ms`).
- Clasificación: `VERIFIED` en lógica y DSP; `PENDING` para mediciones de banco de `maxell-xl-ii`, `denon-hd6`, `sony-fecr`, `basf-ferrochrom` y texto literal del manual de `clarion-5500`.

---

## 9. Ruteo Universal, Efectos de 3 Niveles y Compatibilidad Legacy

- `UniversalRoutingEngine.test.ts`: **14/14 PASS** (tras corrección mínima en prueba para preservar el flag `hidden` de `'tape-saturator'` legacy al clonar el registro).
- `UniversalRoutingAcceptance.test.ts`: **7/7 PASS** (`3308 ms`).
- `UniversalEngineCompleteness.test.ts`: **5/5 PASS** (`2552 ms` — verifica que los 57 procesadores del catálogo están implementados sin stubs, coinciden en PDC y limpian estado en `reset()`).
- `InsertsFxSendsMasterReorg.test.ts`, `ProcessorRegistryInfrastructure.test.ts` (3/3 PASS), `UniversalProcessorLibrary.test.ts` (8/8 PASS, `7186 ms`), `Fase3DspOptimization.test.ts` (6/6 PASS, `856 ms`).
- **Observación de ciclo de vida:** `UniversalRoutingEngine` libera instancias DSP/Geloso deterministamente dentro de `updateSlotParameters(..., bypassed=true)`, `ensurePoolInstanceForSlot` y `syncActiveProcessorPool` (`existing.dispose?.()`), y ofrece `resetAllStates()`; no expone un método `dispose()` de nivel superior separado (a diferencia de `AudioEngine.dispose()`).
- Clasificación: `VERIFIED`.

---

## 10. Motor de Audio, AudioWorklet, ScriptProcessor y Sincronización

Suite Batch 3 completa: **15/15 archivos PASS · 92/92 pruebas PASS**.
- `AudioWorkletAndStandard.test.ts` y `AudioWorkletRuntime.test.ts` (4/4 PASS): quanta dinámicos `64/128/384/512` y SRC `44.1 / 48 / 96 kHz` manteniendo afinación exacta.
- `WorkletIdentityRateNoSrc.test.ts` (3/3 PASS): cero resamplers ni ring buffers innecesarios cuando `deviceSampleRate === projectSampleRate`.
- `TemporalStabilityAndDriftAudit.test.ts` (6/6 PASS, `11571 ms`): continuidad frames↔metros, SRC prolongado, overdub multi-toma y estabilidad en los 8 modelos.
- `RealtimeMonitoringAudit.test.ts` (7/7 PASS): atribución PDC, aislamiento de bounce offline y ausencia de duplicación.
- `StopIdleFastPath.test.ts` (7/7 PASS): reposo limpio tras extinguirse colas de reverb/delay.
- `MultiModelFunctionalValidation.test.ts` (6/6 PASS), `CrossModelAuditIsolationAndRouting.test.ts`, `AudioLatencyAndMultitrackSync.test.ts`, `InternalBounceLatencyCompensation.test.ts`, `SelectiveMachineDspLoading.test.ts` (4/4 PASS), `RecordingWorkflow.test.ts` (2/2 PASS), `TransportEngine.test.ts` (6/6 PASS), `PlaybackLoop.test.ts` (5/5 PASS).
- Clasificación: `VERIFIED` (en Node/worklet core); latencia física de interfaz real: `PENDING`.

---

## 11. Latencia: Calculada / Estimada vs Medida

| Tipo de latencia | Evidencia | Valor / Estado | Clasificación |
| :--- | :--- | :--- | :--- |
| Latencia algorítmica interna PDC (p. ej. Geloso Amp `33` muestras, Geloso Tape `177` muestras, custom delay test `48` muestras) | Calculada y verificada por impulso en `UniversalRoutingEngine` | Exacta por muestra (`VERIFIED`) | `VERIFIED` |
| Compensación de bounce interno / multitrack sync | `InternalBounceLatencyCompensation.test.ts`, `AudioLatencyAndMultitrackSync.test.ts` | Sin deriva acumulativa en software | `VERIFIED` |
| UI y flujo de medición física loopback (Modos A/B/C, Prueba G, Control A/A) | `PhysicalLoopbackLatencyUi.test.tsx` (20/20 PASS) | Lógica de medición y reportes sin redondeo verificada | `VERIFIED` |
| Latencia RTL física real en interfaz de audio del usuario (ej. PreSonus AudioBox GO en navegador real) | No hay hardware conectado en este contenedor | No medida en esta ejecución | `PENDING` |

---

## 12. Automatización y MIDI (Etapa 3)

- `CaseAutomation.test.ts`: **10/10 PASS** (`11858 ms`).
- `AutomationContract.test.ts`: **7/7 PASS** (`1585 ms`).
- `DspAutomationAndMidiArchParteV.test.ts`: **8/8 PASS** (`225 ms`).
- `AcceptanceParteVI.test.ts`: **5/5 PASS** (`41951 ms` — incluye modos `WRITE`/`READ`/`TOUCH`/`LATCH`, >1000 eventos y paridad realtime/offline).
- `MidiControllerBridge.test.ts`: **17/17 PASS** (`128 ms`).
- `Optimization13DeferredWebMidi.test.ts`: **2/2 PASS** (`3854 ms`).
- Clasificación: `VERIFIED` (en software; hardware MIDI físico `PENDING`).

---

## 13. Persistencia, Portabilidad y Recuperación Legacy

- Exportación e importación portátil JSON verificada con: `machineId`, `cassetteProfileId` (`'tdk-sa-x'`), `formulationId` base DSP (`'maxell-udxl-ii'`), `universalModules` activos, `channelComponentOverrides`, y ranuras multi-instancia Geloso.
- `PersistenceLegacyCompatibility.test.ts`: **2/2 PASS** (`196 ms`).
- `ProjectFolderSampleRateAndLatency.test.ts`: **4/4 PASS** (`6691 ms`).
- `LegacyResampling.test.ts`: **8/8 PASS** (`3094 ms` — remuestreo continuo `44.1 / 96 → 48 kHz`).
- Recuperación no destructiva comprobada ante efecto Geloso faltante (`status === 'uninstalled-missing'`, `fallbackMode === 'bypass'`, parámetros preservados) y ante perfil Compact Cassette faltante (`status === 'missing'`).
- Nota intencional de API: `AudioEngine.insertNewBlankCassette(...)` inicializa una sesión nueva (`createInitialSessionForMachine`); módulos universales y ruteo se configuran sobre la sesión activa resultante.
- Clasificación: `VERIFIED`.

---

## 14. Rendimiento y Gestión de Recursos

- Micro-benchmark determinista en Node (`ModelOperationalAutonomy.test.ts`, 6/6 PASS, `499 ms`):
  - `GraphicEQ`: flat `8.07 ms` vs 7-band `25.83 ms` (`MEASURED` en Node.js).
  - `Clarion4Ch`: off `20.53 ms` vs line `57.35 ms` (`MEASURED` en Node.js).
  - `Routing`: idle `3.32 ms` vs activeSubgroup `19.90 ms` (`MEASURED` en Node.js).
- `LineTransformerDsp` 32x (`Fase3DspOptimization.test.ts`): 1 s estéreo `< 800 ms` (`414 ms` medidos) sin degradar respuesta de núcleo (`MEASURED`).
- `UniversalProcessorLibrary.test.ts` y `UniversalRoutingAcceptance.test.ts`: cadenas completas >10× más rápido que tiempo real en Node.js (`MEASURED`).
- Alternancia repetida por las 8 ROMs (16 transiciones) sin errores ni acumulación de cabezales/runtimes (`Stage9IntegralValidation.test.ts` + `SelectiveMachineDspLoading.test.ts` + `InactiveWorkspaceResourceRelease.test.ts`).
- Nota explícita: estos benchmarks en Node.js no sustituyen el perfilado de carga real en navegador con hardware de audio físico (`PENDING`).

---

## 15. Validación de Interfaz de Usuario (UI)

- Batch 5 (14 archivos): **14/14 PASS · 103/103 pruebas PASS** tras ajuste de timeout en `StartupRecovery.test.tsx`.
- Batch 5b adicional: `PhysicalLoopbackLatencyUi.test.tsx` (**20/20 PASS**), `StructuralFeaturesUi.test.tsx` (**3/3 PASS**).
- UI adicional en Batch 6: `AudioInterfaceLabelsUi.test.ts` (**1/1 PASS**), `ChannelInputLedAndBridgeUi.test.ts` (**7/7 PASS**).
- Clasificación: `VERIFIED` en jsdom/Testing Library; verificación visual interactiva en navegador real: `PENDING`.

---

## 16. Resultados Consolidados de Pruebas Ejecutadas

| Lote | Archivos | Pruebas | Estado final | Duración lote |
| :--- | :---: | :---: | :---: | :---: |
| Batch 1 — Máquinas y Etapas 4–8 | 10 | 62 | **PASS** (Stage 6 re-ejecutado aislado: 9/9) | — |
| Batch 2 — Automatización, MIDI, Persistencia, Parte VI | 8 | 55 | **PASS** | — |
| Batch 3 — Motor, Worklet, Sync, Latencia, Grabación, Transporte | 15 | 92 | **PASS** | `125.70 s` |
| Batch 4a — Ruteo Universal, Efectos 3 niveles, Geloso | 9 | 69 | **PASS** (1 fix mínimo de test) | `35.93 s` |
| Batch 4b — Cassettes, Compatibilidad, Remuestreo, Cabezales | 10 | 102 | **PASS** | `73.40 s` |
| Batch 5 — UI, Mixdown, DSP por ROM | 14 | 103 | **PASS** (1 fix mínimo de test) | `119.58 s` |
| Batch 5b — UI Latencia Física y Estructural | 2 | 23 | **PASS** | `20.51 s` |
| Batch 6 — Infra DSP, PRE/EQ, NR, Reel, Tx, AudioEngine, UI | 12 | 63 | **PASS** | `27.41 s` |
| Prueba Integral Etapa 9 (`Stage9IntegralValidation.test.ts`) | 1 | 3 | **PASS** | `3.30 s` |
| **TOTAL EJECUTADO Y VERIFICADO** | **81** | **572** | **81/81 PASS · 0 FAIL** | — |

*Nota de integridad:* Los 61 archivos restantes de `src/tests/` no fueron ejecutados en esta corrida y **no** se declaran aprobados dentro de esta matriz.

---

## 17. Defectos Encontrados y Correcciones Aplicadas

| Archivo | Origen raíz | Cambio mínimo aplicado | Re-verificación |
| :--- | :--- | :--- | :--- |
| `src/tests/routing/UniversalRoutingEngine.test.ts` (líneas 603–612) | El test clonaba solo `universalProcessorRegistry.listDescriptors()`, omitiendo el descriptor legacy oculto `'tape-saturator'`, por lo que `customRegistry.has('tape-saturator')` devolvía `false`. | Iterar `listAllTypes(true)` preservando el flag `isHidden(typeId)`. Cero cambios en `ProcessorRegistry.ts` ni en DSP de producción. | **14/14 PASS** (`2825 ms`) |
| `src/tests/ui/StartupRecovery.test.tsx` (líneas 93–98) | `ConnectionDiagnosticDialog` se carga vía `React.lazy(...)` + `<Suspense fallback={null}>`; en frío dentro de jsdom tarda ~`2739 ms`, superando el timeout por defecto `1000 ms` de `waitFor`. | Especificar `{ timeout: 5000 }` en el `waitFor`. Cero cambios en `App.tsx` ni en componentes UI. | **5/5 PASS** (`3953 ms`) |

No se detectaron ni modificaron defectos en el código DSP, en ROMs, en cabezales, en automatización, en módulos universales, en familia Geloso ni en la biblioteca Compact Cassette.

---

## 18. Observaciones No Bloqueantes y Deuda Técnica Documentada

1. `vite.config.ts:22:40` emite advertencia informativa de Vite sobre `__dirname` vs `import.meta.dirname` bajo `configLoader: 'native'`.
2. `tsconfig.json` excluye `Intervention21..23*.test.ts` (estado preexistente del repositorio).
3. `src/tests/dsp/GelosoG257TapeProcessor.test.ts:104` conserva un guion semirraya histórico en el título `describe(...)`; el código de producción utiliza exclusivamente el guion ASCII oficial `'GELOSO G-257 TAPE (1962-1964)'`.
4. `Stage6UniversalModulesArchitecture.test.ts` prueba #6 tarda ~`4.1 s` solo, cerca del timeout por defecto de `5000 ms` si se ejecuta en paralelo con otras suites pesadas.
5. `UniversalRoutingEngine` no expone `dispose()` a nivel de motor completo (libera slots vía `updateSlotParameters(..., true)` / `syncActiveProcessorPool` y limpia estado con `resetAllStates()`).

---

## 19. Separación: Software Verificado vs Medición Física Pendiente

- **Verificado en software (`VERIFIED` / `MEASURED`):** arquitectura modular de Etapas 1 a 8, fronteras entre capas, `AudioContext` único, cabezales inmutables, PRE/EQ intercambiables y regla `cutec-mr402`, 5 módulos universales, 2 procesadores Geloso oficiales, biblioteca Compact Cassette de ≥20 perfiles sin Akai MK20 ni carrete abierto, ruteo universal, automatización/MIDI, persistencia portátil, recuperación no destructiva, estabilidad numérica sin `NaN/Inf`, y render offline 48 kHz.
- **Pendiente de verificación física (`PENDING`):** latencia RTL real en navegador/interfaz física (AudioBox GO u otras), perfilado CPU/memoria real en navegador de escritorio, calibración en banco de cabezales magnéticos reales, y verificación primaria de modelos Compact Cassette aún marcados como `PENDING_VERIFICATION` / `pending-manual-evidence`.
- **Fuera de alcance (`NOT_APPLICABLE`):** línea futura `TAPE / WIRES / AMP`, cintas de carrete abierto, cartuchos Akai MK20 como medio operable y nuevos productos Geloso.

---

## 20. Conclusión de Cierre de la Etapa 9

La validación integral confirma que C.A.S.E. opera como un **sistema único, coherente, aislado y estable** a lo largo de las Etapas 1 a 8. Todas las restricciones arquitectónicas innegociables se mantienen intactas, los dos únicos fallos detectados pertenecían a pruebas (corregidos con parches mínimos), y la suite ejecutada cierra con **81/81 archivos (572/572 pruebas) aprobadas**, compilación Vite correcta y verificación TypeScript limpia. Con este documento se da cierre técnico a la **Etapa 9** del plan maestro de C.A.S.E.
