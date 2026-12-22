# C.A.S.E. — Auditoría de Contratos AUX y Compatibilidad
## FOSTEX 250 · YAMAHA MT44 System · Clarion XD-5500 / XA-5500

**Tipo de tarea:** Investigación técnica focalizada — **ESTRICTAMENTE READ-ONLY**  
**Referencia principal:** `docs/CASE_LEGACY_FX_OFFLINE_AND_COMPATIBILITY_REMEDIATION_AUDIT.md`  
**Estado de cambios en producción:** **Ninguno.** No se modificó código de producción, DSP, routing, contratos, descriptores, registros de compatibilidad, AUX, retornos, UI, catálogo, persistencia, modelos ni mixers.  
**Restricciones preservadas explícitamente:**
- `ARIA R504`, `Yamaha MM30` y `MTR 6-4-2` no fueron modificados.
- Los **6 INSERTS físicos traseros TRS** de `MTR 6-4-2` permanecen `insertStatus: 'PENDING'` (`PENDING_HARDWARE_VERIFICATION`) y estrictamente deshabilitados (`src/machines/mtr642/Mtr642Types.ts:29,78,153`; `src/machines/mtr642/Mtr642MixerUnit.ts:648,1304,1514`).
- `D5` y la función AUX 1/tape cue CH3–6 de `MTR 6-4-2` permanecen intactos.
- No se anticipan nuevos mixers ni se reabren las nueve etapas completadas del plan maestro.

**Estados de verificación usados (vocabulario exacto de `ParameterCertainty` en `src/machines/Machine.ts:1–6`):**
- `VERIFIED`: Hecho confirmado directamente en código inspeccionado o marcado explícitamente como `VERIFIED` en la especificación del proyecto.
- `APPROXIMATION`: Parámetro o comportamiento modelado como aproximación documentada en código.
- `PENDING`: Dato eléctrico/físico o validación en hardware aún pendiente de documentación primaria o medición en banco.
- `NOT_APPLICABLE`: Propiedad no aplicable al equipo o rol arquitectónico.

*(Nota: Las pruebas ejecutables no se corrieron en esta auditoría READ-ONLY; toda afirmación sobre el comportamiento del código se basa en lectura estática directa de los archivos y líneas citados.)*

---

## 1. Resumen Ejecutivo

La inspección directa del código confirma que los tres casos **no comparten la misma naturaleza técnica** y que existen **hallazgos adicionales de implementación** no detallados en la auditoría previa (`docs/CASE_LEGACY_FX_OFFLINE_AND_COMPATIBILITY_REMEDIATION_AUDIT.md`):

1. **FOSTEX 250 (1981) — Sobrecarga semántica de contrato + comportamiento real mixto (dual-mono vs. estéreo):**
   - `auxFormat: 'mono'` (`RomCatalog.ts:1046`, `Fostex250Config.ts:580`) y `machine-aux-bus:aux-bus.channelFormat = 'stereo'` (`Fostex250Config.ts:497`) **no describen el mismo tramo de señal**: el primero gobierna el envío mono de canal y la UI; el segundo gobierna el lazo compuesto y la validación de compatibilidad ROM (`RomEffectCompatibility.ts:160`).
   - **Hallazgo adicional de implementación:**
     - En `TapeCoreKernel.ts:4769–4781`, `processMachineAuxInsert` se ejecuta **antes** de `this.aux.processSample(...)`, sobre la suma **dual-mono** de los envíos de canal (`auxLSum === auxRSum`), **no** sobre las entradas externas estéreo `AUX IN 1/2`. Además, si `loopbackEnabled === false`, `Aux.ts:69–76` descarta `auxBusPostL/R` de `auxReturnL/R`, devolviendo únicamente `externalReturnL/R * retScale`.
     - En `TapeCoreKernel.ts:4849`, `SOURCE_IDX_AUX_1` se emite siempre con `sourceFormat = 'stereo'` (incluso en máquinas con `auxFormat: 'mono'`), evitando el paneo de potencia constante `panCos/panSin` en `applyCachedConversion()` (`UniversalRoutingEngine.ts:1081–1095`).

2. **YAMAHA MT44 System (1983) — Separación estricta grabador/mezclador + envío mono vs. bus estéreo compuesto:**
   - **Distinción arquitectónica obligatoria:** El **MT44** es únicamente el **grabador independiente de 4 pistas** (`Mt44RecorderUnit.ts`; 4 `LINE IN` 50 kΩ/−10 dB, 4 `LINE OUT` 2.5 kΩ/−10 dB, transporte `CM270A`, Dolby B/C `NE652/NE654`). **No posee PRE, EQ, faders, envío `echoSend`, eco BBD ni entrada `AUX IN` propios.** Todas esas capacidades pertenecen al mezclador independiente **Yamaha MM30** (`Mm30MixerUnit.ts`, `YamahaMm30Config.ts`).
   - La coexistencia `auxFormat: 'mono'` vs `machine-aux-bus:aux-bus = 'stereo'` refleja dos conceptos distintos: el envío interno mono `echoBus` del MM30 hacia el eco BBD `MN3008` (`Mm30MixerUnit.ts:1083,1118,1124`) frente al punto de inserción estéreo `processMachineAuxInsert` que procesa la suma `AUX IN L/R + echoWet` (`Mm30MixerUnit.ts:1126–1132`).
   - A diferencia de `TapeCoreKernel.ts:4849` (Fostex 250), el MM30 sí emite `SOURCE_IDX_AUX_1` con `sourceFormat = 'mono'` (`Mm30MixerUnit.ts:1118`), activando la conversión explícita `mono -> stereo` en `applyCachedConversion()`.
   - Cuando el MT44 se acopla a `MTR 6-4-2`, `MM30` y `PB44` se omiten por completo (`MixerConnectionProfiles.ts:125,151`).

3. **Clarion XD-5500 + XA-5500 (1983) — Discrepancia real de contrato y disponibilidad (no un fallo de formato):**
   - `auxSends: 1` / `auxReturns: 1` / `auxFormat: 'stereo'` (`RomCatalog.ts:1778–1780`, `Clarion5500HardwareConfig.ts:240–241,279,297`) representa la presencia histórica/modular de un lazo interno cerrado `XD Send → XA Echo` (más la entrada `inputSource: 'aux'` por canal del XA-5500), **NO** un bus auxiliar externo universal ejecutable en `UniversalRoutingEngine`.
   - `machine-aux-bus:aux-bus` tiene `availableInSignalPath: false` **y** `physicalHardwareJack: true` (`Clarion5500HardwareConfig.ts:207–209`), y `isInsertionPointSupportedByMachine('clarion-5500', 'machine-aux-bus:aux-bus')` devuelve `false` (`UniversalRoutingEngine.ts:5346–5356`). Ningún archivo bajo `src/machines/clarion5500/` invoca `processMachineAuxInsert` ni emite `SOURCE_IDX_AUX_1`.
   - Sin embargo, **cinco consumidores** leen `auxSends = 1` sin consultar `availableInSignalPath`: `RomCatalog.ts` (`BASE_COMMON_EFFECTS_FULL_ROUTING`), `UniversalModuleRegistry.ts`, `CaseAutomation.ts`, `CompatibilityLabPanel.tsx` y `UniversalModulesManagerDialog.tsx`. Además, `UniversalRoutingEngine.ts:738–745` y `RoutingGraphValidator.ts:22–28` registran siempre el nodo `'machine-aux-send'` como conocido en el grafo.
   - Una prueba existente (`YamahaMt44AndClarion5500LatencyCoherence.test.ts:1348`) **bloquea deliberadamente** la expectativa de que `machine-aux-bus:aux-bus` no esté soportado en Clarion.

---

## 2. Caso A — FOSTEX 250 (1981)

### 2.1 Categoría 1 — Contrato Técnico

