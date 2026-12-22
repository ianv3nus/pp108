# C.A.S.E. — Auditoría y Plan de Resolución de Inconsistencias en FX Legacy, Renderizado Offline y Compatibilidad AUX/ROM

**Tipo de tarea:** Auditoría técnica focalizada — **ESTRICTAMENTE READ-ONLY**  
**Alcance:** Hallazgos detectados en `docs/CASE_LEGACY_FX_ACTIVE_FX_COMPATIBILITY_MATRIX.md`  
**Estado de cambios en producción:** **Ningún archivo de código de producción, DSP, routing, registros, compatibilidad, UI, persistencia ni catálogo fue modificado.**  
**Pruebas ejecutadas:** **No** se ejecutaron pruebas de audio, navegador, `AudioWorklet`, hardware ni Vitest (`vitest` no está instalado en `package.json`).

---

## Resumen ejecutivo

La inspección directa del código confirma que las inconsistencias principales se concentran en **tres capas bien delimitadas**:

1. **Estimación de colas en mixdown offline (`src/engine/AudioEngineOfflineMixdownService.ts`):**
   - El renderizado DSP principal durante la duración del programa (`programSamples`) **sí ejecuta el kernel real** (`Tascam244DspKernel` + `UniversalRoutingEngine`) con los parámetros reales de cada efecto.
   - El defecto afecta exclusivamente a `estimateActiveEffectTailSeconds()` (`TIME_FX_TYPES`), que determina `maxTailSamples` para drenar colas **después** de `programSamples`.
   - `reverse-delay` siempre cae al fallback fijo de **540 ms** porque lee `windowMs` en DSP y `delayMs`/`timeMs`/`delayTime` en el estimador de cola.
   - Un hallazgo adicional confirmado en la misma función es que `reverse-reverb` siempre cae al fallback fijo de `decay = 0.55` (`2.74 s`) porque declara `sizeMs` en lugar de `decay`/`reverb`/`decaySeconds`.
   - 6 efectos activos con colas/memoria temporal real (`boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `yamaha-spx90`, `boss-ps3`) y `alesis-midiverb2` (por el ID obsoleto `'alesis-midiverb-ii'`) quedan excluidos del drenado de cola; además, varios usan claves distintas de `feedback` (`intensity`, `repeat`, `repeats`, `decay`).
   - `'digitech-whammy-ips'` también es un ID obsoleto/erróneo (ID real `'digitech-whammy'`), pero `DigiTechWhammyDsp` es un shifter dual-grain de `38 ms` sin realimentación ni cola larga.

2. **Contratos AUX en `RomCatalog.ts` y perfiles de máquina (`fostex-250`, `yamaha-mt44`, `clarion-5500`):**
   - En `fostex-250` y `yamaha-mt44`, no hay bug de audio sino una ambigüedad semántica entre `phys.auxFormat = 'mono'` (formato del **envío**) y `machine-aux-bus:aux-bus` `channelFormat = 'stereo'` (formato del **bus compuesto envío mono + retorno estéreo / AUX IN L-R**).
   - En `clarion-5500`, sí existe una discrepancia real de disponibilidad: declara `auxSends: 1, auxReturns: 1, auxFormat: 'stereo'`, mientras su punto `machine-aux-bus:aux-bus` está marcado `availableInSignalPath: false`.

3. **Equipos y mezcladores fuera de `RomEffectCompatibility` (`ARIA R504`, `Yamaha MM30`, `MTR 6-4-2`):**
   - `validateEffectConnectionForRom()` cubre únicamente las 8 ROM iniciales (`InitialRomMachineId`).
   - `ARIA R504` (grabador), `Yamaha MM30` (mixer) y `MTR 6-4-2` (mixer) tienen contratos de ruteo propios y separados. Los **6 inserts físicos traseros TRS de la MTR 6-4-2** permanecen estrictamente `PENDING` / `PENDING_HARDWARE_VERIFICATION` y deshabilitados, separados de los inserts virtuales internos de C.A.S.E.

---

## 1. `reverse-delay` — Prioridad Alta

### 1.1 Ubicación exacta de la discrepancia

| Capa | Archivo y líneas | Claves leídas / declaradas |
|---|---|---|
| Descriptor del efecto | `src/dsp/effects/UniversalProcessorDescriptors.ts:1351–1365` | `windowMs` (`80..850`, default `360`, `ms`), `feedback` (`0..0.82`, default `0.35`), `toneHz` (`900..9000`, default `4200`, `Hz`), `mix` (`0..1`, default `0.55`) |
| Catálogo / enrutado RT al kernel DSP | `src/dsp/effects/UniversalProcessorCatalog.ts:1086–1091` | `this.clampParam('windowMs', 80, 850, 360)`, `feedback` (`0..0.82`, `0.35`), `toneHz` (`900..9000`, `4200`) |
| DSP `ReverseDelayDsp` | `src/dsp/effects/TimeSpatialProcessors.ts:86–182` | Recibe `windowMs`, `feedback`, `toneHz`; buffer interno `ceil(sampleRate * 1.1) + 16`; `cachedWinSamp = round(windowMs/1000 * sampleRate)` (mín. 256); `cachedSpan = cachedWinSamp * 2 - 4`; lee hacia atrás `dA = 2 + pA * cachedSpan`, `dB = 2 + pB * cachedSpan` con doble ventana Hann cruzada |
| Estimador de cola offline | `src/engine/AudioEngineOfflineMixdownService.ts:140–148` | `slot.params?.delayMs ?? slot.params?.timeMs ?? Number(slot.params?.delayTime ?? 0.45) * 1200` y `slot.params?.feedback ?? 0.4` |

### 1.2 Qué recibe exactamente el renderizador offline

- En `prepareOfflineMixdownContext()` (`src/engine/AudioEngineOfflineMixdownService.ts:373–397`), el mixdown offline instancia un `Tascam244DspKernel` real y llama a `offKernel.setUniversalRoutingConfig(host.ensureUniversalRouting(), true)`.
- Por lo tanto:
  - **Durante `programSamples`** (`lines 852–857` / `924–936`), `ReverseDelayDsp` **sí recibe `windowMs` real** y procesa exactamente igual que en tiempo real.
  - **Después de `programSamples`** (fase de cola, `lines 863–886` / `942–974`), `maxTailSamples = Math.ceil(ctx.estimatedTailSec * host.session.sampleRate)` depende exclusivamente de `estimateActiveEffectTailSeconds(host)`.
  - Como `reverse-delay` **no posee** `delayMs`, `timeMs` ni `delayTime`, la expresión de las líneas `140–144` evalúa `0.45 * 1200 = 540 ms` en **el 100 % de los slots estándar** de `reverse-delay`.

### 1.3 ¿El fallback de 540 ms se activa siempre o solo condicionalmente?

- **Se activa SIEMPRE** para todo slot normal de `reverse-delay` (solo dejaría de activarse si un objeto de sesión/test externo inyectara artificialmente una clave ajena `delayMs`, `timeMs` o `delayTime`).
- **Estado de certeza:** **Confirmado por código.**

### 1.4 Diferencias adicionales entre tiempo real y offline

1. **Duración efectiva de grano vs. estimación:** En `ReverseDelayDsp` (`TimeSpatialProcessors.ts:144,163–164`), la lectura hacia atrás alcanza hasta `cachedSpan = 2 * cachedWinSamp - 4`, es decir, **≈ 2 × `windowMs`**. Con `windowMs = 850 ms`, el span real de una pasada llega a **≈ 1.7 s** (más repeticiones si `feedback` es alto), mientras que con el fallback fijo de `540 ms` y `feedback = 0.35`, la cola estimada es apenas `0.54 * (1 + 0.35 * 5) = 1.485 s` (y con `feedback = 0.82`, `2.75 s`), insuficiente para evitar cortes con ventanas largas y realimentación media/alta.
2. **`idleGrace` en RT vs. cola en offline:** En tiempo real, `UniversalRoutingEngine.ts:950,1493–1497` incluye `'reverse-delay'` en `PASSIVE_TAIL_TYPES`, asignando un `idleGrace` fijo de **5.0 s**. En offline, el tope máximo también es `5.0 s` (`Math.min(5.0, repeatsTail)`), pero recortado prematuramente si `delayMs` cae a `540 ms`.
3. **Hallazgo colateral en el mismo bloque (`reverse-reverb`):** En `UniversalProcessorDescriptors.ts:1397–1412`, `reverse-reverb` declara `sizeMs` (`120..850`, default `420`), `damping`, `diffusion`, `width`, `mix`. No declara `decay`, `reverb` ni `decaySeconds`, por lo que `AudioEngineOfflineMixdownService.ts:130–138` cae **siempre** a `decay = 0.55` → `1.2 + 0.55 * 2.8 = 2.74 s` fijos.
4. **Criterio de silencio:** `trimAndMergeOfflineTail()` (`AudioEngineOfflineMixdownService.ts:685–715`) corta el drenado en el último sample `> 0.000125` (~−78 dBFS) **dentro** de `maxTailSamples`. No compensa un `maxTailSamples` demasiado corto.

### 1.5 Propuesta de corrección mínima (sin aplicar todavía)

- En `estimateActiveEffectTailSeconds()` (`AudioEngineOfflineMixdownService.ts`), agregar un caso explícito para `slot.processorType === 'reverse-delay'` que lea:
  - `windowMs = Number(slot.params?.windowMs ?? 360)` (conservando `clamp` coherente con el descriptor `[80..850]`),
  - cálculo conservador basado en el span real del grano (`2 * windowMs`) y `feedback = Number(slot.params?.feedback ?? 0.35)` (con tope `5.0 s`), sin renombrar ni añadir claves al descriptor ni tocar `ReverseDelayDsp`.
- De forma paralela (mismo punto del archivo), resolver `reverse-reverb` leyendo `sizeMs` (`120..850`, default `420`) cuando no existan `decay`/`reverb`/`decaySeconds`.

---

## 2. Paridad de efectos de tiempo y pitch en offline (`AudioEngineOfflineMixdownService.ts`)

### 2.1 Comportamiento real del renderizador offline

- **Durante `programSamples`:** Todos los 57 FX activos y los 16 legacy se procesan a través del mismo `Tascam244DspKernel` y `UniversalRoutingEngine` que en tiempo real. **Ninguno queda omitido del render del programa.**
- **Durante la fase de cola (`tailSamplesAdded`):** `estimateActiveEffectTailSeconds()` filtra estrictamente por `TIME_FX_TYPES` (`AudioEngineOfflineMixdownService.ts:109–120`). Si un efecto no está en ese conjunto, aporta **`0 s`** a `activeTailSecondsEstimate`. Si no hay otro efecto listado ni eco interno (`clarion-5500` o `yamaha-mm30`) ni loopback AUX, `ctx.estimatedTailSec` vale `0` y la cola se **corta exactamente en `programSamples`** (`lines 863, 918–919`). Si existe otro efecto listado en la sesión, la cola solo sobrevive accidentalmente hasta la duración del otro efecto.
- **Nota de contraste con RT:** En `UniversalRoutingEngine.ts:925–955`, `PASSIVE_TAIL_TYPES` **sí incluye** los 6 activos faltantes (`boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `yamaha-spx90`, `boss-ps3`), además de `alesis-midiverb2`, `digitech-whammy`, `boss-oc2`, `ehx-pog`, `boss-ps5`, `haas-spatializer`, los 4 legacy de modulación (`mono-chorus`, `stereo-chorus`, `analog-flanger`, `optical-phaser`) y los 6 legacy de tiempo.

