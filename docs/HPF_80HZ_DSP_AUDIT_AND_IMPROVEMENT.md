# C.A.S.E. — Auditoría Final, Mejora DSP y Validación de `hpf-80hz`

**Fecha:** 2026-12-19  
**Alcance:** Procesador universal `hpf-80hz`, `BiquadFilter.ts` / `ButterworthHighpassFilter`, descriptor en `UniversalProcessorDescriptors.ts`, instancia en `UniversalProcessorCatalog.ts`, variante heredada en `src/mixer/Channel.ts`, suite `src/tests/dsp/Hpf80Hz.test.ts`.  
**Estado de validación:** Validado en Node.js (Vitest + TypeScript + Vite build). **NO** se ejecutaron pruebas en hardware físico ni en un `AudioWorklet` real de navegador.

---

## 1. Resumen Ejecutivo

Se auditó y mejoró *in-place* el procesador universal **`hpf-80hz`** sin crear filtros paralelos desconectados ni modificar otros efectos, preamplificadores, ecualizadores, perfiles de cinta, latencia global ni identidad ROM.

Principales mejoras realizadas:
- Preservación exacta del comportamiento predeterminado: Butterworth pasa-altos de **2.º orden (12 dB/oct)**, **`Q = Math.SQRT1_2` (`0.7071067811865476`)**, corte predeterminado **`80 Hz`**, rango **`30–320 Hz`**, latencia **`0` muestras**, mono y estéreo.
- Incorporación de una segunda pendiente real **`24 dB/oct` (Butterworth de 4.º orden)** mediante cascada de dos biquads RBJ a la misma frecuencia de corte con `Q1 = 1 / (2·cos(π/8))` y `Q2 = 1 / (2·sin(π/8))`.
- Corrección de un fallo real de auditoría en `UniversalProcessorCatalog.ts`: `processMono()` no tenía `case 'hpf-80hz'`, por lo que las llamadas mono escalares caían en `processStereo()` y ejecutaban innecesariamente `hpfR`.
- Blindaje numérico en `BiquadFilter.ts` (`Number.isFinite` en parámetros y coeficientes + prueba del triángulo de estabilidad de Jury).
- Unificación de la variante heredada `insertHpf` en `src/mixer/Channel.ts` sobre la clase compartida `ButterworthHighpassFilter` y las constantes exportadas.

---

## 2. Arquitectura Actual y Flujo de Señal

`hpf-80hz` opera como procesador lineal vectorizable con latencia `0` en cuatro rutas:
1. `processStereo(inL, inR, out)` — dos instancias independientes `ButterworthHighpassFilter` (`hpfL`, `hpfR`).
2. `processMono(sample)` — únicamente `hpfL` (aislado de `hpfR`).
3. `processStereoBlock(bufL, bufR, count, offset)` — `processBlockInPlace` por canal + `blendLinearBuffers` cuando `mix !== 1`.
4. `processMonoBlock(buf, count, offset)` — `processBlockInPlace` únicamente sobre `hpfL` + `blendLinearBuffers` cuando `mix !== 1`.

En `src/mixer/Channel.ts`, `insertHpf` utiliza la misma clase `ButterworthHighpassFilter` inicializada con `(HPF_80HZ_DEFAULT_HZ, 0, true)` (`80 Hz`, `12 dB/oct`), preservando intactos `warm-tilt`, `soft-limiter` y `bypass`.

---

## 3. Hallazgos de Auditoría

| # | Hallazgo | Ubicación | Impacto | Estado |
|---|---|---|---|---|
| 1 | `processMono()` carecía de `case 'hpf-80hz'` y ejecutaba `processStereo()` | `src/dsp/effects/UniversalProcessorCatalog.ts` | Desperdicio de CPU y contaminación de estado en `hpfR` en llamadas mono escalares | **Corregido** |
| 2 | `BiquadFilter.setParameters()` sin guardas `Number.isFinite` | `src/dsp/filters/BiquadFilter.ts` | Entradas `NaN`/`Infinity` podían envenenar permanentemente coeficientes y estados `z1/z2` | **Corregido** |
| 3 | Uso de literal `0.707` en lugar de `Math.SQRT1_2` | `UniversalProcessorCatalog.ts` / `Channel.ts` | Pequeña desviación respecto a `1/√2 = 0.70710678...` | **Corregido** |
| 4 | Duplicación de `insertHpf` en `Channel.ts` con constantes literales `(80, 0.707)` | `src/mixer/Channel.ts` | Divergencia potencial frente al procesador universal | **Unificado** |
| 5 | Ausencia de suite de pruebas dedicada al HPF | `src/tests/dsp/` | Cobertura solo indirecta en pruebas de routing | **Creada (`Hpf80Hz.test.ts`)** |

