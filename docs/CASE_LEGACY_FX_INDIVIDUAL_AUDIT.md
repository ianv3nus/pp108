# C.A.S.E. — Investigación Técnica Individual de los 16 Efectos Legacy Ocultos (`LEGACY_HIDDEN_DESCRIPTORS`)

> **Alcance y preservación:** Auditoría técnica exhaustiva **exclusivamente de lectura**. No se modificó ningún archivo de producción, DSP, descriptor, registro, UI, sesión ni persistencia. No se reactivó, eliminó ni renombró ningún efecto.  
> **Nota de honestidad:** No se ejecutaron pruebas de navegador, AudioWorklet, escucha ni Vitest durante esta auditoría; todas las afirmaciones provienen de inspección directa del código fuente citado.

---

## 1. Hallazgos transversales clave (demostrados en código)

1. **Los 16 efectos están completamente implementados y operativos** en `UniversalDspProcessorInstance` (`src/dsp/effects/UniversalProcessorCatalog.ts`). Todos se registran al importar dicho módulo con `hidden = true` (`universalProcessorRegistry.register(..., true)`, líneas 2181–2192). Todos resetean correctamente sus buffers y estados internos en `reset()` (líneas 1237–1339).
2. **Disponibilidad real en interfaz:**
   - **Selectores / menús de inserción nuevos:** **Ninguno** de los 16 aparece. `universalProcessorRegistry.listDescriptors()` (`src/dsp/effects/ProcessorRegistry.ts:192`) excluye `hiddenTypes`; en `src/` no existe ninguna llamada a `listAllTypes(true)` ni ninguna UI que itere `LEGACY_HIDDEN_DESCRIPTORS` para ofrecerlos.
   - **Identidad visual para sesiones existentes:** **Los 16 sí tienen identidad visual propia registrada** en `src/ui/effects/fxVisualRegistry.ts` (líneas 1657–1672), por lo que si una sesión antigua contiene un slot legacy, el editor puede mostrarlo con su chasis, color, badge y perillas propias.
3. **Integración en motor de enrutamiento y mixdown offline:**
   - Los 16 figuran explícitamente en `UniversalRoutingEngine.ts`: **6** en `PASSIVE_ZERO_MEM_TYPES` (`0.25 s` de `idleGrace`) y **10** en `PASSIVE_TAIL_TYPES` (`5.0 s` de `idleGrace`).
   - Los **6** efectos de tiempo (`bbd-delay`, `digital-pingpong-delay`, `reverse-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`) están incluidos en `TIME_FX_TYPES` de `src/engine/AudioEngineOfflineMixdownService.ts` (líneas 109–115), donde los 3 reverbs además calculan cola explícita en líneas 128–130.
   - `bbd-delay`, `digital-pingpong-delay` y `reverse-delay` aparecen además en `DELAY_ECHO_TAPE_COLLECTION_IDS` de `src/catalog/MasterProductCatalog.ts` (líneas 87–89), asignándoles familia secundaria `tape-delays-echoes`.