### 2.2 Auditoría de los 6 FX activos faltantes y de los 2 IDs obsoletos

| ID real en catálogo | Presencia en RT (`UniversalProcessorCatalog.ts`) | Presencia en `PASSIVE_TAIL_TYPES` | Presencia en `TIME_FX_TYPES` | Claves reales de tiempo/cola (verificadas en `Catalog.ts`) | Estado de cola offline actual | Observación crítica para corrección mínima |
|---|---|---|---|---|---|---|
| `boss-dm2` | Sí (`:780–784, :1505–1507`) | Sí (`:931`) | **NO** | `timeMs` (`20..320`, def `210`), **`intensity`** (`0..0.88`, def `0.45`) | **Omitida / cortada** al fin del programa si está solo | No usa `feedback`; si solo se agregara a `TIME_FX_TYPES`, leería `feedback ?? 0.4` e ignoraría `intensity` |
| `ibanez-ad9` | Sí (`:785–789, :1508–1510`) | Sí (`:932`) | **NO** | `timeMs` (`20..320`, def `240`), **`repeat`** (`0..0.86`, def `0.42`) | **Omitida / cortada** | No usa `feedback`; requiere leer `repeat` |
| `boss-dd3` | Sí (`:790–795, :1511–1513`) | Sí (`:933`) | **NO** | `timeMs` (`15..800`, def `300`), `feedback` (`0..0.86`, def `0.42`), **`hold`** (`0..1`, def `0`) | **Omitida / cortada** | Compatible con `timeMs` + `feedback`; revisar si `hold >= 0.5` debe capar cola a `5.0 s` o mantenerse acotado |
| `line6-dl4` | Sí (`:796–803, :1514–1516`) | Sí (`:934`) | **NO** | `model` (`0..6`, def `3`), `timeMs` (`40..1500`, def `340`), **`repeats`** (`0..0.88`, def `0.48`), `tweak`, `tweez` | **Omitida / cortada** | No usa `feedback`; requiere leer `repeats` (y `timeMs` hasta `1500 ms`) |
| `yamaha-spx90` | Sí (`:817–823, :1523–1525`) | Sí (`:937`) | **NO** | `program` (`0..5`, def `2`), **`decay`** (`0.2..0.94`, def `0.72`), `predelayMs` (`0..85`, def `18`), `damping` (`0.1..0.85`, def `0.35`) | **Omitida / cortada** | Debe ir en la **rama reverb** (`decay`), no en la rama delay |
| `boss-ps3` | Sí (`:851–860, :1540–1545`) | Sí (`:942`) | **NO** | `mode` (`1..11`, def `5`), `balance`, `feedback` (`0..0.92`, def `0.35`), `delayTime` (`0..1`, def `0.45`), `pitchA`, `pitchB`, `expression` | **Omitida / cortada** | Tiene `delayBufL`/`delayBufR` reales (`PitchOctaveProcessors.ts:560–563`); sus claves `delayTime` y `feedback` ya coinciden con la rama delay |
| `alesis-midiverb2` | Sí (`:824–830, :1526–1528`) | Sí (`:938`) | **NO** (figura `'alesis-midiverb-ii'`) | `program` (`0..4`, def `4`), **`decay`** (`0.2..0.94`, def `0.74`), `damping`, `width` | **Omitida / cortada** por typo/ID antiguo | Debe sustituirse `'alesis-midiverb-ii'` por `'alesis-midiverb2'` en ambas posiciones (`:118` y `:132`) |
| `digitech-whammy` | Sí (`:839–843, :1534–1536`) | Sí (`:940`) | **NO** (figura `'digitech-whammy-ips'`) | `mode` (`0..6`, def `0`), `pedal` (`0..1`, def `1`) | Sin drenado de cola; impacto bajo/nulo | `DigiTechWhammyDsp` (`PitchOctaveProcessors.ts:155–162`) usa únicamente `DualGrainPitchChannel(sampleRate, 38)` (**38 ms sin feedback ni delay**). Agregarlo a la rama delay generaría un fallback innecesario de `540 ms * 3 = 1.62 s` de silencio |

