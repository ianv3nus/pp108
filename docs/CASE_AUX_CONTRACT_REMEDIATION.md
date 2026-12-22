# C.A.S.E. — Remediación Acotada de Contratos AUX

**Equipos cubiertos:** FOSTEX 250 (1981) · YAMAHA MT44 / MM30 (1983) · Clarion XD-5500 + XA-5500 (1983)
**Referencia base:** `docs/CASE_AUX_CONTRACT_AND_COMPATIBILITY_AUDIT.md`
**Alcance:** Corrección contractual y actualización de consumidores/semántica de grafo. Sin cambios de DSP, ganancias, algoritmos de efectos, routing de otros equipos, Mixer Bay ni `MTR 6-4-2`.

---

## 1. Resumen de contratos antes vs. después

### A. FOSTEX 250 (1981)

| Aspecto | Contrato anterior | Contrato nuevo | Estado |
|---|---|---|---|
| Envío físico (`auxFormat` / `auxSendFormat`) | `auxFormat = 'mono'` (sin distinción frente al bus) | `auxFormat = 'mono'` (compat.) + `auxSendFormat = 'mono'` | Separado |
| Bus compuesto virtual (`auxCompositeBusFormat`) | Implícito en `machine-aux-bus:aux-bus` (`'stereo'`) | `auxCompositeBusFormat = 'stereo'` + descripción exacta de intercepción dual-mono pre-`Aux.processSample` | Separado |
| Formato nativo de retorno (`auxReturnFormat`) | Describía `AUX IN 1–2 estéreo` en prosa | No añadido/sin especificar por falta de evidencia suficiente para fijar contrato tipado | Preservado sin inventar |
| Disponibilidad general (`auxRoutingAvailability`) | No declarada | `'general'` | Explícito |
| Propiedad (`auxBusOwnership`) | No declarada | `'integrated'` | Explícito |
| Comportamiento de audio | Dual-mono en `Channel.ts`, `processMachineAuxInsert` pre-`Aux.processSample`, `SOURCE_IDX_AUX_1` con `sourceFormat = 'stereo'` (+3,01 dB) | **Idéntico (0 cambios de DSP/ganancias/orden)** | Preservado |

### B. YAMAHA MT44 System (MT44 + MM30 + PB44, 1983)

| Aspecto | Contrato anterior | Contrato nuevo | Estado |
|---|---|---|---|
| Propiedad del bus Echo/AUX | `architectureSummary` y `RomCatalog` agrupaban MT44/MM30 sin marcar propiedad explícita | `auxBusOwnership = 'external-mixer'`; descripciones explícitas indicando que `echoSend`, `echoBus` BBD MN3008, `AUX IN L/R`, canales, mezcla y EQ pertenecen **exclusivamente al MM30**, no al grabador MT44 | Aclarado |
| Formato del envío (`echoBus`) vs. bus compuesto | `auxFormat = 'mono'` vs. `machine-aux-bus:aux-bus` (`'stereo'`) sin separación semántica | `auxFormat = 'mono'` (compat.) + `auxSendFormat = 'mono'` + `auxCompositeBusFormat = 'stereo'` | Separado |
| Disponibilidad general | No declarada | `'general'` (cuando opera con MM30; omitido cuando MT44 opera con `MTR 6-4-2`) | Explícito |
| DSP BBD Echo / PB44 / `Mt44RecorderUnit.ts` / Mixer Bay | Sin modificaciones | **Idénticos** | Preservado |

### C. Clarion XD-5500 + XA-5500 (1983)

**Decisión confirmada por el usuario:** El lazo `XD Send → XA Echo` permanece **interno y cerrado**. No debe exponerse como envío AUX general de C.A.S.E.