4. **Corrección factual importante sobre compatibilidad mono/estéreo** (verificada en `src/dsp/effects/UniversalProcessorDescriptors.ts:1166–1413`):
   - **8** son `mono-and-stereo` (`stereoCapable: true`): `tape-saturator`, `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `analog-flanger`, `optical-phaser`, `bbd-delay`, `reverse-delay`.
   - **6** son **`stereo-only`** (`stereoCapable: true` + `channelCompatibility: 'stereo-only'`): `stereo-chorus`, `tremolo-vibrato`, `digital-pingpong-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`.
   - **2** son **`mono-only`** (`stereoCapable: false` + `channelCompatibility: 'mono-only'`): `mono-chorus`, `mono-tremolo`.
   *(Nota: en un inventario previo se resumieron los 6 `stereo-only` como `stereo/mono` por leer únicamente `stereoCapable`; los valores correctos verificados en `channelCompatibility` son los de esta auditoría.)*
5. **Hallazgo mayor sobre código DSP compartido con efectos ACTIVOS:**
   - Contrario a la suposición inicial de que solo existían dos pares legacy↔legacy, **`PlateReverbDsp` y `ReverseReverbDsp` (`src/dsp/effects/TimeSpatialProcessors.ts`) SÍ son reutilizados activamente como sub-motores internos por 4 efectos activos** en `src/dsp/effects/DelayReverbRackProcessors.ts`:
     - **`PlateReverbDsp`** (usado por `studio-plate-reverb`) es instanciado dentro de `BossRv3Dsp` (`boss-rv3`), `EhxHolyGrailDsp` (`ehx-holy-grail`), `YamahaSpx90Dsp` (`yamaha-spx90`) y `AlesisMidiverbIIDsp` (`alesis-midiverb2`).
     - **`ReverseReverbDsp`** (usado por `reverse-reverb`) es instanciado dentro de `YamahaSpx90Dsp` (programa 4) y `AlesisMidiverbIIDsp` (programas 3 y 4).
   - Los otros **14** efectos legacy **no comparten** clase ni kernel DSP con ninguno de los 57 efectos activos.
6. **Causa global documentada del ocultamiento (demostrada):**
   - El comentario de cabecera en `UniversalProcessorDescriptors.ts:1162–1165` declara textualmente:
     > *"Hidden backward-compatibility descriptor lookup for sessions/tests referencing pre-CASE 1.0 generic processor IDs. Never listed in active UI catalogs."*
   - `MasterProductCatalog.ts:338–341` confirma que son procesadores genéricos de etapa previa conservados por compatibilidad de sesiones antiguas sin referencia de hardware histórico específica.
   - El único descriptor individual que cita explícitamente un reemplazo activo en su campo `description` es **`tape-saturator`** (*"Compatibilidad heredada reemplazada por CASE Reel Tape Machines."*). Para los otros **15**, `description` dice únicamente `"Compatibilidad heredada."`.
7. **Nota sobre `dispose()`:** `UniversalDspProcessorInstance.dispose()` (`UniversalProcessorCatalog.ts:1214–1218`) no anula explícitamente los subprocesadores ni buffers legacy; la liberación de memoria al pasar a bypass depende de que `UniversalRoutingEngine` elimine la instancia completa de `processorPool` y `slotByInstance`.

---

## 2. Inventario individual general (tabla maestra de los 16 descriptores)

*Todos están declarados en `src/dsp/effects/UniversalProcessorDescriptors.ts` (objeto `LEGACY_HIDDEN_DESCRIPTORS`, líneas 1166–1413), registrados con `hidden = true` en `src/dsp/effects/UniversalProcessorCatalog.ts:2181–2192` y con identidad visual en `src/ui/effects/fxVisualRegistry.ts:1657–1672`. Todos tienen `defaultLatencySamples: 0`.*

| # | Nombre visible | ID técnico | Categoría | Función (resumen técnico real) | Archivo + clase / kernel DSP | Estado DSP | UI (selectores / editor sesión) | Compatibilidad declarada | Parámetros (cantidad y claves) |
|---:|---|---|---|---|---|---|---|---|---|
| 1 | `Saturador Armónico Válvula/Cinta (Legacy)` | `tape-saturator` | `saturation` | Saturación asimétrica `tanh(norm*k)/k` con filtro DC-blocker de 8 Hz | Inline en `UniversalProcessorCatalog.ts:1420–1443` | Completo | Oculto / con identidad visual | `mono-and-stereo` | **4:** `drive`, `biasColor`, `outputDb`, `mix` |
| 2 | `Overdrive de Válvula (Legacy)` | `tube-overdrive` | `saturation` | Saturación asimétrica con bias DC variable (`warmth`), DC-blocker y LPF biquad | `SaturationFilterModProcessors.ts:200` (`TubeOverdriveDsp`) | Completo | Oculto / con identidad visual | `mono-and-stereo` | **5:** `drive`, `warmth`, `toneHz`, `outputDb`, `mix` |
| 3 | `Distorsión Analógica (Legacy)` | `analog-distortion` | `saturation` | Clipping suave simétrico `atan(x*k)` con compensación de nivel y LPF biquad | `SaturationFilterModProcessors.ts:283` (`AnalogDistortionDsp`) | Completo | Oculto / con identidad visual | `mono-and-stereo` | **4:** `drive`, `toneHz`, `outputDb`, `mix` |
| 4 | `Fuzz Vintage (Legacy)` | `vintage-fuzz` | `saturation` | Fuzz con zona muerta (`deadZone` ligada a `bias`), `tanh` asimétrico, DC-blocker y LPF | `SaturationFilterModProcessors.ts:330` (`VintageFuzzDsp`) | Completo | Oculto / con identidad visual | `mono-and-stereo` | **5:** `fuzz`, `bias`, `toneHz`, `outputDb`, `mix` |
| 5 | `Chorus Analógico (Legacy Mono)` | `mono-chorus` | `modulation` | Delay modulado mono (base 8 ms, LFO `sin`, buffer 80 ms, interpolación lineal) | Inline `chorusBufL` en `UniversalProcessorCatalog.ts:1663–1675` | Completo | Oculto / con identidad visual | **`mono-only`** | **3:** `rateHz`, `depthMs`, `mix` |
| 6 | `Chorus Estéreo (Legacy)` | `stereo-chorus` | `modulation` | Delay modulado estéreo en cuadratura (`sin` L / `cos` R, base 8 ms, buffer 80 ms) | Inline `chorusBufL/R` en `UniversalProcessorCatalog.ts:1676–1689` | Completo | Oculto / con identidad visual | **`stereo-only`** | **3:** `rateHz`, `depthMs`, `mix` |
| 7 | `Flanger Analógico (Legacy)` | `analog-flanger` | `modulation` | Comb/delay corto con LFO (cuadratura en estéreo), feedback saturado con `tanh` y mezcla fija `0.72` | `SaturationFilterModProcessors.ts:415` (`AnalogFlangerDsp`) | Completo | Oculto / con identidad visual | `mono-and-stereo` | **5:** `rateHz`, `depthMs`, `manualMs`, `feedback`, `mix` |
| 8 | `Phaser Óptico (Legacy)` | `optical-phaser` | `modulation` | 4 etapas all-pass de 1.er orden con barrido logarítmico, feedback ±0.75 y LFO desfasado en estéreo | `SaturationFilterModProcessors.ts:508` (`OpticalPhaserDsp`) | Completo | Oculto / con identidad visual | `mono-and-stereo` | **5:** `rateHz`, `depth`, `centerHz`, `feedback`, `mix` |
| 9 | `Tremolo & Vibrato (Legacy Mono)` | `mono-tremolo` | `modulation` | Modulación combinada de amplitud (tremolo) y pitch/delay de 5 ms (vibrato) en un canal | `SaturationFilterModProcessors.ts:672` (`TremoloVibratoDsp.processMono`) | Completo | Oculto / con identidad visual | **`mono-only`** | **4:** `rateHz`, `tremDepth`, `vibDepthMs`, `mix` |
| 10 | `Tremolo & Vibrato (Legacy Estéreo)` | `tremolo-vibrato` | `modulation` | Modulación combinada tremolo+vibrato estéreo con desplazamiento de fase L/R configurable (`0–180°`) | `SaturationFilterModProcessors.ts:637` (`TremoloVibratoDsp.process`) | Completo | Oculto / con identidad visual | **`stereo-only`** | **5:** `rateHz`, `tremDepth`, `vibDepthMs`, `stereoPhase`, `mix` |
| 11 | `Delay BBD (Legacy)` | `bbd-delay` | `time` | Delay estéreo paralelo (hasta 1 s) con modulación LFO sutil (0.6 Hz / 0.4 ms), LPF 1 polo y feedback `tanh` | Inline `delayBufL/R` en `UniversalProcessorCatalog.ts:1705–1730` | Completo | Oculto / con identidad visual | `mono-and-stereo` | **4:** `timeMs`, `feedback`, `toneHz`, `mix` |
| 12 | `Delay Ping-Pong Estéreo (Legacy)` | `digital-pingpong-delay` | `time` | Delay cruzado R→L / L→R (hasta 1.2 s) con apertura `spread`, LPF 1 polo y feedback `tanh` | `TimeSpatialProcessors.ts:10` (`PingPongDelayDsp`) | Completo | Oculto / con identidad visual | **`stereo-only`** | **5:** `timeMs`, `feedback`, `toneHz`, `spread`, `mix` |
| 13 | `Reverse Delay (Legacy)` | `reverse-delay` | `time` | Delay inverso granular de doble ventana Hann en contrafase (hasta 1.1 s), LPF y feedback `tanh` | `TimeSpatialProcessors.ts:86` (`ReverseDelayDsp`) | Completo | Oculto / con identidad visual | `mono-and-stereo` | **4:** `windowMs`, `feedback`, `toneHz`, `mix` |
| 14 | `Reverb de Muelles (Legacy)` | `spring-reverb` | `time` | Reverb Schroeder estéreo: 4 filtros comb en paralelo + 2 all-pass en serie por canal y control M/S `width` | Inline `combBufL/R` + `apBufL/R` en `UniversalProcessorCatalog.ts:1737–1788` | Completo | Oculto / con identidad visual | **`stereo-only`** | **4:** `decay`, `damping`, `width`, `mix` |
| 15 | `Reverb de Placa (Legacy)` | `studio-plate-reverb` | `time` | Pre-delay (hasta 120 ms) + 6 combs + 3 all-pass por canal con amortiguación dependiente del SR y ancho M/S | `TimeSpatialProcessors.ts:184` (`PlateReverbDsp`) | Completo | Oculto / con identidad visual | **`stereo-only`** | **5:** `decay`, `predelayMs`, `damping`, `width`, `mix` |
| 16 | `Reverse Reverb (Legacy)` | `reverse-reverb` | `time` | All-pass difusor de entrada + nube de 10 taps con envolvente ascendente (`ratio^1.8`), LPF y ancho M/S | `TimeSpatialProcessors.ts:317` (`ReverseReverbDsp`) | Completo | Oculto / con identidad visual | **`stereo-only`** | **5:** `sizeMs`, `damping`, `diffusion`, `width`, `mix` |

---

## 3. Análisis individual detallado de los 16 efectos

### 3.1. `tape-saturator` — Saturador Armónico Válvula/Cinta (Legacy)
- **Implementación:** Kernel inline exclusivo en `UniversalProcessorCatalog.ts` (`syncConfiguredParameters:610–622`, `processStereo:1420–1443`). Utiliza `drive` (`0.5–6.0×`), `biasColor` (`-1..1`), `outputDb` (`-12..6 dB`), `mix`. En `processMono()` cae al fallback `processStereo(s, s)` (seguro en mono porque no mezcla ni ensancha L/R).
- **Relación con otros efectos:** **Exclusiva.** No comparte código con `case-reel-tape` (`ReelTapeMachinesDsp`) ni con `geloso-g257-tape` (`GelosoG257TapeDsp`) ni con otros legacy.
- **Motivo de ocultamiento:** **Demostrado** — Migración arquitectónica y sustitución explícita: su descripción textual indica *"Compatibilidad heredada reemplazada por CASE Reel Tape Machines."*.
- **Recuperación:** Recuperable sin cambios DSP (es un saturador liviano de latencia 0, frente a 177 muestras de `case-reel-tape`), aunque requiere decidir si su presencia aporta valor frente a los saturadores actuales.
- **Clasificación preliminar:** Legacy que conviene conservar oculto (o eventual saturador genérico simple en `EXTRA FX` si se busca una alternativa CPU-mínima sin oversampling).

### 3.2. `tube-overdrive` — Overdrive de Válvula (Legacy)
- **Implementación:** `TubeOverdriveDsp` (`SaturationFilterModProcessors.ts:200–281`). Saturación asimétrica (`1.15` positivo / `0.85` negativo), bias DC ajustable por `warmth`, DC-blocker (`0.996` escalado a SR) y biquad LPF (`1200–8500 Hz`). En `processMono()` usa fallback `processStereo(s, s)`.
- **Relación con otros efectos:** **Exclusiva.** No comparte código con pedales activos (`boss-sd1`, `proco-rat`, etc.) ni con `geloso-g257-tube-amp`.
- **Motivo de ocultamiento:** **Demostrado** su carácter de compatibilidad pre-C.A.S.E. 1.0 (`UniversalProcessorDescriptors.ts:1163`). **Hipótesis:** quedó desplazado al introducir emulaciones específicas de pedales y amplificador valvular.
- **Recuperación:** Recuperable sin cambios DSP; solo requeriría decidir si se expone nuevamente en registro y validar su posicionamiento frente a `boss-sd1` / `geloso-g257-tube-amp`.
- **Clasificación preliminar:** Legacy que conviene conservar oculto (o candidato menor a `EXTRA FX` si se desea un overdrive genérico de estudio).

### 3.3. `analog-distortion` — Distorsión Analógica (Legacy)
- **Implementación:** `AnalogDistortionDsp` (`SaturationFilterModProcessors.ts:283–328`). Soft-clipping simétrico con `Math.atan`, compensación `drive^0.62` y biquad LPF (`900–7500 Hz`). En `processMono()` usa fallback `processStereo(s, s)`.
- **Relación con otros efectos:** **Exclusiva.** No comparte código con `proco-rat`, `boss-ds2`, `boss-hm2`, `marshall-shredmaster` ni `dod-fx69-grunge`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** reemplazado por catálogo de pedales de distorsión concretos.
- **Recuperación:** Recuperable sin cambios DSP; funcionalmente mucho más simple que los pedales actuales.
- **Clasificación preliminar:** Legacy que conviene conservar oculto.

### 3.4. `vintage-fuzz` — Fuzz Vintage (Legacy)
- **Implementación:** `VintageFuzzDsp` (`SaturationFilterModProcessors.ts:330–413`). Incluye zona muerta gating dependiente de `bias`, `tanh` asimétrico de alta ganancia (`fuzz: 1–40×`), DC-blocker y LPF (`800–6500 Hz`). En `processMono()` usa fallback `processStereo(s, s)`.
- **Relación con otros efectos:** **Exclusiva.** No comparte código con `ehx-russian-big-muff`, `zvex-fuzz-factory` ni `zvex-woolly-mammoth`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** reemplazado por emulaciones de fuzz específicos.
- **Recuperación:** Recuperable sin cambios DSP (solo decisión de registro y revisión estética).
- **Clasificación preliminar:** Legacy que conviene conservar oculto.

### 3.5. `mono-chorus` — Chorus Analógico (Legacy Mono)
- **Implementación:** Kernel inline `chorusBufL` en `UniversalProcessorCatalog.ts:1663–1675`. Buffer de 80 ms, retardo base 8 ms, modulación senoidal `rateHz` (`0.15–4.5 Hz`) y `depthMs` (`0.5–7.0 ms`), interpolación lineal. `channelCompatibility: 'mono-only'`, `stereoCapable: false`. En `processMono()` usa fallback `processStereo(s, s)` que devuelve `wet.left = modSig`.
- **Relación con otros efectos:** **Comparte implementación y buffers (`chorusBufL`, `readChorusInterp`, `chorusWriteIdx`, `chorusPhase`) con el legacy `stereo-chorus`.** **NO** comparte código con los activos `boss-ch1` (`BossCh1SuperChorusDsp`) ni `ehx-small-clone` (`EhxSmallCloneDsp`).
- **Diferencia funcional real frente a `stereo-chorus`:** `mono-chorus` escribe/lee únicamente `chorusBufL` usando `sin(phase)` y duplica la salida mono a L/R. `stereo-chorus` usa `chorusBufL` + `chorusBufR` con LFO en cuadratura (`sin` en L, `cos` en R).
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** duplicación mono/estéreo reemplazada por el estándar actual de procesadores `mono-and-stereo` (`boss-ch1` y `ehx-small-clone`).
- **Recuperación:** Recuperable mediante adaptación de descriptor/registro (o consolidado como modo mono/estéreo si alguna vez se recuperara).
- **Clasificación preliminar:** Posible variante de un efecto existente (`stereo-chorus`) / Legacy que conviene conservar oculto.

### 3.6. `stereo-chorus` — Chorus Estéreo (Legacy)
- **Implementación:** Kernel inline `chorusBufL/R` en `UniversalProcessorCatalog.ts:1676–1689`. Mismos 3 parámetros exactos que `mono-chorus` (`rateHz`, `depthMs`, `mix`), pero `channelCompatibility: 'stereo-only'` y LFO en cuadratura `sin`/`cos`.
- **Relación con otros efectos:** **Comparte implementación inline con `mono-chorus`** (misma función `ensureChorusAllocated`, `readChorusInterp` y variables de fase/índice). **NO** comparte código con `boss-ch1` ni `ehx-small-clone`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** sustituido por `boss-ch1` (chorus estéreo con EQ).
- **Recuperación:** Recuperable sin cambios DSP en slots estéreo (o como único `chorus` genérico `mono-and-stereo` fusionando `mono-chorus` solo mediante decisión futura).
- **Clasificación preliminar:** Legacy que conviene conservar oculto (o variante pareja de `mono-chorus`).

### 3.7. `analog-flanger` — Flanger Analógico (Legacy)
- **Implementación:** `AnalogFlangerDsp` (`SaturationFilterModProcessors.ts:415–506`). Tiene **ambos métodos** `process()` (estéreo en cuadratura `+π/2`) y `processMono()` (expuesto explícitamente en `UniversalProcessorCatalog.ts:1979–1983`). Buffer de 30 ms, feedback bipolar (`-0.85..0.85`) saturado con `tanh`.
- **Relación con otros efectos:** **Exclusiva.** No comparte código con el activo `boss-bf3` (`BossBf3FlangerDsp`).
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** reemplazado por `boss-bf3`.
- **Recuperación:** **Recuperable sin cambios DSP**; ya soporta mono nativo y estéreo en el mismo ID. Solo requeriría validar su valor diferencial frente a `boss-bf3`.
- **Clasificación preliminar:** Posible `EXTRA FX` (solo si interesa un flanger clásico sin modos) / Legacy que conviene conservar oculto.

### 3.8. `optical-phaser` — Phaser Óptico (Legacy)
- **Implementación:** `OpticalPhaserDsp` (`SaturationFilterModProcessors.ts:508–604`). 4 etapas all-pass de primer orden con barrido logarítmico alrededor de `centerHz` (`220–2400 Hz`), feedback bipolar (`-0.75..0.75`), LFO desfasado `0.45π` en estéreo. Tiene **ambos métodos** `process()` y `processMono()` (expuesto explícitamente en `UniversalProcessorCatalog.ts:1984–1988`).
- **Relación con otros efectos:** **Exclusiva.** No comparte código con `boss-ph3` (`BossPh3PhaserDsp`) ni `univibe-hendrix` (`HendrixUniVibeDsp`).
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** reemplazado por `boss-ph3` (multi-etapa).
- **Recuperación:** **Recuperable sin cambios DSP**; arquitectura limpia, `mono-and-stereo` nativo y latencia 0. Su perfil óptico de 4 etapas con `centerHz` directo sí ofrece un control distinto al de `boss-ph3`.
- **Clasificación preliminar:** Posible `EXTRA FX` (si se busca un phaser analógico clásico de 4 etapas) / Legacy que conviene conservar oculto.

### 3.9. `mono-tremolo` — Tremolo & Vibrato (Legacy Mono)
- **Implementación:** `TremoloVibratoDsp.processMono()` (`SaturationFilterModProcessors.ts:672–696`), invocado dentro del `case 'mono-tremolo'` de `processStereo()` (`UniversalProcessorCatalog.ts:1696–1701`). Combina tremolo de amplitud (`tremDepth`) y vibrato por retardo modulado de 5 ms (`vibDepthMs`). `channelCompatibility: 'mono-only'`, `stereoCapable: false`.
- **Relación con otros efectos:** **Comparte la misma clase `TremoloVibratoDsp` con `tremolo-vibrato`.** **NO** comparte código con los activos `boss-pn2` (`BossPn2TremoloPanDsp`) ni `boss-vb2` (`BossVb2VibratoDsp`).
- **Diferencia funcional real frente a `tremolo-vibrato`:** no posee el parámetro `stereoPhase` (`0–180°`); procesa únicamente `bufL` con LFO `sin(phase)` y copia el resultado a ambos canales cuando corre en `processStereo`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** variante mono redundante frente a `tremolo-vibrato` y reemplazada conceptualmente por `boss-pn2` + `boss-vb2`.
- **Recuperación:** Recuperable mediante adaptación de descriptor/registro, pero redundante si existe `tremolo-vibrato` en modo `mono-and-stereo`. *(Observación menor verificada: en `processMono()` de `UniversalProcessorCatalog.ts` cae al fallback `processStereo(s, s)` en vez de llamar directo a `processMono()`, lo cual es funcional pero realiza el wrapper estéreo.)*
- **Clasificación preliminar:** Posible variante de un efecto existente (`tremolo-vibrato`) / Legacy que conviene conservar oculto.

### 3.10. `tremolo-vibrato` — Tremolo & Vibrato (Legacy Estéreo)
- **Implementación:** `TremoloVibratoDsp.process()` (`SaturationFilterModProcessors.ts:637–670`). Igual que `mono-tremolo` más el control `stereoPhase` (`0–180°`) para pan/tremolo/vibrato estéreo. `channelCompatibility: 'stereo-only'`.
- **Relación con otros efectos:** **Comparte la clase `TremoloVibratoDsp` con `mono-tremolo`.** **NO** comparte código con `boss-pn2` ni `boss-vb2`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** desplazado por pedales especializados (`boss-pn2` para tremolo/pan, `boss-vb2` para vibrato).
- **Recuperación:** Recuperable sin cambios DSP en estéreo (o como efecto híbrido tremolo+vibrato `mono-and-stereo` si se quisiera unificar con `mono-tremolo` adaptando el registro).
- **Clasificación preliminar:** Posible `EXTRA FX` (híbrido tremolo+vibrato con fase L/R) / Legacy que conviene conservar oculto.

### 3.11. `bbd-delay` — Delay BBD (Legacy)
- **Implementación:** Kernel inline `delayBufL/R` en `UniversalProcessorCatalog.ts:1705–1730` (`ensureBbdDelayAllocated`, hasta 1 s). Delay estéreo independiente L/R con ligera modulación LFO (0.6 Hz, ±0.4 ms), LPF de 1 polo (`toneHz: 600–8000 Hz`) y feedback saturado con `tanh`. `channelCompatibility: 'mono-and-stereo'`.
- **Relación con otros efectos:** **Exclusiva.** No comparte código con `boss-dm2` (`BossDm2DelayDsp`), `ibanez-ad9` (`IbanezAd9DelayDsp`), `YamahaMm30BbdEcho` ni `ClarionXa5500EchoUnit`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** reemplazado por `boss-dm2` y `ibanez-ad9` (notar además que `bbd-delay` alcanza **750 ms** y tiene control `toneHz`, mientras `boss-dm2` e `ibanez-ad9` llegan a **320 ms** sin `toneHz`!).
- **Recuperación:** **Recuperable sin cambios DSP**; ya es `mono-and-stereo`, está integrado en `TIME_FX_TYPES` (offline mixdown) y en `PASSIVE_TAIL_TYPES` (`5.0 s`).
- **Clasificación preliminar:** Posible `EXTRA FX` (si interesa un delay BBD largo de hasta 750 ms con tono) / Legacy que conviene conservar oculto.

### 3.12. `digital-pingpong-delay` — Delay Ping-Pong Estéreo (Legacy)
- **Implementación:** `PingPongDelayDsp` (`TimeSpatialProcessors.ts:10–81`). Buffer estéreo de 1.2 s, `timeMs` (`30–900 ms`), feedback cruzado real R→L / L→R saturado con `tanh`, LPF (`800–10000 Hz`) y apertura `spread`. `channelCompatibility: 'stereo-only'`.
- **Relación con otros efectos:** **Exclusiva.** Ninguno de los 57 efectos activos importa `PingPongDelayDsp`. *(Aunque `line6-dl4` y `boss-dd3` son delays activos, no usan esta clase ni ofrecen el mismo ping-pong dedicado con `spread`.)*
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** ocultado durante la migración al catálogo de pedales/racks reales.
- **Recuperación:** **Recuperable sin cambios DSP**; ya está integrado en `TIME_FX_TYPES` (mixdown offline), `PASSIVE_TAIL_TYPES` (`5.0 s`) y `DELAY_ECHO_TAPE_COLLECTION_IDS` (`MasterProductCatalog.ts:88`). Requiere validar compatibilidad `stereo-only` en UI (solo buses/retornos/masters estéreo).
- **Clasificación preliminar:** **Candidato claro a posible `EXTRA FX`** (funcionalidad de ping-pong estéreo dedicada con `spread` que no comparte DSP con ningún efecto activo).

### 3.13. `reverse-delay` — Reverse Delay (Legacy)
- **Implementación:** `ReverseDelayDsp` (`TimeSpatialProcessors.ts:86–182`). Algoritmo granular de doble ventana Hann en contrafase leyendo hacia atrás (`windowMs: 80–850 ms`), LPF (`900–9000 Hz`) y feedback saturado con `tanh`. `channelCompatibility: 'mono-and-stereo'`.
- **Relación con otros efectos:** **Exclusiva.** Ninguno de los 57 efectos activos importa `ReverseDelayDsp`. *(No confundir con `ReverseReverbDsp`, que sí se comparte.)*
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** ocultado al migrar al catálogo de pedales/racks (`line6-dl4` incluye varios modelos, pero este es un reverse delay independiente liviano y `mono-and-stereo`).
- **Recuperación:** **Recuperable sin cambios DSP**; ya está integrado en `TIME_FX_TYPES` (mixdown offline), `PASSIVE_TAIL_TYPES` (`5.0 s`) y `DELAY_ECHO_TAPE_COLLECTION_IDS` (`MasterProductCatalog.ts:89`).
- **Clasificación preliminar:** **Candidato claro a posible `EXTRA FX`** (algoritmo único no duplicado y `mono-and-stereo`).

### 3.14. `spring-reverb` — Reverb de Muelles (Legacy)
- **Implementación:** Kernel inline `combBufL/R` (4 combs/canal) + `apBufL/R` (2 all-pass/canal) en `UniversalProcessorCatalog.ts:1737–1788`, con salida M/S controlada por `width`. `channelCompatibility: 'stereo-only'`.
- **Relación con otros efectos:** **Exclusiva.** **NO** comparte código con `EhxHolyGrailDsp` (que implementa su modo *Spring* usando `PlateReverbDsp` + un bandpass de acento a 1650 Hz).
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** sustituido funcionalmente por el modo *Spring* de `ehx-holy-grail`.
- **Recuperación:** **Recuperable sin cambios DSP**; ya está integrado en `TIME_FX_TYPES` (cálculo explícito de cola en mixdown offline) y `PASSIVE_TAIL_TYPES` (`5.0 s`). Requiere validar si su sonoridad aporta algo distinto frente a `ehx-holy-grail`.
- **Clasificación preliminar:** Posible `EXTRA FX` (reverb de muelles Schroeder dedicada con `width`) / Legacy que conviene conservar oculto.

### 3.15. `studio-plate-reverb` — Reverb de Placa (Legacy)
- **Implementación:** `PlateReverbDsp` (`TimeSpatialProcessors.ts:184–311`). Pre-delay hasta 120 ms, 6 filtros comb + 3 all-pass por canal, damping escalado con el sample rate y ancho M/S `width`. `channelCompatibility: 'stereo-only'`.
- **Relación con otros efectos:** **COMPARTIDA DIRECTAMENTE con 4 efectos activos** (`src/dsp/effects/DelayReverbRackProcessors.ts`):
  - `boss-rv3` (`BossRv3Dsp`, línea 327)
  - `ehx-holy-grail` (`EhxHolyGrailDsp`, línea 391)
  - `yamaha-spx90` (`YamahaSpx90Dsp`, línea 460)
  - `alesis-midiverb2` (`AlesisMidiverbIIDsp`, línea 553)
- **Diferencia funcional real:** `studio-plate-reverb` expone directamente los controles continuos puros del motor (`decay`, `predelayMs`, `damping`, `width`, `mix`), mientras los 4 racks/pedales activos imponen rangos, modos, filtros de tono, gating o mezclas con delay/reverse.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** `PlateReverbDsp` quedó como motor base reutilizado por los racks/pedales activos mientras su wrapper directo se mantuvo oculto.
- **Recuperación:** **Recuperable sin cambios DSP** (y con **0 duplicación de código**, ya que la clase ya se mantiene activa por 4 efectos). Integrado en `TIME_FX_TYPES` (cola explícita en mixdown offline) y `PASSIVE_TAIL_TYPES` (`5.0 s`).
- **Clasificación preliminar:** **Candidato claro a posible `EXTRA FX`** (control directo de estudio sobre el motor `PlateReverbDsp` ya mantenido).

### 3.16. `reverse-reverb` — Reverse Reverb (Legacy)
- **Implementación:** `ReverseReverbDsp` (`TimeSpatialProcessors.ts:317–436`). All-pass difusor de entrada + nube de 10 taps con pesos crecientes (`ratio^1.8`), LPF de amortiguación y ancho M/S `width`. `channelCompatibility: 'stereo-only'`.
- **Relación con otros efectos:** **COMPARTIDA DIRECTAMENTE con 2 efectos activos** (`src/dsp/effects/DelayReverbRackProcessors.ts`):
  - `yamaha-spx90` (`YamahaSpx90Dsp`, línea 461 — programa 4)
  - `alesis-midiverb2` (`AlesisMidiverbIIDsp`, línea 554 — programas 3 Bloom y 4 Reverse)
- **Diferencia funcional real:** `reverse-reverb` expone directamente `sizeMs` (`120–850 ms`), `damping`, `diffusion`, `width` y `mix`, mientras SPX90/Midiverb II fijan `diffusion` (0.78 / 0.82 / 0.85) y derivan `sizeMs` desde `decay`.
- **Motivo de ocultamiento:** **Demostrado:** compatibilidad pre-C.A.S.E. 1.0. **Hipótesis:** `ReverseReverbDsp` quedó como sub-motor compartido de SPX90 y Midiverb II.
- **Recuperación:** **Recuperable sin cambios DSP** (0 duplicación de código). Integrado en `TIME_FX_TYPES` (cola explícita en mixdown offline) y `PASSIVE_TAIL_TYPES` (`5.0 s`).
- **Clasificación preliminar:** **Candidato claro a posible `EXTRA FX`** (control directo de `sizeMs` y `diffusion` sobre `ReverseReverbDsp`).

---

## 4. Mapa consolidado de relaciones DSP

| Relación detectada | Efectos involucrados | Tipo de compartición | Implicación |
|---|---|---|---|
| **Legacy ↔ Activos (4)** | `studio-plate-reverb` (`PlateReverbDsp`) ↔ `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2` | Reutilización directa de la misma clase DSP | El motor **nunca** puede eliminarse; exponer `studio-plate-reverb` no añade código DSP nuevo. |
| **Legacy ↔ Activos (2)** | `reverse-reverb` (`ReverseReverbDsp`) ↔ `yamaha-spx90` (prog. 4), `alesis-midiverb2` (prog. 3 y 4) | Reutilización directa de la misma clase DSP | Ídem: motor activo indispensable; exponerlo da acceso directo a `diffusion` y `sizeMs`. |
| **Legacy ↔ Legacy (par 1)** | `mono-chorus` ↔ `stereo-chorus` | Mismo kernel inline y mismos buffers (`chorusBufL/R`) | Variante mono/estéreo del mismo algoritmo; `mono-chorus` no tiene parámetros extra. |
| **Legacy ↔ Legacy (par 2)** | `mono-tremolo` ↔ `tremolo-vibrato` | Misma clase `TremoloVibratoDsp` (`processMono` vs `process`) | Variante mono/estéreo; `tremolo-vibrato` agrega `stereoPhase` (`0–180°`). |
| **Exclusivos sin uso activo (10)** | `tape-saturator`, `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `analog-flanger`, `optical-phaser`, `bbd-delay`, `digital-pingpong-delay`, `reverse-delay`, `spring-reverb` | Implementaciones propias (7 clases + 3 inline) | No son usados por ninguno de los 57 efectos activos; **no** hay código duplicado con ellos. |