### 2.3 Estado de los IDs obsoletos `'alesis-midiverb-ii'` y `'digitech-whammy-ips'`

- Búsqueda global en todo el repositorio (`grep -rnE "alesis-midiverb-ii|digitech-whammy-ips" .`):
  - En código fuente (`src/`), aparecen **exclusivamente** en `src/engine/AudioEngineOfflineMixdownService.ts:118, 119, 132`.
  - No existen referencias en sesiones, migraciones, UI, tests, catálogo ni `ProcessorRegistry`.
  - Las demás apariciones están únicamente en los dos documentos de auditoría previos (`docs/CASE_LEGACY_FX_INDIVIDUAL_AUDIT.md:202` y `docs/CASE_LEGACY_FX_ACTIVE_FX_COMPATIBILITY_MATRIX.md:170,196`).
- **Origen probable:** nomenclatura histórica previa a la consolidación de los IDs `'alesis-midiverb2'` y `'digitech-whammy'`.
- **Propuesta no disruptiva (sin alias innecesarios):**
  - Reemplazar `'alesis-midiverb-ii'` por `'alesis-midiverb2'` en `TIME_FX_TYPES` y en la rama reverb (`:118`, `:132`).
  - **Eliminar** `'digitech-whammy-ips'` de `TIME_FX_TYPES` sin crear alias legacy. Evaluar como decisión del usuario si se desea drenar un mínimo fijo (~`0.08 s`) para el grano de `38 ms` de `'digitech-whammy'` o dejarlo fuera de `TIME_FX_TYPES` (recomendación técnica: dejarlo fuera o con cola mínima dedicada, nunca con la fórmula de delay de `540 ms`).
  - **No** crear alias globales en `ProcessorRegistry` ni en `UniversalProcessorDescriptors`.

### 2.4 Otros efectos relacionados (referencia de cobertura)

