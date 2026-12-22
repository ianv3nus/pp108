# C.A.S.E. — Integración de ARIA STUDIOTRACK IIII R504 (1984), MTR 6-4-2 (1984) y C.A.S.E. MIXER BAY

## 1. Resumen ejecutivo

Se incorporaron a C.A.S.E. dos unidades históricas independientes de 1984 y una capa modular de selección y conexión de mixers sin modificar ninguna de las ocho ROMs cerradas ni reabrir las Etapas 1–9:

- **ARIA STUDIOTRACK IIII R504 (1984):** grabador de cassette compacto de cuatro pistas en formato rack, velocidad fija `3¾ ips` (`9,525 cm/s`), pitch `±10 %`, formulación High Bias / CrO₂ (`70 µs`), sistema propietario **Aria NR** (aproximación DSP complementaria, activo fijo, sin controles de usuario), sin EQ ni mixer completo, 4 loops individuales `EFFECT SEND/RETURN` con puente U-Joint, bounce mono interno sin realce automático de agudos, `MEMORY STOP` en `000`, punch-in por footswitch momentáneo normalmente abierto (NO) y matriz individual sobre los 20 perfiles de `CompactCassetteLibrary`.
- **MTR 6-4-2 (1984):** mixer independiente de 6 canales de entrada, 4 grupos de grabación (`TAPE LINE OUT 1–4`) y 2 buses principales estéreo (`STEREO OUTPUT`). Preamplificador propio `PreampMtr642` (`50 kΩ`, pad de línea `-30 dB` en CH 1–2), EQ propio `EqMtr642` (`80 Hz / 2 kHz / 12 kHz ±18 dB`), `AUX 1` (`PRE/POST` en CH 1–2; `TAPE CUE` en CH 3–6), `AUX 2` mono post-fader con retorno asignable a grupos/estéreo, indicador LED rojo de pico `PPI` post-EQ por canal (sin vúmetros), `2 TRACK IN` (`MIX/PLAYBACK`), `PHONES` estéreo y `PHONES AUX 1` mono. **Las 6 inserciones por canal permanecen estrictamente en estado `PENDING` (deshabilitadas, ocultas y fuera del DSP).**
- **C.A.S.E. MIXER BAY:** registro modular (`yamaha-mm30`, `mtr-642`) con perfiles de conexión explícitos y estado persistente independiente por unidad (`MixerBaySessionState`). No duplica motores ni altera la arquitectura original de `Yamaha MT44`, `Yamaha MM30` ni `Yamaha PB44`.

No se implementaron mixers futuros no solicitados (`RM602`, `Allen & Heath 621`, `AD045`, `TASCAM M-16`).

---

## 2. Fuentes históricas consultadas

- Manual de usuario Aria Studiotrack IIII R504: `https://boombox.sk/files/PDF/aria_studiotrack_iiii_504.pdf`
- *One Two Testing*, abril de 1984 (reseña Aria R504): `https://www.muzines.co.uk/articles/aria-r504-four-track-cassette-deck/6517`
- *One Two Testing*, junio de 1984 (*Fourplay*): `https://www.muzines.co.uk/articles/fourplay/6555`
- *Mix*, julio de 1984: `https://www.worldradiohistory.com/Archive-All-Audio/Mix-Magazine/80s/84/Mix-1984-07.pdf`
- *One Two Testing*, enero de 1985 (*Four-Track Cassette Machines*): `https://www.muzines.co.uk/articles/four-track-cassette-machines/11624`
- Ian Gilby, *Home & Studio Recording*, junio de 1984 (reseña MTR 6-4-2): `https://www.muzines.co.uk/articles/mtr-6-4-2-mixer/4046`
- *Electronics & Music Maker*, julio de 1984 (publicidad MTR 6-4-2): `https://www.worldradiohistory.com/UK/Elecctronics-Music-Maker/Electronics-%26-Music-Maker-1984-07-S-OCR-R.pdf`