| Campo / Declaración | Valor | Ubicación exacta | Alcance semántico |
|---|---|---|---|
| `RomPhysicalArchitectureDefinition.auxSends` | `1` | `src/machines/rom/RomCatalog.ts:1044` | Cantidad de envíos AUX |
| `RomPhysicalArchitectureDefinition.auxReturns` | `2` | `src/machines/rom/RomCatalog.ts:1045` | Cantidad de retornos AUX IN (`RCV 1–2`) |
| `RomPhysicalArchitectureDefinition.auxFormat` | `'mono'` | `src/machines/rom/RomCatalog.ts:1046` | Formato del envío AUX físico único |
| `sendsAndReturnsDescription` | `'1 envío AUX mono post-fader + 2 retornos AUX IN estéreo (RCV 1–2, máx +20 dBV).'` | `src/machines/rom/RomCatalog.ts:1047` | Descripción textual compuesta |
| `FOSTEX_250_CAPABILITIES.signalArchitecture.auxSends / auxReturns` | `1 / 2` | `src/machines/fostex250/Fostex250Config.ts:529–530` | Capacidad declarativa |
| `FOSTEX_250_HARDWARE_CONFIG.busesAndInserts.auxFormat` | `'mono'` | `src/machines/fostex250/Fostex250Config.ts:580` | Formato leído por `Channel`, UI y automatización |
| `FOSTEX_250_HARDWARE_CONFIG.controls.auxSendCount` | `1` | `src/machines/fostex250/Fostex250Config.ts:597` | Conteo de envíos de control |
| `FOSTEX_250_HARDWARE_CONFIG.controls.hasDualAuxIn` | `true` | `src/machines/fostex250/Fostex250Config.ts:605` | Activa `AUX IN 1` / `AUX IN 2` |
| `FOSTEX_250_MACHINE_BUSES` → `'machine-aux-bus'` | `channelFormat: 'stereo'`, `physicalHardwareBus: true` | `src/machines/fostex250/Fostex250Config.ts:347–352` | Bus compuesto (`AUX MONO SEND + AUX IN 1/2`) |
| `machine-aux-bus:aux-bus` (insertion point) | `channelFormat: 'stereo'`, `availableInSignalPath: true`, `physicalHardwareJack: true`, `virtualExternal: false` | `src/machines/fostex250/Fostex250Config.ts:492–501` | Punto de inserción del lazo compuesto |
| Nodo grafo `'machine-aux-send'` | `channelFormat: 'stereo'`, `physicalHardware: true` (hardcodeado para todas las máquinas) | `src/routing/UniversalRoutingEngine.ts:738–745` | Nodo fuente del grafo universal |
| `validateEffectConnectionForRom()` | `targetChannelFormat = auxPoint?.channelFormat ?? phys.auxFormat` → resuelve **`'stereo'`** | `src/routing/RomEffectCompatibility.ts:157–160` | Precedencia de `auxPoint` sobre `phys.auxFormat` |

**¿Qué es contradictorio y qué está respaldado?**
- **Contradicción de contrato (sobrecarga semántica):** Un único tipo `auxFormat: 'mono' | 'stereo'` (`RomTypes.ts:273`) intenta representar simultáneamente un envío mono y un retorno estéreo (`AUX IN 1/2`). En `validateEffectConnectionForRom()`, `auxPoint.channelFormat` (`'stereo'`) pisa silenciosamente a `phys.auxFormat` (`'mono'`).
- **Consecuencia en compatibilidad de FX (`src/dsp/effects/UniversalProcessorDescriptors.ts`):** Al resolver `aux-send-1` a `'stereo'`, `fostex-250` **admite** los 10 FX activos `stereo-only` y 6 legacy `stereo-only`, pero **rechaza** los 2 FX legacy `mono-only` verificados (`mono-chorus` `:1235` y `mono-tremolo` `:1295`).
- **Respaldado por la implementación:** La dualidad física documentada (`auxSends: 1` mono post-fader, `auxReturns: 2` estéreo) coincide con la UI de Fostex (`AUX BUSS` único sin pan en `ChannelStrip244.tsx:1531–1552` y `AUX IN 1`, `AUX IN 2`, `RCV 1–2` en `MasterCuePanel244.tsx:497–546`).

**Consumidores por declaración:**
- **`busesAndInserts.auxFormat === 'mono'`:**
  - `TapeCoreKernel.ts:1377` → pasado al constructor de `Channel` (`src/mixer/Channel.ts:95,127,143`).
  - `ChannelStrip244.tsx:418,1636,1654,1689,1742,1745,1760` (nota: Fostex 250 usa la rama `isFostex250` en `:1531–1552` con knob `AUX BUSS`, no la rama `isMonoAux` inferior).
  - `MasterCuePanel244.tsx:195,578,796` (nota: Fostex 250 usa la rama `isFostex250` en `:497–546,792`).
  - `CaseAutomation.ts:970,1070,1076,1231,1295,1311` (nota: Fostex 250 entra antes en la rama `hasChannelBus12Off34Switch` en `:1060–1065,1288–1311`, donde ya omite `auxMode`, `auxPan`, `aux2*`).
- **`machine-aux-bus:aux-bus.channelFormat === 'stereo'`:**
  - `RomEffectCompatibility.ts:157–160`.
  - `UniversalRoutingEngine.ts:725–736` (crea el nodo `'insert-point'` con `channelFormat: 'stereo'`).

### 2.2 Categoría 2 — Implementación Existente

1. **Origen de la señal de envío (canal):**
   - En `ChannelStrip244.tsx:1545–1550`, mover `AUX BUSS` fija `auxMode: v > 0.005 ? 'post' : 'off'`.
   - En `src/mixer/Channel.ts:673–683`, como `this.auxFormat === 'mono'`, `auxSrc = postFader`, `auxAmp = auxSrc * this.smoothedAuxGain`, y se realiza **duplicación dual-mono explícita**:
     - `auxL = auxAmp;`
     - `auxR = auxAmp;` (sin `cachedAuxCos` / `cachedAuxSin`).
2. **Suma de bus en kernel:**
   - `TapeCoreKernel.ts:4667–4668`: `auxLSum += chOut.auxL * chActiveGain; auxRSum += chOut.auxR * chActiveGain;`.
   - Efecto real: **`auxLSum === auxRSum`** (señal dual-mono idéntica en ambos canales L/R).
3. **Punto de inserción `machine-aux-bus:aux-bus`:**
   - `isInsertionPointSupportedByMachine('fostex-250', 'machine-aux-bus:aux-bus')` cae al `return true` por defecto (`UniversalRoutingEngine.ts:5392`).
   - `TapeCoreKernel.ts:4769–4773` ejecuta `this.routingEngine.processMachineAuxInsert(auxLSum, auxRSum, this.masterInsertScratch)`.
   - `processMachineAuxInsert()` (`UniversalRoutingEngine.ts:3987–4029`) llama a `runChainStereo()` (`:3574–3589`), que ejecuta `inst.processStereo(curL, curR, this.pairScratch)` directamente sobre el par dual-mono. **No hay downmix/upmix ni conversión de ganancia explícita en este punto.**
4. **Entradas externas `AUX IN 1/2` (ruta separada):**
   - `TapeCoreKernel.ts:4743–4765` lee `ctx.inputs[4..7]` escalados por `fostexAuxInCachedGain[0..1]` (`AUX IN 1` L/R + `AUX IN 2` L/R) hacia `auxInExtL` y `auxInExtR`.
   - `TapeCoreKernel.ts:4775–4781` pasa `(auxBusPostL, auxBusPostR, auxInExtL, auxInExtR)` a `this.aux.processSample(...)` (`src/mixer/Aux.ts:46–78`).
   - **Comportamiento crítico verificado:**
     - `processMachineAuxInsert` se ejecuta **sobre el envío dual-mono (`auxLSum, auxRSum`)**, **NO** sobre `AUX IN 1/2` (`auxInExtL, auxInExtR`).
     - En `Aux.ts:69–76`, si `loopbackEnabled === false`, `auxReturnL/R = externalReturnL/R * retScale` — es decir, **la salida procesada por `machine-aux-bus:aux-bus` no retorna a Buses 1–2 salvo que el usuario active `Loopback AUX`**.
5. **Emisión hacia el grafo universal (`SOURCE_IDX_AUX_1`):**
   - `TapeCoreKernel.ts:4849`: `this.routingEngine.emitIndexedSourceSignal(SOURCE_IDX_AUX_1, auxLSum, auxRSum, 'stereo');`.
   - **Discrepancia implícita verificada:** Se etiqueta como `'stereo'` aunque `auxFormat === 'mono'` y `auxLSum === auxRSum`. En `applyCachedConversion()` (`UniversalRoutingEngine.ts:1107–1119`), al recibir `sourceFormat='stereo'` hacia un bus `targetFormat='stereo'` con pan centrado, pasa `inL` e `inR` a ganancia `1.0` (en lugar de `panCos`/`panSin` ≈ `0.707`, una diferencia de **+3.01 dB** respecto a una emisión `'mono'`).
   - Además, se emite `auxLSum, auxRSum` (pre-`processMachineAuxInsert`), no `auxBusPostL, auxBusPostR`.