---

## 5. Nota técnica adicional encontrada durante la auditoría

- En `src/engine/AudioEngineOfflineMixdownService.ts:118–119`, `TIME_FX_TYPES` contiene los strings `'alesis-midiverb-ii'` y `'digitech-whammy-ips'` (posibles IDs antiguos/distintos de `'alesis-midiverb2'` y `'digitech-whammy'`), mientras que los **6 legacy de tiempo** (`bbd-delay`, `digital-pingpong-delay`, `reverse-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`) sí coinciden exactamente con sus IDs actuales. Se deja documentado únicamente como hallazgo de lectura, sin modificar el archivo.

---

## 6. Tabla comparativa final (estado, recuperación y clasificación preliminar)

| # | ID técnico | Relación DSP | Compatibilidad | Motivo ocultamiento (demostrado / hipótesis) | Posibilidad de recuperación | Clasificación preliminar (no vinculante) |
|---:|---|---|---|---|---|---|
| 1 | `tape-saturator` | Exclusivo (inline) | `mono-and-stereo` | **Demostrado:** reemplazado por `case-reel-tape` | Recuperable sin cambios DSP | Legacy que conviene conservar oculto |
| 2 | `tube-overdrive` | Exclusivo (clase) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: pedales y Geloso* | Recuperable sin cambios DSP | Legacy que conviene conservar oculto |
| 3 | `analog-distortion` | Exclusivo (clase) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: pedales* | Recuperable sin cambios DSP | Legacy que conviene conservar oculto |
| 4 | `vintage-fuzz` | Exclusivo (clase) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: pedales* | Recuperable sin cambios DSP | Legacy que conviene conservar oculto |
| 5 | `mono-chorus` | **Par con `stereo-chorus`** | `mono-only` | Demostrado compat. pre-1.0 / *Hipótesis: variante redundante* | Adaptación de descriptor/registro | Variante de `stereo-chorus` / conservar oculto |
| 6 | `stereo-chorus` | **Par con `mono-chorus`** | `stereo-only` | Demostrado compat. pre-1.0 / *Hipótesis: `boss-ch1`* | Recuperable sin cambios DSP (solo estéreo) | Legacy que conviene conservar oculto |
| 7 | `analog-flanger` | Exclusivo (clase) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: `boss-bf3`* | Recuperable sin cambios DSP | Posible `EXTRA FX` / conservar oculto |
| 8 | `optical-phaser` | Exclusivo (clase) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: `boss-ph3`* | Recuperable sin cambios DSP | Posible `EXTRA FX` / conservar oculto |
| 9 | `mono-tremolo` | **Par con `tremolo-vibrato`** | `mono-only` | Demostrado compat. pre-1.0 / *Hipótesis: variante redundante* | Adaptación de descriptor/registro | Variante de `tremolo-vibrato` / conservar oculto |
| 10 | `tremolo-vibrato` | **Par con `mono-tremolo`** | `stereo-only` | Demostrado compat. pre-1.0 / *Hipótesis: `boss-pn2`/`vb2`* | Recuperable sin cambios DSP (solo estéreo) | Posible `EXTRA FX` / conservar oculto |
| 11 | `bbd-delay` | Exclusivo (inline) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: `boss-dm2`/`ad9`* | Recuperable sin cambios DSP | Posible `EXTRA FX` (hasta 750 ms + tono) |
| 12 | `digital-pingpong-delay` | Exclusivo (clase) | `stereo-only` | Demostrado compat. pre-1.0 / *Hipótesis: migración catálogo* | Recuperable sin cambios DSP (validar estéreo) | **Posible `EXTRA FX`** |
| 13 | `reverse-delay` | Exclusivo (clase) | `mono-and-stereo` | Demostrado compat. pre-1.0 / *Hipótesis: migración catálogo* | Recuperable sin cambios DSP | **Posible `EXTRA FX`** |
| 14 | `spring-reverb` | Exclusivo (inline) | `stereo-only` | Demostrado compat. pre-1.0 / *Hipótesis: `ehx-holy-grail`* | Recuperable sin cambios DSP (validar estéreo) | Posible `EXTRA FX` / conservar oculto |
| 15 | `studio-plate-reverb` | **Compartido con 4 activos** | `stereo-only` | Demostrado compat. pre-1.0 / *Hipótesis: motor base de racks* | Recuperable sin cambios DSP (0 código nuevo) | **Posible `EXTRA FX`** |
| 16 | `reverse-reverb` | **Compartido con 2 activos** | `stereo-only` | Demostrado compat. pre-1.0 / *Hipótesis: motor base de racks* | Recuperable sin cambios DSP (0 código nuevo) | **Posible `EXTRA FX`** |