---

## 3. Arquitectura e integración con los sistemas existentes

Se reutilizaron los sistemas compartidos de C.A.S.E. sin duplicar motores:

- `SparseTapeMedium` (4 pistas unidireccionales), `TransportEngine` (`3¾ ips`, `±10 %`, retorno a cero), `MagneticTapeStage` (`70 µs`), `cubicHermiteRead`, `ChannelMeterAccumulator`, `UniversalDspProcessorInstance` y `defaultCompactCassetteLibrary`.
- **Invariante de las 8 ROMs cerradas:** `RomCatalog.ts`, `RomRegistry.ts`, `BUILTIN_MACHINE_IDS` y `listRegisteredMachines()` permanecen estrictamente en **8 máquinas**. El R504 se expone mediante `EXPANSION_MACHINE_IDS` y `expansionEntries` en `src/machines/MachineRegistry.ts` (`resolveMachineHardwareConfig('aria-r504')`, `listRegisteredMachinesWithExpansions()`).
- **Sesión y persistencia:** se agregaron campos opcionales (`'aria-r504'` y `mixerBay`) en `src/session/MachineSessionExtensions.ts` y persistencia local (`case.mixerBay.v1`) en `src/app/App.tsx` con carga diferida (`React.lazy`) de `MixerBayModal`.

---

## 4. ARIA STUDIOTRACK IIII R504 — Detalle técnico

### 4.1 Sistema propietario Aria NR (`src/dsp/noise-reduction/AriaNR.ts`)
- Implementa `AriaNREncoder` y `AriaNRDecoder` independientes. **NO** reutiliza Dolby B, Dolby C ni dbx.
- Opera fijo en la ruta de grabación (antes de cinta) y reproducción (después de cinta), incluso durante el bounce interno `SEND → REC`.
- Modela una compansión complementaria en medios/agudos coherente con la conducta documentada (realce relativo a bajo nivel y respuesta más plana a alto nivel).
- Todos los parámetros de fábrica desconocidos (`originalIcOrTopology`, `transitionFrequencyHz`, `compressionThresholdDb`, `compressionRatio`, `attackTimeMs`, `releaseTimeMs`, `boostCurveDb`) permanecen explícitamente como `null` con certeza `PENDING`.

### 4.2 Cabezal y cinta (`src/dsp/heads/AriaR504HeadStage.ts`, `src/machines/ariaR504/AriaR504Config.ts`)
- Formato geométrico reutilizado: `'tascam-244-special-4-track'` (Compact Cassette 3,81 mm, 4 pistas unidireccionales, `3¾ ips` / `0,09525 m/s`, sin acoplamiento a dbx).
- Ecualización de cinta fija `70 µs` (High Bias / CrO₂).
- Datos físicos no publicados del cabezal (`partNumber`, `coreMaterial`, `eraseHeadMaterial`, `documentedGapLengthMeters`, `biasOscillatorFrequencyHz`, `originalBiasCurrentAmps`, `isolatedHeadLossCurve`): `null` (`PENDING`).
- Evaluación individual de los **20 perfiles** de `CompactCassetteLibrary`:
  - `tdk-sa`: `COMPATIBLE` (referencia operativa primaria High Bias `70 µs`).
  - Otros Type II verificados (`tdk-sa-x`, `maxell-udxl-ii`, `maxell-xl-iis`, `ampex-grand-master-ii`, `scotch-master-ii`, `basf-chrome-super-ii`, `fuji-fr-ii`): `COMPATIBLE_WITH_LIMITATIONS`.
  - Type II pendientes (`maxell-xl-ii`, `denon-hd6`) y Type III pendiente (`basf-ferrochrom`): `PENDING_VERIFICATION` (bloqueados).
  - Type I (5 perfiles), Type III `sony-fecr` y Type IV (3 perfiles): `NOT_COMPATIBLE` (bloqueados).