6. **Diferencia frente al comportamiento histórico documentado:**
   - Históricamente (`Fostex250Config.ts:301–304`, `RomCatalog.ts:1047`), `AUX SEND` es una salida física **mono** (−10 dBV) y `AUX IN 1/2` son dos entradas estéreo/pares de retorno (+20 dBV máx.) con nivel común `RCV 1–2`.
   - En el código, el bus `machine-aux-bus:aux-bus` actúa como inserción estéreo sobre el envío dual-mono antes del conmutador de loopback, no como un par de retornos estéreo insertables en `AUX IN 1/2`.

### 2.3 Categoría 3 — Decisiones de Diseño Reservadas

- Mantener o dividir el vocabulario contractual (`auxFormat` único vs. `auxSendFormat: 'mono'` + `auxReturnBusFormat: 'stereo'`).
- Permitir o bloquear efectos `mono-only` (`mono-chorus`, `mono-tremolo`) en `aux-send-1` de Fostex 250.
- Definir si `TapeCoreKernel.ts:4849` debe seguir emitiendo `SOURCE_IDX_AUX_1` como `'stereo'` o como `'mono'` cuando `auxFormat === 'mono'` (cambia el nivel en ~3 dB en rutas universales activas hacia buses estéreo).
- Definir si `machine-aux-bus:aux-bus` debe seguir interceptando el envío dual-mono (`auxLSum/R`) pre-`Aux.ts` o, en el futuro, ubicarse en el retorno `AUX IN 1/2` o post-loopback.
- Definir si `emitIndexedSourceSignal(SOURCE_IDX_AUX_1, ...)` debe reflejar `auxLSum/R` (pre-insert) o `auxBusPostL/R` (post-insert).
- Confirmación física/esquemática de si la suma de `AUX IN 1/2` hacia Buses 1–2 es exactamente la implementada (ley `pow(level/0.7, 1.5)` es `APPROXIMATION`).

---

## 3. Caso B — YAMAHA MT44 System (1983)

> **Separación arquitectónica estricta:**
> - **Yamaha MT44** (`src/machines/yamahaMt44/Mt44RecorderUnit.ts`, `YamahaMt44Config.ts`): **grabador independiente de 4 pistas** en cassette (`CM270A`, 4.75 cm/s, CrO2 70 µs, bias 85 kHz `VERIFIED`, Dolby B/C `NE652/NE654` `VERIFIED`, 4 `LINE IN` 50 kΩ/−10 dB, 4 `LINE OUT` 2.5 kΩ/−10 dB). Una búsqueda directa en `Mt44RecorderUnit.ts` confirma que **no contiene** `aux`, `echo`, `preamp`, `eq` ni `fader` propios (solo una importación de constante `NOMINAL_0VU_INTERNAL` y parámetros de cabezal/transporte).
> - **Yamaha MM30** (`src/machines/yamahaMt44/Mm30MixerUnit.ts`, `YamahaMm30Config.ts`): **mezclador independiente de 4 canales** con PRE, TONE 10 kHz, faders, envío mono `echoSend` hacia eco BBD interno (`MN3008` + `MN3101` + `NE571N`), entrada estéreo `AUX IN L/R` (−10 dB `VERIFIED`) y EQ gráfico estéreo de 7 bandas.
> - **PB44** (`src/machines/yamahaMt44/Pb44PatchbayUnit.ts`): patchbay pasivo de interconexión entre MM30 y MT44.
> - Cuando `MT44` se acopla al mixer **`MTR 6-4-2`** (`MixerConnectionProfiles.ts:125,128–156`), `MM30` y `PB44` se omiten completamente.

### 3.1 Categoría 1 — Contrato Técnico

| Campo / Declaración | Valor | Ubicación exacta | Unidad real al que pertenece |
|---|---|---|---|
| `RomPhysicalArchitectureDefinition.auxSends` | `1` | `src/machines/rom/RomCatalog.ts:1525` | Sistema combinado `MT44 + MM30` (**propiedad del MM30**, no del grabador MT44) |
| `RomPhysicalArchitectureDefinition.auxReturns` | `1` | `src/machines/rom/RomCatalog.ts:1526` | Sistema combinado `MT44 + MM30` (**propiedad del MM30**, `AUX IN L/R`) |
| `RomPhysicalArchitectureDefinition.auxFormat` | `'mono'` | `src/machines/rom/RomCatalog.ts:1527` | Envío interno `echoSend` mono del MM30 |
| `sendsAndReturnsDescription` | `'Bus interno Echo BBD (Panasonic MN3008 + MN3101 + compansor NE571N) y entrada estéreo AUX IN L/R.'` | `src/machines/rom/RomCatalog.ts:1528` | Mixta: eco BBD mono + `AUX IN L/R` estéreo |
| `YAMAHA_MT44_HARDWARE_CONFIG.busesAndInserts.auxFormat` | `'mono'` | `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:333` | Descriptor del sistema completo MT44+MM30 |
| `YAMAHA_MT44_HARDWARE_CONFIG.controls.auxSendCount` | `1` | `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:350` | Control de envío del sistema |
| `YAMAHA_MT44_MACHINE_BUSES` → `'machine-aux-bus'` | `label: 'MM30 ECHO BBD (MN3008) / AUX IN L-R'`, `channelFormat: 'stereo'` | `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:113–118` | Bus compuesto del **MM30** |
| `machine-aux-bus:aux-bus` (insertion point) | `channelFormat: 'stereo'`, `availableInSignalPath: true`, `physicalHardwareJack: true`, `virtualExternal: false` | `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:253–262` | Inserción estéreo en bus `ECHO / AUX IN` del **MM30** |
| `YAMAHA_MM30_CONFIG.io.auxInNominalDb` | `-10` (`VERIFIED`) | `src/machines/yamahaMt44/YamahaMm30Config.ts:136` | Entrada estéreo `AUX IN` del **MM30** |
| `YAMAHA_MM30_CONFIG.bbdEcho` | `MN3008`, `MN3101`, `NE571N`, `2048` etapas (`VERIFIED`); respuesta medida en banco `null` (`PENDING`) | `src/machines/yamahaMt44/YamahaMm30Config.ts:96–132` | Eco BBD mono interno del **MM30** |
| `Mm30CreativeDspHooks.processMachineAuxInsert` | `(inL: number, inR: number, out: { left: number; right: number }) => void` | `src/machines/yamahaMt44/Mm30MixerUnit.ts:85–86` | Firma estéreo real del hook en **MM30** |
| `isInsertionPointSupportedByMachine('yamaha-mt44', 'machine-aux-bus:aux-bus')` | `true` | `src/routing/UniversalRoutingEngine.ts:5358–5366` | Soporta inserción en modo sistema `MT44+MM30` |

**¿Qué es contradictorio y qué está respaldado?**
- **Ambigüedad semántica / de atribución:**
  1. Igual que en Fostex 250, `auxFormat: 'mono'` y `machine-aux-bus:aux-bus.channelFormat: 'stereo'` mezclan el formato del **envío interno mono (`echoBus`)** con el del **bus compuesto estéreo (`ECHO BBD + AUX IN L/R`)**.
  2. Además, en `RomCatalog.ts:1525–1528` y `YamahaMt44HardwareConfig.ts:290–293,333`, esas capacidades están colgadas bajo el `machineId: 'yamaha-mt44'` porque la ROM modela el sistema fijo `MT44 + MM30 + PB44` como un único paquete, aunque físicamente pertenecen al **MM30**.
