# C.A.S.E. — Remediación de Paridad del Renderizado Offline (Estimación de Colas)

**Referencia de auditoría:** `docs/CASE_LEGACY_FX_OFFLINE_AND_COMPATIBILITY_REMEDIATION_AUDIT.md`  
**Alcance:** Exclusivamente corrección de `estimateActiveEffectTailSeconds()` y sus helpers internos en el servicio de mixdown offline, sin modificar algoritmos DSP, parámetros, descriptores, routing, UI, persistencia, compatibilidad ni modelos/mixers.  
**Estado de pruebas de audio/navegador:** **No ejecutadas.** No se afirma paridad auditiva real sin pruebas de escucha.

---

## 1. Archivos modificados y creados

| Archivo | Acción | Propósito |
|---|---|---|
| `src/engine/AudioEngineOfflineMixdownService.ts` | Modificado (acotado) | Reemplazo de `TIME_FX_TYPES` y de la lógica por slot de `estimateActiveEffectTailSeconds()` por helpers fieles al DSP real; reutilización de `OFFLINE_TAIL_SILENCE_THRESHOLD` (`0.000125`, ~−78 dBFS) en `trimAndMergeOfflineTail()` |
| `src/tests/engine/OfflineEffectTailParity.test.ts` | Creado | Suite de pruebas automatizadas (formato Vitest del repositorio) cubriendo los 10 criterios exigidos |
| `docs/CASE_LEGACY_FX_OFFLINE_TAIL_REMEDIATION.md` | Creado | Este informe de cierre |

**Verificación de alcance:** No se modificó ningún otro archivo de producción (DSP, `UniversalProcessorDescriptors.ts`, `UniversalProcessorCatalog.ts`, `UniversalRoutingEngine.ts`, ROMs, `RomCatalog.ts`, `Fostex250`, `YamahaMt44`, `Clarion5500`, `AriaR504`, `Mm30`, `Mtr642`, UI, sesiones, persistencia, automatización ni `package.json`).

---

## 2. Causa raíz y corrección implementada

### 2.1 `reverse-delay`
- **Causa raíz:** El DSP (`ReverseDelayDsp`, `src/dsp/effects/TimeSpatialProcessors.ts:86–182`) opera con `windowMs` (`80..850`) y `feedback` (`0..0.82`), leyendo hacia atrás hasta `2 * windowMs` con cruce de doble ventana Hann y ciclo medio `~windowMs`. El estimador anterior buscaba `delayMs`/`timeMs`/`delayTime`, cayendo **siempre** al fallback fijo de `540 ms` (`0.45 * 1200`).
- **Corrección:** Rama dedicada en `estimateSlotTailSeconds()` que lee `windowMs` y `feedback` efectivos:
  - Sin feedback (`feedback <= 0.005`): `min(10.0, 2 * windowSec + 0.04)` (cubre el span completo `2 * windowMs`).
  - Con feedback: `cycles = max(1, ceil(ln(0.000125) / ln(feedback)))`, estimación `min(10.0, windowSec * (1 + cycles) + 0.04)`.
- **Grado de aproximación:** Estimación analítica conservadora respecto al umbral de −78 dBFS; la compresión `Math.tanh` y el filtro LP `toneHz` hacen que la cola real decaiga ligeramente antes (sin truncar colas reales; `trimAndMergeOfflineTail()` recorta el silencio residual).

### 2.2 `reverse-reverb`
- **Causa raíz:** `ReverseReverbDsp` (`src/dsp/effects/TimeSpatialProcessors.ts:317–436`) es una **nube feed-forward de 10 taps sin lazo de realimentación** (`max tap ratio = 0.96 + 0.017 = 0.977` sobre `sizeMs`), precedida por un allpass de entrada (~`9.8 ms` a 44.1 kHz, `apG = 0.25 + diffusion * 0.45`) y seguida por un filtro 1-polo de damping. El estimador anterior la ubicaba en la rama de reverb de placa buscando `decay`/`reverb`/`decaySeconds`, cayendo **siempre** al fallback `decay = 0.55` → `2.74 s`.
- **Corrección:** Helper `estimateReverseReverbTailSec(sizeMs, damping, diffusion)`:
  - `cloudSec = (clamp(sizeMs, 120, 850) * 0.98) / 1000`
  - `apTailSec = (431 / 44100) * max(1, ln(0.000125) / ln(apG))`
  - `dampMarginSec = 0.01 + clamp(damping, 0.05, 0.9) * 0.005`