---

## 7. Cuestiones abiertas para decisión del usuario

1. **Recuperación selectiva hacia `EXTRA FX`:** ¿deseás recuperar alguno de los candidatos técnicos con menor solapamiento funcional (`digital-pingpong-delay`, `reverse-delay`, `studio-plate-reverb`, `reverse-reverb`, `bbd-delay`, `optical-phaser`, `analog-flanger`, `tremolo-vibrato`, `spring-reverb`) o mantener los 16 ocultos?
2. **Mantenimiento de IDs legacy:** cualquier recuperación futura debería conservar el ID técnico actual (o alias estable) para no romper sesiones históricas.
3. **Unificación de pares mono/estéreo (`mono-chorus`/`stereo-chorus`, `mono-tremolo`/`tremolo-vibrato`):** si algún día se reactivaran, confirmar si se prefiere unificar cada par en un solo efecto `mono-and-stereo` manteniendo oculto el ID mono antiguo para compatibilidad.
4. **Identidad visual y nomenclatura:** los 16 ya poseen entrada en `fxVisualRegistry.ts` con prefijo `Legacy ...`; si se reactiva alguno, habría que definir su nombre definitivo y estética final (sin prefijo `Legacy`).
5. **Validación sonora y técnica previa a cualquier reactivación:** esta auditoría **no** evaluó sonido en oído ni comportamiento en AudioWorklet; antes de reactivar cualquiera conviene realizar escucha comparativa contra los 57 efectos activos y pruebas en rutas mono/estéreo/AUX.
6. **Corrección del inventario previo:** en `docs/CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md` conviene alinear la columna de formato de los 6 legacy `stereo-only` cuando se actualice la documentación tras tu decisión.