---

## 4. Diseño Matemático: 12 dB/oct y 24 dB/oct

Constantes compartidas exportadas en `src/dsp/filters/BiquadFilter.ts`:
- `BUTTERWORTH_2_Q = Math.SQRT1_2` = **`0.7071067811865476`** (12 dB/oct, 1 biquad).
- `BUTTERWORTH_4_Q1 = 1 / (2 * Math.cos(Math.PI / 8))` = **`0.541196100146197`** (24 dB/oct, etapa 1).
- `BUTTERWORTH_4_Q2 = 1 / (2 * Math.sin(Math.PI / 8))` = **`1.3065629648763766`** (24 dB/oct, etapa 2).

Ambas etapas en modo `24 dB/oct` comparten exactamente la misma frecuencia de corte (`cutoffHz` acotada a `30–320 Hz`), implementadas como dos filtros biquad RBJ *high-pass* en cascada (topología *Transposed Direct Form II*).

### Asignación Diferida (*Lazy Allocation*)
En modo `12 dB/oct` (`slope = 0`), `stage2` permanece en `null`. Solo se instancia cuando el usuario o una automatización selecciona `24 dB/oct` (`slope >= 0.5`). Al volver a `12 dB/oct`, `stage2` hace *morphing* suave hacia la identidad exacta `(1, 0, 0, 0, 0)` y se desactiva automáticamente una vez asentado (`stage2Active = false`).

---

## 5. Parámetros y Compatibilidad

Descriptor en `src/dsp/effects/UniversalProcessorDescriptors.ts`:
- `cutoffHz`: `30–320 Hz`, paso `5`, predeterminado **`80 Hz`**.
- `slope`: `0–1`, paso `1`, predeterminado **`0` (`12 dB/oct`)**, etiquetas **`['12 dB/oct', '24 dB/oct']`**, persistente y automatizable (`applyAutomatedParam('slope', ...)`).
- `mix`: `0–1`, paso `0.02`, predeterminado **`1`**.
- `defaultLatencySamples`: **`0`**.

Las sesiones y configuraciones antiguas sin clave `slope` resuelven automáticamente a `slope = 0` (`12 dB/oct`), manteniendo total retrocompatibilidad.

---

## 6. Suavizado de Parámetros

Se conservó intacta la interpolación exponencial existente:

`scaleExpAlphaFrom48k(0.015, sampleRate)`

Motivos:
- Converge suavemente sin *zipper noise* ni saltos audibles tanto en `44.1 kHz` como en `48 kHz`.
- Coordina ambas etapas en transiciones `12 ↔ 24 dB/oct` usando exactamente el mismo factor de suavizado.
- Al interpolar hacia la identidad exacta `(1, 0, 0, 0, 0)`, la transición de entrada/salida de `stage2` es continua.

Resultados medidos durante cambios combinados (`80/12 → 320/24 → 30/24 → 80/12`, incluyendo actualización intermedia a +40 muestras antes de converger, portadora `1 kHz` de amplitud `0.5`):

| Frecuencia de muestreo | Muestras inestables (Jury) | Pico absoluto (`maxAbs`) | Salto máx. entre muestras (`maxDelta`) | Paso natural de `0.5·sin(1 kHz)` |
|---|---:|---:|---:|---:|
| `44100 Hz` | `0` | `0.5838` | `0.0737` | `~0.0711` |
| `48000 Hz` | `0` | `0.5938` | `0.0682` | `~0.0654` |

---

## 7. Estabilidad Numérica

