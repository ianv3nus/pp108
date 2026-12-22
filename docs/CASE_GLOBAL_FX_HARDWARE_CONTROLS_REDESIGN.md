# C.A.S.E. — Rediseño global de controles de efectos

## Resumen ejecutivo

Se reemplazaron los sliders horizontales nativos (`<input type="range">`) y los botones/selects genéricos en **todas** las interfaces de edición de efectos de C.A.S.E. por controles físicos reutilizables (`RotaryKnob`, `LinearFader`, pulsadores/switches e interruptores rotativos paso a paso), con **identidad visual individual por tipo de efecto** e independiente del chasis activo del portaestudio (`--case-accent` / `.chassis-*`).

No se modificaron `src/dsp/effects/UniversalProcessorDescriptors.ts`, los motores DSP, los rangos, los pasos, los valores predeterminados, las unidades, las claves de parámetros, `onUpdateSlotParams`, los targets de automatización (`fx:${slot.id}:${key}`, `fx:${slot.id}:bypass`, `um:${inst.instanceId}:${schema.key}`), la persistencia ni los componentes de hardware propios de los portaestudios (`AriaHardwareControls.tsx`, `YamahaHardwareParts.tsx`, `ClarionHardwareParts.tsx`).

---

## Arquitectura del sistema visual

1. **Registro independiente de identidad visual** — `/src/ui/effects/fxVisualRegistry.ts`
   - Separado de `UniversalProcessorDescriptors.ts` y de los contratos DSP.
   - Define `FX_VISUAL_IDENTITY_MAP` para los **73 descriptores existentes** (**57** activos en `UNIVERSAL_PROCESSOR_CATALOG` + **16** en `LEGACY_HIDDEN_DESCRIPTORS`) más una identidad de fallback segura.
   - Expone `getFxVisualIdentity`, `getEffectiveParamValueLabels`, `resolveFxParamControlKind`, `formatFxParamValue`, `buildFxKnobVisualStyle` y `buildFxFaderVisualStyle`.
   - Añade etiquetas **exclusivamente visuales** (`paramDisplayLabels`) para parámetros discretos que no incluyen `valueLabels` en el descriptor DSP, sin alterar sus valores numéricos:
     - `line-transformer.voicing`: `['108X (UTC)', '4001B', 'V178', '111C', '1166', 'O-12']` (verificados contra `LineTransformerProcessor.ts`).
     - `line-transformer.oversampling`: `['1×', '2×', '4×', '8×', '16×', '32×']`.
     - Interruptores y modos de `line-transformer` (`crushX2`, `boost`, `dna`, `dcFilter`), `boss-ds2.turboMode`, `ehx-small-clone.depthSwitch`, `boss-bf3.mode`, `boss-ph3.mode`, `boss-pn2.mode`, `univibe-hendrix.mode`, `boss-dd3.hold`, `line6-dl4.model`, `boss-rv3.mode`, `ehx-holy-grail.mode`, `yamaha-spx90.program`, `alesis-midiverb2.program`, `digitech-whammy.mode`, `boss-ps5.mode`, `svf-filter.mode`, `boss-ft2.mode`, `lovetone-meatball.filterMode`, `moog-mf102.rangeHi`, `moog-mf102.lfoWaveSq`.

2. **Controles físicos discretos** — `/src/ui/effects/FxHardwareControls.tsx`
   - `FxLedIndicator`: LED indicador encendido/apagado con halo propio del efecto.
   - `FxBypassFootswitch`: footswitch/interruptor de bypass con estilos `stomp`, `rack` e `industrial`; preserva `data-testid="fx-editor-bypass-btn"` y textos `ACTIVO (ON)` / `BYPASS (OFF)`.
   - `FxToggleSwitch`: switch de 2 estados (`role="switch"`) con botones opcionales `-opt-0` / `-opt-1`.
   - `FxButtonBank`: banco de pulsadores iluminados para parámetros discretos cortos (`aria-pressed`, `optTestIdPrefix`).
   - `FxRotarySelector`: selector rotativo paso a paso basado en `RotaryKnob` (`stepped`) + chips seleccionables que preservan `optTestIdPrefix`.

3. **Renderer compartido** — `/src/ui/effects/FxParameterPanel.tsx`
   - Clasifica cada parámetro según `resolveFxParamControlKind`.
   - Renderiza `variant="modal"` y `variant="compact"` conectando `onUpdateParam` y `onAutomationTouch` directamente (sin doble wrapping con `useCoalescedRangeDragProps`).
   - Preserva `fx-editor-wetdry-slider`, `fx-editor-wetdry-value`, `fx-editor-param-${spec.key}-value` y `fx-editor-param-${spec.key}-opt-${idx}` cuando `preserveModalTestIds` está activo.