### 4.3 Canales, loops U-Joint, bounce y transporte (`src/machines/ariaR504/AriaR504System.ts`)
- 4 canales/pistas independientes con `REC / PLAY / SEND` exclusivos:
  - `PLAY` reproduce la pista y la protege contra sobrescritura (verificado con diferencia exacta `0`).
  - `SEND` suma al bus interno de bounce mono con paneo estrictamente centrado y sin realce automático de agudos.
  - `REC` escribe en la cinta desde entrada externa (`INPUT`) o desde el bus de bounce (`sendCount > 0`), sin auto-realimentación ni doble suma.
- 4 loops `EFFECT SEND/RETURN` (puente U-Joint): bypass directo cuando están puenteados; procesamiento real mediante `UniversalDspProcessorInstance` sin diafonía cuando están abiertos.
- Transporte: pitch limitado a `±10 %`, contador mecánico de 3 dígitos (`000–999`), `MEMORY STOP` deteniendo `REWIND` en `000`, punch-in mediante contacto momentáneo normalmente abierto (`setFootswitchClosed`).
- `MONITOR 1–4` (mono a ambos oídos) o `MIX` (estéreo), `MONITOR LEVEL`, `OUTPUT LEVEL` (`MIXDOWN`), salidas `LINE OUT 1–4` independientes de `OUTPUT LEVEL`.

---

## 5. MTR 6-4-2 — Detalle técnico

- **`PreampMtr642` (`src/dsp/preamps/PreampMtr642.ts`):** impedancia `50 kΩ` (`VERIFIED`), pad de línea `-30 dB` en CH 1–2 (`VERIFIED`), topología exacta / componentes activos / headroom (`PENDING`), piso de ruido y saturación suave (`APPROXIMATION`).
- **`EqMtr642` (`src/dsp/equalizers/EqMtr642.ts`):** tres bandas `80 Hz / 2 kHz / 12 kHz` con rango `±18 dB` (`VERIFIED`).
- **`Mtr642MixerUnit` (`src/machines/mtr642/Mtr642MixerUnit.ts`):**
  - CH 1–2: fuentes externas `MIC` / `LINE -30 dB`, `AUX 1` con selector `PRE/POST`.
  - CH 3–6: `TAPE RETURN` (o `MIC`) con `TAPE CUE` y `MONITOR PAN`.
  - `AUX 2`: envío mono post-fader y retorno mono con `PAN` asignable a grupos `1–2`, `3–4` y/o bus estéreo.
  - LED rojo de pico `PPI` post-EQ por canal (sin vúmetros, sin PFL, sin talkback).
  - Selector `MIX/PLAYBACK` (`2 TRACK IN`), salidas `TAPE LINE OUT 1–4`, `STEREO OUTPUT`, `MONITOR OUTPUT`, `PHONES` estéreo y `PHONES AUX 1` mono.
  - **Inserciones (6 puntos):** mantenidas estrictamente en `PENDING` (`insertStatus` forzado a `'PENDING'` en `applyState`, no instanciadas ni procesadas en DSP, sin controles/jacks activos en `Mtr642MixerView`).

---

## 6. C.A.S.E. MIXER BAY y perfiles de conexión

- **Mixers registradas (`src/machines/modular/MixerRegistry.ts`):** `yamaha-mm30` y `mtr-642`.
- **Perfiles de conexión (`src/machines/modular/MixerConnectionProfiles.ts`):**
  1. `ARIA_R504_MTR_642_CONNECTION_PROFILE`: `MTR TAPE LINE OUT 1..4 → ARIA R504 LINE IN 1..4`; `ARIA R504 LINE OUT 1..4 → MTR TAPE RETURN CH 3..6` (no utiliza `MIXDOWN OUT`).
  2. `YAMAHA_MT44_MTR_642_CONNECTION_PROFILE`: basado en los `4 LINE IN / 4 LINE OUT` documentados del MT44; calibración exacta de nivel nominal marcada `PENDING`.
  3. `YAMAHA_MT44_MM30_CONNECTION_PROFILE`: preservación de la integración histórica MT44 + MM30.
  4. `YAMAHA_PB44_MM30_CONNECTION_PROFILE`: preservación de la integración histórica PB44 + MM30.
