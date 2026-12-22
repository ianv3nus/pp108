# C.A.S.E. — Inventario Completo de Efectos y Clasificación Abierta

> **Estado del documento:** Auditoría factual completa extraída directamente del código fuente.  
> **Regla de no selección cumplida:** Este inventario **NO decide** qué efectos formarán parte de `EXTRA FX ROM`. La columna **«Decisión `EXTRA FX ROM`»** queda explícitamente abierta (`Por definir`) para revisión y elección del usuario.  
> **Conteos verificados directamente en código:**
> - Efectos nativos de hardware embebidos: **3** (`YamahaMm30BbdEcho`, `ClarionXa5500EchoUnit`, `ClarionXa5500RhythmUnit`)
> - Procesadores universales activos (`UNIVERSAL_PROCESSOR_CATALOG`): **57**
> - Procesadores universales legacy ocultos (`LEGACY_HIDDEN_DESCRIPTORS`): **16**
> - Total general inventariado: **76** (57 activos + 16 legacy + 3 nativos)

---

## 1. Efectos nativos embebidos en hardware de máquina (3)

No están registrados en `universalProcessorRegistry` ni en `UNIVERSAL_PROCESSOR_CATALOG`. Se instancian directamente dentro de la unidad de mixer de su máquina anfitriona.

| # | ID canónico propuesto | Archivo / Clase real | Nombre visible canónico | Máquina anfitriona | Ubicación actual | Estado de clasificación | Decisión `EXTRA FX ROM` |
|---:|---|---|---|---|---|---|---|
| 1 | `fx-native:yamaha-mm30-bbd-echo` | `src/dsp/effects/YamahaMm30BbdEcho.ts` (`YamahaMm30BbdEcho`) | `Yamaha MM30 BBD Analog Echo (MN3008) (1983)` | `yamaha-mt44` (vía `Mm30MixerUnit.ts`) | Nativo de hardware | Efecto nativo de modelo | No aplica (nativo salvo decisión futura) |
| 2 | `fx-native:clarion-xa5500-echo` | `src/machines/clarion5500/ClarionXa5500EchoUnit.ts` (`ClarionXa5500EchoUnit`) | `Clarion XA-5500 Dual Analog Echo (1983)` | `clarion-5500` (vía `ClarionXa5500MixerUnit.ts`) | Nativo de hardware | Efecto nativo de modelo | No aplica (nativo salvo decisión futura) |
| 3 | `fx-native:clarion-xa5500-rhythm` | `src/machines/clarion5500/ClarionXa5500RhythmUnit.ts` (`ClarionXa5500RhythmUnit`) | `Clarion XA-5500 Fixed Analog Rhythm Unit (8 Presets) (1983)` | `clarion-5500` (vía `ClarionXa5500MixerUnit.ts`) | Nativo de hardware | Sub-unidad nativa de modelo | No aplica (nativo salvo decisión futura) |

*Sub-unidades relacionadas (no son efectos DSP independientes, se registran aquí solo como contexto):* `Yamaha PB44 Patchbay Unit (1983)` (`yamaha-pb44`) y `Clarion XA-5500 Stereo Mastering Deck (1983)` (`clarion-xa5500-stereo-deck`).

---

## 2. Procesadores universales activos (`UNIVERSAL_PROCESSOR_CATALOG`: 57)

Todos declaran `stereoCapable: true` (compatibles con mono y estéreo) y se registran a través de `UniversalDspProcessorInstance` (`src/dsp/effects/UniversalProcessorCatalog.ts`).