4. **CSS con profundidad limitada al scope de FX** — `/src/index.css`
   - El reset global `*` (líneas 675–686) permanece **intacto**.
   - Se añadieron clases con prefijo `.case-fx-*` (`.case-fx-surface` con acabados `brushed`, `crinkle`, `enamel`, `hammertone`, `rack`, `bakelite`, `walnut`, `.case-fx-panel`, `.case-fx-well`, `.case-fx-screw`, `.case-fx-led`, `.case-fx-knob-outer`, `.case-fx-knob-cap[data-shape=...]`, `.case-fx-fader-slot`, `.case-fx-fader-cap`, `.case-fx-switch-well`, `.case-fx-switch-bat`, `.case-fx-pushbtn`, `.case-fx-footswitch`, `.case-fx-silkscreen`).

---

## Extensiones retrocompatibles a controles base

### `/src/ui/controls/RotaryKnob.tsx`
- Nuevas props opcionales: `visualStyle` (`RotaryKnobVisualStyle`), `ariaLabel`, `dataTestId`, `valueTestId`, `valueDisplayMode?: 'hover' | 'always'` (default `'hover'`), `stepped`, `stepCount`, `hideLabel`.
- Formas de capuchón soportadas: `round`, `fluted`, `chickenhead`, `skirted`, `metal`, `bakelite`.
- Correcciones de robustez:
  - Guarda contra `NaN` cuando `max === min`.
  - Alineación de snap al mínimo (`min + Math.round((next - min) / step) * step`).
  - Incremento seguro de teclado/rueda para rangos pequeños o discretos.
  - Soporte de teclas `Home` y `End`.
- Comportamiento de consola intacto cuando se omiten las nuevas props.

### `/src/ui/controls/LinearFader.tsx`
- Nuevas props opcionales (modo FX parametrizado): `min`, `max`, `step`, `disabled`, `orientation?: 'vertical' | 'horizontal'`, `snapValue`, `scaleMarks`, `formatValue`, `formatEditValue`, `parseValue`, `ariaLabel`, `dataTestId`, `valueTestId`, `valueDisplayMode?: 'inline' | 'header' | 'hidden'`, `visualStyle`, `hideLabel`.
- Modo legacy `0..1` (`snap 0.7`, `SCALE_MARKS`/`X15_SCALE_MARKS`, dB) intacto cuando se omiten `min`/`max`.

---

## Criterios de asignación parámetro → control

- **Rotary knob**: ganancia, volumen de carácter, drive, resonancia, feedback, tiempo, decay, tono y otros continuos.
- **Linear fader** (horizontal o vertical): `mix` / wet-dry, `dryLevel` / niveles de mezcla, niveles de entrada/salida lineales cuando aportan mejor lectura física.
- **Toggle switch**: parámetros de 2 estados (`min..max` con 2 posiciones o `valueLabels.length === 2`).
- **Button bank**: parámetros discretos de 3 posiciones o modos compactos con etiquetas cortas.
- **Rotary selector**: parámetros discretos con múltiples posiciones/versiones/programas (p. ej. `proco-rat.version`, `boss-ps3.mode`, `line-transformer.voicing`, `line-transformer.oversampling`).

---

## Interfaces de edición actualizadas