| Aspecto | Contrato anterior | Contrato nuevo | Estado |
|---|---|---|---|
| Existencia física documentada (`auxSends`) | `auxSends = 1`, `auxReturns = 1` | `auxSends = 1`, `auxReturns = 1` (conservados) | Preservado |
| Disponibilidad en grafo general | `machine-aux-bus:aux-bus` tenía `availableInSignalPath: false`, pero varios consumidores solo miraban `auxSends > 0` | `availableInSignalPath: false` + `auxRoutingAvailability = 'internal-closed'` | Resuelto |
| Formato de envío | `auxFormat = 'stereo'` (contradecía DSP mono) | `auxFormat = 'stereo'` (conservado por compatibilidad de migración) + `auxSendFormat = 'mono'` (coherente con `sendBusOut → echoSendSum → processSample(inputMono)`); no se declara `auxCompositeBusFormat` | Separado |
| Propiedad (`auxBusOwnership`) | No declarada | `'integrated'` | Explícito |
| Nodo de grafo `machine-aux-send` | Creado incondicionalmente para toda máquina (con `channelFormat: 'stereo'`) y registrado en `knownNodes` | Solo se crea y registra cuando `hasAvailableGeneralAuxSend(profile)` es `true`; usa `auxSendFormat` cuando está declarado | Corregido |
| Conexiones por defecto `conn-send-machine-aux-fx1` / `fx2` | Creadas incluso para máquinas sin AUX general disponible | Solo se crean cuando `hasAvailableGeneralAuxSend(profile)` es `true` | Corregido |
| Lazo interno `XD Send → XA Echo` en DSP | `xdSendLoopToXaEcho = true` | **Idéntico (verificado por instancia en runtime)** | Preservado |

---

## 2. Campos y helpers aditivos incorporados

- **`src/machines/Machine.ts`**
  - Tipos: `AuxRoutingAvailability = 'general' | 'internal-closed' | 'none'`, `AuxBusOwnership = 'integrated' | 'external-mixer' | 'none'`.
  - Campos opcionales en `SignalArchitectureSpec`: `auxSendFormat?`, `auxCompositeBusFormat?`, `auxRoutingAvailability?`, `auxBusOwnership?`.
  - Helpers compartidos (fuente única de verdad):
    - `hasAvailableGeneralAuxSend(profile)` — retorna `false` si `auxSends <= 0`, si `auxRoutingAvailability` es `'internal-closed'` o `'none'`, o si existen puntos `aux-bus` y ninguno tiene `availableInSignalPath === true`.
    - `getAuxSendFormat(arch, fallback)` — resuelve `auxSendFormat` con fallback al campo legado `auxFormat`.
- **`src/machines/MachineHardwareConfig.ts`**
  - Campos opcionales en `BusesAndInsertsHardwareConfig`: `auxSendFormat?`, `auxCompositeBusFormat?`.
  - Helper: `hasHardwareConfigGeneralAuxSend(hardwareConfig)`.
- **`src/machines/rom/RomTypes.ts`**
  - Campos opcionales en `RomPhysicalArchitectureDefinition`: `auxSendFormat?`, `auxCompositeBusFormat?`, `auxRoutingAvailability?`, `auxBusOwnership?`.
- **No se agregó `auxReturnFormat`** en ningún contrato para no inventar especificaciones no verificadas.

---

## 3. Consumidores y archivos modificados

### Configuraciones y catálogo
- `src/machines/fostex250/Fostex250Config.ts`
- `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts`
- `src/machines/clarion5500/Clarion5500HardwareConfig.ts`
- `src/machines/rom/RomCatalog.ts`

### Consumidores contractuales actualizados
1. **`src/machines/rom/RomCatalog.ts`** (`commonEffects` de Clarion): se mantiene `BASE_COMMON_EFFECTS_FULL_ROUTING` con nota explícita aclarando que los efectos siguen disponibles vía inserción activa (`ch-*:post-preamp`, `ch-*:post-eq`, `master:master-bus`) y **no** dependen de ni habilitan envío AUX general (`auxRoutingAvailability: 'internal-closed'`). No se reduce la compatibilidad de efectos en puntos activos.
2. **`src/modules/UniversalModuleRegistry.ts`**: `minAuxSends` ahora exige disponibilidad real (`hasAvailableGeneralAuxSend`). Si `physicalAuxSends > 0` pero el lazo es interno cerrado, rechaza con mensaje explícito de *lazo interno cerrado* (y conserva el texto `auxSends = 0` para Fostex X-15 y CUTEC MR402).
3. **`src/session/CaseAutomation.ts`**: usa `hasHardwareConfigGeneralAuxSend(hardwareConfig)` en lugar de `auxSends > 0` al listar y validar targets `bus:<id>:*` con `category === 'auxiliary'`, y lee `auxSendFormat ?? auxFormat` para `isMonoAux`.
4. **`src/ui/dialogs/CompatibilityLabPanel.tsx`**: añade indicador textual `lazo interno cerrado` en la tarjeta `AUX SENDS / RET` cuando `auxRoutingAvailability === 'internal-closed'`.
5. **`src/ui/components/UniversalModulesManagerDialog.tsx`**: muestra `1 Aux interno cerrado` en vez de `1 Aux Send` cuando `auxRoutingAvailability === 'internal-closed'`.
6. **`src/routing/RomEffectCompatibility.ts`**: rechaza `aux-send` y `fx-return` (si no hay punto `fx-return` activo) y requisitos `requiresAuxBus` cuando `auxRoutingAvailability === 'internal-closed'`; usa `auxPoint?.channelFormat ?? phys.auxCompositeBusFormat ?? phys.auxSendFormat ?? phys.auxFormat` como fallback de formato.
7. **`src/routing/UniversalRoutingEngine.ts`**: condiciona `machine-aux-send` (usando `auxSendFormat` cuando está declarado) y las conexiones por defecto `conn-send-machine-aux-fx1` / `fx2` a `hasAvailableGeneralAuxSend(profile)`.
8. **`src/routing/RoutingGraphValidator.ts`**: condiciona la inclusión de `'machine-aux-send'` en `knownNodes` a `hasAvailableGeneralAuxSend(profile)`.
9. **`src/ui/mixer/ChannelStrip244.tsx` y `src/ui/mixer/MasterCuePanel244.tsx`**: leen `auxSendFormat ?? auxFormat` para `isMonoAux`.