- Los **6 legacy de tiempo** (`bbd-delay`, `digital-pingpong-delay`, `reverse-delay`, `spring-reverb`, `studio-plate-reverb`, `reverse-reverb`) sí están en `TIME_FX_TYPES` (`AudioEngineOfflineMixdownService.ts:110–115`). De ellos, 4 leen claves coincidentes (`bbd-delay`, `digital-pingpong-delay`, `spring-reverb`, `studio-plate-reverb`) y 2 presentan desajuste de clave (`reverse-delay` con `windowMs`, `reverse-reverb` con `sizeMs`).
- Los **4 legacy de modulación** con línea de retardo corta (`mono-chorus`, `stereo-chorus`, `analog-flanger`, `optical-phaser`) están en `PASSIVE_TAIL_TYPES` (`:944–947`), pero **no** en `TIME_FX_TYPES`; sus colas son de pocos milisegundos (sin impacto audible severo, salvo flanger con feedback extremo `±0.85`).
- Nota: `boss-rv3` y `ehx-holy-grail` ya están cubiertos en `TIME_FX_TYPES` (`:116–117`) y en la rama reverb (`:131,133`), donde `ehx-holy-grail` lee `slot.params?.reverb` y `boss-rv3` lee `slot.params?.decay`.
- **Verificación de `AudioEngine.ts`:** Solo delega en el helper (`src/engine/AudioEngine.ts:329, 20070–20071`), sin lógica paralela duplicada.
- **Test existente relacionado (no ejecutado aquí):** `src/tests/session/MixdownParteIV.test.tsx:159` comprueba `readinessWithRev.activeTailSecondsEstimate > 2.0`.

---

## 3. Discrepancias de AUX y compatibilidad ROM

En `src/routing/RomEffectCompatibility.ts:157–166`, la validación de un destino `aux-send` funciona exactamente así:

```ts
const auxPoint = phys.insertionPoints.find(
  (p) => p.location === 'aux-bus' && (p.scopeIndex === undefined || p.scopeIndex === target.auxIndex)
);
targetChannelFormat = auxPoint?.channelFormat ?? phys.auxFormat;
if (auxPoint && !auxPoint.availableInSignalPath) {
  reasons.push(...);
}
```

Es decir: **el `channelFormat` del punto `aux-bus` tiene precedencia sobre `phys.auxFormat`** cuando el punto existe.

### 3.1 `fostex-250`

- **Evidencia:**
  - `src/machines/rom/RomCatalog.ts:1044–1047`: `auxSends: 1, auxReturns: 2, auxFormat: 'mono'`, descripción: `'1 envío AUX mono post-fader + 2 retornos AUX IN estéreo (RCV 1–2, máx +20 dBV).'`.
  - `src/machines/fostex250/Fostex250Config.ts:347–352` (`machine-aux-bus`): `label: 'AUX MONO SEND + AUX IN 1/2 (RCV 1–2)'`, `channelFormat: 'stereo'`.
  - `src/machines/fostex250/Fostex250Config.ts:492–501` (`machine-aux-bus:aux-bus`): `channelFormat: 'stereo'`, `availableInSignalPath: true`, `physicalHardwareJack: true`.
  - `src/machines/fostex250/Fostex250Config.ts:579–583`: `busesAndInserts.auxFormat: 'mono'`.
- **Qué representa cada campo:**
  - `phys.auxFormat` / `busesAndInserts.auxFormat` (`'mono'`) representa el **envío físico AUX único (mono post-fader)**.
  - `machine-aux-bus:aux-bus.channelFormat` (`'stereo'`) representa el **lazo compuesto envío mono + par de retornos estéreo `AUX IN 1/2` (`RCV 1–2`)**.
- **Fuente de autoridad actual:** En `validateEffectConnectionForRom()`, manda `auxPoint.channelFormat` (`'stereo'`).
- **Clasificación:** **No es una contradicción funcional de audio; es una sobrecarga semántica de campos** (un solo string `auxFormat` no expresa envío mono + retorno estéreo).
- **Efectos afectados:**
  - **En `aux-send-1`:** Al resolver a `'stereo'`, `fostex-250` **admite** los **10 FX activos `stereo-only`** y los **6 legacy `stereo-only`** (además de todos los `mono-and-stereo`), pero **rechazaría** los **mono-only** (como los legacy `mono-chorus`, `mono-tremolo`). En un envío físico mono hacia pedal mono antes de retornar en estéreo, esa modelización puede resultar contraintuitiva si se documenta como `auxFormat: 'mono'`.

### 3.2 `yamaha-mt44`

- **Evidencia:**
  - `src/machines/rom/RomCatalog.ts:1525–1528`: `auxSends: 1, auxReturns: 1, auxFormat: 'mono'`, descripción: `'Bus interno Echo BBD (Panasonic MN3008 + MN3101 + compansor NE571N) y entrada estéreo AUX IN L/R.'`.
  - `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:113–118` (`machine-aux-bus`): `label: 'MM30 ECHO BBD (MN3008) / AUX IN L-R'`, `channelFormat: 'stereo'`.
  - `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:253–262` (`machine-aux-bus:aux-bus`): `channelFormat: 'stereo'`, `availableInSignalPath: true`, `physicalHardwareJack: true`.
  - `src/machines/yamahaMt44/YamahaMt44HardwareConfig.ts:332–336`: `busesAndInserts.auxFormat: 'mono'`.
  - `src/machines/yamahaMt44/Mm30MixerUnit.ts:85–86`: hook real `processMachineAuxInsert?: (inL: number, inR: number, out: { left: number; right: number }) => void` (inserción **estéreo** en bus ECHO/AUX IN del MM30).
- **Qué representa cada campo:**
  - `auxFormat: 'mono'` alude al envío interno `echoSend` mono hacia el eco BBD del MM30.
  - `machine-aux-bus:aux-bus` (`'stereo'`) coincide con la firma estéreo real del hook `processMachineAuxInsert` en `Mm30MixerUnit.ts:86` (eco BBD + `AUX IN L/R`).
- **Clasificación:** **Conceptos distintos (envío mono interno vs. punto de inserción estéreo del bus `ECHO/AUX IN`)**, no un defecto DSP. Nota importante: cuando el `MT44` se acopla al mixer **`MTR 6-4-2`**, `MM30` y `PB44` se omiten por completo (`MixerConnectionProfiles.ts:125,151`).
- **Efectos afectados:** Mismo conjunto que en `fostex-250` para `aux-send-1` (habilita `stereo-only` y bloquea `mono-only`).

### 3.3 `clarion-5500`

