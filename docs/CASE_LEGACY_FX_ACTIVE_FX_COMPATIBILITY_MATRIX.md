# C.A.S.E. — Matriz Comparativa de los 16 FX Legacy, los 57 FX Activos y Compatibilidad con Modelos

> **Tipo de tarea:** Investigación técnica y clasificación de catálogo (**READ-ONLY**).  
> **Restricción cumplida:** No se modificó ningún archivo de producción, DSP, routing, UI, persistencia, sesiones, registros ni paquetes comerciales. No se reactivó, eliminó ni renombró ningún efecto.  
> **Nota sobre ruta de fuente:** El registro visual real se ubica en `src/ui/effects/fxVisualRegistry.ts` (no en `src/dsp/effects/`).  
> **Nota de honestidad:** No se ejecutaron pruebas de escucha, hardware, navegador, AudioWorklet ni Vitest. Los resultados de compatibilidad por ROM provienen de ejecutar en lectura `validateEffectConnectionForRom()` sobre `INITIAL_ROM_MAP`.

---

## 1. Resumen ejecutivo

- **Cobertura exacta verificada:** **16** efectos legacy ocultos (`LEGACY_HIDDEN_DESCRIPTORS`, `hidden = true` en `universalProcessorRegistry`) comparados contra **57** efectos activos (`UNIVERSAL_PROCESSOR_CATALOG`, total **73** en registro) y cruzados con las **8 ROMs** (`INITIAL_ROM_MAP`), la unidad de expansión **`ARIA R504` (1984)** y los mixers modulares **`Yamaha MM30` (1983)** / **`MTR 6-4-2` (1984)**.
- **Principio rector aplicado:** **Código DSP compartido ≠ efecto equivalente.** `studio-plate-reverb` (`PlateReverbDsp`) y `reverse-reverb` (`ReverseReverbDsp`) son reutilizados internamente por 4 y 2 efectos activos respectivamente, pero exponen controles directos continuos que los racks/pedales activos encapsulan con modos, filtros o mezclas fijas.
- **Estado operativo real de los 16 legacy:** Todos están **100 % implementados**, tienen `reset()` completo, `applyAutomatedParam` activo, `latencySamples = 0`, `canIdleGate() = true`, integración en `UniversalRoutingEngine` (`idleGrace`: `0.25 s` o `5.0 s`) e identidad visual propia en `src/ui/effects/fxVisualRegistry.ts:1657–1672`. Los 6 efectos de tiempo están incluidos en `TIME_FX_TYPES` de `AudioEngineOfflineMixdownService.ts`.
- **Balance de oportunidad preliminar (no vinculante):**
  - **Grupo A (candidato fuerte para recuperar):** **4** (`digital-pingpong-delay`, `reverse-delay`, `studio-plate-reverb`, `reverse-reverb`).
  - **Grupo B (candidato condicionado):** **5** (`bbd-delay`, `optical-phaser`, `analog-flanger`, `tremolo-vibrato`, `spring-reverb`).
  - **Grupo C (mantener oculto por ahora):** **3** (`tube-overdrive`, `analog-distortion`, `vintage-fuzz`).
  - **Grupo D (revisión especial):** **4** (`tape-saturator`, `mono-chorus`, `stereo-chorus`, `mono-tremolo`).

---

## 2. Inventario verificado (16 legacy + 57 activos)

### 2.1. Distribución de los 16 legacy ocultos (`LEGACY_HIDDEN_DESCRIPTORS`)

- **Por categoría:** `saturation` (**4**), `modulation` (**6**), `time` (**6**).
- **Por compatibilidad de canales declarada (`channelCompatibility`):**
  - `mono-and-stereo` (**8**): `tape-saturator`, `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `analog-flanger`, `optical-phaser`, `bbd-delay`, `reverse-delay`.
  - `stereo-only` (**6**): `stereo-chorus`, `tremolo-vibrato`, `digital-pingpong-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`.
  - `mono-only` (**2**): `mono-chorus`, `mono-tremolo`.
- **Por tipo de implementación DSP:**
  - Inline exclusivo (**3**): `tape-saturator`, `bbd-delay`, `spring-reverb`.
  - Inline compartido legacy↔legacy (**2**): `mono-chorus`, `stereo-chorus`.
  - Clase propia no usada por activos (**5**): `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `analog-flanger`, `optical-phaser`, además de `digital-pingpong-delay` y `reverse-delay` (**7** en total).
  - Clase compartida legacy↔legacy (**2**): `mono-tremolo`, `tremolo-vibrato` (`TremoloVibratoDsp`).
  - Clase **reutilizada por efectos activos** (**2**): `studio-plate-reverb` (`PlateReverbDsp`) y `reverse-reverb` (`ReverseReverbDsp`).
- **Verificación en runtime (`npx tsx` sobre `UniversalDspProcessorInstance`):** `hidden=true`, `hasAuto=true`, `hasDispose=true`, `hasReset=true`, `hasMono=true`, `lat=0`, `idle=true` en los **16/16**.