---

## 4. Capacidad física vs. disponibilidad virtual

- **FOSTEX 250:** Envío físico mono (`auxSendFormat = 'mono'`) disponible en routing general (`auxRoutingAvailability = 'general'`), sumado en dual-mono sobre el bus compuesto estéreo (`auxCompositeBusFormat = 'stereo'`). El formato estéreo del bus compuesto **no** convierte el envío mono en un envío estéreo independiente.
- **YAMAHA MT44 / MM30:** El grabador MT44 no adquiere PRE, EQ, faders, `echoSend` ni `AUX IN`; todas las capacidades AUX/Echo pertenecen al mezclador independiente MM30 (`auxBusOwnership = 'external-mixer'`).
- **Clarion XD-5500 + XA-5500:** `auxSends = 1` conserva constancia del lazo físico interno documentado `XD Send → XA Echo`, mientras `availableInSignalPath = false` y `auxRoutingAvailability = 'internal-closed'` garantizan que C.A.S.E. no lo exponga como envío AUX general ni como nodo `machine-aux-send`.

---

## 5. Pruebas y resultados reales ejecutados

- **Archivo de pruebas añadido:** `src/tests/machines/AuxContractsRemediation.test.ts` (suite de contratos para Fostex 250, Yamaha MT44/MM30, 4 combinaciones Mixer Bay, 6 inserts TRS `PENDING` de MTR 6-4-2 y Clarion cerrado/interno).
- **Prueba preexistente ajustada:** `src/tests/machines/Stage6UniversalModulesArchitecture.test.ts` — actualizada la expectativa para `clarion-5500` frente a `UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR` (que requiere `minAuxSends: 1` general), manteniendo la verificación DSP real en `tascam-244` y `yamaha-mt44` y las aserciones de `auxSends = 0` en `fostex-x15` y `cutec-mr402`.
- **Nota del entorno:** `vitest` **no** está instalado en `package.json`, por lo que las suites `*.test.ts` no se ejecutaron con runner Vitest.
- **Verificaciones efectivamente ejecutadas en este entorno:**
  - `npx tsx -e ...` ejecutando aserciones de runtime con `node:assert/strict` sobre los módulos reales importados:
    - FOSTEX 250 (`auxSendFormat`, `auxCompositeBusFormat`, `auxFormat`, ausencia de `auxReturnFormat`, `machine-aux-send` mono, `validateEffectConnectionForRom`). **PASÓ.**
    - YAMAHA MT44 / MM30 (`auxBusOwnership: 'external-mixer'`, descripciones MM30 vs. MT44, `machine-aux-send` mono, 2+2=4 perfiles autorizados de Mixer Bay, 6 inserts `PENDING` en `mtr-642`, `validateEffectConnectionForRom`). **PASÓ.**
    - Clarion XD-5500 + XA-5500 (`auxSends = 1`, `auxSendFormat = 'mono'`, `auxRoutingAvailability = 'internal-closed'`, `availableInSignalPath = false`, rechazo de `aux-send` y `fx-return`, compatibilidad conservada de `boss-dm2` en `ch-1:post-eq` y `boss-rv3` en `master:master-bus`, rechazo de `UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR`, omisión/rechazo de `bus:aux-bus-1:*` en `CaseAutomation`, omisión de `machine-aux-send` y `conn-send-machine-aux-fx1/fx2`, rechazo en `validateRoutingConnection`). **PASÓ.**
    - Regresiones `tascam-244`, `tascam-246`, `fostex-x15`, `cutec-mr402`. **PASÓ.**
    - Render SSR (`renderToStaticMarkup`) de `UniversalModulesManagerDialog` para `clarion-5500` confirmando `"1 Aux interno cerrado"` y `"lazo interno cerrado"`. **PASÓ.**
    - Instanciación de `Clarion5500System(48000)` confirmando `getInterconnectState().xdSendLoopToXaEcho === true`. **PASÓ.**
  - `npm run lint` (`tsc --noEmit`) y `compile_applet` (`vite build`) — ver resultado final del turno. (Nota: `tsconfig.json` excluye `src/tests` de `tsc --noEmit`, por lo que `src/tests/` no se compila automáticamente en `lint_applet`.)