| Archivo | Cambio realizado |
| --- | --- |
| `/src/ui/routing/ProcessorEditModal.tsx` | Chasis por efecto (`data-fx-identity`, `data-finish`, tornillos, LED, badge, `FxBypassFootswitch`), `onAutomationTouch` en bypass, `FxParameterPanel` con `preserveModalTestIds`. |
| `/src/ui/routing/ReelTapeMachinesEditor.tsx` | 6 `RotaryKnob` (`input`, `output`, `calibration`, `bass`, `wow`, `nr`) + `LinearFader` horizontal (`mix`), pulsadores `.case-fx-pushbtn` + `FxLedIndicator`, identidad `case-reel-tape`, preservando `reel-tape-*-slider` / `fx-editor-wetdry-slider` y VU en vivo. |
| `/src/ui/dialogs/UniversalRoutingDialog.tsx` | `renderSlotEditor` migrado a `FxParameterPanel` (`variant="compact"`); 6 sliders de send/return gain/pan migrados a `LinearFader` horizontal con `onTouchChange`. |
| `/src/ui/routing/UniversalFxDock.tsx` | Sliders de retorno `volume` y `pan` migrados a `LinearFader` horizontal con `onTouchChange`; se eliminó `useCoalescedRangeDragProps` sin uso. |
| `/src/ui/mtr642/Mtr642VirtualFxPanel.tsx` | Las 3 pestañas (`channel-inserts`, `master-fx`, `legacy`) migradas a `FxParameterPanel` (`variant="compact"`) y fader de retorno `mtr-master-${busId}-return` migrado a `LinearFader` horizontal. |
| `/src/ui/components/UniversalModulesManagerDialog.tsx` | Controles nativos migrados a `FxToggleSwitch`, `FxButtonBank`, `LinearFader` y `RotaryKnob`, preservando `onUpdateParameters` y etiquetas `um:${inst.instanceId}:${schema.key}`. |
| `/src/ui/cutecMr402/CutecMr402ConsoleView.tsx` | Sliders inline `RTN` (`master-${item.testKey}-return-slider`) y `WET` (`master-${item.testKey}-wetdry-slider`) migrados a `LinearFader` horizontal compacto. |
| `/src/ui/yamahaMt44/YamahaRb30RackView.tsx` | Slider inline `RTN` (`master-${testKey}-return-slider`) migrado a `LinearFader` horizontal compacto (`#6d9ac8`) con `beginTouch`/`endTouch`. |
| `/src/ui/clarion5500/ClarionRackView.tsx` | Slider inline `RTN` (`master-${testKey}-return-slider`) migrado a `LinearFader` horizontal compacto (`#8cc63f`) con `beginTouch`/`endTouch`. |

### Archivos nuevos creados
- `/src/ui/effects/fxVisualRegistry.ts`
- `/src/ui/effects/FxHardwareControls.tsx`
- `/src/ui/effects/FxParameterPanel.tsx`
- `/src/tests/ui/FxHardwareControlsRedesign.test.tsx`
- `/docs/CASE_GLOBAL_FX_HARDWARE_CONTROLS_REDESIGN.md`

---

## Cobertura de identidades visuales (73 / 73)