- **Contrastación con DSP real (48 kHz, ráfaga de 20 ms a 0.2):**
  - `sizeMs=120, diff=0.2`: medido `0.178 s` / estimado `0.211 s`.
  - `sizeMs=420, diff=0.7`: medido `0.511 s` / estimado `0.577 s`.
  - `sizeMs=850, diff=0.9, damp=0.1`: medido `0.960 s` / estimado `1.051 s`.
  - En render offline completo (`sizeMs=420, diff=0.7`): `tailSecondsAdded = 0.547 s`.

### 2.3 Seis efectos activos de tiempo/pitch omitidos

Todos leen exclusivamente sus parámetros efectivos del DSP (sin usar `feedback` como sustituto universal):

| ID canónico | Parámetros DSP reales utilizados | Criterio / fórmula de estimación | Medición DSP real (`-78 dBFS`) vs. estimación |
|---|---|---|---|
| `boss-dm2` | `timeMs` (`20..320`), `intensity` (`0..0.88`) | `estimateFeedbackDelayTailSec(timeMs, intensity, 0.04)` | `210 ms / 0`: `0.211 s` vs `0.25 s`; `210 ms / 0.45`: `1.891 s` vs `2.77 s`; `320 ms / 0.88`: `9.923 s` vs `10.00 s` (cap) |
| `ibanez-ad9` | `timeMs` (`20..320`), `repeat` (`0..0.86`) | `estimateFeedbackDelayTailSec(timeMs, repeat, 0.04)` | `240 ms / 0`: `0.240 s` vs `0.28 s`; `240 ms / 0.42`: `2.160 s` vs `2.92 s` |
| `boss-dd3` | `timeMs` (`15..800`), `feedback` (`0..0.86`), `hold` (`0..1`) | Si `hold >= 0.5`, usa `fb = 0.96` (igual que `BossDd3DelayDsp`); si no, `feedback` | `300 ms / 0.42 / hold=0`: `2.700 s` vs `3.64 s`; `hold=1`: `9.901 s` vs `10.00 s` (cap) |
| `line6-dl4` | `model` (`0..6`), `timeMs` (`40..1500`), `repeats` (`0..0.88`) | `model 6` (Looper): `fb = min(0.95, 0.72 + repeats * 0.23)`; `model 3` (Ping-Pong): ciclo medio `0.75 * timeMs`; `model 5` sin repeats: `2 * timeMs`; resto: `timeMs` + `repeats` | `m=0, 340, 0.48`: `3.400 s` vs `4.80 s`; `m=3`: `2.550 s` vs `3.61 s`; `m=6, rep=0`: `7.480 s` vs `9.90 s` |
| `yamaha-spx90` | `program` (`0..5`), `decay` (`0.2..0.94`), `predelayMs` (`0..85`), `damping` (`0.1..0.85`) | `p=5` (Symphonic, modulación ~15.5 ms sin feedback): `0`; `p=4` (Reverse): `estimateReverseReverbTailSec(180 + decay*620, damping, 0.78)`; `p=3` (Gated): `hold (0.08 + decay*0.32)` + cola residual de placa `decay=0.85` atenuada por `0.02`; `p=1` (Room): `decay*0.65`; `p=0,2` (Hall/Plate): `decay` | `p=0/2`: `2.127 s` vs `3.18 s`; `p=1`: `1.313 s` vs `1.94 s`; `p=3`: `1.200 s` vs `2.92 s`; `p=4`: `0.718 s` vs `0.80 s`; `p=5`: `0.015 s` vs `0 s` |
| `boss-ps3` | `mode` (`1..11`), `delayTime` (`0..1`), `feedback` (`0..0.92`) | `mode 1..3`: delay digital (`32..125`, `125..500`, `500..2000 ms`) + `feedback`; `mode 4`: `28 ms` / `fb*0.45`; `mode 5`: `20 ms` / `fb*0.78`; `mode 6`: `64 ms` / `fb*0.78`; `mode 7`: `142 ms` / `fb*0.84`; `mode 8..11` (sin feedback): `0` | `m=1`: `0.521 s` vs `0.78 s`; `m=3`: `8.225 s` vs `10.00 s` (cap); `m=7, fb=0.35`: `1.139 s` vs `1.32 s`; `m=10`: `0.021 s` vs `0 s` |