**Abreviaturas en la tabla:**
- **ROM base:** `8/8` = presente en `BASE_COMMON_EFFECTS_NO_AUX` y `BASE_COMMON_EFFECTS_FULL_ROUTING` (`RomCatalog.ts`); `6/8` = presente solo en las 6 ROMs con `auxSends >= 1` (`teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `yamaha-mt44`, `clarion-5500`); `—` = no listado en baseline de ROM.
- **Cola (`idleGrace`):** `5.0 s` = incluido en `PASSIVE_TAIL_TYPES`; `0.25 s` = `PASSIVE_ZERO_MEM_TYPES` o pasivo corto; `ruido` = `canIdleGate()` dependiente de ruido/estabilidad.
- **Dist. descriptor:** valor actual de `commercialDistribution` / `productFamily` en `UNIVERSAL_PROCESSOR_CATALOG`.
- **Catálogo actual (`MasterProductCatalog.ts`):** dónde aparece hoy en la metadata provisional (nota: `pkg:case-base` y `pkg:extra-fx` están sujetos a reconciliación según la definición real de `C.A.S.E. BASE`).

### 2.1. Utilidad y ecualización (`utility`, `eq` — 5)

| # | `runtimeTypeId` | Nombre visible | Cat. | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---|---:|---:|---|---|---|---|---|---|
| 1 | `bypass` | Bypass (Directo) | `utility` | 0 | 0 | Inline pass-through en `UniversalDspProcessorInstance` | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir (utilidad core) |
| 2 | `hpf-80hz` | Filtro Pasa-Altos (HPF) | `eq` | 3 | 0 | `ButterworthHighpassFilter` (`BiquadFilter.ts`) | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 3 | `warm-tilt` | Tilt Analógico Cálido | `eq` | 3 | 0 | `BiquadFilter` highshelf (`BiquadFilter.ts`) | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 4 | `parametric-bus-eq` | EQ Estéreo de Bus (2 Bandas) | `eq` | 5 | 0 | 2× `BiquadFilter` peaking (`BiquadFilter.ts`) | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 5 | `console-3band-eq` | EQ Clásico de Consola (3 Bandas) | `eq` | 8 | 0 | `Console3BandEqDsp` (`SaturationFilterModProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |

### 2.2. Saturación, cintas, transformadores y pedales dirt (`saturation` — 15)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 6 | `case-reel-tape` | CASE Reel Tape Machines (Studer A827 / A80 RC) | 16 | 177 | `ReelTapeMachinesDsp` (`ReelTapeMachinesProcessor.ts`) | `—` | `ruido` | `—` | `extra-fx` y `extra-tapes` | Por definir (solape FX / TAPES) |
| 7 | `geloso-g257-tape` | GELOSO G-257 TAPE (1962-1964) | 5 | 177 | `GelosoG257TapeDsp` (`GelosoG257TapeProcessor.ts`) | `—` | `ruido` | `case-full` / `geloso` | `geloso-extra-fx` | Excluido (ya identificado Geloso) |
| 8 | `geloso-g257-tube-amp` | GELOSO G-257 TUBE AMP MOD | 7 | 33 | `GelosoG257TubeAmpDsp` (`GelosoG257TubeAmpProcessor.ts`) | `—` | `0.25 s` | `case-full` / `geloso` | `geloso-extra-fx` | Excluido (ya identificado Geloso) |
| 9 | `line-transformer` | Transformador de Línea (True Iron) | 11 | 25 | `LineTransformerDsp` (`LineTransformerProcessor.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 10 | `proco-rat` | JHS Pack Rat | 5 (9 modos) | 0 | `ProCoRatDsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `universal-included` | Universal (todos los paquetes y versiones) | Incluido universalmente (no restringido a `EXTRA FX`) |
| 11 | `boss-sd1` | BOSS SD-1 Super OverDrive (1981) | 4 | 0 | `BossSd1Dsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 12 | `boss-ds2` | BOSS DS-2 Turbo Distortion (1987) | 5 | 0 | `BossDs2Dsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 13 | `boss-hm2` | BOSS HM-2 Heavy Metal (1983) | 5 | 0 | `BossHm2Dsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 14 | `ehx-russian-big-muff` | EHX Russian Big Muff (1990) | 4 | 0 | `EhxRussianBigMuffDsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 15 | `ehx-lpb1` | EHX LPB-1 Linear Power Booster (1968) | 2 | 0 | `EhxLpb1Dsp` (`EhxLpb1Processor.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 16 | `mxr-micro-amp` | MXR Micro Amp (M133, 1978) | 2 | 0 | `MxrMicroAmpDsp` (`MxrMicroAmpProcessor.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 17 | `zvex-fuzz-factory` | Z.Vex Fuzz Factory (1995) | 6 | 0 | `ZvexFuzzFactoryDsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `ruido` (`stab < 0.78`) | `—` | `extra-fx` | Por definir |
| 18 | `marshall-shredmaster` | Marshall ShredMaster (1991) | 6 | 0 | `MarshallShredMasterDsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 19 | `dod-fx69-grunge` | DOD FX69 Grunge (1993) | 5 | 0 | `DodFx69GrungeDsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 20 | `zvex-woolly-mammoth` | Z.Vex Woolly Mammoth | 5 | 0 | `ZvexWoollyMammothDsp` (`GuitarPedalDirtProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |

### 2.3. Modulación (`modulation` — 7)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 21 | `boss-ch1` | BOSS CH-1 Super Chorus (Estéreo) | 4 | 0 | `BossCh1SuperChorusDsp` (`ModulationPedalProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 22 | `ehx-small-clone` | EHX Small Clone (1979) | 3 | 0 | `EhxSmallCloneDsp` (`ModulationPedalProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 23 | `boss-bf3` | BOSS BF-3 Flanger | 6 | 0 | `BossBf3FlangerDsp` (`ModulationPedalProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 24 | `boss-ph3` | BOSS PH-3 Phase Shifter | 5 | 0 | `BossPh3PhaserDsp` (`ModulationPedalProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 25 | `boss-vb2` | BOSS VB-2 Vibrato (1982) | 4 | 0 | `BossVb2VibratoDsp` (`ModulationPedalProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 26 | `boss-pn2` | BOSS PN-2 Tremolo / Pan (1990) | 4 | 0 | `BossPn2TremoloPanDsp` (`ModulationPedalProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 27 | `univibe-hendrix` | Uni-Vibe Estilo Hendrix | 4 | 0 | `HendrixUniVibeDsp` (`ModulationPedalProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |

### 2.4. Tiempo: delays, reverbs y rack (`time` — 8)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 28 | `boss-dm2` | BOSS DM-2 Analog Delay (1981) | 3 | 0 | `BossDm2DelayDsp` (`DelayReverbRackProcessors.ts`) | **`6/8`** | `5.0 s` | `—` | `extra-fx` (y familia `tape-delays-echoes`) | Por definir (solape ROM baseline vs EXTRA FX) |
| 29 | `ibanez-ad9` | Ibanez AD-9 Analog Delay (1982) | 3 | 0 | `IbanezAd9DelayDsp` (`DelayReverbRackProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` (y `tape-delays-echoes`) | Por definir |
| 30 | `boss-dd3` | BOSS DD-3 Digital Delay (1986) | 4 | 0 | `BossDd3DelayDsp` (`DelayReverbRackProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` (y `tape-delays-echoes`) | Por definir |
| 31 | `line6-dl4` | Line 6 DL4 Delay Modeler (1999) | 6 | 0 | `Line6Dl4Dsp` (`DelayReverbRackProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` (y `tape-delays-echoes`) | Por definir |
| 32 | `boss-rv3` | BOSS RV-3 Digital Reverb / Delay (1994) | 6 | 0 | `BossRv3Dsp` (`DelayReverbRackProcessors.ts`) | **`6/8`** | `5.0 s` | `—` | `extra-fx` (y `tape-delays-echoes`) | Por definir (solape ROM baseline vs EXTRA FX) |
| 33 | `ehx-holy-grail` | EHX Holy Grail (2002) | 3 | 0 | `EhxHolyGrailDsp` (`DelayReverbRackProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 34 | `yamaha-spx90` | Yamaha SPX90 Rack (1985) | 5 | 0 | `YamahaSpx90Dsp` (`DelayReverbRackProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 35 | `alesis-midiverb2` | Alesis Midiverb II Rack (1987) | 5 | 0 | `AlesisMidiverbIIDsp` (`DelayReverbRackProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |

### 2.5. Pitch y octavadores (`pitch` — 5)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 36 | `boss-oc2` | BOSS OC-2 Octave (1982) | 4 | 0 | `BossOc2OctaveDsp` (`PitchOctaveProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 37 | `digitech-whammy` | DigiTech Whammy (1989) | 3 | 0 | `DigiTechWhammyDsp` (`PitchOctaveProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 38 | `ehx-pog` | EHX POG (2005) | 5 | 0 | `EhxPogDsp` (`PitchOctaveProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 39 | `boss-ps3` | BOSS PS-3 Digital Pitch Shifter/Delay (1994) | 8 | 0 | `BossPs3Dsp` (`PitchOctaveProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |
| 40 | `boss-ps5` | BOSS PS-5 Super Shifter (1999) | 5 | 0 | `BossPs5SuperShifterDsp` (`PitchOctaveProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |

### 2.6. Filtros, auto-wah y ring mod (`filter` — 6)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 41 | `svf-filter` | Filtro Resonante Variable (LP/BP/HP) | 5 | 0 | `SvfFilterDsp` (`SaturationFilterModProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 42 | `dod-fx25` | DOD FX25 Envelope Filter (80s) | 3 | 0 | `DodFx25Dsp` (`EnvelopeRingFilterProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 43 | `boss-ft2` | BOSS FT-2 Dynamic Filter (1986) | 5 | 0 | `BossFt2Dsp` (`EnvelopeRingFilterProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 44 | `lovetone-meatball` | Lovetone Meatball (1995) | 8 | 0 | `LovetoneMeatballDsp` (`EnvelopeRingFilterProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 45 | `dod-fx13-gonkulator` | DOD FX13 Gonkulator (90s) | 5 | 0 | `DodFx13GonkulatorDsp` (`EnvelopeRingFilterProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 46 | `moog-mf102` | Moog Moogerfooger MF-102 Ring Modulator | 7 | 0 | `MoogMf102RingModDsp` (`EnvelopeRingFilterProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |

### 2.7. Dinámica (`dynamics` — 9)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 47 | `simple-compressor` | Compresor Sencillo (1 Perilla) | 4 | 0 | `SimpleCompressorDsp` (`DynamicsProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 48 | `studio-compressor` | Compresor VCA Avanzado | 8 | 0 | `StudioCompressorDsp` (`DynamicsProcessors.ts`) | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 49 | `boss-cs3` | BOSS CS-3 Compression Sustainer (1986) | 5 | 0 | `BossCs3CompressorDsp` (`DynamicsProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 50 | `dod-fx84-milk-box` | DOD FX84 Milk Box Compressor (90s) | 5 | 0 | `DodFx84MilkBoxDsp` (`DynamicsProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 51 | `opto-compressor` | Compresor Óptico LA-Style | 6 | 0 | Inline en `UniversalDspProcessorInstance` | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 52 | `soft-limiter` | Limitador Analógico Suave | 4 | 0* | Inline en `UniversalDspProcessorInstance` (`lookaheadMs` añade latencia) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 53 | `brickwall-limiter` | Limitador Brickwall de Estudio | 4 | 96 | `BrickwallLimiterDsp` (`DynamicsProcessors.ts`) | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 54 | `noise-gate` | Puerta de Ruido (Noise Gate) | 6 | 0 | `NoiseGateDsp` (`DynamicsProcessors.ts`) | `8/8` | `0.25 s` | `—` | `case-base`, `extra-fx` | Por definir |
| 55 | `dynamic-expander` | Expansor Dinámico | 5 | 0 | `DynamicExpanderDsp` (`DynamicsProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |

### 2.8. Espacialización (`spatial` — 2)

| # | `runtimeTypeId` | Nombre visible | Params | Lat. (smp) | Implementación DSP real | ROM base | Cola | Dist. descriptor | Catálogo actual | Decisión `EXTRA FX ROM` |
|---:|---|---|---:|---:|---|---|---|---|---|---|
| 56 | `stereo-imager` | Procesador Estéreo M/S | 4 | 0 | `StereoImagerDsp` (`TimeSpatialProcessors.ts`) | `—` | `0.25 s` | `—` | `extra-fx` | Por definir |
| 57 | `haas-spatializer` | Espacializador Haas / Profundidad | 4 | 0 | `HaasSpatializerDsp` (`TimeSpatialProcessors.ts`) | `—` | `5.0 s` | `—` | `extra-fx` | Por definir |

---

## 3. Procesadores legacy ocultos (`LEGACY_HIDDEN_DESCRIPTORS`: 16)

Registrados con `hidden = true` en `universalProcessorRegistry` únicamente para compatibilidad de sesiones antiguas. **No deben incluirse como efectos nuevos en `EXTRA FX ROM`.**

| # | `runtimeTypeId` | Nombre visible | Cat. | Formato | Params | Implementación DSP real | Cola | Nota |
|---:|---|---|---|---|---:|---|---|---|
| 1 | `tape-saturator` | Saturador Armónico Válvula/Cinta (Legacy) | `saturation` | stereo/mono | 4 | Inline en `UniversalDspProcessorInstance` | `0.25 s` | Compatibilidad legacy |
| 2 | `tube-overdrive` | Overdrive de Válvula (Legacy) | `saturation` | stereo/mono | 5 | `TubeOverdriveDsp` (`SaturationFilterModProcessors.ts`) | `0.25 s` | Compatibilidad legacy |
| 3 | `analog-distortion` | Distorsión Analógica (Legacy) | `saturation` | stereo/mono | 4 | `AnalogDistortionDsp` (`SaturationFilterModProcessors.ts`) | `0.25 s` | Compatibilidad legacy |
| 4 | `vintage-fuzz` | Fuzz Vintage (Legacy) | `saturation` | stereo/mono | 5 | `VintageFuzzDsp` (`SaturationFilterModProcessors.ts`) | `0.25 s` | Compatibilidad legacy |
| 5 | `mono-chorus` | Chorus Analógico (Legacy Mono) | `modulation` | **mono-only** | 3 | Inline `chorusBufL` (compartido con `stereo-chorus`) | `5.0 s` | Ver sección 4 |
| 6 | `stereo-chorus` | Chorus Estéreo (Legacy) | `modulation` | stereo/mono | 3 | Inline `chorusBufL/R` (compartido con `mono-chorus`) | `5.0 s` | Ver sección 4 |
| 7 | `analog-flanger` | Flanger Analógico (Legacy) | `modulation` | stereo/mono | 5 | `AnalogFlangerDsp` (`SaturationFilterModProcessors.ts`) | `5.0 s` | Compatibilidad legacy |
| 8 | `optical-phaser` | Phaser Óptico (Legacy) | `modulation` | stereo/mono | 5 | `OpticalPhaserDsp` (`SaturationFilterModProcessors.ts`) | `5.0 s` | Compatibilidad legacy |
| 9 | `mono-tremolo` | Tremolo & Vibrato (Legacy Mono) | `modulation` | **mono-only** | 4 | `TremoloVibratoDsp.processMono()` (`SaturationFilterModProcessors.ts`) | `0.25 s` | Ver sección 4 |
| 10 | `tremolo-vibrato` | Tremolo & Vibrato (Legacy Estéreo) | `modulation` | stereo/mono | 5 | `TremoloVibratoDsp.process()` (`SaturationFilterModProcessors.ts`) | `0.25 s` | Ver sección 4 |
| 11 | `bbd-delay` | Delay BBD (Legacy) | `time` | stereo/mono | 4 | Inline `delayBufL/R` en `UniversalDspProcessorInstance` | `5.0 s` | Compatibilidad legacy |
| 12 | `digital-pingpong-delay` | Delay Ping-Pong Estéreo (Legacy) | `time` | stereo/mono | 5 | `PingPongDelayDsp` (`TimeSpatialProcessors.ts`) | `5.0 s` | Compatibilidad legacy |
| 13 | `reverse-delay` | Reverse Delay (Legacy) | `time` | stereo/mono | 4 | `ReverseDelayDsp` (`TimeSpatialProcessors.ts`) | `5.0 s` | Compatibilidad legacy |
| 14 | `spring-reverb` | Reverb de Muelles (Legacy) | `time` | stereo/mono | 4 | Inline `combBufL/R` + `apBufL/R` en `UniversalDspProcessorInstance` | `5.0 s` | Compatibilidad legacy |
| 15 | `studio-plate-reverb` | Reverb de Placa (Legacy) | `time` | stereo/mono | 5 | `PlateReverbDsp` (`TimeSpatialProcessors.ts`) | `5.0 s` | Compatibilidad legacy |
| 16 | `reverse-reverb` | Reverse Reverb (Legacy) | `time` | stereo/mono | 5 | `ReverseReverbDsp` (`TimeSpatialProcessors.ts`) | `5.0 s` | Compatibilidad legacy |

---

## 4. Análisis de código compartido y posibles solapamientos técnicos

Verificación directa sobre los archivos fuente (`src/dsp/effects/` y `src/machines/`):

1. **Compartición real de DSP (intencional, solo en legacy):**
   - `mono-chorus` y `stereo-chorus` comparten el mismo kernel inline de buffers modulados (`chorusBufL`/`chorusBufR` en `UniversalProcessorCatalog.ts:1663–1689`).
   - `mono-tremolo` y `tremolo-vibrato` comparten la misma clase `TremoloVibratoDsp` (`SaturationFilterModProcessors.ts:606`, métodos `processMono()` y `process()`).
2. **Cero duplicación de clases entre los 57 activos:** cada uno de los 57 procesadores activos apunta a una clase DSP distinta o a su propio bloque inline exclusivo.
3. **Solapamientos funcionales (NO duplicación de código DSP):**
   - **Ecos BBD nativos vs. universales:** `YamahaMm30BbdEcho` (MN3008 de 2048 etapas + NE571N), `ClarionXa5500EchoUnit` (echo-1/echo-2 fijo), `boss-dm2` (`BossDm2DelayDsp`), `ibanez-ad9` (`IbanezAd9DelayDsp`) y `bbd-delay` legacy (kernel inline) son **implementaciones completamente distintas**; no comparten código ni deben fusionarse.
   - **Cintas y saturación:** `case-reel-tape` (`ReelTapeMachinesDsp`), `geloso-g257-tape` (`GelosoG257TapeDsp`) y `tape-saturator` legacy (inline) son **tres motores DSP distintos**.
   - **Filtros/EQ:** `hpf-80hz`, `warm-tilt`, `parametric-bus-eq` (todos construidos sobre primitivas `BiquadFilter` compartidas, como es normal) frente a `console-3band-eq` (`Console3BandEqDsp`) y `svf-filter` (`SvfFilterDsp`).
   - **Familias transversales:** `case-reel-tape` aparece actualmente tanto en `pkg:extra-fx` como en `pkg:extra-tapes` (en `MasterProductCatalog.ts`); `boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `boss-rv3` (y 3 legacy) aparecen además como colección secundaria `tape-delays-echoes`. En la arquitectura propuesta se referencian por `canonicalId` sin duplicarse.

---

## 5. Resumen rápido para la toma de decisión (`EXTRA FX ROM`)

| Grupo | Cantidad | Estado actual | Nota para decisión futura |
|---|---:|---|---|
| **Baseline en las 8 ROMs** (`bypass`, `hpf-80hz`, `warm-tilt`, `noise-gate`, `studio-compressor`, `opto-compressor`, `parametric-bus-eq`, `brickwall-limiter`) | **8** | En `RomCatalog.ts` (8/8) y `BASE_COMMON_CORE_FX` | Decidir si permanecen como base común o se referencian también desde `EXTRA FX ROM`. |
| **Baseline adicional en las 6 ROMs con AUX** (`boss-dm2`, `boss-rv3`) | **2** | En `RomCatalog.ts` (6/8); **no** en `BASE_COMMON_CORE_FX` | Resolver Discrepancia D2 (8 vs 10). |
| **Familia Geloso `case-full`** (`geloso-g257-tape`, `geloso-g257-tube-amp`) | **2** | `commercialDistribution: 'case-full'` (`GelosoFamilyManifest.ts`) | Ya identificados en `GELOSO EXTRA FX`. |
| **Grabador de cinta abierta** (`case-reel-tape`) | **1** | En `pkg:extra-fx` y `pkg:extra-tapes` | Decidir pertenencia principal (no se duplica DSP). |
| **Universal incluido sin excepciones** (`proco-rat`) | **1** | `commercialDistribution: 'universal-included'` (`CommercialEntitlements.ts`) | Actualizado desde estado previo `undefined`/`extra-fx`; ver `docs/CASE_PORCO_CAT_PACKRAT_AUDIT_AND_SPEC.md`. |
| **Resto de procesadores activos universales** | **43** | `commercialDistribution: undefined` | Totalmente abiertos (`Por definir`) para `EXTRA FX ROM` u otras expansiones (antes 44 antes de universalizar `proco-rat`). |
| **Legacy ocultos** | **16** | `hidden = true` en registro | Preservar ocultos solo para compatibilidad de sesiones. |
| **Nativos de hardware** | **3** | Embebidos en `Mm30MixerUnit` y `ClarionXa5500MixerUnit` | Permanecen ligados a su hardware anfitrión. |
| **Total** | **76** | `57 activos + 16 legacy + 3 nativos` | `8 + 2 + 2 + 1 + 1 + 43 = 57` activos exactos. |

---

## 6. Mapeo visual de taxonomía oficial aplicada (`src/catalog/FxTaxonomy.ts`)

La organización visual de los selectores de **C.A.S.E. FULL FULL** utiliza `src/catalog/FxTaxonomy.ts` como fuente única de verdad, manteniendo intacta la columna **«Decisión `EXTRA FX ROM`»** (`Por definir` en los 43 procesadores abiertos):

| Categoría principal oficial | Subcategoría oficial | Cantidad | Efectos clave |
|---|---|---:|---|
| **`TAPE SATURATION & COLOR`** | `tape-saturation-color` (especializada) | **3** | `case-reel-tape`, `geloso-g257-tape`, `line-transformer` |
| **`AMPS & SPEAKERS SIM`** | `amps-speakers-sim` (especializada) | **1** | `geloso-g257-tube-amp` |
| **`EXTRA FX`** | `eq` — Ecualización de Estudio | **4** | `hpf-80hz`, `warm-tilt`, `parametric-bus-eq`, `console-3band-eq` |
| **`EXTRA FX`** | `dynamics` — Compresión y Dinámica | **9** | `simple-compressor`, `studio-compressor`, `boss-cs3`, `dod-fx84-milk-box`, `opto-compressor`, `soft-limiter`, `brickwall-limiter`, `noise-gate`, `dynamic-expander` |
| **`EXTRA FX`** | `saturation` — Distorsión, Overdrive y Fuzz | **11** | `proco-rat`, **`boss-sd1`**, `boss-ds2`, `boss-hm2`, `ehx-russian-big-muff`, `ehx-lpb1`, `mxr-micro-amp`, `zvex-fuzz-factory`, `marshall-shredmaster`, `dod-fx69-grunge`, `zvex-woolly-mammoth` |
| **`EXTRA FX`** | `modulation` — Chorus, Flanger, Phaser y Mod | **7** | `boss-ch1`, `ehx-small-clone`, `boss-bf3`, `boss-ph3`, `boss-vb2`, `boss-pn2`, `univibe-hendrix` |
| **`EXTRA FX`** | `time` — Delay, Reverb y Rack | **8** | `boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2` |
| **`EXTRA FX`** | `pitch` — Pitch y Octavadores | **5** | `boss-oc2`, `digitech-whammy`, `ehx-pog`, `boss-ps3`, `boss-ps5` |
| **`EXTRA FX`** | `filter` — Filtros, Auto-Wah y Ring Mod | **6** | `svf-filter`, `dod-fx25`, `boss-ft2`, `lovetone-meatball`, `dod-fx13-gonkulator`, `moog-mf102` |
| **`EXTRA FX`** | `spatial` — Imagen Espacial | **2** | `stereo-imager`, `haas-spatializer` |
| *Utilidad (líder fijo)* | `utility` | **1** | `bypass` |
| **Total activos** | | **57** | Sin duplicados ni subcategorías inventadas |

**Nota factual:** `boss-sd1` (*BOSS SD-1 Super OverDrive (1981)*) se muestra exclusivamente bajo `EXTRA FX — Distorsión, Overdrive y Fuzz` (no existe subcategoría `OVERDRIVE` aislada). Esta actualización visual no altera la distribución comercial vigente (tras la reversión del turno previo, `fx:boss-sd1` continúa en `case-full` / `['case-full-full', 'extra-fx']`).