### 2.2. Distribución de los 57 efectos activos (`UNIVERSAL_PROCESSOR_CATALOG`)

- **Compatibilidad declarada exacta:** **47** `mono-and-stereo`, **10** `stereo-only` y **0** `mono-only`.
- **Los 10 efectos activos `stereo-only`:** `parametric-bus-eq`, `boss-ch1`, `boss-pn2`, `line6-dl4`, `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2`, `stereo-imager`, `haas-spatializer`.
- **Por categoría:**
  - `utility` (**1**): `bypass`.
  - `eq` (**4**): `hpf-80hz`, `warm-tilt`, `parametric-bus-eq`, `console-3band-eq`.
  - `saturation` (**15**): `case-reel-tape`, `geloso-g257-tape`, `geloso-g257-tube-amp`, `line-transformer`, `proco-rat`, `boss-sd1`, `boss-ds2`, `boss-hm2`, `ehx-russian-big-muff`, `ehx-lpb1`, `mxr-micro-amp`, `zvex-fuzz-factory`, `marshall-shredmaster`, `dod-fx69-grunge`, `zvex-woolly-mammoth`.
  - `modulation` (**7**): `boss-ch1`, `ehx-small-clone`, `boss-bf3`, `boss-ph3`, `boss-vb2`, `boss-pn2`, `univibe-hendrix`.
  - `time` (**8**): `boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2`.
  - `pitch` (**5**): `boss-oc2`, `digitech-whammy`, `ehx-pog`, `boss-ps3`, `boss-ps5`.
  - `filter` (**6**): `svf-filter`, `dod-fx25`, `boss-ft2`, `lovetone-meatball`, `dod-fx13-gonkulator`, `moog-mf102`.
  - `dynamics` (**9**): `simple-compressor`, `studio-compressor`, `boss-cs3`, `dod-fx84-milk-box`, `opto-compressor`, `soft-limiter`, `brickwall-limiter`, `noise-gate`, `dynamic-expander`.
  - `spatial` (**2**): `stereo-imager`, `haas-spatializer`.

*(Detalle completo de los 57 activos en `docs/CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md`.)*

---

## 3. Matriz comparativa individual de los 16 efectos legacy

*Notas de columna: (3) todos están en estado **`legacy oculto`**; (11) automatización: todos implementan `applyAutomatedParam` en `UniversalDspProcessorInstance.ts:435–439` y `applyAutomatedSlotBypass` en `UniversalRoutingEngine.ts:2299`; (13) todos poseen entrada en `src/ui/effects/fxVisualRegistry.ts:1657–1672` con prefijo `Legacy ...` y bypassStyle propio. Cuando no hay medición auditiva/de hardware se indica `PENDING`.*