### Catálogo activo (57)
| Tipo | Familia / Referencia | Acabado | Capuchón | Badge | Ref. real |
| --- | --- | --- | --- | --- | --- |
| `bypass` | Direct Signal Path | `rack` | `round` | `BYPASS` | No |
| `hpf-80hz` | Studio Filter Module | `brushed` | `metal` | `HPF` | No |
| `warm-tilt` | Analog Tilt EQ | `brushed` | `skirted` | `TILT EQ` | No |
| `parametric-bus-eq` | Stereo Bus EQ | `rack` | `skirted` | `BUS EQ` | No |
| `console-3band-eq` | Console Channel EQ | `rack` | `fluted` | `3-BAND EQ` | No |
| `case-reel-tape` | Studer A827 / A80 RC Reference | `brushed` | `metal` | `REEL TAPE` | Sí |
| `geloso-g257-tape` | Geloso G-257 (1962–1964) | `bakelite` | `bakelite` | `GELOSO G-257` | Sí |
| `geloso-g257-tube-amp` | Geloso G-257 Tube Mod | `hammertone` | `chickenhead` | `TUBE AMP MOD` | Sí |
| `line-transformer` | True Iron Transformer | `brushed` | `metal` | `LINE TX` | Sí |
| `proco-rat` | JHS Pack Rat | `crinkle` | `chickenhead` | `JHS PACK RAT` | Sí |
| `boss-sd1` | BOSS SD-1 Super OverDrive | `enamel` | `fluted` | `SD-1` | Sí |
| `boss-ds2` | BOSS DS-2 Turbo Distortion | `enamel` | `fluted` | `DS-2` | Sí |
| `boss-hm2` | BOSS HM-2 Heavy Metal | `enamel` | `fluted` | `HM-2` | Sí |
| `ehx-russian-big-muff` | EHX Russian Big Muff (1990) | `hammertone` | `skirted` | `BIG MUFF` | Sí |
| `ehx-lpb1` | EHX LPB-1 Booster | `brushed` | `fluted` | `LPB-1` | Sí |
| `mxr-micro-amp` | MXR Micro Amp (M133) | `enamel` | `skirted` | `MICRO AMP` | Sí |
| `zvex-fuzz-factory` | Z.Vex Fuzz Factory (1995) | `enamel` | `chickenhead` | `FUZZ FACTORY` | Sí |
| `marshall-shredmaster` | Marshall ShredMaster (1991) | `brushed` | `skirted` | `SHREDMASTER` | Sí |
| `dod-fx69-grunge` | DOD FX69 Grunge (1993) | `crinkle` | `fluted` | `FX69 GRUNGE` | Sí |
| `zvex-woolly-mammoth` | Z.Vex Woolly Mammoth | `hammertone` | `chickenhead` | `WOOLLY` | Sí |
| `boss-ch1` | BOSS CH-1 Super Chorus | `enamel` | `fluted` | `CH-1` | Sí |
| `ehx-small-clone` | EHX Small Clone (1979) | `brushed` | `skirted` | `SMALL CLONE` | Sí |
| `boss-bf3` | BOSS BF-3 Flanger | `enamel` | `fluted` | `BF-3` | Sí |
| `boss-ph3` | BOSS PH-3 Phase Shifter | `enamel` | `fluted` | `PH-3` | Sí |
| `boss-vb2` | BOSS VB-2 Vibrato (1982) | `enamel` | `fluted` | `VB-2` | Sí |
| `boss-pn2` | BOSS PN-2 Tremolo/Pan | `enamel` | `fluted` | `PN-2` | Sí |
| `univibe-hendrix` | Uni-Vibe Estilo Hendrix | `crinkle` | `skirted` | `UNI-VIBE` | Sí |
| `boss-dm2` | BOSS DM-2 Analog Delay (1981) | `enamel` | `fluted` | `DM-2` | Sí |
| `ibanez-ad9` | Ibanez AD-9 Analog Delay (1982) | `enamel` | `skirted` | `AD-9` | Sí |
| `boss-dd3` | BOSS DD-3 Digital Delay (1986) | `enamel` | `fluted` | `DD-3` | Sí |
| `line6-dl4` | Line 6 DL4 Delay Modeler (1999) | `hammertone` | `skirted` | `DL4` | Sí |
| `boss-rv3` | BOSS RV-3 Reverb/Delay | `enamel` | `fluted` | `RV-3` | Sí |
| `ehx-holy-grail` | EHX Holy Grail (2002) | `brushed` | `skirted` | `HOLY GRAIL` | Sí |
| `yamaha-spx90` | Yamaha SPX90 Rack (1985) | `rack` | `metal` | `SPX90` | Sí |
| `alesis-midiverb2` | Alesis Midiverb II (1987) | `rack` | `round` | `MIDIVERB II` | Sí |
| `boss-oc2` | BOSS OC-2 Octave (1982) | `enamel` | `fluted` | `OC-2` | Sí |
| `digitech-whammy` | DigiTech Whammy (1989) | `enamel` | `chickenhead` | `WHAMMY` | Sí |
| `ehx-pog` | EHX POG (2005) | `brushed` | `fluted` | `POG` | Sí |
| `boss-ps3` | BOSS PS-3 Digital Pitch Shifter | `enamel` | `fluted` | `PS-3` | Sí |
| `boss-ps5` | BOSS PS-5 Super Shifter | `enamel` | `fluted` | `PS-5` | Sí |
| `svf-filter` | State-Variable Filter | `rack` | `skirted` | `SVF FILTER` | No |
| `dod-fx25` | DOD FX25 Envelope Filter | `crinkle` | `fluted` | `FX25` | Sí |
| `boss-ft2` | BOSS FT-2 Dynamic Filter | `enamel` | `fluted` | `FT-2` | Sí |
| `lovetone-meatball` | Lovetone Meatball (1995) | `enamel` | `chickenhead` | `MEATBALL` | Sí |
| `dod-fx13-gonkulator` | DOD FX13 Gonkulator | `crinkle` | `fluted` | `FX13 GONK` | Sí |
| `moog-mf102` | Moog Moogerfooger MF-102 | `walnut` | `skirted` | `MF-102` | Sí |
| `simple-compressor` | Studio Dynamics (1-Knob) | `rack` | `skirted` | `COMP` | No |
| `studio-compressor` | VCA Bus Compressor | `brushed` | `fluted` | `VCA COMP` | No |
| `boss-cs3` | BOSS CS-3 Compression Sustainer | `enamel` | `fluted` | `CS-3` | Sí |
| `dod-fx84-milk-box` | DOD FX84 Milk Box | `enamel` | `fluted` | `MILK BOX` | Sí |
| `opto-compressor` | Optical Leveling Amplifier | `brushed` | `skirted` | `OPTO LA` | No |
| `soft-limiter` | Analog Soft Limiter | `brushed` | `bakelite` | `SOFT LIM` | No |
| `brickwall-limiter` | Mastering Brickwall Limiter | `rack` | `metal` | `BRICKWALL` | No |
| `noise-gate` | Studio Noise Gate | `rack` | `round` | `GATE` | No |
| `dynamic-expander` | Dynamic Expander | `rack` | `round` | `EXPANDER` | No |
| `stereo-imager` | M/S Stereo Imager | `brushed` | `metal` | `M/S IMAGER` | No |
| `haas-spatializer` | Haas Depth Spatializer | `brushed` | `skirted` | `HAAS` | No |