Se implementó `isCoefficientsStable()` verificando finitud y el triángulo de estabilidad de Jury para el denominador normalizado `1 + a1·z⁻¹ + a2·z⁻²`:
- `a2 < 1`
- `1 + a1 + a2 > 0`
- `1 - a1 + a2 > 0`

Dado que el triángulo de estabilidad de Jury es un conjunto convexo, cualquier interpolación lineal o exponencial entre dos conjuntos de coeficientes estables (incluida la identidad `(a1 = 0, a2 = 0)`) permanece estrictamente estable para todo `0 ≤ t ≤ 1`.

Se añadieron guardas `Number.isFinite` en `setParameters()`, `setCoefficients()` y `ButterworthHighpassFilter.setParameters()`:
- `NaN` / `Infinity` en `cutoffHz` → `80 Hz`.
- `NaN` / `Infinity` en `slope` → `0` (`12 dB/oct`).
- Valores fuera de rango se acotan a `[30, 320] Hz` y `[0, 1]`.
- `setCoefficients()` ignora cualquier llamada con valores no finitos sin alterar el estado existente.

---

## 8. Respuesta en Frecuencia (Medición Real @ 44.1 y 48 kHz)

### Precisión en frecuencia de corte (`fc`) y una octava abajo (`fc/2`)

| SR (Hz) | `fc` (Hz) | 12 dB/oct @ `fc` | 12 dB/oct @ `fc/2` | 24 dB/oct @ `fc` | 24 dB/oct @ `fc/2` |
|---:|---:|---:|---:|---:|---:|
| 44100 | 30 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 44100 | 80 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 44100 | 100 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 44100 | 160 | `-3.0103 dB` | `-12.31 dB` | `-3.0103 dB` | `-24.10 dB` |
| 44100 | 280 | `-3.0103 dB` | `-12.31 dB` | `-3.0103 dB` | `-24.10 dB` |
| 44100 | 320 | `-3.0103 dB` | `-12.31 dB` | `-3.0103 dB` | `-24.10 dB` |
| 48000 | 30 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 48000 | 80 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 48000 | 100 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 48000 | 160 | `-3.0103 dB` | `-12.30 dB` | `-3.0103 dB` | `-24.10 dB` |
| 48000 | 280 | `-3.0103 dB` | `-12.31 dB` | `-3.0103 dB` | `-24.10 dB` |
| 48000 | 320 | `-3.0103 dB` | `-12.31 dB` | `-3.0103 dB` | `-24.10 dB` |

---

## 9. Fase, Retardo de Grupo e Interacción de `mix`

### Magnitud, fase y *group delay* (`fc = 80 Hz`, `SR = 48000 Hz`)

| Frecuencia | 12 dB/oct Mag | 12 dB/oct Fase | 12 dB/oct GD | 24 dB/oct Mag | 24 dB/oct Fase | 24 dB/oct GD |
|---:|---:|---:|---:|---:|---:|---:|
| 10 Hz | `-36.12 dB` | `+169.8°` | `137.12 smp` (`2.86 ms`) | `-72.25 dB` | `-18.8°` | `251.17 smp` (`5.23 ms`) |
| 20 Hz | `-24.10 dB` | `+159.3°` | `142.93 smp` (`2.98 ms`) | `-48.17 dB` | `-37.8°` | `256.45 smp` (`5.34 ms`) |
| 30 Hz | `-17.12 dB` | `+148.3°` | `151.05 smp` (`3.15 ms`) | `-34.08 dB` | `-57.3°` | `266.70 smp` (`5.56 ms`) |
| 40 Hz | `-12.30 dB` | `+136.7°` | `158.88 smp` (`3.31 ms`) | `-24.10 dB` | `-78.0°` | `284.62 smp` (`5.93 ms`) |
| 80 Hz | `-3.01 dB` | `+90.0°` | `135.05 smp` (`2.81 ms`) | `-3.01 dB` | `-180.0°` | `352.90 smp` (`7.35 ms`) |
| 100 Hz | `-1.49 dB` | `+72.3°` | `100.56 smp` (`2.10 ms`) | `-0.67 dB` | `+135.9°` | `232.07 smp` (`4.83 ms`) |
| 160 Hz | `-0.26 dB` | `+43.3°` | `39.72 smp` (`0.83 ms`) | `-0.02 dB` | `+78.0°` | `71.16 smp` (`1.48 ms`) |
| 280 Hz | `-0.03 dB` | `+23.7°` | `11.85 smp` (`0.25 ms`) | `-0.00 dB` | `+43.3°` | `21.13 smp` (`0.44 ms`) |
| 320 Hz | `-0.02 dB` | `+20.7°` | `8.93 smp` (`0.19 ms`) | `-0.00 dB` | `+37.8°` | `16.03 smp` (`0.33 ms`) |
| 1000 Hz | `-0.00 dB` | `+6.5°` | `0.87 smp` (`0.02 ms`) | `-0.00 dB` | `+12.0°` | `1.60 smp` (`0.03 ms`) |
| 4000 Hz | `-0.00 dB` | `+1.6°` | `0.06 smp` (`0.00 ms`) | `-0.00 dB` | `+2.9°` | `0.10 smp` (`0.00 ms`) |
| 12000 Hz | `-0.00 dB` | `+0.4°` | `0.01 smp` (`0.00 ms`) | `0.00 dB` | `+0.8°` | `0.01 smp` (`0.00 ms`) |