- Combinaciones no autorizadas (p. ej. `tascam-244` + `mtr-642`, `aria-r504` + `yamaha-mm30`) son rechazadas explícitamente.
- `MixerBaySession.ts` conserva el estado independiente de `ariaR504State`, `mtr642State` y `yamahaMm30State`, soporta desconexión/reconexión no destructiva y serialización/deserialización portable JSON.
- `processAriaR504WithMtr642Sample` usa un retardo de 1 muestra únicamente en la malla cerrada de retorno off-tape para evitar bucles algebraicos instantáneos y doble suma.

---

## 7. Matriz de certeza técnica

| Elemento | Estado | Notas |
|---|---|---|
| R504: velocidad `3¾ ips`, `9,525 cm/s`, 4 pistas, pitch `±10 %`, CrO₂ `70 µs` | `VERIFIED` | Manual R504 y OTT abril 1984 |
| R504: existencia de Aria NR propietario fijo, sin EQ, 4 loops U-Joint, `MEMORY STOP`, footswitch NO | `VERIFIED` | Manual R504 y prensa 1984 |
| R504: comportamiento DSP de Aria NR | `APPROXIMATION` | Compansión complementaria; parámetros de fábrica `PENDING` (`null`) |
| R504: P/N cabezal, material núcleo/borrado, entrehierro físico, bias Hz/mA, curva aislada | `PENDING` | No inventados; marcados `null` |
| R504: pérdida de núcleo, borrado residual y diafonía operativos | `APPROXIMATION` | Estimaciones neutrales conservadoras |
| MTR 6-4-2: topología 6-4-2, `50 kΩ`, pad `-30 dB` CH 1–2, EQ `80/2k/12k ±18 dB`, `AUX 1/2`, LED `PPI`, `2-TRK` | `VERIFIED` | Ian Gilby, H&SR junio 1984 |
| MTR 6-4-2: topología interna preamp, componentes activos y headroom exacto | `PENDING` | Pendiente de esquemático / medición en banco |
| MTR 6-4-2: 6 inserciones por canal | `PENDING` | Ocultas, deshabilitadas y fuera del DSP según especificación |
| MTR 6-4-2: calibración de nivel nominal ↔ Yamaha MT44 | `PENDING` | Documentada en enlace `mt-lvl-trim` del perfil MT44 + MTR 6-4-2 |
| Mediciones físicas/acústicas de banco de ambas unidades | `PENDING` | No se realizaron mediciones sobre hardware físico |

---

## 8. Validación de software ejecutada

> Nota: Todas las pruebas siguientes corresponden a **validación de software** en entorno Node/jsdom; no constituyen mediciones físicas ni acústicas sobre hardware real.

- **Compilación Vite (`compile_applet`):** exitosa (`Build succeeded - the applet is compiled`).
- **Verificación TypeScript (`tsc --noEmit` / `lint_applet`):** exitosa (`0` errores).
- **Suite nueva `src/tests/machines/AriaR504Mtr642Integration.test.tsx`:** **14/14 pruebas aprobadas** (duración `6.89s`).
- **Regresión ejecutada sobre 11 suites existentes de Etapas 1–9 y máquinas:** **11/11 archivos aprobados (`96/96` pruebas aprobadas en esos 11 archivos; `110` pruebas totales combinadas con la suite nueva):**
  - `src/tests/machines/SignalArchitectureAnd246.test.ts`
  - `src/tests/machines/Stage4RomsArchitecture.test.ts`
  - `src/tests/machines/Stage5ComponentsArchitecture.test.ts`
  - `src/tests/machines/Stage7GelosoFamilyArchitecture.test.ts`
  - `src/tests/machines/Stage8CompactCassetteLibrary.test.ts`
  - `src/tests/machines/MachineTapeContract.test.ts`
  - `src/tests/machines/YamahaMt44SystemIntegration.test.tsx`
  - `src/tests/machines/Clarion5500SystemIntegration.test.tsx`
  - `src/tests/machines/ClarionXa5500HeadStage.test.ts`
  - `src/tests/machines/FostexX15HeadStage.test.ts`
  - `src/tests/machines/CutecMr402.test.ts`