- **Evidencia:**
  - `src/machines/rom/RomCatalog.ts:1778–1781`: `auxSends: 1, auxReturns: 1, auxFormat: 'stereo'`, y la propia descripción declara literalmente: `'Lazo XD Send / Echo analógico integrado (Nota: aux-bus insertion point está marcado availableInSignalPath: false).'`.
  - `src/machines/clarion5500/Clarion5500HardwareConfig.ts:201–211` (`machine-aux-bus:aux-bus`): `channelFormat: 'stereo'`, **`availableInSignalPath: false`**, `physicalHardwareJack: true`.
  - `src/machines/clarion5500/Clarion5500HardwareConfig.ts:278–282`: `busesAndInserts.auxFormat: 'stereo'`.
- **Qué representa cada campo:**
  - `phys.auxSends = 1` / `auxReturns = 1` refleja que el hardware `XA-5500 + XD-5500` tiene lazo `XD Send / Echo analógico` (que sí se procesa como eco integrado y sí aporta cola en `AudioEngineOfflineMixdownService.ts:151–157`).
  - `availableInSignalPath: false` indica que **el punto `machine-aux-bus:aux-bus` no está expuesto/cableado para inserciones externas** de `UniversalRoutingEngine` / `RomEffectCompatibility`.
- **Clasificación:** **Contradicción de contrato / disponibilidad pendiente de decisión de diseño** (no un fallo de cálculo de formato): si alguien consulta solo `phys.auxSends`, espera poder conectar FX en `aux-send-1`; al llamar a `validateEffectConnectionForRom('clarion-5500', ..., { kind: 'aux-send', auxIndex: 1 })`, es rechazado (`RomEffectCompatibility.ts:162–166`).
- **Efectos afectados:** **Todos los 57 FX activos y los 16 FX legacy** quedan bloqueados en `aux-send-1` de `clarion-5500` hasta que el punto esté habilitado en ruta DSP (o se documente explícitamente `auxSends` como bus interno cerrado).

### 3.4 Nota breve adicional: `fostex-x15`

- `src/machines/rom/RomCatalog.ts:1280–1283` declara `auxSends: 0, auxReturns: 0, auxFormat: 'stereo'`. Es **inofensivo** en ejecución porque `validateEffectConnectionForRom()` retorna `compatible: false` inmediatamente si `phys.auxSends <= 0` (`RomEffectCompatibility.ts:127–141`). Se registra solo como limpieza documental menor.

### 3.5 Listado exacto de FX `stereo-only` verificados (sensibles al contrato `aux-bus`)

- **10 FX activos `stereo-only`** (`src/dsp/effects/UniversalProcessorDescriptors.ts`):
  `parametric-bus-eq` (`:144`), `boss-ch1` (`:548`), `boss-pn2` (`:625`), `line6-dl4` (`:699`), `boss-rv3` (`:717`), `ehx-holy-grail` (`:734`), `yamaha-spx90` (`:748`), `alesis-midiverb2` (`:764`), `stereo-imager` (`:1131`), `haas-spatializer` (`:1146`).
- **6 FX legacy `stereo-only`** (`src/dsp/effects/UniversalProcessorDescriptors.ts`):
  `stereo-chorus` (`:1244`), `tremolo-vibrato` (`:1305`), `digital-pingpong-delay` (`:1336`), `spring-reverb` (`:1367`), `studio-plate-reverb` (`:1382`), `reverse-reverb` (`:1398`).

---

## 4. Modelos y mezcladores fuera de `RomEffectCompatibility`

`validateEffectConnectionForRom()` recibe `machineId: InitialRomMachineId` y consulta `defaultRomRegistry.getRom(machineId)` (`src/routing/RomEffectCompatibility.ts:50–58`), por lo que **únicamente evalúa las 8 ROM de Etapa 4**. Los siguientes tres componentes deben analizarse **por separado**, sin confundir el grabador `YAMAHA MT44` con el mezclador `Yamaha MM30` ni con el mezclador `MTR 6-4-2`.

### 4.1 `ARIA STUDIOTRACK IIII R504` (Grabador rack 4 pistas, 1984)

- **Por qué queda fuera de `RomEffectCompatibility`:** Es una unidad de expansión registrada fuera del `INITIAL_ROM_MAP` de Etapa 4 (`src/machines/ariaR504/AriaR504Config.ts`).
- **Contrato actual de ruteo / inserciones:**
  - `auxSends: 0`, `auxReturns: 0` (`AriaR504Config.ts:243–244`); no posee envíos AUX ni retornos estéreo propios.
  - Posee **4 buses de pista mono** (`track-1..4`) y `send-bounce-bus` mono (`:204–210`).
  - Posee **4 loops mono U-Joint RCA** `ch-1..4:effect-loop` (`location: 'post-preamp'`, `channelFormat: 'mono'`, `availableInSignalPath: true`, `physicalHardwareJack: true`, `:212–230`).
  - Puede acoplarse en `MixerBaySession` a `MTR 6-4-2` o a `Yamaha MM30` mediante `MixerConnectionProfiles.ts:53–116` (usando sus 4 `LINE OUT` individuales, nunca `MIXDOWN OUT` como retorno off-tape).
- **Verificable por software:** Existencia y formato `mono` de los 4 loops U-Joint, ausencia de AUX propios, override no destructivo de modo `LINE` al acoplarse con mixer (`MixerConnectionProfiles.ts:304–325, 380–401`).
- **Requiere verificación física/hardware:** Posición eléctrica interna exacta del puente U-Joint (`APPROXIMATION`), impedancia y tensión nominal exacta de `LINE IN` (`PENDING`, `MixerConnectionProfiles.ts:112`).

### 4.2 `Yamaha MM30` (Mezclador de 4 canales, 1983)