- **Respaldado por la implementación:** La firma estéreo de `processMachineAuxInsert` (`Mm30MixerUnit.ts:86`) coincide exactamente con `machine-aux-bus:aux-bus.channelFormat = 'stereo'` (`YamahaMt44HardwareConfig.ts:258`), y la emisión `mono` de `SOURCE_IDX_AUX_1` (`Mm30MixerUnit.ts:1118`) coincide exactamente con `auxFormat: 'mono'`.
- **Consecuencia en `RomEffectCompatibility`:** `validateEffectConnectionForRom('yamaha-mt44', ..., { kind: 'aux-send', auxIndex: 1 })` resuelve a `'stereo'` (`RomEffectCompatibility.ts:160`), admitiendo los 10 FX activos `stereo-only` y 6 legacy `stereo-only`, pero rechazando los 2 legacy `mono-only` (`mono-chorus`, `mono-tremolo`).

**Consumidores por declaración:**
- **`machine-aux-bus:aux-bus` (`'stereo'`):** `RomEffectCompatibility.ts:160`, `UniversalRoutingEngine.ts:725–736,1680,5363`, `YamahaMt44SystemIntegration.test.tsx:1201`.
- **`busesAndInserts.auxFormat` (`'mono'`):** En el sistema MT44, `Mm30MixerUnit` **no** construye instancias de `Channel.ts` (usa su propio motor de canal). Los consumidores compartidos `ChannelStrip244.tsx:418`, `MasterCuePanel244.tsx:195` y `CaseAutomation.ts:970,1231` no aplican `auxPan` ni `auxMode` a `yamaha-mt44` (explicitamente excluido en `CaseAutomation.ts:1286,1292,1300,1307`). Por tanto, en `yamaha-mt44`, `auxFormat: 'mono'` no tiene consumidor DSP directo distinto de documentación/contrato y eventual consulta de compatibilidad si faltara `auxPoint`.

### 3.2 Categoría 2 — Implementación Existente

1. **Envío mono interno `echoBus` en `Mm30MixerUnit`:**
   - Inicializado como escalar mono `let echoBus = 0;` (`Mm30MixerUnit.ts:928`).
   - Cada canal activo suma su envío **post-fader** mono: `echoBus += postFader * this.smoothedEchoSends[i];` (`Mm30MixerUnit.ts:1083`).
   - Si el canal está silenciado (`muteGain <= 1e-6 && ch.mute`), omite la suma (`:1009–1016`).
2. **Emisión explícita `mono` hacia `UniversalRoutingEngine`:**
   - `Mm30MixerUnit.ts:1118`: `creativeHooks?.emitSourceSignal?.(SOURCE_IDX_AUX_1, echoBus, echoBus, 'mono');`.
   - En `applyCachedConversion()` (`UniversalRoutingEngine.ts:1081–1095`), al ser `sourceFormat === 'mono'` y `targetFormat === 'stereo'` con `conversionMode === 'auto'`, aplica `panCos` y `panSin` (paneo de potencia constante explícito). **Comportamiento distinto al de `TapeCoreKernel.ts:4849` (Fostex 250).**
3. **Eco BBD interno + entrada estéreo `AUX IN L/R`:**
   - `YamahaMt44System.ts:755–756` inyecta `auxInL` y `auxInR` (externos estéreo) en `mm30Input`.
   - `Mm30MixerUnit.ts:1121–1127`:
     - `auxInRawL = auxInL * auxGain`, `auxInRawR = auxInR * auxGain`.
     - `echoWet = this.bbdEcho.processSample(echoBus)` (mono).
     - `auxSumL = auxInRawL + echoWet; auxSumR = auxInRawR + echoWet;` (suma explícita dual-mono de `echoWet` sobre el par estéreo `AUX IN L/R`).
4. **Inserción estéreo `processMachineAuxInsert`:**
   - `Mm30MixerUnit.ts:1128–1132` llama `creativeHooks.processMachineAuxInsert(auxSumL, auxSumR, this.auxInsertScratch)` **después** de sumar `AUX IN L/R` y `echoWet`.
   - `busL += auxSumL; busR += auxSumR;` (`:1134–1135`).
   - La ruta limpia de grabación (`cleanBusL/R`) suma `auxInRawL + echoWet` / `auxInRawR + echoWet` **sin** el inserto `machine-aux-bus:aux-bus` (`:1136–1137`).
5. **Cola offline:**
   - `AudioEngineOfflineMixdownService.ts:350–367`: añade `2.5 s` de cola **solo si** `mm30.echo.enabled && mm30.echo.level > 0.01`, y **no** lo añade cuando `MT44` usa `MTR 6-4-2`.
6. **Diferencia frente a `Fostex 250`:**
   - En `MM30`, `machine-aux-bus:aux-bus` procesa `AUX IN L/R + echoWet` (genuinamente estéreo si hay señal en `AUX IN L/R`), y `SOURCE_IDX_AUX_1` se emite como `'mono'`.
   - En `Fostex 250`, `machine-aux-bus:aux-bus` procesa `auxLSum/R` (dual-mono, pre-`AUX IN 1/2`), y `SOURCE_IDX_AUX_1` se emite como `'stereo'`.

### 3.3 Categoría 3 — Decisiones de Diseño Reservadas

- Mantener la ROM `yamaha-mt44` describiendo el conjunto fijo `MT44 + MM30 + PB44` con nota explícita de pertenencia al MM30, o separar formalmente metadatos de grabador vs. mixer en el contrato `RomPhysicalArchitectureDefinition`.
- Definir si `auxFormat` debe dividirse en formato de envío (`'mono'`) y formato de bus/retorno (`'stereo'`).
- Definir si `aux-send-1` debe seguir bloqueando efectos `mono-only` (`mono-chorus`, `mono-tremolo`) o habilitar un adaptador explícito mono→estéreo para el envío `echoBus`.
- Decidir si debe unificarse la ley de emisión de `SOURCE_IDX_AUX_1` entre `Mm30MixerUnit.ts:1118` (`'mono'`) y `TapeCoreKernel.ts:4849` (`'stereo'`), dado que cambia en ~3 dB las rutas hacia buses estéreo.
- Verificar en banco la curva real del eco BBD (`MN3008 + MN3101 + NE571N`), actualmente `PENDING` (`YamahaMm30Config.ts:127–131`).

---

## 4. Caso C — Clarion XD-5500 + XA-5500 (1983)

### 4.1 Categoría 1 — Contrato Técnico

| Campo / Declaración | Valor | Ubicación exacta | Alcance semántico |
|---|---|---|---|
| `RomPhysicalArchitectureDefinition.auxSends` | `1` | `src/machines/rom/RomCatalog.ts:1778` | Declaración de existencia de envío |
| `RomPhysicalArchitectureDefinition.auxReturns` | `1` | `src/machines/rom/RomCatalog.ts:1779` | Declaración de existencia de retorno |
| `RomPhysicalArchitectureDefinition.auxFormat` | `'stereo'` | `src/machines/rom/RomCatalog.ts:1780` | Formato declarado del bus |
| `sendsAndReturnsDescription` | `'Lazo XD Send / Echo analógico integrado (Nota: aux-bus insertion point está marcado availableInSignalPath: false).'` | `src/machines/rom/RomCatalog.ts:1781` | Nota explícita reconociendo la desconexión |
| `CLARION_5500_CAPABILITIES.signalArchitecture.auxSends / auxReturns` | `1 / 1` | `src/machines/clarion5500/Clarion5500HardwareConfig.ts:240–241` | Capacidad declarativa |
| `CLARION_5500_HARDWARE_CONFIG.busesAndInserts.auxFormat` | `'stereo'` | `src/machines/clarion5500/Clarion5500HardwareConfig.ts:279` | Formato declarado |
| `CLARION_5500_HARDWARE_CONFIG.controls.auxSendCount` | `1` | `src/machines/clarion5500/Clarion5500HardwareConfig.ts:297` | Conteo de control |
| `CLARION_5500_MACHINE_BUSES` → `'machine-aux-bus'` | `label: 'XA-5500 ECHO / XD SEND / RHYTHM BUS'`, `channelFormat: 'stereo'`, `physicalHardwareBus: true` | `src/machines/clarion5500/Clarion5500HardwareConfig.ts:100–105` | Bus declarado (no expuesto) |
| `machine-aux-bus:aux-bus` (insertion point) | `channelFormat: 'stereo'`, **`availableInSignalPath: false`**, **`physicalHardwareJack: true`**, `virtualExternal: false` | `src/machines/clarion5500/Clarion5500HardwareConfig.ts:201–211` | **No conectado en el motor de inserciones** |
| `isInsertionPointSupportedByMachine('clarion-5500', 'machine-aux-bus:aux-bus')` | **`false`** | `src/routing/UniversalRoutingEngine.ts:5346–5356` | Bloqueo duro en motor/latencia |
| `validateEffectConnectionForRom('clarion-5500', ..., { kind: 'aux-send', auxIndex: 1 })` | **`compatible: false`** (para **todos** los 57 FX activos y 16 legacy) | `src/routing/RomEffectCompatibility.ts:162–166` | Rechazo por `availableInSignalPath: false` |
| Nodo grafo `'machine-aux-send'` | **Presente incondicionalmente** en `UniversalRoutingEngine` y `RoutingGraphValidator` | `src/routing/UniversalRoutingEngine.ts:400–425,738–745`; `src/routing/RoutingGraphValidator.ts:22–28` | Nodo fantasma sin señal emitida en Clarion |