- **Criterio de tope máximo:** `MAX_OFFLINE_TAIL_SEC = 10.0 s` únicamente como límite de seguridad para modos de auto-oscilación/`hold` infinito, feedback extremo o delays largos (`1500–2000 ms`). Las colas reales más cortas nunca alcanzan ese tope y `trimAndMergeOfflineTail()` recorta cualquier silencio final por debajo de `0.000125` (~−78 dBFS).
- **Aproximación explícita en placas (`PlateReverbDsp`):** `estimatePlateReverbTailSec()` usa la longitud máxima de peine (`2281 / 44100 ≈ 0.0517 s`) y `fb = 0.64 + decay * 0.31` sin modelar la atenuación adicional del filtro LP de damping; por ello es una cota superior conservadora (no trunca colas reales).

### 2.4 `alesis-midiverb2` (eliminación de `'alesis-midiverb-ii'`)
- **Causa raíz:** `TIME_FX_TYPES` y la rama de reverb contenían únicamente el string obsoleto `'alesis-midiverb-ii'`, que no existe en ningún otro archivo de `src/`.
- **Corrección:** Reemplazado por el ID canónico `'alesis-midiverb2'`, sin crear aliases ni duplicaciones. Respeta sus 5 programas reales (`AlesisMidiverbIIDsp`):
  - `program 4` (Reverse Reverb, **valor por defecto**): `estimateReverseReverbTailSec(180 + decay * 600, damping, 0.82)` → medido `0.725 s` vs estimado `0.81 s`.
  - `program 3` (Bloom): `max(reverse, plate(decay * 0.9, 38))` → medido `1.710 s` vs estimado `2.83 s`.
  - `program 0, 1, 2`: `estimatePlateReverbTailSec(decay, predelay)` (`28 / 14 / 18 ms`) → `p=2, decay=0.74`: medido `2.178 s` vs estimado `3.34 s`.
- El string obsoleto `'alesis-midiverb-ii'` retorna `0` y ya no aparece en código de producción (`src/` fuera de la aserción negativa del nuevo test).

### 2.5 `digitech-whammy-ips` / `digitech-whammy`
- **Inspección DSP:** `DigiTechWhammyDsp` (`src/dsp/effects/PitchOctaveProcessors.ts:155–204`) utiliza `DualGrainPitchChannel(sampleRate, 38)` — una ventana de grano de **38 ms sin realimentación ni línea de delay**. Medición real del impulso a 48 kHz: **`0.038 s`**. Su descriptor declara `defaultLatencySamples: 0` (`src/dsp/effects/UniversalProcessorDescriptors.ts:802`).
- **Corrección:** Se eliminó `'digitech-whammy-ips'` de `TIME_FX_TYPES` y **no** se incorporó `'digitech-whammy'` como efecto de cola larga. Tampoco se alteró su tratamiento en `UniversalRoutingEngine.ts` (`PASSIVE_TAIL_TYPES` en RT) ni su descriptor, respetando la restricción de no modificar routing ni descriptores.

### 2.6 Efectos ajenos al alcance (sin cambios)
- `bbd-delay`, `digital-pingpong-delay`, `spring-reverb`, `studio-plate-reverb`, `boss-rv3` y `ehx-holy-grail` conservan exactamente sus fórmulas previas.

---

## 3. Pruebas ejecutadas y resultados