- **Por qué queda fuera de `RomEffectCompatibility`:** Es un **mezclador** registrado en `MixerRegistry.ts` (`src/machines/modular/MixerRegistry.ts:38–60`), no una ROM de grabador. En el sistema fijo `YAMAHA MT44` forma parte del conjunto `MT44 + MM30 + PB44` (`MixerConnectionProfiles.ts:161–184`); en `ARIA R504` opera como perfil cruzado modular (`:89–116`).
- **Contrato actual de ruteo / inserciones:**
  - 4 canales MIC/LINE o TAPE, **sin buses de grupo**, salida directa pre-fader `TAPE OUT 1–4`.
  - 1 envío mono interno (`echoSend`) hacia **eco BBD interno** (`Panasonic MN3008 + MN3101 + NE571N`) y entrada estéreo `AUX IN L/R`.
  - `insertCertainty: 'NOT_APPLICABLE'` (`MixerRegistry.ts:52`): no posee inserts físicos de canal documentados.
  - Sus hooks DSP de inserción virtual (`Mm30CreativeDspHooks`, `Mm30MixerUnit.ts:64–111`) exponen 6 puntos mono por canal (`pre-preamp`, `post-preamp`, `pre-eq`, `post-eq`, `pre-fader`, `post-fader`), inserts mono en `LINE OUT L/R` e insert estéreo `processMachineAuxInsert` en `machine-aux-bus:aux-bus`.
- **Verificable por software:** Separación de rutas `TAPE OUT`, omisión total de `MM30`/`PB44` cuando `MT44` usa `MTR 6-4-2`, formato estéreo de `processMachineAuxInsert`, aporte de cola `2.5 s` en offline cuando `mm30.echo.enabled && mm30.echo.level > 0.01` (`AudioEngineOfflineMixdownService.ts:163–165, 171–173`).
- **Requiere verificación física/hardware:** Curva exacta medida en banco del eco BBD MN3008/MN3101/NE571N (`PENDING`, `MixerConnectionProfiles.ts:113`).

### 4.3 `MTR 6-4-2` (Mezclador 6 canales / 4 grupos / 2 master, 1984)

- **Por qué queda fuera de `RomEffectCompatibility`:** Es un **mezclador** registrado en `MixerRegistry.ts:61–82`, compatible en `MixerBaySession` con `ARIA R504` (`MixerConnectionProfiles.ts:53–77`) y `Yamaha MT44` (`:128–156`).
- **Contrato actual de ruteo / inserciones:**
  - 6 canales (`CH 1–2` externos + `CH 3–6` retornos de cinta), 4 buses de grupo (`TAPE LINE OUT 1–4`), 2 buses estéreo (`MASTER`), 2 envíos paralelos `FX A / FX B` con retornos estéreo.
  - **Inserts virtuales internos C.A.S.E. (activos e independientes):** 3 slots mono por canal (`INSERT 1 PRE EQ`, `INSERT 2/3 POST EQ PRE FADER/PAN`, `Mtr642Types.ts:26–29, 135`), 2 slots estéreo `MASTER INSERT 1/2` post-fader (`Mtr642Types.ts:62–65, 186`; `Mtr642MixerUnit.ts:1665–1666`).
  - **Inserts físicos traseros TRS (6 conectores):** `insertCertainty: 'PENDING'` (`MixerRegistry.ts:75`), `readonly insertStatus: 'PENDING'` (`Mtr642Types.ts:150–153`), **forzados a `'PENDING'` y estrictamente deshabilitados en DSP y sin ruteo** (`Mtr642MixerUnit.ts:71–74, 1303–1304, 1514`). **Esta auditoría preserva íntegramente esa restricción.**
- **Verificable por software:** Independencia entre los inserts virtuales C.A.S.E. y los 6 inserts físicos TRS `PENDING`, enrutado de 4 buses de grupo a 4 pistas físicas (no 6) en `MT44` y `R504`, omisión de `MM30`/`PB44` al acoplarse con `MT44`.
- **Requiere verificación física/hardware:**
  - Punto exacto de inserción y normalización de los **6 inserts físicos traseros TRS** (`PENDING_HARDWARE_VERIFICATION`, deshabilitados).
  - Topología exacta del preamp `50 kΩ Hi-Z / LINE -30 dB` (`MixerRegistry.ts:76`).
  - Calibración eléctrica `mt-lvl-trim` del enlace `MTR ↔ MT44` (`PENDING`, opera a ganancia unitaria `1.0`, `MixerConnectionProfiles.ts:148,153`).
  - **D5** permanece `PENDING_HARDWARE_VERIFICATION` (`MixerConnectionProfiles.ts:154`).

---

## 5. Tabla de impacto sobre los 16 FX legacy y los 57 FX activos