**¿Qué representa exactamente `auxSends = 1`?**
No representa un envío AUX externo libre cableado a `UniversalRoutingEngine`. Representa una **capacidad declarativa / resumen histórico** del sistema `XD-5500 + XA-5500`, que incluye:
- el interruptor por canal `effectAssign` del `XA-5500` hacia su unidad interna de eco analógico, y
- el lazo interno `XD-5500 Send → XA-5500 Echo` (`xdSendLoopToXaEcho`).

**¿Qué significa `availableInSignalPath = false` en la arquitectura actual?**
Significa que el punto `machine-aux-bus:aux-bus`:
- **NO** está cableado en `Clarion5500System` ni en `ClarionXa5500MixerUnit` (ningún archivo en `src/machines/clarion5500/` ni `src/ui/clarion5500/` referencia `processMachineAuxInsert`, `machine-aux-bus`, `aux-bus` ni `SOURCE_IDX_AUX_1`).
- **NO** se agrega como nodo `insert-point` en `UniversalRoutingEngine.ts:725–726` ni en `RoutingGraphValidator.ts:39–41`.
- **NO** acumula latencia PDC (verificado por test existente `src/tests/engine/YamahaMt44AndClarion5500LatencyCoherence.test.ts:1338–1375`, línea `:1348`).
- En síntesis: **está intencionalmente deshabilitado / no representado en el grafo de inserciones externas**, pero no es un bug accidental ni un crash.

**Todos los consumidores que dependen de `auxSends = 1` vs `availableInSignalPath = false`:**
- **Consumen `auxSends = 1` (ignoran `availableInSignalPath`):**
  1. `RomCatalog.ts:1778,1828`: asigna `BASE_COMMON_EFFECTS_FULL_ROUTING` (10 efectos, incluidos `boss-dm2` y `boss-rv3`) en lugar de `BASE_COMMON_EFFECTS_NO_AUX` (8 efectos, usado en `fostex-x15` y `cutec-mr402`).
  2. `UniversalModuleRegistry.ts:312–333`: permite módulos cuya restricción sea `minAuxSends >= 1`.
  3. `CaseAutomation.ts:1125,1389`: `resolveSignalArchitecture(hardwareConfig).auxSends > 0` evalúa `true`, por lo que expone y acepta automatización sobre buses `category === 'auxiliary'`.
  4. `CompatibilityLabPanel.tsx:172`: muestra `1 / 1` en `AUX SENDS / RET`.
  5. `UniversalModulesManagerDialog.tsx:192–196,289`: muestra `1 Aux Send`.
  6. `RomEffectCompatibility.ts:127,142,228`: deja pasar los filtros `auxSends <= 0` y `auxIndex > phys.auxSends`, y recién falla en `:162–166` al leer `auxPoint.availableInSignalPath`.
- **Consumen `availableInSignalPath = false`:**
  1. `RomEffectCompatibility.ts:162–166` (rechaza `aux-send-1`).
  2. `UniversalRoutingEngine.ts:726` (omite el punto `machine-aux-bus:aux-bus` del grafo).
  3. `RoutingGraphValidator.ts:40,138` (rechaza conexiones `insert` hacia `machine-aux-bus:aux-bus`).
  4. `UniversalRoutingEngine.ts:5346–5356` (`isInsertionPointSupportedByMachine` devuelve `false` explícitamente).
  5. `YamahaMt44AndClarion5500LatencyCoherence.test.ts:1348` (afirma que debe ser `false`).

### 4.2 Categoría 2 — Implementación Existente

En `src/machines/clarion5500/` existen **dos caminos mono internos hacia el eco integrado** y **un selector de entrada `aux` por canal**, todos independientes de `machine-aux-bus:aux-bus`:

1. **Envío de canal XA-5500 hacia Eco interno (mono):**
   - Cada canal tiene un booleano `effectAssign` (`Clarion5500Types.ts:53`, no un control continuo).
   - `ClarionXa5500MixerUnit.ts:824–826`: si `st.effectAssign` está activo, suma `postFaderPostInsert * 0.72` en el acumulador escalar mono `echoSendSum`.
2. **Lazo `XD-5500 Send → XA-5500 Echo` (mono, retardo de 1 muestra):**
   - `ClarionXd5500RecorderUnit.ts:901–907,945`: las pistas en modo `'send'` se suman al escalar mono `sendBusOut`.
   - `Clarion5500System.ts:373,918–920,1025`: por defecto `interconnect.xdSendLoopToXaEcho = true`, copiando `prevXdSendBus` a `xaInputScratch.xdSendBusIn`.
   - `ClarionXa5500MixerUnit.ts:674`: `let echoSendSum = input.xdSendBusIn;`.
3. **Eco analógico integrado XA-5500 (mono procesado, retornado dual-mono):**
   - `ClarionXa5500EchoUnit.ts:150`: `public processSample(inputMono: number): number` — **DSP estrictamente mono**.
   - `ClarionXa5500MixerUnit.ts:842–846`: `const echoWet = this.echoUnit.processSample(echoSendSum);` y suma `echoWet` por igual en `rawBusL` y `rawBusR` (junto con `rhythmOut`).
   - En offline (`AudioEngineOfflineMixdownService.ts:343–349`), la cola se calcula únicamente a partir de `clarion.xa5500.echo` (`mode`, `delayMs`, `repeat`, `level`).
4. **Entrada por canal `inputSource === 'aux'` en XA-5500:**
   - `ClarionXa5500MixerUnit.ts:715–729`: si `xdMixOutToXaAux` es `true`, rutea `xdMixOutL` (CH1), `xdMixOutR` (CH2) o `(L+R)*0.5` (CH3–4); si es `false` (default en `Clarion5500System.ts:372`), usa `extLineIn[i]`.
5. **Ausencia de conexión con `UniversalRoutingEngine` para AUX:**
   - `Clarion5500System.ts` y `ClarionXa5500MixerUnit.ts` **nunca** llaman a `processMachineAuxInsert` ni a `emitSourceSignal(SOURCE_IDX_AUX_1, ...)`.
   - Solo ejecutan los puntos `ch-*:post-preamp`, `ch-*:post-eq` y `master:master-bus` (más los envíos universales por canal y los retornos FX A/B en Master, `ClarionXa5500MixerUnit.ts:862–875`).
   - Si el usuario crea una conexión desde `'machine-aux-send'` en el grafo universal en Clarion, **no recibirá señal alguna** (nodo fuente registrado sin productor).

**Contradicción adicional en contrato Clarion:**
- `Clarion5500HardwareConfig.ts:279` y `RomCatalog.ts:1780` declaran `auxFormat: 'stereo'`, mientras que la única implementación de envío/eco existente (`echoSendSum`, `sendBusOut`, `ClarionXa5500EchoUnit.processSample`) es **mono** (con suma dual-mono al bus estéreo master).
- `Clarion5500HardwareConfig.ts:209` marca `physicalHardwareJack: true` en `machine-aux-bus:aux-bus` aunque el lazo descrito es interno (`Echo analógico XA-5500` + `XD Send Loop`); además, no debe confundirse con la existencia o no de jack externo verificable en manual de servicio primario (ver Categoría 3).

### 4.3 Categoría 3 — Decisiones de Diseño Reservadas