### Mezcla paralela `mix` (verificación real @ `fc = 80 Hz`, `SR = 48000 Hz`)
`mix` está realmente cableado en las cuatro rutas DSP (`mix = 1` → HPF completo; `mix = 0` → paso directo exacto; intermedios → mezcla lineal `dry * (1 - mix) + wet * mix`).

Por tratarse de un filtro IIR de **fase mínima** (0 muestras de latencia, sin compensación lineal de fase), la mezcla paralela con señal seca genera cancelación coherente cerca de la frecuencia de corte, especialmente pronunciada en **`24 dB/oct`** donde el filtro rota **±180° en `fc`**:

| Frecuencia | 12 dB/oct (`mix=1.0`) | 12 dB/oct (`mix=0.5`) | 24 dB/oct (`mix=1.0`) | 24 dB/oct (`mix=0.5`) |
|---:|---:|---:|---:|---:|
| 40 Hz | `-12.30 dB` | `-7.53 dB` | `-24.10 dB` | `-5.89 dB` |
| 80 Hz | `-3.01 dB` | `-4.26 dB` | `-3.01 dB` | **`-16.69 dB`** |
| 120 Hz | `-0.78 dB` | `-1.61 dB` | `-0.17 dB` | `-4.73 dB` |
| 160 Hz | `-0.26 dB` | `-0.77 dB` | `-0.02 dB` | `-2.20 dB` |
| 320 Hz | `-0.02 dB` | `-0.15 dB` | `-0.00 dB` | `-0.48 dB` |
| 1000 Hz | `-0.00 dB` | `-0.01 dB` | `-0.00 dB` | `-0.05 dB` |

No se agregó compensación *linear-phase* ni *oversampling* para respetar el contrato de latencia cero y bajo coste de CPU.

---

## 10. Operación Estéreo, Mono, Reset y Equivalencia de Bloque

- Estados `L` y `R` completamente independientes (dos instancias separadas de `ButterworthHighpassFilter`).
- **Cero diafonía (*crosstalk*)**: un impulso aplicado en `L` mantiene `R === 0` exactamente.
- **Aislamiento mono**: `processMono()` y `processMonoBlock()` procesan únicamente `hpfL`; un impulso en mono no altera el estado de `hpfR`.
- `reset()` limpia `z1`/`z2` en ambas etapas y colapsa `stage2` a identidad si `slope = 0`.
- Bypass real en `isProcessorEffectivelyBypassed` y recuperación limpia al reactivar.
- Equivalencia muestra-a-muestra vs `processStereoBlock` / `processMonoBlock` verificada en `Float64Array` (tolerancia `1e-12`) y `Float32Array` (tolerancia `1e-5`) tanto con `mix = 1` como con `mix = 0.5`.

---

## 11. Rendimiento y Cero Asignaciones