### Descriptores legacy ocultos (16)
| Tipo | Familia | Acabado | Capuchón | Badge |
| --- | --- | --- | --- | --- |
| `tape-saturator` | Legacy Tape Saturator | `brushed` | `bakelite` | `TAPE SAT` |
| `tube-overdrive` | Legacy Tube Overdrive | `hammertone` | `chickenhead` | `TUBE OD` |
| `analog-distortion` | Legacy Analog Distortion | `crinkle` | `fluted` | `DIST` |
| `vintage-fuzz` | Legacy Vintage Fuzz | `hammertone` | `skirted` | `FUZZ` |
| `mono-chorus` | Legacy Chorus Mono | `enamel` | `fluted` | `CHORUS` |
| `stereo-chorus` | Legacy Chorus Stereo | `enamel` | `fluted` | `ST CHORUS` |
| `analog-flanger` | Legacy Analog Flanger | `enamel` | `fluted` | `FLANGER` |
| `optical-phaser` | Legacy Optical Phaser | `enamel` | `skirted` | `PHASER` |
| `mono-tremolo` | Legacy Tremolo Mono | `hammertone` | `chickenhead` | `TREM` |
| `tremolo-vibrato` | Legacy Tremolo/Vibrato | `hammertone` | `chickenhead` | `TREM/VIB` |
| `bbd-delay` | Legacy BBD Delay | `enamel` | `fluted` | `BBD DELAY` |
| `digital-pingpong-delay` | Legacy Ping-Pong Delay | `rack` | `metal` | `PING-PONG` |
| `reverse-delay` | Legacy Reverse Delay | `rack` | `metal` | `REV DELAY` |
| `spring-reverb` | Legacy Spring Reverb | `brushed` | `bakelite` | `SPRING` |
| `studio-plate-reverb` | Legacy Plate Reverb | `brushed` | `metal` | `PLATE` |
| `reverse-reverb` | Legacy Reverse Reverb | `rack` | `metal` | `REV VERB` |

---

## Verificación ejecutada y estado honesto

1. **Compilación (`compile_applet` / `vite build`)**: OK (`Build succeeded - the applet is compiled`).
2. **Type-check (`lint_applet` / `tsc --noEmit`)**: OK (`Linting completed successfully`).
3. **Auditoría de sliders nativos restantes**: `grep` sobre `src/ui/routing/`, `src/ui/effects/`, `UniversalRoutingDialog.tsx`, `Mtr642VirtualFxPanel.tsx` y `UniversalModulesManagerDialog.tsx` devolvió **0 coincidencias** de `type="range"`.
4. **Verificación runtime SSR con `npx tsx`**:
   - Cobertura de registro: `57` activos + `16` legacy = `73` descriptores, `0` faltantes, `0` huérfanos.
   - `ProcessorEditModal` renderizado vía `renderToStaticMarkup` para los **73/73** descriptores sin `input[type="range"]` y sin `NaN`.
   - `Mtr642VirtualFxPanel` renderizado en las 3 pestañas (`channel-inserts`, `master-fx`, `legacy`) sin `input[type="range"]` ni `NaN`, verificando `mtr-master-fx-a-return` y `mtr-master-fx-b-return`.
   - Controles legacy/FX (`RotaryKnob`, `LinearFader`), `data-testid` clave (`proco-rat`, `boss-sd1`, `boss-ps3`, `ehx-pog`, `line-transformer`, `case-reel-tape`) e independencia de chasis (`chassis-tascam-244` vs `chassis-clarion-5500`) verificados OK.
5. **Pendientes reales en este entorno**:
   - **Suite Vitest**: `vitest` no está instalado en `node_modules` / `package.json`, por lo que `/src/tests/ui/FxHardwareControlsRedesign.test.tsx` (y los tests Vitest preexistentes) no pudieron ejecutarse mediante el runner de Vitest en este contenedor.
   - **Inspección visual interactiva en Preview**: queda pendiente revisar visualmente en el navegador Preview el acabado, contraste, arrastre con puntero, edición numérica y comportamiento TOUCH/LATCH a lo largo de los distintos efectos y chasis de portaestudio.