- Decidir si `XD Send / XA Echo` debe permanecer como **lazo interno cerrado** (`availableInSignalPath: false`, documentando `auxSends: 1` como interno/no insertable) o si se desea en una etapa futura exponer `machine-aux-bus:aux-bus` al grafo universal. *(La existencia histórica de un envío/eco interno no obliga a habilitarlo virtualmente como inserción externa.)*
- Decidir si, al mantenerse cerrado, `Clarion` debe conservar `BASE_COMMON_EFFECTS_FULL_ROUTING` (10 FX) o alinearse con `aux` no externo, y si `UniversalModuleRegistry` / `CaseAutomation` deben exigir `aux-bus` disponible en ruta o bastarse con `auxSends > 0`.
- Decidir si `auxFormat` de Clarion debe reflejar el lazo interno `'mono'` o mantenerse `'stereo'` (si se planea un bus compuesto futuro).
- Confirmar mediante manual de servicio primario / revisión física de `XA-5500` y `XD-5500` si existen jacks físicos externos `SEND/RETURN` separados o solo interconexión RCA entre módulos (`physicalHardwareJack: true` hoy no distingue ambos casos).
- Decidir si el nodo fantasma `'machine-aux-send'` en `UniversalRoutingEngine.ts:738–745` y `RoutingGraphValidator.ts:22–28` debe condicionarse a máquinas que realmente emitan `SOURCE_IDX_AUX_1`.

---

## 5. Matrices de Evidencia

### 5.1 Matriz — FOSTEX 250 (1981)

| Aspecto | Declaración física | Declaración del contrato virtual | Implementación efectiva | Archivos y líneas de evidencia | Estado de verificación | Discrepancia | Consecuencia técnica | Decisión pendiente del usuario |
|---|---|---|---|---|---|---|---|---|
| Conteo envío/retorno | 1 envío AUX mono post-fader + 2 retornos `AUX IN` (`RCV 1–2`) | `auxSends: 1`, `auxReturns: 2`, `auxSendCount: 1`, `hasDualAuxIn: true` | 1 knob `AUX BUSS` post-fader por canal + 2 knobs `AUX IN 1/2` + `RCV 1–2` | `RomCatalog.ts:1044–1047`; `Fostex250Config.ts:529–530,597,605`; `ChannelStrip244.tsx:1531–1552`; `MasterCuePanel244.tsx:497–546` | `VERIFIED` | Ninguna | Coherente en UI y conteo | Ninguna |
| Formato de envío vs. bus | Envío mono; retorno estéreo `AUX IN 1/2` | `auxFormat: 'mono'` vs. `machine-aux-bus` `'stereo'` y `aux-bus` `'stereo'` | `Channel.ts` duplica mono→dual-mono (`auxL = auxR = auxAmp`). `RomEffectCompatibility` usa `'stereo'` por precedencia | `RomCatalog.ts:1046`; `Fostex250Config.ts:349,497,580`; `Channel.ts:676–678`; `RomEffectCompatibility.ts:160` | `VERIFIED` | **Confirmada (sobrecarga semántica de contrato)** | `aux-send-1` acepta 10 activos + 6 legacy `stereo-only` y rechaza 2 legacy `mono-only` (`mono-chorus`, `mono-tremolo`) | Separar `auxSendFormat` vs. `auxReturnBusFormat` y política para `mono-only` |
| Ubicación de `machine-aux-bus:aux-bus` | Lazo envío → `AUX IN 1/2` | `location: 'aux-bus'`, `availableInSignalPath: true`, `physicalHardwareJack: true` | `processMachineAuxInsert` corre sobre `auxLSum/R` **antes** de `Aux.processSample`, sin procesar `AUX IN 1/2`; si `loopback=false`, se descarta del retorno | `Fostex250Config.ts:492–501`; `TapeCoreKernel.ts:4769–4805`; `Aux.ts:69–76` | `VERIFIED` | **Confirmada (diferencia contrato/descripción vs. ruta DSP)** | Un insert en `aux-bus` no afecta señales externas entrando por `AUX IN 1/2` y no suena sin loopback ON | Decidir si se mantiene pre-loopback o se rediseña |
| Emisión `SOURCE_IDX_AUX_1` | Envío mono | Nodo `'machine-aux-send'` hardcodeado `'stereo'` | `TapeCoreKernel` emite `(auxLSum, auxRSum, 'stereo')` pre-insert; `applyCachedConversion` no aplica `panCos/panSin` | `TapeCoreKernel.ts:4849`; `UniversalRoutingEngine.ts:738–745,1107–1119` | `VERIFIED` | **Confirmada (inconsistencia de formato/nivel con MM30)** | +3.01 dB frente a emisión `'mono'` hacia bus estéreo; omite el insert de `aux-bus` | Unificar o no a `'mono'` y post-insert |
| Ley de ganancia `RCV 1–2` / `AUX IN 1/2` | Nominal −10 dBV, máx +20 dBV (`VERIFIED`) | `levels.maxAuxInDbv = 20` | Curva `Math.pow(level / 0.7, 1.5)` | `Fostex250Config.ts:301,304`; `TapeCoreKernel.ts:4753–4756`; `Aux.ts:25–26,64–65` | `APPROXIMATION` (curva) / `VERIFIED` (niveles) | Aparente (no documentada en banco) | Curva de potenciómetro aproximada | Medición física si se requiere precisión |

### 5.2 Matriz — YAMAHA MT44 System (1983)

| Aspecto | Declaración física | Declaración del contrato virtual | Implementación efectiva | Archivos y líneas de evidencia | Estado de verificación | Discrepancia | Consecuencia técnica | Decisión pendiente del usuario |
|---|---|---|---|---|---|---|---|---|
| Propiedad del AUX (MT44 vs. MM30) | **MT44:** solo grabador 4 pistas (sin AUX/PRE/EQ/faders). **MM30:** mixer 4 ch con eco BBD y `AUX IN L/R` | ROM `'yamaha-mt44'` engloba `MT44+MM30+PB44` con `auxSends: 1, auxReturns: 1` | `Mt44RecorderUnit` no tiene AUX ni mixer; `Mm30MixerUnit` implementa `echoSend`, BBD y `AUX IN L/R`. Con `MTR 6-4-2`, `MM30/PB44` se omiten | `Mt44RecorderUnit.ts` (grep negativo); `YamahaMt44System.ts:197–204`; `MixerConnectionProfiles.ts:125,151`; `RomCatalog.ts:1525–1528` | `VERIFIED` | **Aparente (acoplamiento de nomenclatura del sistema en ROM)** | Riesgo documental de atribuir capacidades del MM30 al MT44 aislado | Mantener ROM combinada con nota explícita o desglosar metadatos |
| Formato de envío vs. bus | **MM30:** envío mono `echoSend` al BBD `MN3008` + entrada estéreo `AUX IN L/R` (−10 dB) | `auxFormat: 'mono'` vs. `machine-aux-bus` `'stereo'` y `aux-bus` `'stereo'` | `echoBus` es mono escalar; `processMachineAuxInsert` es estéreo sobre `auxInRawL/R + echoWet`; `RomEffectCompatibility` usa `'stereo'` | `RomCatalog.ts:1527–1528`; `YamahaMt44HardwareConfig.ts:113–118,253–262,333`; `YamahaMm30Config.ts:136`; `Mm30MixerUnit.ts:85–86,928,1083,1126–1132` | `VERIFIED` | **Confirmada (sobrecarga semántica de `auxFormat` único)** | `aux-send-1` acepta 10 activos + 6 legacy `stereo-only` y rechaza 2 legacy `mono-only` | Separar formato de envío vs. bus/retorno; política para `mono-only` |
| Emisión `SOURCE_IDX_AUX_1` | Envío mono `echoSend` (**MM30**) | Nodo `'machine-aux-send'` hardcodeado `'stereo'` | `Mm30MixerUnit` emite `(echoBus, echoBus, 'mono')`; `applyCachedConversion` aplica `panCos/panSin` explícito | `Mm30MixerUnit.ts:1118`; `UniversalRoutingEngine.ts:738–745,1081–1095` | `VERIFIED` | **Aparente (coherente en DSP, distinto del nodo genérico `'stereo'` y de Fostex 250)** | Nivel distinto (~−3.01 dB) vs. Fostex 250 hacia buses estéreo universales | Decidir si se unifica la convención con `TapeCoreKernel` |
| Respuesta eléctrica eco BBD | `MN3008` + `MN3101` + `NE571N` (2048 etapas) | `YAMAHA_MM30_CONFIG.bbdEcho` | `this.bbdEcho.processSample(echoBus)` (mono sumado a L/R) | `YamahaMm30Config.ts:96–132`; `Mm30MixerUnit.ts:1124–1127` | `VERIFIED` (ICs) / `PENDING` (curva en banco) | No es discrepancia de contrato | Curva real en banco sin confirmar | Medición física en chasis MM30 original |
| Cola offline del eco MM30 | Eco BBD mono | No aplica al grabador MT44 | Añade `2.5 s` si `mm30.echo.enabled && level > 0.01` y no usa `MTR 6-4-2` | `AudioEngineOfflineMixdownService.ts:350–367` | `APPROXIMATION` | Ninguna con contrato AUX | Omite cola correctamente con `MTR 6-4-2` | Ninguna |