### 3.1 Limitación del entorno de pruebas
- **`vitest` no está instalado** en `package.json` (y no se instaló ninguna dependencia).
- `src/tests/engine/OfflineEffectTailParity.test.ts` se creó siguiendo el formato Vitest del repositorio (excluido de `tsconfig.json` junto con el resto de `src/tests`), listo para ejecutarse cuando el entorno disponga de Vitest.
- Para ejecutar verificación real sin instalar dependencias, se ejecutaron las mismas aserciones mediante **`npx tsx`** + `node:assert/strict` directamente contra los módulos reales de producción.

### 3.2 Resultados verificados

1. **Pruebas unitarias de `estimateActiveEffectTailSeconds()` (via `npx tsx`):** **TODAS PASARON**
   - `reverse-delay`: `80 ms / 0` → `0.20 s`, `360 ms / 0` → `0.76 s`, `850 ms / 0` → `1.74 s`, `360 ms / 0.35` → `3.64 s`, `850 ms / 0.35` → `8.54 s` (ya no cae a `540 ms`).
   - `reverse-reverb`: `120 / diff 0.2` → `0.211 s`, `420 / diff 0.7` → `0.577 s`, `850 / diff 0.9` → `1.051 s` (ya no cae a `2.74 s`).
   - 6 activos omitidos: `boss-dm2` `[0.25, 2.77, 10.00]`, `ibanez-ad9` `[0.28, 2.92]`, `boss-dd3` `[3.64, 10.00]`, `line6-dl4` `[4.80, 3.61, 9.90, 0.72]`, `yamaha-spx90` `[3.18, 1.94, 2.92, 0.80, 0]`, `boss-ps3` `[0.78, 10.00, 1.32, 0]`.
   - `alesis-midiverb2`: Reverse `0.81 s`, Plate `3.34 s`, Bloom `2.83 s`.
   - IDs obsoletos y sin cola: `alesis-midiverb-ii` → `0`, `digitech-whammy-ips` → `0`, `digitech-whammy` → `0`, `boss-oc2` → `0`, `proco-rat` → `0`, slot bypassed → `0`.
   - Efectos fuera de alcance sin cambios: `studio-plate-reverb (decay=0.9)` → `3.72 s`, `bbd-delay (240 ms, 0.42)` → `0.744 s`.
   - Conteos de catálogo intactos: **57 FX activos** en `UNIVERSAL_PROCESSOR_CATALOG` y **16 FX legacy** en `LEGACY_HIDDEN_DESCRIPTORS`.

2. **Pruebas end-to-end de `renderStereoMixdown()` con `Tascam244DspKernel` real a 48 kHz (via `npx tsx`, programa 2.0 s = 96 000 samples):** **TODAS PASARON**
   - `dry`: `96 000` samples, `tailSecondsAdded = 0`.
   - `boss-dm2` (`280 ms, intensity 0.6`): `324 531` samples, `tailSecondsAdded = 4.761 s`.
   - `ibanez-ad9` (`240 ms, repeat 0.5`): `245 773` samples, `tailSecondsAdded = 3.120 s`.
   - `boss-dd3` (`300 ms, feedback 0.5, hold 0`): `299 520` samples, `tailSecondsAdded = 4.240 s`.
   - `line6-dl4` (`model 0, 340 ms, repeats 0.48`): `291 843` samples, `tailSecondsAdded = 4.080 s`.
   - `yamaha-spx90` (`program 2, decay 0.72`): `243 868` samples, `tailSecondsAdded = 3.081 s`.
   - `alesis-midiverb2` (`program 2, decay 0.75`): `254 486` samples, `tailSecondsAdded = 3.302 s`.
   - `boss-ps3` (`mode 2, delayTime 0.45, feedback 0.45`): `251 103` samples, `tailSecondsAdded = 3.231 s`.
   - `reverse-delay` (`windowMs 420, feedback 0.45`): `337 886` samples, `tailSecondsAdded = 5.039 s`.
   - `reverse-reverb` (`sizeMs 420, diffusion 0.7`): `122 248` samples, `tailSecondsAdded = 0.547 s`.
   - `digitech-whammy` (`mode 0, pedal 1`): `96 000` samples, `tailSecondsAdded = 0`.