---

## 6. Comportamientos preservados explícitamente

- FOSTEX 250: duplicación dual-mono en `Channel.ts`, ganancias, orden de procesamiento, `processMachineAuxInsert` pre-`Aux.processSample`, `SOURCE_IDX_AUX_1`, Loopback AUX OFF y diferencia actual de +3,01 dB (no compensada).
- YAMAHA MT44 / MM30: `Mt44RecorderUnit.ts`, `Mm30MixerUnit.ts`, `processMachineAuxInsert`, BBD Echo `MN3008`, `PB44` y las 4 combinaciones de Mixer Bay (`R504+MTR642`, `R504+MM30`, `MT44+MTR642`, `MT44+MM30`).
- `ARIA R504` y `MTR 6-4-2`: sin cambios; los 6 inserts físicos traseros TRS de `MTR 6-4-2` siguen `PENDING` / `PENDING_HARDWARE_VERIFICATION` y deshabilitados; `D5` y AUX 1 / tape cue CH3–6 intactos.
- Clarion XD-5500 + XA-5500: lazo interno `XD Send → XA Echo`, DSP de Echo 1 / Echo 2 y capacidades históricas intactos.
- Persistencia de sesión, catálogo comercial, algoritmos DSP y compatibilidad de efectos en puntos de inserción/master activos.

---

## 7. Decisiones reservadas al usuario (no tomadas en esta intervención)

1. **FOSTEX 250 (+3,01 dB en `SOURCE_IDX_AUX_1`):** si compensar o mantener la ganancia actual de `TapeCoreKernel.ts` al emitir la señal duplicada dual-mono como `'stereo'`.
2. **FOSTEX 250 (formato de retorno e intercepción de `AUX IN 1–2`):** definir el formato nativo de retorno cuando exista evidencia documental/hardware suficiente y si `processMachineAuxInsert` debe permanecer pre-`Aux.processSample` o moverse.
3. **Clarion (`UNIVERSAL_MODULE_CALIBRATION_OSCILLATOR`):** decidir si el oscilador de calibración debe seguir exigiendo `minAuxSends >= 1` general (actualmente incompatible con Clarion por su lazo cerrado) o desacoplarse de ese requisito en una etapa futura, dado que su inyección ocurre en el núcleo DSP.
4. **Clarion (`physicalHardwareJack` en `machine-aux-bus:aux-bus`):** permanece `true` en el código legado aunque el estado documental del jack externo sigue `PENDING` en el manual primario; revisar tras verificación física.
5. **Compatibilidad legado de `auxFormat` en Clarion:** `busesAndInserts.auxFormat` se conserva en `'stereo'` durante la migración mientras `auxSendFormat` declara `'mono'`. Retirar o alinear `auxFormat` requiere auditar todos los consumidores legados.

---

## 8. Limitaciones de validación física

Esta remediación es estrictamente contractual y verificada por análisis estático, compilación TypeScript/Vite, render SSR de diálogo y aserciones `tsx` sobre los módulos en Node.js. **No** se ha realizado validación auditiva, medición electroacústica ni verificación física sobre hardware real FOSTEX 250, YAMAHA MT44/MM30/PB44, Clarion XD-5500/XA-5500 ni MTR 6-4-2.