### 5.3 Matriz — Clarion XD-5500 + XA-5500 (1983)

| Aspecto | Declaración física | Declaración del contrato virtual | Implementación efectiva | Archivos y líneas de evidencia | Estado de verificación | Discrepancia | Consecuencia técnica | Decisión pendiente del usuario |
|---|---|---|---|---|---|---|---|---|
| Disponibilidad `aux-send-1` / `aux-bus` | Lazo interno `XD Send → XA Echo` + switch `effectAssign` + entrada `aux` por canal | `auxSends: 1, auxReturns: 1, auxSendCount: 1`, pero `availableInSignalPath: false` | **No conectado** a `processMachineAuxInsert` ni a `SOURCE_IDX_AUX_1`; `isInsertionPointSupportedByMachine` devuelve `false` | `RomCatalog.ts:1778–1781`; `Clarion5500HardwareConfig.ts:201–211,240–241,279,297`; `UniversalRoutingEngine.ts:5346–5356`; `RomEffectCompatibility.ts:162–166` | `VERIFIED` (en código) / `PENDING` (jacks externos en manual primario) | **Confirmada (contradicción contractual entre `auxSends: 1` y `availableInSignalPath: false`)** | Los 57 FX activos y 16 legacy son rechazados en `aux-send-1`; 5 consumidores de UI/módulos/automatización siguen tratando `auxSends = 1` como activo | Mantener como lazo interno cerrado (ajustando contrato/consumidores) o planificar exposición DSP externa |
| Formato `auxFormat` | Eco interno **mono**; `XD Send` **mono**; `inputSource: 'aux'` conmuta L/R o `extLineIn[i]` | `auxFormat: 'stereo'`, `machine-aux-bus` `'stereo'` | `echoSendSum`, `sendBusOut` y `ClarionXa5500EchoUnit.processSample` son **mono** (retornados dual-mono a `rawBusL/R`) | `Clarion5500HardwareConfig.ts:100–105,207,279`; `RomCatalog.ts:1780`; `ClarionXd5500RecorderUnit.ts:901–907,945`; `ClarionXa5500MixerUnit.ts:674,824–826,842–846`; `ClarionXa5500EchoUnit.ts:150` | `VERIFIED` | **Confirmada (`stereo` declarado vs. eco/send mono real)** | Si se llegara a exponer `aux-bus` como estéreo sin revisar, contradiría la naturaleza mono del eco interno | Alinear `auxFormat` según decisión sobre el lazo interno |
| `physicalHardwareJack` | No verificado en manual de servicio si hay jack externo `SEND/RETURN` independiente | `physicalHardwareJack: true` en `machine-aux-bus:aux-bus` | Interconexión simulada en memoria (`interconnect.xdSendLoopToXaEcho`) | `Clarion5500HardwareConfig.ts:209`; `Clarion5500System.ts:373,918–920` | `PENDING` (hardware) / `VERIFIED` (en código) | **Confirmada (marcado como jack físico estando deshabilitado y sin confirmar)** | Potencial confusión entre jack físico y bus interno | Verificación documental primaria de XA-5500/XD-5500 |
| Nodo grafo `'machine-aux-send'` | Sin emisor universal en Clarion | Siempre presente en `buildKnownNodeIds` y conexiones por defecto | `Clarion5500System` nunca llama `emitSourceSignal(SOURCE_IDX_AUX_1, ...)` | `UniversalRoutingEngine.ts:400–425,738–745`; `RoutingGraphValidator.ts:22–28`; grep negativo en `src/machines/clarion5500/` | `VERIFIED` | **Confirmada (nodo fuente sin productor)** | Una ruta universal desde `machine-aux-send` en Clarion quedaría silenciosa | Condicionar registro del nodo a máquinas con productor real |
| Consumidores de `auxSends = 1` | N/A (software) | `auxSends = 1` | `RomCatalog` asigna 10 FX base; `UniversalModuleRegistry` permite `minAuxSends=1`; `CaseAutomation` expone buses `auxiliary`; UI muestra `1 / 1` y `1 Aux Send` | `RomCatalog.ts:1778,1828`; `UniversalModuleRegistry.ts:312–333`; `CaseAutomation.ts:1125,1389`; `CompatibilityLabPanel.tsx:172`; `UniversalModulesManagerDialog.tsx:192–196,289` | `VERIFIED` | **Confirmada (desalineación con `availableInSignalPath: false`)** | Inconsistencia de UX/validación entre pantallas y `RomEffectCompatibility` | Decidir si dichos consumidores deben consultar disponibilidad real de `aux-bus` |
| Prueba de regresión existente | N/A (software) | `machine-aux-bus:aux-bus` no soportado | Test exige `expect(isInsertionPointSupportedByMachine('clarion-5500', 'machine-aux-bus:aux-bus')).toBe(false)` | `YamahaMt44AndClarion5500LatencyCoherence.test.ts:1348` | `VERIFIED` | Ninguna (refuerza estado actual) | Cualquier cambio que habilite `aux-bus` romperá intencionalmente este test | Preservar salvo aprobación expresa de exposición DSP |

---

## 6. Propuesta de Remediación (NO implementada)

### 6.1 FOSTEX 250

1. **Correcciones de contrato sin alterar el comportamiento del envío (independientes):**
   - Documentar explícitamente (o añadir campos opcionales aditivos, p. ej., `auxSendFormat?: 'mono' | 'stereo'` y `auxReturnBusFormat?: 'mono' | 'stereo'`) en `RomTypes.ts`, `RomCatalog.ts` y `Fostex250Config.ts`, preservando `auxFormat` para no romper consumidores existentes.
   - Precisar en `signalPositionDescription` de `Fostex250Config.ts:496` que el punto de inserción actual opera sobre la suma de envíos dual-mono previa a `Aux.processSample`, no sobre las entradas externas `AUX IN 1/2`.
   - *Archivos:* `src/machines/rom/RomTypes.ts`, `src/machines/rom/RomCatalog.ts`, `src/machines/fostex250/Fostex250Config.ts`.
   - *Riesgo de regresión:* Muy bajo (aditivo/documental). *Efectos en otros modelos:* Ninguno si los campos son opcionales.
   - *Pruebas necesarias:* Tests de `Stage4RomsArchitecture.test.ts` verificando que `validateEffectConnectionForRom` mantiene compatibilidad esperada.

2. **Correcciones que requieren modificar implementación:**
   - Alinear la emisión `emitIndexedSourceSignal(SOURCE_IDX_AUX_1, ...)` en `TapeCoreKernel.ts:4849` con `auxFormat` (si se decide emitir `'mono'` en Fostex 250 y TEAC 144) y/o emitir `auxBusPostL/R` en lugar de `auxLSum/R`.
   - *Archivos:* `src/dsp/tape/TapeCoreKernel.ts`.
   - *Riesgo de regresión:* Medio — **afecta también a `TEAC 144`** (comparte `TapeCoreKernel` y tiene `auxFormat: 'mono'`), cambiando el nivel en ~3 dB en rutas hacia buses estéreo.
   - *Pruebas necesarias:* `Teac144Dsp.test.ts`, `Fostex250Dsp.test.ts`, pruebas de `UniversalRoutingEngine`.