3. **Búsqueda de IDs obsoletos en `src/`:**
   - `grep -rnE "alesis-midiverb-ii|digitech-whammy-ips" src/` confirmó **cero apariciones en código de producción** (solo las dos aserciones negativas dentro de `src/tests/engine/OfflineEffectTailParity.test.ts`).

4. **Compilación y TypeScript (`compile_applet` + `lint_applet`):** verificados al cierre de la intervención (ver resumen final del turno).

*(Nota: la importación directa de `AudioEngine.ts` bajo bare `tsx` falla por el import virtual `?worker&url` exclusivo de Vite; por ello la prueba E2E se ejecutó invocando `renderStereoMixdown()` directamente sobre `AudioEngineOfflineMixdownService.ts` y `Tascam244DspKernel`.)*

---

## 4. Clasificación de estado

- **CORREGIDO Y VERIFICADO POR CÓDIGO:** `reverse-delay`, `reverse-reverb`, `boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `yamaha-spx90`, `boss-ps3`, `alesis-midiverb2` (eliminando `'alesis-midiverb-ii'`), eliminación de `'digitech-whammy-ips'` y exclusión de `'digitech-whammy'` de colas largas; reutilización de `OFFLINE_TAIL_SILENCE_THRESHOLD`.
- **VERIFICADO MEDIANTE PRUEBAS AUTOMATIZADAS:** las 10 verificaciones unitarias y end-to-end ejecutadas vía `npx tsx` + `node:assert/strict` (y `compile_applet` + `lint_applet`). `src/tests/engine/OfflineEffectTailParity.test.ts` quedó listo pero **no** ejecutado con Vitest por no estar instalado.
- **PENDIENTE DE VALIDACIÓN DE AUDIO REAL:** pruebas de escucha comparando RT vs. WAV exportado en material musical variado (especialmente `boss-dd3` `hold`, `line6-dl4` `model 6`, `yamaha-spx90` `program 3` Gated, `alesis-midiverb2` `program 3` Bloom y `reverse-delay` con `feedback` alto).
- **PENDIENTE DE VALIDACIÓN EN NAVEGADOR:** render offline síncrono y asíncrono desde `MixdownDialog.tsx` con `AudioWorklet` y barras de progreso reales.

---

## 5. Comprobaciones de no regresión

- **16 FX legacy:** continúan ocultos en `LEGACY_HIDDEN_DESCRIPTORS`, sin cambios de visibilidad ni disponibilidad.
- **57 FX activos:** identidades, parámetros, rangos, unidades y algoritmos DSP intactos.
- **Modelos y mixers:** `FOSTEX 250`, `YAMAHA MT44`, `Clarion 5500`, `ARIA R504`, `Yamaha MM30` y `MTR 6-4-2` sin modificaciones.
- **Inserts físicos TRS de MTR 6-4-2:** permanecen `PENDING_HARDWARE_VERIFICATION` y deshabilitados.
- **AUX, routing, UI, sesiones, persistencia y automatización:** sin modificaciones.

---

## 6. Discrepancias que permanecen pendientes (fuera de este alcance)

1. Discrepancias semánticas de AUX en `fostex-250`, `yamaha-mt44` y `clarion-5500` (`availableInSignalPath: false`).
2. Contratos de compatibilidad fuera de `RomEffectCompatibility` para `ARIA R504`, `Yamaha MM30` y `MTR 6-4-2`.
3. Clasificación de `digitech-whammy` y de los 4 legacy de modulación dentro de `PASSIVE_TAIL_TYPES` en `UniversalRoutingEngine.ts` (solo afecta al `idleGrace` en RT; no se tocó para respetar la restricción de no modificar routing).
4. Los 6 inserts físicos TRS de `MTR 6-4-2` y calibraciones eléctricas pendientes (`mt-lvl-trim`, impedancia `LINE IN` de `ARIA R504`, curva en banco del BBD de `Yamaha MM30`, D5).
5. Esta intervención cierra únicamente la **primera corrección de paridad del renderizado offline** (estimación de colas); no implica que C.A.S.E. ni la compatibilidad AUX estén cerrados.