*Observaciones técnicas de prueba:*
- La prueba de pad `-30 dB` en `PreampMtr642` se ejecutó en zona lineal (`0.01`) para evitar la ligera compresión del knee analógico suave a nivel `0.2` (`-29.94 dB` medido en `0.2`).
- La prueba de simetría mono del bounce `SEND` comparó `PAN=-1` vs `PAN=+1` con tolerancia `1e-4` acorde al piso de hiss estocástico simulado de cinta (`~1.1e-5` RMS).
- La prueba del loop U-Joint con `console-3band-eq` (`highFreqHz=8000`, `highGainDb=-12`) midió a `14 kHz` (por encima de la esquina de `8 kHz`, donde el shelf aplica la atenuación completa; en `8 kHz` aplica exactamente `-6 dB`).

---

## 9. Archivos creados y modificados

### Archivos creados
- `src/dsp/noise-reduction/AriaNR.ts`
- `src/dsp/heads/AriaR504HeadStage.ts`
- `src/machines/ariaR504/AriaR504Types.ts`
- `src/machines/ariaR504/AriaR504Config.ts`
- `src/machines/ariaR504/AriaR504System.ts`
- `src/dsp/preamps/PreampMtr642.ts`
- `src/dsp/equalizers/EqMtr642.ts`
- `src/machines/mtr642/Mtr642Types.ts`
- `src/machines/mtr642/Mtr642MixerUnit.ts`
- `src/machines/modular/MixerRegistry.ts`
- `src/machines/modular/MixerConnectionProfiles.ts`
- `src/machines/modular/MixerBaySession.ts`
- `src/ui/ariaR504/AriaR504RackView.tsx`
- `src/ui/mtr642/Mtr642MixerView.tsx`
- `src/ui/modular/MixerBayModal.tsx`
- `src/tests/machines/AriaR504Mtr642Integration.test.tsx`
- `docs/ARIA_R504_MTR_642_INTEGRATION.md`

### Archivos existentes modificados (cambios mínimos)
- `src/machines/MachineRegistry.ts` (registro de expansión para `aria-r504`; `BUILTIN_MACHINE_IDS` sigue en 8)
- `src/session/MachineSessionExtensions.ts` (extensiones opcionales `'aria-r504'` y `mixerBay`)
- `src/app/App.tsx` (botón `MIXER BAY`, carga diferida de `MixerBayModal` y persistencia local `case.mixerBay.v1`)

---

## 10. Rendimiento y estado de cierre

- `AriaR504System`, `Mtr642MixerUnit` y el puente `processAriaR504WithMtr642Sample` reutilizan buffers preasignados (`stepOut`, `meterSnapScratch`, `trSnapScratch`, `PairedR504MtrSampleState`) sin asignaciones por muestra en el lazo de audio.
- `dispose()` libera los 4 `UniversalDspProcessorInstance` de los loops U-Joint y marca las unidades como descartadas.
- Se confirma que las **8 ROMs cerradas** y la infraestructura validada en las **Etapas 1–9** (`RomCatalog`, `RomRegistry`, `CompactCassetteLibrary`, `Yamaha MT44/MM30/PB44`, procesadores Geloso, Dolby B/C y dbx) permanecen intactas.