3. **Adaptaciones de routing que necesitan decisión expresa del usuario:**
   - Mover `processMachineAuxInsert` para abarcar `AUX IN 1/2` o post-loopback.
   - Permitir FX `mono-only` (`mono-chorus`, `mono-tremolo`) en `aux-send-1` de Fostex 250 (`RomEffectCompatibility.ts`).

4. **Datos que requieren documentación histórica o pruebas físicas adicionales:**
   - Curva eléctrica real de los controles `AUX IN 1/2` y `RCV 1–2` y comportamiento en hardware al sumar retornos estéreo hacia Buses 1–2.

### 6.2 YAMAHA MT44 System (MT44 grabador vs. MM30 mixer)

1. **Correcciones de contrato sin alterar el comportamiento del envío (independientes):**
   - Aclarar explícitamente en `RomCatalog.ts:1525–1528` y `YamahaMt44HardwareConfig.ts:290–294,333` que `auxSends`, `auxReturns`, `echoSend`, el eco BBD `MN3008` y `AUX IN L/R` pertenecen al **mezclador MM30**, no al grabador MT44 aislado (omitidos cuando se acopla `MTR 6-4-2`).
   - Adoptar los mismos campos aditivos opcionales (`auxSendFormat: 'mono'`, `auxReturnBusFormat: 'stereo'`) si se aprueban para Fostex 250.
   - *Archivos:* `src/machines/rom/RomCatalog.ts`, `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts` (sin tocar `Mt44RecorderUnit.ts` ni `Mm30MixerUnit.ts`).
   - *Riesgo de regresión:* Muy bajo. *Efectos en otros modelos:* Ninguno.
   - *Pruebas necesarias:* `YamahaMt44SystemIntegration.test.tsx`, `Stage4RomsArchitecture.test.ts`.

2. **Correcciones que requieren modificar implementación:**
   - Ninguna urgente: `Mm30MixerUnit` ya es internamente coherente (`echoBus` mono emitido como `'mono'`, `processMachineAuxInsert` estéreo sobre `AUX IN L/R + echoWet`).

3. **Adaptaciones de routing que necesitan decisión expresa del usuario:**
   - Política para efectos `mono-only` en `aux-send-1` (`RomEffectCompatibility.ts`).
   - Unificación opcional de la convención `'mono'` vs `'stereo'` de `SOURCE_IDX_AUX_1` respecto a `TapeCoreKernel` (no tocar sin aprobar impacto en Fostex 250 / TEAC 144).

4. **Datos que requieren documentación histórica o pruebas físicas adicionales:**
   - Curva medida en banco del eco BBD `MN3008 + MN3101 + NE571N` (`YamahaMm30Config.ts:127–131`, `PENDING`).
   - Calibración eléctrica `mt-lvl-trim` cuando MT44 opera con `MTR 6-4-2` (`PENDING`, fuera del alcance AUX de MM30).

### 6.3 Clarion XD-5500 + XA-5500

1. **Correcciones de contrato sin alterar el comportamiento del envío (independientes):**
   - Alinear la descripción y metadatos contractuales en `RomCatalog.ts:1778–1781` y `Clarion5500HardwareConfig.ts:201–211,279`:
     - Explicitar que `auxSends: 1` es el lazo interno cerrado `XD Send / XA Echo` (mono) **no expuesto** a inserciones externas de `UniversalRoutingEngine`.
     - Revisar si `auxFormat` debe seguir `'stereo'` o corregirse a `'mono'` para reflejar la topología real del eco/send interno.
     - Revisar la bandera `physicalHardwareJack: true` en `machine-aux-bus:aux-bus` una vez verificada en manual primario.
   - *Archivos:* `src/machines/rom/RomCatalog.ts`, `src/machines/clarion5500/Clarion5500HardwareConfig.ts`.
   - *Riesgo de regresión:* Bajo si se preserva `availableInSignalPath: false` y `auxSends` según decisión del usuario. *Efectos en otros modelos:* Ninguno.
   - *Pruebas necesarias:* `Stage4RomsArchitecture.test.ts`, `YamahaMt44AndClarion5500LatencyCoherence.test.ts:1338–1375`.

2. **Correcciones que requieren modificar implementación:**
   - *(Dependen de la decisión de diseño del usuario en el punto 3)*:
     - **Si se mantiene cerrado:** hacer que `UniversalModuleRegistry.ts`, `CaseAutomation.ts`, `CompatibilityLabPanel.tsx`, `UniversalModulesManagerDialog.tsx` y `UniversalRoutingEngine.ts:738–745` / `RoutingGraphValidator.ts:22–28` distingan entre `auxSends` interno cerrado y bus AUX disponible en ruta (`availableInSignalPath`).
     - **Si se decide exponerlo externamente:** implementar `processMachineAuxInsert` / `emitSourceSignal(SOURCE_IDX_AUX_1, ...)` en `ClarionXa5500MixerUnit` y `Clarion5500System`, actualizar `isInsertionPointSupportedByMachine`, PDC y el test `YamahaMt44AndClarion5500LatencyCoherence.test.ts:1348`.
   - *Riesgo de regresión:* Bajo-medio en el primer caso (UI/validación); **Alto** en el segundo (DSP, PDC, automatización y tests existentes de Clarion).

3. **Adaptaciones de routing que necesitan decisión expresa del usuario:**
   - Elegir entre: (a) mantener `XD Send / XA Echo` como lazo interno cerrado (`availableInSignalPath: false`), o (b) exponerlo como bus AUX externo en `UniversalRoutingEngine`.
   - Decidir si Clarion conserva `BASE_COMMON_EFFECTS_FULL_ROUTING` (10 efectos) en `RomCatalog.ts:1828`.
   - Decidir si `'machine-aux-send'` se oculta/invalida en grafos de máquinas sin productor `SOURCE_IDX_AUX_1` (incluye `clarion-5500`, `fostex-x15`, `cutec-mr402`).

4. **Datos que requieren documentación histórica o pruebas físicas adicionales:**
   - Confirmación en manual de servicio primario de `XA-5500` y `XD-5500` (1983) sobre existencia real de jacks externos `SEND/RETURN` vs. solo enlace interno RCA `XD Send → XA Echo`.
   - Parámetros eléctricos OEM del eco analógico y de la etapa de entrada `inputSource: 'aux'` (actualmente `APPROXIMATION` / `PENDING` en `Clarion5500Config.ts`).

### 6.4 Dependencias entre propuestas

- **Pueden hacerse de forma independiente (sin alterar audio ni routing):** todas las aclaraciones documentales/aditivas de contrato (sección 1 de cada equipo), tras aprobación de vocabulario del usuario.
- **Dependen de decisión de diseño expresa antes de tocar código:**
  - Cambio de emisión `SOURCE_IDX_AUX_1` en `TapeCoreKernel.ts:4849` (impacta Fostex 250 y TEAC 144).
  - Reubicación de `processMachineAuxInsert` en Fostex 250.
  - Política de compatibilidad para FX `mono-only` (`mono-chorus`, `mono-tremolo`).
  - Exposición vs. cierre definitivo de `machine-aux-bus:aux-bus` en Clarion y ajuste de los 5 consumidores de `auxSends` + nodo `'machine-aux-send'`.

---

## 7. Nota de Cierre y Alcance Preservado

- Esta auditoría distingue con evidencia estática qué está **mal declarado o sobrecargado semánticamente** (`auxFormat` único, `auxSends: 1` sin distinguir bus interno cerrado, `physicalHardwareJack: true` sin confirmar), qué **funciona realmente en DSP** (`Channel.ts` dual-mono, `Mm30MixerUnit` estéreo + emisión mono, `Clarion` eco/send interno mono), qué **no está implementado** (inserción externa en Clarion, `AUX IN 1/2` dentro de `machine-aux-bus:aux-bus` en Fostex 250, productor `SOURCE_IDX_AUX_1` en Clarion), qué **requiere pruebas físicas/documentales** (curva BBD MM30, ley de retorno Fostex 250, jacks físicos externos Clarion) y qué **decisiones de adaptación virtual quedan reservadas al usuario**.
- Ningún archivo de código de producción, DSP, routing, UI, persistencia, catálogo, `ARIA R504`, `Yamaha MM30` ni `MTR 6-4-2` (incluidos sus 6 inserts TRS `PENDING_HARDWARE_VERIFICATION`, `D5` y AUX 1/tape cue CH3–6) fue modificado.