- **Cero asignaciones en heap** dentro de `processSample()`, `processBlockInPlace()`, `processMono()` y `processStereo()` en régimen permanente.
- Asignación perezosa de `stage2` solo al activar `24 dB/oct`.
- **Micro-benchmark determinista en Node.js** (`2.048M` muestras mono *block-in-place*, `Float32Array`, `SR = 48 kHz`):
  - `12 dB/oct`: **`12.65 ms`**
  - `24 dB/oct`: **`16.70 ms`** (`+32 %` respecto a `12 dB/oct`)

> *Nota:* Este micro-benchmark en Node.js sirve solo para comparar el coste relativo de 1 vs 2 etapas y **no sustituye** el perfilado real en navegador (`AudioWorklet`).

---

## 12. Pruebas Automatizadas y Resultados de Regresión

Se creó `src/tests/dsp/Hpf80Hz.test.ts` (**9/9 pruebas aprobadas**):
1. Metadatos de descriptor, constantes Butterworth, latencia `0` y *lazy allocation* de `stage2`.
2. Respuesta en magnitud exacta (12 vs 24 dB/oct) en `30, 80, 100, 160, 280, 320 Hz` a `44.1` y `48 kHz`.
3. Ganancia estacionaria medida con senoides reales (`80, 40, 20, 4000 Hz`).
4. Respuesta de fase, retardo de grupo y cableado real de `mix` (incluida cancelación a `80 Hz` en `24 dB/oct`, `mix = 0.5`).
5. Estabilidad de Jury en cada muestra y suavizado libre de clics bajo barridos, saltos extremos y conmutaciones `12 ↔ 24 dB/oct`.
6. Protección frente a `NaN`, `Infinity` y parámetros fuera de rango.
7. Estéreo independiente, cero diafonía, aislamiento mono, `reset()`, bypass y equivalencia muestra vs bloque (`Float32Array`/`Float64Array`).
8. Transitorios (impulso, escalón DC, bajas frecuencias y señal mixta `40 Hz + 2 kHz`).
9. Compatibilidad con configuraciones antiguas sin `slope`, persistencia JSON de `slope = 1`, automatización, paridad exacta con `MixerChannel.insertHpf` (`Channel.ts`) e integración *offline* con `UniversalRoutingEngine`.

Suites de regresión ejecutadas:
- `src/tests/routing/UniversalRoutingEngine.test.ts`: **14/14 aprobadas**.
- `src/tests/engine/Fase4ArchitectureProfiles.test.ts`: **8/8 aprobadas**.
- `src/tests/machines/Mtr642ChannelInsertsAndMasterFx.test.ts`: **8/8 aprobadas**.
- `src/tests/machines/Mtr642DspCorrections.test.ts`: **6/6 aprobadas**.
- `src/tests/engine/ModelOperationalAutonomy.test.ts`: **5/6 aprobadas** (1 fallo preexistente y ajeno al HPF: `retainedCount: expected 2 to be 1` en cambio repetido entre los 8 modelos). No se tocó ese módulo para respetar el alcance.

---

## 13. Archivos Modificados y Creados

- **Modificados:**
  - `src/dsp/filters/BiquadFilter.ts`
  - `src/dsp/effects/UniversalProcessorDescriptors.ts`
  - `src/dsp/effects/UniversalProcessorCatalog.ts`
  - `src/mixer/Channel.ts`
- **Creados:**
  - `src/tests/dsp/Hpf80Hz.test.ts`
  - `docs/HPF_80HZ_DSP_AUDIT_AND_IMPROVEMENT.md`

---

## 14. Limitaciones Conocidas y Pendientes Fuera de Alcance

- **Validación en navegador / hardware:** No se ejecutaron pruebas en un `AudioWorklet` real de navegador ni contra hardware analógico de referencia.
- **Cancelación en mezcla paralela (`mix`):** Como cualquier filtro Butterworth IIR de fase mínima, mezclar señal seca y filtrada produce atenuaciones locales alrededor de la frecuencia de corte (más marcadas en `24 dB/oct`). No se incorporó *linear-phase* ni compensación de retardo por estar fuera del contrato de latencia `0`.
- **Fallo ajeno preexistente:** `ModelOperationalAutonomy.test.ts` test #3 reporta `retainedCount: 2` (esperaba `1`), fuera del alcance de `hpf-80hz`.