| # | 1. ID técnico | 2. Nombre visible | 4. Implementación DSP | 5. Activos relacionados | 6. Similitud funcional con activos | 7. Diferencias funcionales/sonoras documentadas | 8. Canales | 9. Posición / routing | 10. Dependencias y restricciones técnicas | 11. Automatización | 12. Colas (`idleGrace`) y offline (`TIME_FX_TYPES`) | 13. Identidad visual | 14. Motivo documentado de ocultamiento | 15. Recuperación técnica | 16. Pendiente de verificar |
|---:|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `tape-saturator` | Saturador Armónico Válvula/Cinta (Legacy) | Propia (inline `UniversalProcessorCatalog.ts:1420`) | `case-reel-tape`, `geloso-g257-tape`, `line-transformer` | Parcial (saturación armónica) | Waveshaper `tanh` asimétrico de **0 smp**; sin calibración, bias, wow/flutter, ruido ni grupos de `case-reel-tape` (177 smp) | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; `processMono` usa fallback `processStereo(s,s)`; `dispose()` no limpia escalares | Sí (`applyAutomatedParam` + bypass) | `0.25 s` / No requiere cola offline | Sí (`rack`, bakelite, `TAPE SAT`) | **Explícito:** reemplazada por `CASE Reel Tape Machines` | Sin cambios DSP | Comparativa sonora `PENDING` |
| 2 | `tube-overdrive` | Overdrive de Válvula (Legacy) | Propia (`TubeOverdriveDsp`) | `boss-sd1`, `geloso-g257-tube-amp` | Parcial (overdrive suave) | Asimetría `1.15/0.85` con `warmth` DC y LPF biquad; sin etapa EL95/gabinetes ni circuito SD-1 | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; sin `processMono` dedicado (fallback seguro) | Sí | `0.25 s` / No requiere cola offline | Sí (`stomp`, chickenhead, `TUBE OD`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Comparativa sonora `PENDING` |
| 3 | `analog-distortion` | Distorsión Analógica (Legacy) | Propia (`AnalogDistortionDsp`) | `proco-rat`, `boss-ds2`, `boss-hm2`, `marshall-shredmaster`, `dod-fx69-grunge` | Alta (clipping/distorsión) | `atan` simétrico simple + LPF biquad; sin mods/EQ de pedales activos | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; fallback mono seguro | Sí | `0.25 s` / No requiere cola offline | Sí (`stomp`, fluted, `DIST`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Comparativa sonora `PENDING` |
| 4 | `vintage-fuzz` | Fuzz Vintage (Legacy) | Propia (`VintageFuzzDsp`) | `ehx-russian-big-muff`, `zvex-fuzz-factory`, `zvex-woolly-mammoth` | Alta (fuzz) | `deadZone` ligada a `bias` + `tanh` + DC-blocker + LPF; sin auto-oscilación (`stab`) ni tone stack Big Muff | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; fallback mono seguro | Sí | `0.25 s` / No requiere cola offline | Sí (`stomp`, skirted, `FUZZ`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Comparativa sonora `PENDING` |
| 5 | `mono-chorus` | Chorus Analógico (Legacy Mono) | Compartida con `stereo-chorus` (inline `chorusBufL`) | `ehx-small-clone`, `boss-ch1` | Alta (chorus mono) | 1 buffer L, LFO `sin`, `rateHz` + `depthMs` continuos (sin switch fijo como Small Clone) | **`mono-only`** | Solo inserts mono (y AUX mono en TEAC 144) | Rechazado en `fx-return`, `master-bus` y AUX estéreo; comparte buffer con `stereo-chorus` | Sí | `5.0 s` / **NO** en `TIME_FX_TYPES` | Sí (`stomp`, fluted, `CHORUS`) | Compat. pre-C.A.S.E. 1.0 | Adaptación descriptor/registro | Audición y conveniencia frente a `stereo-chorus` `PENDING` |
| 6 | `stereo-chorus` | Chorus Estéreo (Legacy) | Compartida con `mono-chorus` (inline `chorusBufL/R`) | `boss-ch1` (también `stereo-only`), `ehx-small-clone` | Alta (chorus estéreo) | Cuadratura `sin`/`cos` en base 8 ms sin control EQ de `boss-ch1` | **`stereo-only`** | Solo AUX estéreo, `fx-return` o `master-bus` | Rechazado en inserts mono de canal y en `teac-144` AUX | Sí | `5.0 s` / **NO** en `TIME_FX_TYPES` | Sí (`rack`, fluted, `ST CHORUS`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP (solo estéreo) | Audición vs. `boss-ch1` `PENDING` |
| 7 | `analog-flanger` | Flanger Analógico (Legacy) | Propia (`AnalogFlangerDsp`) | `boss-bf3` | Alta (flanger) | Flanger clásico bipolar (`-0.85..0.85`) con `manualMs` + `tanh` sin los 3 modos de BF-3; `processMono()` nativo | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; **sí** tiene `case` en `processMono()` | Sí | `5.0 s` / **NO** en `TIME_FX_TYPES` | Sí (`stomp`, fluted, `FLANGER`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Audición vs. `boss-bf3` `PENDING` |
| 8 | `optical-phaser` | Phaser Óptico (Legacy) | Propia (`OpticalPhaserDsp`) | `boss-ph3`, `univibe-hendrix` | Parcial (phaser 4 etapas) | 4 all-pass 1.er orden con barrido logarítmico y control directo `centerHz` (`220–2400 Hz`); `processMono()` nativo | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; **sí** tiene `case` en `processMono()` | Sí | `5.0 s` / **NO** en `TIME_FX_TYPES` | Sí (`stomp`, skirted, `PHASER`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Audición vs. `boss-ph3`/Uni-Vibe `PENDING` |
| 9 | `mono-tremolo` | Tremolo & Vibrato (Legacy Mono) | Compartida con `tremolo-vibrato` (`TremoloVibratoDsp.processMono`) | `boss-pn2` (`stereo-only`), `boss-vb2` | Parcial (híbrido tremolo+vibrato mono) | Combina amplitud y vibrato (base 5 ms) en un solo pedal mono sin `stereoPhase` | **`mono-only`** | Solo inserts mono (y AUX mono en TEAC 144) | Rechazado en buses estéreo; en `processMono()` cae al wrapper `processStereo` | Sí | `0.25 s` / No requiere cola | Sí (`stomp`, chickenhead, `TREM`) | Compat. pre-C.A.S.E. 1.0 | Adaptación descriptor/registro | Audición y unificación con `tremolo-vibrato` `PENDING` |
| 10 | `tremolo-vibrato` | Tremolo & Vibrato (Legacy Estéreo) | Compartida con `mono-tremolo` (`TremoloVibratoDsp.process`) | `boss-pn2` (`stereo-only`), `boss-vb2` | Parcial (híbrido tremolo+vibrato estéreo) | Única unidad estéreo que mezcla `tremDepth` + `vibDepthMs` + `stereoPhase` (`0–180°`) en un mismo LFO | **`stereo-only`** | Solo AUX estéreo, `fx-return` o `master-bus` | Rechazado en inserts mono y en `teac-144` AUX | Sí | `0.25 s` / No requiere cola | Sí (`rack`, chickenhead, `TREM/VIB`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP (solo estéreo) | Audición vs. `boss-pn2`/`vb2` `PENDING` |
| 11 | `bbd-delay` | Delay BBD (Legacy) | Propia (inline `delayBufL/R`) | `boss-dm2`, `ibanez-ad9`, `YamahaMm30BbdEcho` (nativo), `ClarionXa5500EchoUnit` (nativo) | Parcial (delay BBD) | Llega hasta **750 ms** (vs. 320 ms en DM-2/AD-9) e incluye **`toneHz`**, modulación sutil 0.6 Hz y `tanh` | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; fallback mono seguro; secundario `tape-delays-echoes` | Sí | `5.0 s` / **SÍ** en `TIME_FX_TYPES` (usa `timeMs`) | Sí (`stomp`, fluted, `BBD DELAY`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Audición vs. DM-2/AD-9 `PENDING` |
| 12 | `digital-pingpong-delay` | Delay Ping-Pong Estéreo (Legacy) | Propia (`PingPongDelayDsp`) | `boss-dd3`, `line6-dl4` | **Baja–Media (función única)** | Ping-pong cruzado R→L/L→R dedicado (hasta 900 ms) con **`spread`** y **`toneHz`** directo; sin equivalente exacto activo | **`stereo-only`** | Solo AUX estéreo, `fx-return` o `master-bus` | Rechazado en inserts mono y `teac-144` AUX; secundario `tape-delays-echoes` | Sí | `5.0 s` / **SÍ** en `TIME_FX_TYPES` (usa `timeMs`) | Sí (`rack`, metal, `PING-PONG`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP (validar estéreo) | Audición vs. `line6-dl4` `PENDING` |
| 13 | `reverse-delay` | Reverse Delay (Legacy) | Propia (`ReverseDelayDsp`) | `line6-dl4` (multimodelo), `reverse-reverb` (otro concepto) | **Baja (sin clase equivalente)** | Delay inverso granular de doble ventana Hann (`windowMs: 80–850 ms`), `mono-and-stereo`, LPF `toneHz` | `mono-and-stereo` | Insert mono/estéreo, AUX o Master | `lat=0`; **bug de fórmula offline**: usa `540 ms` fijo porque lee `timeMs`/`delayMs` en vez de `windowMs` | Sí | `5.0 s` / **SÍ** en `TIME_FX_TYPES` (*fallback 540 ms*) | Sí (`rack`, metal, `REV DELAY`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Fix de `windowMs` en offline + audición `PENDING` |
| 14 | `spring-reverb` | Reverb de Muelles (Legacy) | Propia (inline `combBufL/R` + `apBufL/R`) | `ehx-holy-grail` (modo Spring) | Parcial (reverb muelles) | Schroeder 4 combs + 2 all-pass reales con `width` M/S; `ehx-holy-grail` simula spring sobre `PlateReverbDsp` + bandpass | **`stereo-only`** | Solo AUX estéreo, `fx-return` o `master-bus` | Rechazado en inserts mono y `teac-144` AUX | Sí | `5.0 s` / **SÍ** en `TIME_FX_TYPES` (cálculo explícito) | Sí (`rack`, bakelite, `SPRING`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP | Audición vs. `ehx-holy-grail` `PENDING` |
| 15 | `studio-plate-reverb` | Reverb de Placa (Legacy) | **Reutilizada por 4 activos** (`PlateReverbDsp`) | `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2` | Parcial (control directo) | Expone `decay`, `predelayMs`, `damping`, `width` y `mix` puros; los activos añaden filtros, gating, delay o presets | **`stereo-only`** | Solo AUX estéreo, `fx-return` o `master-bus` | 0 código DSP nuevo; motor indispensable para 4 activos | Sí | `5.0 s` / **SÍ** en `TIME_FX_TYPES` (cálculo explícito) | Sí (`rack`, metal, `PLATE`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP (0 duplicación) | Audición directa vs. racks `PENDING` |
| 16 | `reverse-reverb` | Reverse Reverb (Legacy) | **Reutilizada por 2 activos** (`ReverseReverbDsp`) | `yamaha-spx90` (p4), `alesis-midiverb2` (p3/p4) | Parcial (control directo) | Expone `sizeMs` (`120–850 ms`) y `diffusion` (`0.2–0.9`) directos; SPX90/Midiverb II fijan `diffusion` | **`stereo-only`** | Solo AUX estéreo, `fx-return` o `master-bus` | 0 código DSP nuevo; motor indispensable para 2 activos | Sí | `5.0 s` / **SÍ** en `TIME_FX_TYPES` (cálculo explícito) | Sí (`rack`, metal, `REV VERB`) | Compat. pre-C.A.S.E. 1.0 | Sin cambios DSP (0 duplicación) | Audición directa vs. racks `PENDING` |

---

## 4. Matriz de compatibilidad con TODOS los modelos registrados

Resultados ejecutados directamente mediante `validateEffectConnectionForRom()` sobre `INITIAL_ROM_MAP` (8 ROMs) + inspección de `AriaR504Config.ts` y mixers modulares (`Yamaha MM30` / `MTR 6-4-2`).

**Leyenda de puntos verificados:** `M` = insert mono de canal disponible; `A1`/`A2` = `aux-send 1/2`; `R` = `fx-return` estéreo; `MST` = `master-bus` estéreo.  
**Leyenda de clasificación:** `COMPATIBLE` | `COMPATIBLE_WITH_RESTRICTIONS` | `INCOMPATIBLE` | `PENDING_VERIFICATION`.

### 4.1. Resumen de arquitectura física por modelo

| Modelo | `auxSends` | `auxReturns` | `phys.auxFormat` | `machine-aux-bus` real (`avail` / `format`) | Inserts mono disp. | Master bus | Nota crítica verificada |
|---|---:|---:|---|---|---:|---|---|
| **TEAC 144 (1979)** | 1 | 1 | `mono` | `avail=true` / **`mono`** | 32 | `stereo` | Único `aux-bus` **mono**: acepta `mono-only` y rechaza `stereo-only` en `aux-send 1`. |
| **TASCAM 244 (1982)** | 1 | 1 | `stereo` | `avail=true` / `stereo` | 34 | `stereo` | AUX 1 estéreo completo. |
| **TASCAM 246 (1985)** | 2 | 2 | `stereo` | `avail=true` / `stereo` | 48 | `stereo` | Único modelo con `aux-send 1` y `2` estéreo. |
| **FOSTEX 250 (1981)** | 1 | 2 | **`mono`** | `avail=true` / **`stereo`** | 34 | `stereo` | **Inconsistencia detectada:** `phys.auxFormat='mono'` vs `auxPoint='stereo'`. El validador lee `auxPoint`, aceptando `stereo-only` y rechazando `mono-only` en `aux-send 1`. |
| **Fostex X-15 (1983)** | 0 | 0 | `stereo` | *(sin punto AUX)* | 16 | `stereo` | Sin AUX ni retorno FX: solo inserts mono de canal y master estéreo. |
| **YAMAHA MT44 (1983)** | 1 | 1 | **`mono`** | `avail=true` / **`stereo`** | 34 | `stereo` | **Misma inconsistencia que Fostex 250:** `phys.auxFormat='mono'` vs `auxPoint='stereo'`. |
| **Clarion XD/XA-5500 (1983)** | 1 | 1 | `stereo` | **`avail=false`** / `stereo` | 8 | `stereo` | **Inconsistencia detectada:** declara `auxSends=1`, pero `machine-aux-bus` está `avail=false`; rechaza `aux-send 1`, acepta `fx-return` y `master-bus`. |
| **CUTEC MR402 (1983)** | 0 | 0 | `mono` | *(sin punto AUX)* | 8 | `stereo` | Sin AUX ni retorno FX: solo inserts mono de canal y master estéreo. |
| **ARIA R504 (1984)** *(expansión fuera de ROMs)* | 0 | 0 | `mono` | *(sin punto AUX; 4 loops U-Joint mono)* | 4 loops RCA | — *(2 salidas Mixdown/Monitor)* | No está en `INITIAL_ROM_MAP` (`RomEffectCompatibility` no lo cubre directamente). |
| **Yamaha MM30 (1983) / MTR 6-4-2 (1984)** *(mixers)* | N/A | N/A | N/A | Gestionados por `TapeCoreKernel` + `MixerRegistry` | N/A | N/A | Sin contrato `MachineRomDefinition` propio; compatibilidad de slots legacy en sus buses/mixers marcada `PENDING_VERIFICATION`. |

### 4.2. Matriz por grupo de compatibilidad (16 legacy × 8 ROMs + expansión)

| Grupo de efectos legacy | `teac-144` | `tascam-244` | `tascam-246` | `fostex-250` | `fostex-x15` | `yamaha-mt44` | `clarion-5500` | `cutec-mr402` | `aria-r504` | `mm30` / `mtr-642` |
|---|---|---|---|---|---|---|---|---|---|---|
| **8× `mono-and-stereo`** (`tape-saturator`, `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `analog-flanger`, `optical-phaser`, `bbd-delay`, `reverse-delay`) | `COMPATIBLE` (`M/A1/R/MST`) | `COMPATIBLE` (`M/A1/R/MST`) | `COMPATIBLE` (`M/A1/A2/R/MST`) | `COMPATIBLE` (`M/A1/R/MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (`M/MST`; sin AUX/R) | `COMPATIBLE` (`M/A1/R/MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (`M/R/MST`; `A1` `avail=false`) | `COMPATIBLE_WITH_RESTRICTIONS` (`M/MST`; sin AUX/R) | `PENDING_VERIFICATION` *(loops RCA mono compatibles conceptualmente)* | `PENDING_VERIFICATION` |
| **6× `stereo-only`** (`stereo-chorus`, `tremolo-vibrato`, `digital-pingpong-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`) | `COMPATIBLE_WITH_RESTRICTIONS` (`R/MST`; **`A1` rechazado** por `mono`) | `COMPATIBLE_WITH_RESTRICTIONS` (`A1/R/MST`; sin `M`) | `COMPATIBLE_WITH_RESTRICTIONS` (`A1/A2/R/MST`; sin `M`) | `COMPATIBLE_WITH_RESTRICTIONS` (`A1*/R/MST`; sin `M`; *ver inconsistencia `auxFormat`*) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `MST`**; sin `M`, sin AUX/R) | `COMPATIBLE_WITH_RESTRICTIONS` (`A1*/R/MST`; sin `M`; *ver inconsistencia `auxFormat`*) | `COMPATIBLE_WITH_RESTRICTIONS` (`R/MST`; sin `M`, `A1` `avail=false`) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `MST`**; sin `M`, sin AUX/R) | `INCOMPATIBLE` *(en loops mono)* / `PENDING_VERIFICATION` *(bus estéreo de mixer acoplado)* | `PENDING_VERIFICATION` |
| **2× `mono-only`** (`mono-chorus`, `mono-tremolo`) | `COMPATIBLE_WITH_RESTRICTIONS` (`M/A1`; sin `R/MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; sin `A1/R/MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; sin `A1/A2/R/MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; `A1` rechazado por `auxPoint` estéreo*) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; sin `MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; `A1` rechazado por `auxPoint` estéreo*) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; sin `A1/R/MST`) | `COMPATIBLE_WITH_RESTRICTIONS` (**solo `M`**; sin `MST`) | `PENDING_VERIFICATION` *(loops RCA mono compatibles conceptualmente)* | `PENDING_VERIFICATION` |

*Observación:* Ningún efecto `mono-and-stereo` es `INCOMPATIBLE` con ninguna de las 8 ROMs; las restricciones se deben únicamente a la ausencia de AUX en `fostex-x15`/`cutec-mr402`, a `avail=false` en `clarion-5500` o a las incompatibilidades `mono-only`/`stereo-only`. Ninguna modificación de routing está autorizada en esta tarea.

---

## 5. Mapa de equivalencias y solapamientos (vs. los 57 activos)

| Tipo de relación | Efectos legacy | Activos involucrados | Diagnóstico exacto |
|---|---|---|---|
| **Sin equivalente directo activo (función única)** | `digital-pingpong-delay`, `reverse-delay` | `line6-dl4` / `boss-dd3` (solape parcial de categoría) | Ping-pong con `spread` y reverse granular Hann `mono-and-stereo` no existen como procesadores dedicados entre los 57 activos. |
| **Código DSP compartido con activos (NO equivalentes)** | `studio-plate-reverb`, `reverse-reverb` | `PlateReverbDsp` → `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2`. `ReverseReverbDsp` → `yamaha-spx90`, `alesis-midiverb2`. | Comparten clase base, pero los legacy son *wrappers* directos continuos (`predelayMs`, `width`, `sizeMs`, `diffusion`) y los activos son emulaciones de hardware con modos/filtros/gating propios. |
| **Solapamiento parcial con diferenciación clara** | `bbd-delay`, `optical-phaser`, `analog-flanger`, `tremolo-vibrato`, `spring-reverb` | `boss-dm2`/`ibanez-ad9`, `boss-ph3`/`univibe-hendrix`, `boss-bf3`, `boss-pn2`/`boss-vb2`, `ehx-holy-grail` | Topologías o rangos diferentes (`bbd-delay` 750 ms + `toneHz`, `optical-phaser` 4 etapas + `centerHz`, `spring-reverb` Schroeder real vs. Plate+bandpass, `tremolo-vibrato` híbrido en 1 unidad). |
| **Reemplazo declarado pero distinta complejidad** | `tape-saturator` | `case-reel-tape`, `geloso-g257-tape` | El descriptor dice *"reemplazada por CASE Reel Tape Machines"*, pero técnicamente `tape-saturator` es un saturador 0-latencia sin modelo magnético ni oversampling. |
| **Redundancia funcional alta** | `tube-overdrive`, `analog-distortion`, `vintage-fuzz` | 11 pedales de saturación/overdrive/distorsión/fuzz + `geloso-g257-tube-amp` | Implementaciones matemáticas genéricas (`tanh`/`atan`) cubiertas ampliamente por pedales modelados. |
| **Pares legacy↔legacy mono/estéreo** | `mono-chorus` ↔ `stereo-chorus`; `mono-tremolo` ↔ `tremolo-vibrato` | `boss-ch1`/`ehx-small-clone`; `boss-pn2`/`boss-vb2` | `mono-chorus` no tiene ningún parámetro extra frente a `stereo-chorus`. `tremolo-vibrato` añade `stereoPhase` respecto a `mono-tremolo`. |

---

## 6. Análisis de implementaciones DSP compartidas (resumen arquitectónico)

1. **`PlateReverbDsp` (`src/dsp/effects/TimeSpatialProcessors.ts:184`):** 5 consumidores (1 legacy + 4 activos). **Mantener siempre** como núcleo compartido. Cada instancia de slot crea su propio objeto `PlateReverbDsp` (aislamiento de buffers garantizado).
2. **`ReverseReverbDsp` (`src/dsp/effects/TimeSpatialProcessors.ts:317`):** 3 consumidores (1 legacy + 2 activos). Ídem: núcleo compartido activo indispensable.
3. **`TremoloVibratoDsp` (`src/dsp/effects/SaturationFilterModProcessors.ts:606`):** 2 consumidores legacy (`mono-tremolo` y `tremolo-vibrato`). No lo consume ningún activo.
4. **Inline `chorusBufL/R` (`src/dsp/effects/UniversalProcessorCatalog.ts:1663–1689`):** 2 consumidores legacy (`mono-chorus` y `stereo-chorus`). No lo consume ningún activo.
5. **No hay código DSP duplicado entre legacy y activos.** Cualquier eventual reactivación de un legacy apuntará a su misma clase/kernel único existente en `DspProcessorRegistry`, con instancias independientes por slot.

---

## 7. Clasificación de oportunidad A / B / C / D (preliminar, no vinculante)

| Clase | Efectos | Justificación basada en evidencia |
|---|---|---|
| **A — Candidato fuerte para recuperar (4)** | `digital-pingpong-delay`, `reverse-delay`, `studio-plate-reverb`, `reverse-reverb` | Los dos primeros aportan algoritmos exclusivos sin equivalente directo entre los 57 activos (ping-pong con `spread`, reverse granular `mono-and-stereo`). Los dos segundos exponen control directo de estudio sobre `PlateReverbDsp` y `ReverseReverbDsp` con **0 código DSP nuevo**. *(Nota: corregir `windowMs` offline de `reverse-delay` si se decide recuperarlo.)* |
| **B — Candidato condicionado (5)** | `bbd-delay`, `optical-phaser`, `analog-flanger`, `tremolo-vibrato`, `spring-reverb` | Aportan personalidad o rangos distintos (`bbd-delay` 750 ms + tono, `optical-phaser` 4 etapas con `centerHz`, `spring-reverb` Schroeder real, `tremolo-vibrato` híbrido con `stereoPhase`, `analog-flanger` bipolar mono/estéreo), pero requieren **audición comparativa previa** contra los activos cercanos y decidir si vale la pena su presencia (más validación `stereo-only` en `spring-reverb` y `tremolo-vibrato`). |
| **C — Mantener oculto por ahora (3)** | `tube-overdrive`, `analog-distortion`, `vintage-fuzz` | Redundancia funcional alta frente a los 11 pedales dirt activos + `geloso-g257-tube-amp`. Escaso valor diferencial demostrado por código (requieren audición si se quisiera reconsiderar). |
| **D — Revisión especial (4)** | `tape-saturator`, `mono-chorus`, `stereo-chorus`, `mono-tremolo` | **`tape-saturator`:** tiene reemplazo explícito declarado en código (`case-reel-tape`), aunque es una utilidad 0-latencia distinta. **`mono-chorus` / `stereo-chorus`:** par con buffers compartidos e incompatibilidad cruzada mono-only/stereo-only; conviene decidir si permanecen ocultos o se unifican bajo una entrada `mono-and-stereo`. **`mono-tremolo`:** variante `mono-only` redundante respecto a `tremolo-vibrato` (además sin `case` dedicado en `processMono`). |

---

## 8. Evaluación preliminar para `EXTRA FX` (sin paquetes ni precios)

Respetando un único registro técnico, una sola implementación DSP compartida, instancias independientes, habilitación separada de compatibilidad física y carga perezosa:

- **Potenciales efectos individuales de utilidad/estudio (`EXTRA FX`):** `studio-plate-reverb`, `reverse-reverb`, `digital-pingpong-delay`, `reverse-delay`.
- **Potenciales complementos especializados / de carácter (sujetos a audición):** `bbd-delay` (ya etiquetado como secundario en `tape-delays-echoes` junto con `digital-pingpong-delay` y `reverse-delay`), `spring-reverb`, `optical-phaser`, `analog-flanger`, `tremolo-vibrato`.
- **No recomendables como `EXTRA FX` independientes en su estado actual:** `mono-chorus`, `mono-tremolo` (variantes `mono-only` parciales), `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `tape-saturator`.
- *Ninguna clasificación asigna paquetes, precios, licencias ni derechos de acceso.*

---

## 9. Casos especiales, inconsistencias y datos pendientes

1. **`tape-saturator` vs. `CASE Reel Tape Machines`:** El reemplazo está declarado en `UniversalProcessorDescriptors.ts:1171`, pero funcionalmente no son equivalentes (0 smp waveshaper ligero vs. 177 smp emulación de grabador Studer A827 / A80 RC).
2. **`studio-plate-reverb` y `reverse-reverb`:** Sus clases DSP siguen vivas dentro de 4 y 2 efectos activos respectivamente. Nunca deben eliminarse al depurar legacy.
3. **Consistencia de colas en tiempo real vs. offline (`AudioEngineOfflineMixdownService.ts:109–149`):**
   - Los **6 legacy de tiempo** (`bbd-delay`, `digital-pingpong-delay`, `reverse-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`) **SÍ** están en `TIME_FX_TYPES`.
   - **Discrepancia en `reverse-delay`:** la fórmula busca `delayMs`, `timeMs` o `delayTime`, pero el parámetro real es **`windowMs`**, cayendo al fallback fijo `540 ms`.
   - **IDs antiguos/inconsistentes en `TIME_FX_TYPES`:** contiene `'alesis-midiverb-ii'` (el ID real en catálogo es `'alesis-midiverb2'`) y `'digitech-whammy-ips'` (el ID real es `'digitech-whammy'`). Como consecuencia verificable por lectura, `alesis-midiverb2` no obtiene cola en `estimateActiveEffectTailSeconds()`.
   - **Activos ausentes en `TIME_FX_TYPES`:** `boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `yamaha-spx90`, `boss-ps3` sí tienen `5.0 s` en `PASSIVE_TAIL_TYPES` (tiempo real), pero no están incluidos en `TIME_FX_TYPES` (offline). *(Tampoco están las modulaciones legacy con delay: `mono-chorus`, `stereo-chorus`, `analog-flanger`, `optical-phaser`, que sí están en `PASSIVE_TAIL_TYPES`.)*
4. **Inconsistencias de AUX en ROMs (`RomCatalog.ts`):**
   - `fostex-250` y `yamaha-mt44` declaran `phys.auxFormat = 'mono'` pero `machine-aux-bus` con `channelFormat = 'stereo'`.
   - `clarion-5500` declara `auxSends = 1, auxReturns = 1` pero `machine-aux-bus` con `availableInSignalPath = false`.
5. **Deuda técnica menor en `UniversalDspProcessorInstance.dispose()` (`UniversalProcessorCatalog.ts:1214–1218`):** solo anula `gelosoG257` y `gelosoTubeAmp`; los demás subprocesadores y buffers legacy dependen de que `UniversalRoutingEngine` descarte la instancia de `processorPool`.
6. **Datos `PENDING`:**
   - Evaluación auditiva comparativa A/B entre los 16 legacy y sus activos cercanos.
   - Verificación en navegador / AudioWorklet de automatización en tiempo real, CPU y liberación de memoria.
   - Validación formal de inserción de efectos universales legacy en `ARIA R504`, `Yamaha MM30` y `MTR 6-4-2` (`RomEffectCompatibility` solo cubre `INITIAL_ROM_MAP`).

---

## 10. Validación final del informe y decisiones reservadas al usuario

### Checklist de validación
- [x] Se analizaron exactamente los **16** efectos legacy ocultos.
- [x] Se contrastaron contra los **57** efectos activos (`47 mono-and-stereo`, `10 stereo-only`).
- [x] Se revisaron las **8 ROMs** (`INITIAL_ROM_MAP` vía `validateEffectConnectionForRom()`), **`ARIA R504`** y los mixers **`Yamaha MM30` / `MTR 6-4-2`**.
- [x] Se distinguió explícitamente código DSP compartido de equivalencia funcional (`PlateReverbDsp`, `ReverseReverbDsp`, `TremoloVibratoDsp`, inline chorus).
- [x] Se marcaron explícitamente los datos `PENDING` / `PENDING_VERIFICATION`.
- [x] **Confirmado:** cero modificaciones en código de producción, `hidden`, selectores, DSP, routing, paquetes ni catálogo maestro.

### Decisiones reservadas al usuario
1. Qué efectos de los grupos **A** y **B** querés escuchar y eventualmente reactivar o incorporar a la futura oferta `EXTRA FX`.
2. Si los 4 efectos del grupo **D** (`tape-saturator`, `mono-chorus`, `stereo-chorus`, `mono-tremolo`) permanecen ocultos permanentemente o si se evalúa unificar los pares mono/estéreo.
3. Si deseás autorizar en una etapa futura la corrección de: (a) los IDs `'alesis-midiverb-ii'` / `'digitech-whammy-ips'`, los activos ausentes y `windowMs` de `reverse-delay` en `AudioEngineOfflineMixdownService.ts`; (b) la inconsistencia `auxFormat` vs. `machine-aux-bus` en `fostex-250`/`yamaha-mt44` y `avail=false` en `clarion-5500`; y (c) el vaciado completo en `dispose()`.
4. Nombre definitivo y estética final (sin prefijo `Legacy`) únicamente para aquellos efectos que decidas recuperar.