| Grupo / FX afectado | RT / Offline / Ambos | Tipo de hallazgo | Severidad | Evidencia verificada | Corrección mínima sugerida | Riesgo de regresión | Estado |
|---|---|---|---|---|---|---|---|
| `reverse-delay` (1 legacy) | Offline (cola post-programa; programa OK) | Render (estimación de cola) | **Alta** | `Descriptors.ts:1360` (`windowMs`), `Catalog.ts:1088` (`windowMs`), `OfflineMixdownService.ts:140–148` (fallback fijo `540 ms`) | Rama dedicada que lea `windowMs` y considere `2 * windowMs` + `feedback` | Bajo | **Confirmado** |
| `reverse-reverb` (1 legacy) | Offline (cola post-programa; programa OK) | Render (estimación de cola) | **Media** | `Descriptors.ts:1406` (`sizeMs`), `OfflineMixdownService.ts:130–138` (fallback fijo `decay=0.55` → `2.74 s`) | Rama/lectura de `sizeMs` cuando falten `decay`/`reverb`/`decaySeconds` | Bajo | **Confirmado** |
| `boss-dm2`, `ibanez-ad9`, `line6-dl4` (3 activos) | Offline (cola post-programa; programa OK) | Render (cola cortada) | **Alta** | Ausentes en `TIME_FX_TYPES` (`:109–120`); claves reales: `intensity`, `repeat`, `repeats` (`Catalog.ts:783,788,800`) | Añadir a `TIME_FX_TYPES` + mapear `intensity`, `repeat`, `repeats` en lectura de feedback | Bajo | **Confirmado** |
| `boss-dd3`, `boss-ps3` (2 activos) | Offline (cola post-programa; programa OK) | Render (cola cortada) | **Alta** | Ausentes en `TIME_FX_TYPES`; `boss-dd3` tiene `timeMs`/`feedback`/`hold` (`:792–794`); `boss-ps3` tiene `delayTime`/`feedback` (`:855–856`) | Añadir a `TIME_FX_TYPES` (`boss-dd3` contemplando `hold`) | Bajo | **Confirmado** |
| `yamaha-spx90` (1 activo) | Offline (cola post-programa; programa OK) | Render (cola cortada) | **Alta** | Ausente en `TIME_FX_TYPES`; usa `decay` (`Catalog.ts:820`) | Añadir a `TIME_FX_TYPES` y a la rama **reverb** (`decay`) | Bajo | **Confirmado** |
| `alesis-midiverb2` vs `'alesis-midiverb-ii'` (1 activo) | Offline (cola post-programa; programa OK) | Render (ID obsoleto / cola cortada) | **Alta** | `OfflineMixdownService.ts:118,132` vs ID real `'alesis-midiverb2'` (`Catalog.ts:824`) | Reemplazar string en `:118` y `:132` | Muy bajo | **Confirmado** |
| `digitech-whammy` vs `'digitech-whammy-ips'` (1 activo) | Offline | ID obsoleto / limpieza | **Baja** | `OfflineMixdownService.ts:119`; `DigiTechWhammyDsp` usa solo `DualGrainPitchChannel(sampleRate, 38)` sin feedback (`PitchOctaveProcessors.ts:160–161`) | Eliminar `'digitech-whammy-ips'` (opcional: sin cola o cola fija mínima de `~0.08 s`) | Muy bajo | **Confirmado** |
| `mono-chorus`, `stereo-chorus`, `analog-flanger`, `optical-phaser` (4 legacy) | Offline (solo colas cortas de modulación) | Cobertura menor | **Baja** | Presentes en `PASSIVE_TAIL_TYPES` (`:944–947`), ausentes en `TIME_FX_TYPES` | Ninguna urgente; solo evaluar `analog-flanger` con `|feedback|` alto si se reactivara | Bajo | **Confirmado** (impacto audible real: sospechado bajo) |
| Resto de legacy de tiempo (`bbd-delay`, `digital-pingpong-delay`, `spring-reverb`, `studio-plate-reverb`) (4 legacy) | Ambos | Sin discrepancia de claves | **Ninguna** | Incluidos en `TIME_FX_TYPES` (`:110–115`) con claves coincidentes | Ninguna | — | **Confirmado** |
| 6 legacy restantes (`tape-saturator`, `tube-overdrive`, `analog-distortion`, `vintage-fuzz`, `mono-tremolo`, `tremolo-vibrato`) | Ambos | Sin cola larga | **Ninguna** | Efectos de memoria nula/corta (`PASSIVE_ZERO_MEM_TYPES` o modulación sin feedback) | Ninguna | — | **Confirmado** |
| 10 activos `stereo-only` + 6 legacy `stereo-only` en `fostex-250` / `yamaha-mt44` | Ambos (contrato de compatibilidad) | Compatibilidad / documentación | **Media** | `auxFormat: 'mono'` vs `machine-aux-bus:aux-bus = 'stereo'` (`RomCatalog.ts:1046,1527` vs `Fostex250Config.ts:497`, `YamahaMt44HardwareConfig.ts:258`) | Separar semántica documental o de metadatos: `auxSendFormat` vs `auxReturnFormat` / `auxBusFormat` | Medio (si cambia la API pública de `RomPhysicalArchitecture`) | **Confirmado** |
| 57 activos + 16 legacy en `clarion-5500` `aux-send-1` | Ambos (contrato de compatibilidad) | Compatibilidad / disponibilidad | **Media** | `auxSends: 1` (`RomCatalog.ts:1778`) vs `availableInSignalPath: false` (`Clarion5500HardwareConfig.ts:208`) | Decidir entre cablear `aux-bus` o documentar `auxSends` como eco interno cerrado | Medio | **Confirmado** |
| `fostex-x15` (`auxFormat: 'stereo'` con `auxSends: 0`) | Ninguno (bloqueado por `auxSends <= 0`) | Solo documentación | **Muy baja** | `RomCatalog.ts:1280–1283`, `RomEffectCompatibility.ts:127` | Opcional: aclarar `auxFormat` sin uso cuando `auxSends === 0` | Muy bajo | **Confirmado** |
| 57 activos + 16 legacy en `ARIA R504`, `Yamaha MM30`, `MTR 6-4-2` | Ambos (contratos fuera de ROM) | Cobertura de validación / hardware pendiente | **Media** | Fuera de `InitialRomMachineId`; inserts físicos MTR 6-4-2 `PENDING` (`Mtr642Types.ts:153`) | Crear contrato de consulta/documentación separado sin tocar ni habilitar inserts TRS `PENDING` | Medio | **Pendiente** (parte hardware) |

> **Nota sobre `57 FX activos`:** Los 49 FX activos no listados explícitamente arriba (dinámica, EQ, saturación, modulación sin cola larga, `boss-rv3`, `ehx-holy-grail`, `boss-oc2`, `ehx-pog`, `boss-ps5`, `haas-spatializer`, etc.) **no** presentan discrepancias de `TIME_FX_TYPES` ni de IDs obsoletos en `AudioEngineOfflineMixdownService.ts`.

---

## 6. Plan de remediación priorizado (sin refactors amplios)

Ordenado estrictamente por **dependencia y riesgo**, preservando intactas las 9 etapas completadas del plan maestro:

1. **Prioridad 1 — Paridad temporal RT / offline en estimador de colas (`AudioEngineOfflineMixdownService.ts`)**
   - Corregir lectura de `windowMs` para `reverse-delay` (span real de doble grano + `feedback`).
   - Corregir lectura de `sizeMs` para `reverse-reverb`.
   - Extraer opcionalmente un pequeño helper interno local de lectura `resolveFeedback`/`resolveDelayMs` dentro del mismo archivo (sin cambiar `UniversalProcessorCatalog` ni ningún DSP).
   - *Riesgo:* Muy bajo. *Impacto:* Alto.

2. **Prioridad 2 — Preservación de colas de FX activos faltantes (`AudioEngineOfflineMixdownService.ts`)**
   - Añadir `boss-dm2` (`intensity`), `ibanez-ad9` (`repeat`), `boss-dd3` (`feedback` + consideración de `hold`), `line6-dl4` (`repeats`), `yamaha-spx90` (rama reverb `decay`) y `boss-ps3` (`delayTime` + `feedback`).
   - Corregir `'alesis-midiverb-ii'` → `'alesis-midiverb2'` en `TIME_FX_TYPES` y en la rama reverb.
   - *Depende de:* Prioridad 1 (para no mezclar fallbacks equivocados al agregar los nuevos FX).

3. **Prioridad 3 — Limpieza de IDs obsoletos y decisión sobre `digitech-whammy`**
   - Eliminar `'digitech-whammy-ips'` de `TIME_FX_TYPES` sin añadir alias.
   - Decidir con el usuario si `digitech-whammy` queda fuera de `TIME_FX_TYPES` (recomendado, 38 ms sin feedback) o con estimación fija mínima.
   - *Riesgo:* Mínimo.

4. **Prioridad 4 — Claridad semántica de contratos AUX (`RomCatalog.ts` y configs de máquina)**
   - **No** cambiar el comportamiento DSP de `fostex-250` ni `yamaha-mt44`.
   - Acordar si se mantiene `auxFormat` como dato histórico y se documenta/añade un campo explícito (ej. `auxSendFormat` / `auxReturnBusFormat`) o se conserva únicamente la nota de autoridad (`auxPoint.channelFormat`).
   - Definir para `clarion-5500` si el lazo `XD Send / Echo` permanece cerrado (`availableInSignalPath: false`) y ajustar la redacción de `RomCatalog.ts` / validación UI según esa decisión.
   - *Riesgo:* Medio si se alteran interfaces de `RomTypes`; bajo si es documental/aditivo.

5. **Prioridad 5 — Contratos de compatibilidad fuera de `RomEffectCompatibility`**
   - Evaluar en una tarea aparte un descriptor/adaptador ligero de solo lectura para `ARIA R504`, `Yamaha MM30` y `MTR 6-4-2` que respete sus contratos reales **sin** fusionarlos en `INITIAL_ROM_MAP` y **manteniendo estrictamente deshabilitados** los 6 inserts físicos TRS de `MTR 6-4-2` (`PENDING_HARDWARE_VERIFICATION`).
   - *Depende de:* Prioridad 4 (para alinear el vocabulario mono envío / estéreo retorno).

---

## 7. Pruebas de verificación necesarias (NO ejecutadas en esta auditoría) y decisiones reservadas al usuario

### 7.1 Pruebas necesarias antes y después de cualquier implementación futura

*(Ninguna de estas pruebas fue ejecutada en esta auditoría READ-ONLY.)*

1. **Tests unitarios de `estimateActiveEffectTailSeconds()`** (ampliando `src/tests/session/MixdownParteIV.test.tsx`):
   - `reverse-delay`: variar `windowMs` (`80`, `360`, `850`) y `feedback` (`0`, `0.35`, `0.82`) y comprobar que la estimación crece monotónicamente y no queda clavada en `540 ms`.
   - `reverse-reverb`: variar `sizeMs` (`120`, `420`, `850`) y comprobar que la estimación ya no queda clavada en `2.74 s`.
   - `boss-dm2` (`intensity`), `ibanez-ad9` (`repeat`), `line6-dl4` (`repeats`), `boss-dd3` (`feedback` y `hold`), `boss-ps3` (`delayTime` + `feedback`), `yamaha-spx90` (`decay`) y `alesis-midiverb2` (`decay`): comprobar estimación `> 0` y crecimiento monotónico con su parámetro real.
   - `digitech-whammy`: comprobar comportamiento acordado (sin fallback espurio de `540 ms`).
2. **Comparación RT vs. offline (render determinista de impulso):**
   - Renderizar un impulso/pulso corto por cada efecto afectado y verificar que el final del archivo offline conserva la cola hasta `~−78 dBFS` (sin truncado brusco en `programSamples`).
3. **Tests de contrato AUX y `RomEffectCompatibility`:**
   - Confirmar comportamiento esperado de `validateEffectConnectionForRom()` en `fostex-250`, `yamaha-mt44` y `clarion-5500` para efectos `mono-only`, `mono-and-stereo` y `stereo-only`.
4. **Tests de regresión de `MTR 6-4-2` / `MM30` / `R504`:**
   - Confirmar que los 6 inserts físicos TRS de `MTR 6-4-2` siguen `PENDING` y deshabilitados y que `MM30`/`PB44` siguen omitidos cuando `MT44` usa `MTR 6-4-2`.
5. **Validación auditiva y de `AudioWorklet` en navegador:** pendiente de ejecución humana tras cualquier cambio autorizado.

### 7.2 Decisiones reservadas al usuario

1. **Aprobación de implementación** de las Prioridades 1–3 (`AudioEngineOfflineMixdownService.ts`).
2. **Comportamiento de `boss-dd3` con `hold >= 0.5`** en mixdown offline (¿tope conservador de `5.0 s` o ignorar `hold` infinito en exportación?).
3. **Comportamiento de `digitech-whammy`** en `TIME_FX_TYPES`: excluirlo definitivamente (recomendado) o darle un drenado mínimo fijo (`~0.08 s`).
4. **Política de `fostex-250` y `yamaha-mt44` AUX:** mantener `aux-send-1` como bus estéreo compuesto (aceptando `stereo-only` y bloqueando `mono-only`) o distinguir formalmente en la interfaz envío mono vs. retorno estéreo.
5. **Estado de `clarion-5500` `machine-aux-bus:aux-bus`:** mantenerlo `availableInSignalPath: false` (eco interno cerrado) y ajustar documentación, o planificar en una etapa futura su exposición DSP externa.
6. **Alcance de Prioridad 5:** si se desea crear un validador de solo lectura independiente para `ARIA R504`, `Yamaha MM30` y `MTR 6-4-2` (manteniendo los 6 inserts TRS `PENDING_HARDWARE_VERIFICATION` intactos).
7. **Reactivación de legacy FX:** permanece sin decidir/fuera de alcance; esta auditoría no reactiva ni modifica ninguno de los 16 legacy.
