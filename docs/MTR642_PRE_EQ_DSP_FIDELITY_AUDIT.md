# C.A.S.E. — AUDITORÍA DE FIDELIDAD DSP Y COMPORTAMIENTO ELECTROACÚSTICO
## MTR 6-4-2 (1984) — Preamplificadores y Ecualizadores

**Tipo de intervención:** Auditoría técnica estrictamente de solo lectura (sin modificaciones de código, DSP, parámetros, routing, sesiones, interfaz, tests ni documentación previa).  
**Objeto de estudio:** Exclusivamente el mixer externo **MTR 6-4-2 (1984)** — sus seis preamplificadores (`PreampMtr642`) y sus seis ecualizadores de tres bandas (`EqMtr642`), más suma de 6 canales, paridad realtime/offline y referencia de enlace con ARIA STUDIOTRACK IIII R504.  
**Frecuencia de muestreo base de medición:** `48 000 Hz` (comparativa adicional de *cramping* en `44 100 Hz` y `96 000 Hz`).  
**Nivel interno de referencia:** `NOMINAL_0VU_INTERNAL = 0.1` (`-20 dBFS` interno pico; escala de salida de bloque `internalToAudioScale = 2.5` en `TapeCoreKernel.ts:5694`).

### Regla de separación de identidades (verificada)

- Los seis **PRE** (`PreampMtr642`) y seis **EQ** (`EqMtr642`) auditados pertenecen **exclusivamente** al **MTR 6-4-2**.
- El **PRE** del **ARIA STUDIOTRACK IIII R504** es independiente y no se evalúa aquí más allá del enlace físico de integración.
- El **R504** no posee ecualizador convencional de canal.
- La ecualización de cinta CrO₂/Type II de 70 µs y **Aria NR** están fuera del alcance de esta auditoría.
- El cabezal `aria-r504-head` no fue modificado ni reinterpretado.
- Los seis **INSERTS TRS** del MTR 6-4-2 permanecen `PENDING` y deshabilitados en `Mtr642MixerUnit.ts:199` y `270`.

### Leyenda de clasificaciones

- **`VERIFIED_CONTEMPORARY`**: Respaldado por fuente histórica contemporánea (Ian Gilby, *Home & Studio Recording*, jun. 1984; *OTT*, mayo 1985; *HSR*, dic. 1986, según consta en la documentación del repositorio).
- **`VERIFIED_IMPLEMENTATION`**: Confirmado directamente por inspección de código fuente y/o medición DSP ejecutable en este repositorio.
- **`APPROXIMATION`**: Modelado comportamental razonable en ausencia de esquemático o medición física de hardware.
- **`INFERRED`**: Comportamiento deducido de la arquitectura o de referencias parciales, sin confirmación documental directa.
- **`PENDING`**: Dato físico, eléctrico o de topología ausente que requiere esquemático o unidad real.
- **`DEFECT`**: Comportamiento erróneo, incoherencia de implementación, limitación de calidad DSP o discrepancia de calibración/nomenclatura comprobada.
- **`NOT_APPLICABLE`**: Fuera del alcance o no aplica al bloque analizado.

### Separación explícita de las cinco dimensiones de evaluación

| Dimensión | Evaluación global MTR 6-4-2 (PRE + EQ) | Comentario resumido |
| :--- | :--- | :--- |
| **1. Fidelidad histórica** | Parcial (sólida en parámetros publicados; no comprobable en topología interna) | Coincide con 50 kΩ, pad LINE −30 dB solo en CH 1–2, 3 bandas 80 Hz / 2 kHz banda ancha / 12 kHz y rango ~±15–18 dB. Ningún valor interno (`knee=1.35`, `Q=0.65`, `gain=42 dB`, `approxNoiseFloorRms=0.000032`) es especificación histórica verificada. |
| **2. Fidelidad matemática DSP** | Buena en EQ estacionario y paridad; defectos menores en PRE y bilinear HF | Paridad bit a bit (`0.000e+0`) entre realtime, offline y unidad aislada. EQ simétrico a `2.314e-11 dB` y sin spikes al conmutar bypass. Sin embargo: `PreampMtr642` no tiene suavizado de ganancia, carece de oversampling en `tanh`, usa ruido uniforme con nombre `Rms` engañoso y `EqMtr642` sufre *Nyquist cramping* en `12 kHz`. |
| **3. Comportamiento musical** | Convincente y utilizable a niveles nominales (`≤ 0 VU`) | `MID` de `2.013` octavas (`Q_eff = 0.662`) y shelves suaves se comportan de forma musical. El `soft-clip` de `tanh` es sutil a `0 VU` (`THD = 0.0457%`), pero se vuelve puramente impar y con *aliasing* audible si se satura fuertemente en agudos (`≥ 10 kHz`, `amp ≥ 1.0`). |
| **4. Estabilidad técnica** | Muy alta | Sin `NaN`/`Inf` ante entradas no finitas ni en corridas largas de `200 000` muestras (`tail = -1.677e-211`). Reactivación de bypass EQ limpia (`0.000e+0`). |
| **5. Fidelidad electrónica física** | **PENDING** (no reclamada ni verificada) | Sin esquemático ni banco de pruebas: no se modelan op-amps/transistores, impedancias reales, acoplamiento AC, ruido térmico gaussiano + `1/f`, EIN fijo ni interacción pasiva/activa entre bandas de un solo op-amp. |

---

## 1. Resumen ejecutivo

La implementación DSP actual de `PreampMtr642` y `EqMtr642` en el **MTR 6-4-2 (1984)** es **estructuralmente limpia, estable, independiente de otros modelos, y presenta paridad bit a bit (`0.000e+0`) entre procesamiento en tiempo real (`WorkletProcessorCore`), mezcla offline (`Tascam244DspKernel`) y referencia aislada (`Mtr642MixerUnit`)**. Los defectos críticos detectados en auditorías anteriores (correlación de ruido entre canales, penalización de ruido en CH 1–2 LINE a ganancia unitaria, pico de `+3.432356` al reactivar EQ tras bypass y ruido residual del MTR en colas offline) se confirman **resueltos**.

No obstante, la auditoría de fidelidad electroacústica detecta **tres defectos DSP menores en `PreampMtr642`**, **una desviación de muestreo en `EqMtr642`**, **una dependencia funcional relevante en el ruteo `AUX 1` / `TAPE CUE` de CH 3–6** y **un par de casos borde menores** de validación numérica:

1. **`DEFECT` menor — `PreampMtr642` sin suavizado de ganancia:** `setGainDb()` actualiza `linearGain` instantáneamente en 1 muestra (`+11.941 dB` en un paso `0 → 12 dB`), lo que produce *zipper noise* / clics al mover la perilla en vivo o automatizar.
2. **`DEFECT` menor — Nomenclatura y estadística de ruido en `PreampMtr642`:** `approxNoiseFloorRms = 0.000032` (`-89.90 dBFS`) se aplica como **amplitud pico** de un generador congruencial lineal uniforme `[-1, 1]`. El RMS real medido es `1.8475e-5` (`-94.67 dBFS`, `-4.77 dB` por debajo del valor nominal), con factor de cresta `4.77 dB` y curtosis `1.80` (vs. ruido térmico gaussiano `3.00`).
3. **`DEFECT` menor — *Aliasing* por ausencia de *oversampling* en `tanh` (`PreampMtr642`):** En señales agudas muy calientes (`10 kHz` / `15 kHz`, `amp ≥ 1.0`), los armónicos impares se pliegan por encima de Nyquist (`24 kHz`) hacia la banda audible (`THD+alias = 4.03%` @ `amp = 1.0`, `12.04%` @ `amp = 2.0`). A niveles nominales (`≤ 0 VU`), el efecto es despreciable (`THD = 0.0457%`).
4. **`APPROXIMATION` con desviación de frecuencia de muestreo — *Nyquist cramping* en `EqMtr642` (`HIGH 12 kHz`):** La transformada bilineal RBJ comprime el shelf de agudos (`11.36 dB/oct` frente a `7.16 dB/oct` en `LOW 80 Hz`). En `16 kHz` con `+18 dB`, la ganancia es `+15.388 dB` (`44.1 kHz`) y `+14.765 dB` (`48 kHz`) frente a `+12.808 dB` (`96 kHz`).
5. **`INFERRED` / `DEFECT` menor de ergonomía — `AUX 1` en CH 3–6 acoplado en serie a `tapeCueEnabled` y `tapeCueLevel`:** En `Mtr642MixerUnit.ts:285-292`, desactivar `TAPE CUE` o bajar `tapeCueLevel` silencia/atenúa también el envío `AUX 1` en los canales 3–6. Debe contrastarse contra documentación/hardware original.
6. **Observaciones secundarias (`APPROXIMATION` / `PENDING` / casos borde):** ley de ruido `1 + effectiveGainDb * 0.08` demasiado plana (`+12.79 dB` a `+42 dB` MIC) con quiebre en `LINE gainDb = 30 dB`; ausencia de acoplamiento AC; `setGainDb(+Infinity)` / `setBands(+Infinity)` reinician a `0` en lugar de saturar al máximo (`42` / `18`); `TAPE CUE` salta `PreampMtr642`/`EqMtr642` mientras `tape-return` sí los atraviesa.

---

## 2. Arquitectura DSP auditada

### 2.1 Cadena de señal efectiva por canal (`Mtr642MixerUnit.ts`)

```
CH 1–2: channelInputs[i]
        └─► PreampMtr642 (pad -30 dB solo si inputSource === 'line')
            └─► [INSERT TRS: PENDING — no instanciado ni procesado]
                └─► EqMtr642 (80 Hz / 2 kHz / 12 kHz en serie TDF-II)
                    ├─► Detección LED PPI post-EQ (umbral 0.25 = +8 dB re 0 VU, decay 0.9992/muestra)
                    ├─► AUX 1 (PRE: eqOut | POST: postFader) * fader105mmToGain(aux1Send)
                    ├─► Fader 105 mm ─► AUX 2 (POST fijo) * fader105mmToGain(aux2Send)
                    └─► Pan potencia constante ─► Group 1/2, Group 3/4, Stereo Mix

CH 3–6: (inputSource === 'tape-return' ? tapeReturns[i-2] : channelInputs[i])
        └─► PreampMtr642 (sin pad LINE nunca; isLinePad = false)
            └─► [INSERT TRS: PENDING — no instanciado ni procesado]
                └─► EqMtr642
                    ├─► Detección LED PPI post-EQ
                    ├─► Fader 105 mm ─► AUX 2 (POST fijo)
                    └─► Pan potencia constante ─► Group 1/2, Group 3/4, Stereo Mix

CH 3–6 (ruta paralela TAPE CUE cuando tapeCueEnabled === true):
        tapeReturns[i-2] (raw, salta PRE y EQ)
        └─► fader105mmToGain(tapeCueLevel) ─► cueSig
            ├─► equalPowerPan(monitorPan) ─► cueL / cueR (monitor + phones si !monitorPlayback2Track)
            └─► cueSig * fader105mmToGain(aux1Send) ─► AUX 1
```

### 2.2 Archivos fuente inspeccionados

| Archivo | Líneas / Rol | Clasificación |
| :--- | :--- | :---: |
| `src/dsp/preamps/PreampMtr642.ts` | 116 líneas — Preamp de canal, pad −30 dB, ruido LCG, `tanh` | `VERIFIED_IMPLEMENTATION` |
| `src/dsp/equalizers/EqMtr642.ts` | 104 líneas — EQ serie 3 bandas RBJ, bypass con `resetState()` | `VERIFIED_IMPLEMENTATION` |
| `src/dsp/filters/BiquadFilter.ts` | 348 líneas — Filtro TDF-II con interpolación de coeficientes | `VERIFIED_IMPLEMENTATION` |
| `src/machines/mtr642/Mtr642MixerUnit.ts` | 391 líneas — Suma 6 canales, buses, AUX 1/2, PPI, `PENDING` inserts | `VERIFIED_IMPLEMENTATION` |
| `src/dsp/preamps/ChannelPreamp.ts` | 22 líneas — Constante `NOMINAL_0VU_INTERNAL = 0.1` | `VERIFIED_IMPLEMENTATION` |
| `src/machines/modular/MixerConnectionProfiles.ts` | Perfil de conexión R504 ↔ MTR 6-4-2 | `VERIFIED_IMPLEMENTATION` |
| `src/dsp/tape/TapeCoreKernel.ts` | Líneas 5686–5785 — `processAriaR504Block`, escala `2.5×`, puente 1 muestra | `VERIFIED_IMPLEMENTATION` |
| `src/engine/AudioEngineOfflineMixdownService.ts` | Líneas 290–675 — Instanciación y mute de colas offline | `VERIFIED_IMPLEMENTATION` |
| `src/engine/WorkletProcessorCore.ts` | Líneas 2015–2065 — Ruta de mensajes `ariaR504MixerBay` | `VERIFIED_IMPLEMENTATION` |

---

## 3. Auditoría de los seis preamplificadores (`PreampMtr642`)

### 3.1 Independencia y semillas

Los seis canales instancian `new PreampMtr642(0, false, i)` para `i = 0..5` (`Mtr642MixerUnit.ts:171-178`). La semilla del canal 0 conserva el valor histórico `0x9e3779b9` y los canales `1..5` usan `(0x9e3779b9 + chIdx * 2654435761) >>> 0` (`PreampMtr642.ts:53-56`). El método `reset()` **no rebobina `prng`** (`PreampMtr642.ts:99-101`), impidiendo resincronización entre canales tras resets de transporte.

### 3.2 Barrido exacto de ganancia (`48 kHz`, señal lineal pequeña `amp = 0.0001`)

| `gainDb` solicitado | `MIC` (sin pad) medido | Error `MIC` (dB) | `LINE` (CH 1–2, pad `−30 dB`) medido | Efectivo neto |
| ---: | :---: | :---: | :---: | :---: |
| `-10` | `0.0000 dB` (clamp a `0`) | — | `-30.0000 dB` | `-30 dB` |
| `0` | `0.0000 dB` | `0.00000` | `-30.0000 dB` | `-30 dB` |
| `6` | `6.0000 dB` | `0.00000` | `-24.0000 dB` | `-24 dB` |
| `12` | `12.0000 dB` | `0.00000` | `-18.0000 dB` | `-18 dB` |
| `18` | `18.0000 dB` | `0.00000` | `-12.0000 dB` | `-12 dB` |
| `24` | `24.0000 dB` | `0.00000` | `-6.0000 dB` | `-6 dB` |
| `29` | `29.0000 dB` | `0.00000` | `-1.0000 dB` | `-1 dB` |
| `30` | `30.0000 dB` | `0.00000` | `0.0000 dB` | `0 dB` (unidad) |
| `31` | `31.0000 dB` | `0.00000` | `+1.0000 dB` | `+1 dB` |
| `36` | `35.9999 dB` | `-0.0001` | `+6.0000 dB` | `+6 dB` |
| `42` | `41.9997 dB` | `-0.00025` | `+12.0000 dB` | `+12 dB` |
| `50` | clamp a `42` (`41.9997 dB`) | — | clamp a `42` (`+12.0000 dB`) | `+12 dB` |

*Clasificación:* Precisión matemática `VERIFIED_IMPLEMENTATION`; rango `approxMaxGainDb = 42` es `APPROXIMATION` (no especificación histórica).

### 3.3 Comportamiento ante saltos de ganancia y valores no finitos

- **Escalón de ganancia (`0 → 12 dB`):** salto instantáneo en **1 sola muestra** (`0.049977 → 0.197624`, **`+11.941 dB`**) — **`DEFECT` menor** (sin rampa/suavizado exponencial).
- **Entradas no finitas en `setGainDb()`:** `NaN → 0`, `-Infinity → 0`, **`+Infinity → 0`** (porque `Number.isFinite(Infinity)` es `false` en `PreampMtr642.ts:73`, no hace *clamp* al máximo `42`). **`DEFECT` menor de caso borde**.
- **Entradas no finitas en `processSample()`:** `NaN / +Infinity / -Infinity → 0` (`PreampMtr642.ts:104`). Seguro (`VERIFIED_IMPLEMENTATION`).
- **Umbral `|driven| < 0.001` (`PreampMtr642.ts:112`):** `y(0.0009999) = 0.0009999000` (`pendiente = 1.00000000`), `y(0.0010001) = 0.0010000998` (`pendiente = 0.99999945`). Discontinuidad completamente benigna e inaudible.
- **Acoplamiento AC:** Ausente. La componente DC atraviesa el preamplificador sin filtro paso-alto de condensador de acoplo (`APPROXIMATION` / `PENDING`).

---

## 4. Auditoría de los seis ecualizadores (`EqMtr642`)

### 4.1 Estructura y estado actual de las correcciones previas

- Tres filtros `BiquadFilter` en cascada serie Transposed Direct Form II (`EqMtr642.ts:37-49`, `101`):
  - `LOW`: `lowshelf`, `80 Hz`, `Q = 0.65`, `±18 dB`.
  - `MID`: `peaking`, `2000 Hz`, `Q = 0.65`, `±18 dB`.
  - `HIGH`: `highshelf`, `12000 Hz`, `Q = 0.65`, `±18 dB`.
- Independiente de `Eq244`, `Eq246`, `Eq144` y `Mm30`. Los 6 canales son matemáticamente idénticos (`6CH_EQ_IDENTICAL_DIFF max = 0.000e+0`).
- **Confirmación de estado vigente:**
  - `gainRangeDb` ahora está correctamente etiquetado como `'APPROXIMATION'` (`EqMtr642.ts:30`).
  - La transición `bypass` limpia `z1`/`z2` vía `resetState()` cuando `immediate && isNeutral` (`EqMtr642.ts:73-78`), eliminando el pico espurio de `+3.432356` (`reenablePeak = 0.000e+0`).
  - `Mtr642MixerUnit.ts:203` ya propaga `immediate` en lugar de forzar `true`.

### 4.2 Ancho de banda, pendientes, simetría y retardo de grupo (`48 kHz`)

| Métrica | Valor medido | Evaluación |
| :--- | :--- | :--- |
| **`MID` banda media (`+6/+12/+15/+18 dB`)** | Cruce mitad de ganancia `[989.1 Hz, 3991.8 Hz]`, **`BW = 2.013 oct`**, centro geom. `1987.1 Hz`, **`Q_eff = 0.662`** | Coherente cualitativamente con *"very wide EQ bandwidths"* (*HSR* jun. 1984). Constante con la ganancia. |
| **`LOW 80 Hz` (`+18 dB`)** | `+9.000 dB @ 80.00 Hz`, `+15 dB @ 44.7 Hz`, `+3 dB @ 143.0 Hz`, pendiente **`7.16 dB/oct`** | Shelf suave, comportamiento musical natural. |
| **`HIGH 12 kHz` (`+18 dB`)** | `+9.000 dB @ 12000.50 Hz`, `+3 dB @ 7792.3 Hz`, `+15 dB @ 16207.3 Hz`, pendiente **`11.36 dB/oct`** | Más empinado que `LOW` por *cramping* bilineal cerca de Nyquist (`24 kHz`). |
| **Simetría boost/cut (`±18 dB`)** | `max|mag(+18) + mag(-18)| = 2.314e-11 dB` | Exacta (precisión de punto flotante `double`). |
| **Aditividad en cascada** | `max|ALL - (LO + MID + HI)| = 2.077e-12 dB` | Estrictamente independiente (sin acoplamiento analógico). |
| **Zona muerta neutral** | `0.01 dB → 0.000000 dB`; `0.011 dB → 0.010835 dB` | Correcta (`EqMtr642.ts:64`). |
| **Retardo de grupo (`ALL +18 dB`)** | `40 Hz: 2.768 ms`, `80 Hz: -0.309 ms`, `250 Hz: -0.628 ms`, `1 kHz: -0.037 ms`, `2 kHz: 0.234 ms`, `4 kHz: -0.022 ms`, `10 kHz: -0.019 ms`, `12 kHz: -0.008 ms`, `16 kHz: 0.011 ms` | Coherente para filtros de fase mínima de 2.º orden. |

### 4.3 Respuesta temporal, transiciones y estabilidad

| Prueba | Resultado medido (`48 kHz`) | Evaluación |
| :--- | :--- | :--- |
| **`IMPULSE ALL +18 dB`** | Pico `4.1455` (`+12.35 dBFS`), decaimiento a `−60 dB` en `453 muestras (9.44 ms)` | Estabilidad y ringing normales para EQ de `+18 dB`. |
| **`STEP LOW +18 dB`** | Pico `8.1223` / DC `7.9433` (sobrepaso `2.3%`) | Limpio y bien amortiguado. |
| **`STEP MID +18 dB`** | Pico `3.6035` / DC `1.0000` (sobrepaso `260.4%`) | Normal para filtro *peaking* `+18 dB`. |
| **`STEP HIGH +18 dB`** | Pico `2.8184` / DC `1.0000` (sobrepaso `181.8%`) | Normal para *high-shelf* `+18 dB`. |
| **`STEP ALL +18 dB`** | Pico `8.1233` (sobrepaso `2.3%`) | Estable. |
| **`BYPASS_IMM` (`+18 → 0 → +0.02`)** | `bypassOut = 0`, **`reenablePeak = 0.000e+0`** | Defecto previo resuelto. |
| **`LIVE_SMOOTH` (`0 → LOW +18`)** | Asentamiento `99% = 607 samp (12.65 ms)`, `99.9% = 632 samp (13.17 ms)`, objetivo `0.79433` | Transición musical sin clics. |
| **`LIVE_NEUTRAL_CYCLE` (`18,12,-6 → 0,0,0 → 0.02,0,0`)** | `maxStepToFlat = 0.00381`, `flatSteadyErr = 8.870e-9`, `maxStepReact = 0.00131` | Continuidad excelente en rampas en vivo. |
| **`EXTREME_FLIP` (`+18 → -18` @ `2 kHz, amp=0.2`)** | Suavizado: `maxOut = 1.2586`, `maxStep = 0.4024` vs. inmediato `3.7880` (`9.4×` menor) | Gran mejora audible en barridos rápidos. |
| **`EDGE_CLAMP` (`NaN/+Inf/-Inf`)** | `{0, 0, 0}` | Seguro (`+Infinity` reinicia a `0` en vez de `+18`, caso borde menor). |
| **`LONG_RUN` (`200 000` muestras `ALL +18`)** | `anyNaN/Inf = false`, `maxOut = 1.0144`, `tailAfter100k = -1.677e-211` | Sin denormales ni inestabilidad numérica. |

---

## 5. Curvas medidas y dependencia de frecuencia de muestreo

### 5.1 Barrido estacionario completo `EqMtr642` a `48 kHz` (magnitud en dB y fase en °)

*(Valores verificados en `ARIA_R504_MTR642_PRE_EQ_COMPARATIVE_AUDIT.md:187-202`; las fórmulas estacionarias RBJ de `EqMtr642` no cambiaron tras las correcciones selectivas.)*

| Frecuencia | `FLAT` | `LO +18` | `LO -18` | `MID +18` | `MID -18` | `HI +18` | `HI -18` | `ALL +18` | `ALL -18` |
| ---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `20 Hz` | `0.000 (0.0°)` | `+17.641 (-24.9°)` | `-17.641 (+24.9°)` | `+0.008 (+2.2°)` | `-0.008 (-2.2°)` | `0.000 (+0.1°)` | `0.000 (-0.1°)` | `+17.649 (-22.6°)` | `-17.649 (+22.6°)` |
| `40 Hz` | `0.000 (0.0°)` | `+15.729 (-50.4°)` | `-15.729 (+50.4°)` | `+0.032 (+4.3°)` | `-0.032 (-4.3°)` | `0.000 (+0.3°)` | `0.000 (-0.3°)` | `+15.761 (-45.9°)` | `-15.761 (+45.9°)` |
| `80 Hz` | `0.000 (0.0°)` | **`+9.000 (-70.3°)`** | **`-9.000 (+70.3°)`** | `+0.126 (+8.6°)` | `-0.126 (-8.6°)` | `0.000 (+0.5°)` | `0.000 (-0.5°)` | `+9.126 (-61.2°)` | `-9.126 (+61.2°)` |
| `160 Hz` | `0.000 (0.0°)` | `+2.270 (-50.4°)` | `-2.270 (+50.4°)` | `+0.486 (+16.6°)` | `-0.486 (-16.6°)` | `0.000 (+1.0°)` | `0.000 (-1.0°)` | `+2.757 (-32.8°)` | `-2.757 (+32.8°)` |
| `315 Hz` | `0.000 (0.0°)` | `+0.374 (-25.3°)` | `-0.374 (+25.3°)` | `+1.683 (+29.8°)` | `-1.683 (-29.8°)` | `+0.002 (+2.0°)` | `-0.002 (-2.0°)` | `+2.059 (+6.5°)` | `-2.059 (-6.5°)` |
| `500 Hz` | `0.000 (0.0°)` | `+0.121 (-15.6°)` | `-0.121 (+15.6°)` | `+3.566 (+40.7°)` | `-3.566 (-40.7°)` | `+0.004 (+3.1°)` | `-0.004 (-3.1°)` | `+3.691 (+28.3°)` | `-3.691 (-28.3°)` |
| `1000 Hz` | `0.000 (0.0°)` | `+0.026 (-7.7°)` | `-0.026 (+7.7°)` | `+9.122 (+50.9°)` | `-9.122 (-50.9°)` | `+0.017 (+6.3°)` | `-0.017 (-6.3°)` | `+9.166 (+49.5°)` | `-9.166 (-49.5°)` |
| `2000 Hz` | `0.000 (0.0°)` | `+0.006 (-3.8°)` | `-0.006 (+3.8°)` | **`+18.000 (0.0°)`** | **`-18.000 (0.0°)`** | `+0.077 (+12.8°)` | `-0.077 (-12.8°)` | **`+18.084 (+9.0°)`** | **`-18.084 (-9.0°)`** |
| `4000 Hz` | `0.000 (0.0°)` | `+0.002 (-1.9°)` | `-0.002 (+1.9°)` | `+8.976 (-50.9°)` | `-8.976 (+50.9°)` | `+0.430 (+26.8°)` | `-0.430 (-26.8°)` | `+9.408 (-26.0°)` | `-9.408 (+26.0°)` |
| `6000 Hz` | `0.000 (0.0°)` | `+0.001 (-1.2°)` | `-0.001 (+1.2°)` | `+5.092 (-46.0°)` | `-5.092 (+46.0°)` | `+1.384 (+42.2°)` | `-1.384 (-42.2°)` | `+6.477 (-4.9°)` | `-6.477 (+4.9°)` |
| `10000 Hz` | `0.000 (0.0°)` | `0.000 (-0.7°)` | `0.000 (+0.7°)` | `+1.967 (-32.0°)` | `-1.967 (+32.0°)` | `+5.904 (+66.8°)` | `-5.904 (-66.8°)` | `+7.871 (+34.2°)` | `-7.871 (-34.2°)` |
| `12000 Hz` | `0.000 (0.0°)` | `0.000 (-0.5°)` | `0.000 (+0.5°)` | `+1.240 (-26.0°)` | `-1.240 (+26.0°)` | **`+9.000 (+70.3°)`** | **`-9.000 (-70.3°)`** | `+10.240 (+43.8°)` | `-10.240 (-43.8°)` |
| `16000 Hz` | `0.000 (0.0°)` | `0.000 (-0.3°)` | `0.000 (+0.3°)` | `+0.445 (-16.0°)` | `-0.445 (+16.0°)` | `+14.765 (+56.7°)` | `-14.765 (-56.7°)` | `+15.210 (+40.5°)` | `-15.210 (-40.5°)` |
| `20000 Hz` | `0.000 (0.0°)` | `0.000 (-0.1°)` | `0.000 (+0.1°)` | `+0.099 (-7.6°)` | `-0.099 (+7.6°)` | `+17.570 (+26.8°)` | `-17.570 (-26.8°)` | `+17.669 (+19.1°)` | `-17.669 (-19.1°)` |

### 5.2 Comparativa de *Nyquist cramping* (`44.1 kHz` vs `48 kHz` vs `96 kHz`)

| Banda / Punto | `SR = 44 100 Hz` | `SR = 48 000 Hz` | `SR = 96 000 Hz` | Desviación vs `96 kHz` |
| :--- | :---: | :---: | :---: | :---: |
| `LO 80 @ 80 Hz` | `+9.000 dB (-70.3°)` | `+9.000 dB (-70.3°)` | `+9.000 dB (-70.3°)` | `0.000 dB` |
| `MID 2k @ 2 kHz` | `+18.000 dB` | `+18.000 dB` | `+18.000 dB` | `0.000 dB` |
| `MID 2k @ 10 kHz` | `+1.861 dB` | `+1.967 dB` | `+2.394 dB` | `-0.533` / `-0.427 dB` |
| `HI 12k @ 12 kHz` | `+9.000 dB (+70.3°)` | `+9.000 dB (+70.3°)` | `+9.000 dB (+70.3°)` | `0.000 dB` |
| `HI 12k @ 16 kHz` | **`+15.388 dB`** | **`+14.765 dB`** | **`+12.808 dB`** | **`+2.580` / `+1.957 dB`** |
| `HI 12k @ 20 kHz` | **`+17.863 dB`** | **`+17.570 dB`** | **`+15.249 dB`** | **`+2.614` / `+2.321 dB`** |

*Clasificación:* `APPROXIMATION` con desviación de frecuencia de muestreo en banda alta (`44.1 / 48 kHz`). Un filtro *high-shelf* *matched/decramped* (Orfanidis/Zavalishin/Vicanek) o `2×` oversampling eliminaría esta asimetría.

---

## 6. Dinámica, headroom, saturación y armónicos (`PreampMtr642` + multi-señal)

### 6.1 Barrido de amplitud, compresión estática y THD (`gainDb = 0`, sin pad, `knee = 1.35`, `1 kHz`, `N = 4800`)

| Amplitud entrada (`dB re 0 VU`) | Pico salida | Fundamental `h1` | `h3` (dBc) | `h5` (dBc) | `h7` (dBc) | `THD` (%) |
| ---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0.0005` (`-46.0 VU`) | `0.00050` | `0.0000 dB` | — | — | — | `0.0000%` |
| `0.0010` (`-40.0 VU`) | `0.00100` | `0.0000 dB` | `-156.3` | — | — | `0.0000%` |
| `0.0050` (`-26.0 VU`) | `0.00500` | `0.0000 dB` | `-118.8` | — | — | `0.0001%` |
| `0.0100` (`-20.0 VU`) | `0.01000` | `-0.0001 dB` | `-106.8` | — | — | `0.0005%` |
| `0.0500` (`-6.0 VU`) | `0.04998` | `-0.0030 dB` | `-78.8` | — | — | `0.0114%` |
| `0.1000` (`0.0 VU`) | `0.09982` | `-0.0119 dB` | `-66.8` | `-132.0` | — | **`0.0457%`** |
| `0.2000` (`+6.0 VU`) | `0.19855` | `-0.0474 dB` | `-54.8` | — | — | `0.1819%` |
| `0.3160` (`+10.0 VU`) | `0.31035` | `-0.1176 dB` | `-46.9` | — | — | `0.4504%` |
| `0.5000` (`+14.0 VU`) | `0.47833` | `-0.2897 dB` | `-39.1` | `-76.6` | — | `1.1054%` |
| `0.7500` (`+17.5 VU`) | `0.68131` | `-0.6304 dB` | `-32.4` | `-63.2` | — | `2.3896%` |
| `1.0000` (`+20.0 VU`) | `0.84995` | `-1.0724 dB` | `-27.9` | `-54.0` | `-80.0` | **`4.0296%`** |
| `1.3500` (`+22.6 VU`) | `1.02815` | `-1.8123 dB` | `-23.5` | `-45.1` | `-66.5` | `6.7065%` |
| `2.0000` (`+26.0 VU`) | `1.21736` | `-3.3666 dB` | `-18.5` | `-34.8` | `-50.8` | **`12.0383%`** |
| `3.0000` (`+29.5 VU`) | `1.31866` | `-5.7385 dB` | `-14.6` | `-26.4` | `-37.9` | `19.3469%` |
| `5.0000` (`+34.0 VU`) | `1.34836` | `-9.5624 dB` | `-11.6` | `-19.5` | `-26.9` | `28.8033%` |

- **Carácter armónico:** Estrictamente **impar** (`h2 ≈ -288..-289 dBc`, simetría perfecta de `Math.tanh`). Sin componente asimétrica (no modela asimetría de etapa Clase A/AB ni polarización DC).
- **Puntos de compresión estática:** `-0.01 dB` en `x = 0.0794 (-2.01 VU)`; `-0.1 dB` en `x = 0.2519 (+8.02 VU)`; `-1.0 dB` en `x = 0.8268 (+18.35 VU)`; `-3.0 dB` en `x = 1.5654 (+23.89 VU)`.
- **Asíntota:** `y_max = 1.35` (`+22.61 dB re 0 VU = +2.61 dBFS` internos; tras `internalToAudioScale = 2.5` en `TapeCoreKernel.ts:5694`, puede exceder `1.0` en la salida digital si los faders están altos).
- **Aliasing por falta de *oversampling* (`DEFECT` menor en señal muy caliente):** Senos a `100 Hz`, `5 kHz`, `10 kHz` y `15 kHz` producen idéntico `THD+alias` (`0.0457%` @ `0.1`, `4.0296%` @ `1.0`, `12.0351–12.0383%` @ `2.0`), confirmando plegamiento espectral directo desde arriba de Nyquist (`24 kHz`) hacia la banda audible.

### 6.2 Pruebas multi-señal CH 1 (`LINE`, `gain=30`, `fader=0.75`, `master=0.75`, `pan=-1`, `N=16384`)

| Señal | `FLAT` (pico/ganancia) | `LO +6 / MID -3 / HI +6` |
| :--- | :---: | :---: |
| `Impulse (1.0)` | `1.000 → 0.850 (-1.41 dB)` | `pk = 1.137 (+2.04 dB)` |
| `LogChirp (0.1)` | `gain = -0.01 dB` | `pk = 0.196 (+1.93 dB)` |
| `White (0.1 pk)` | `gain = -0.01 dB` | `pk = 0.205 (+3.45 dB)` |
| `Pink (0.2)` | `gain = -0.01 dB` | `pk = 0.195 (+3.71 dB)` |
| `Multitone (0.1 pk)` | `gain = -0.01 dB` | `pk = 0.100 (+0.55 dB)` |
| `Transient (0.5)` | `0.443 → 0.427 (-0.14 dB)` | `pk = 0.404 (-0.94 dB)` |

**Interacción PRE ↔ EQ:** `EqMtr642` carece de saturación interna (`ALL +18` genera `+18.084 dB = 8.020×` estrictamente lineal). Toda la compresión suave ocurre **pre-EQ** en `PreampMtr642`. Con `LO+6/MID-3/HI+6` y faders a `0.75`, un impulso `1.0` genera salida interna `1.137` (por encima de `1.0` digital sin saturación post-EQ).

---

## 7. Ruido y correlación entre los seis canales

### 7.1 Estadística individual y correlación por pares (`N = 131 072`)

- **RMS por canal (`gainDb = 0`, sin pad):**
  - CH 1: `1.8431e-5 (-94.69 dBFS)`
  - CH 2: `1.8462e-5 (-94.67 dBFS)`
  - CH 3: `1.8505e-5 (-94.65 dBFS)`
  - CH 4: `1.8503e-5 (-94.66 dBFS)`
  - CH 5: `1.8455e-5 (-94.68 dBFS)`
  - CH 6: `1.8482e-5 (-94.67 dBFS)`
- **Distribución estadística (`DEFECT` menor de nomenclatura/calibración):**
  - Pico exacto `3.2000e-5`, factor de cresta **`4.76–4.79 dB`**, asimetría `-0.0079..+0.0036`, curtosis **`1.7963–1.8067`**.
  - Coincide exactamente con ruido **uniforme** `[-A, A]` (`A / sqrt(3) = 1.8475e-5 = -94.67 dBFS`, cresta teórica `4.77 dB`, curtosis `1.8000` frente a gaussiana `3.0000`).
  - El parámetro `approxNoiseFloorRms = 0.000032` (`-89.90 dBFS`) está mal nombrado: opera como **amplitud pico**, dejando el RMS real `4.77 dB` más bajo.
- **Correlación entre los 15 pares de canales:** **`max|r| = 0.00544`** (completamente independientes / incorrelacionados).
- **Espectro y autocorrelación (CH 1, PSD promediada `32×4096`):**
  - `20–250 Hz: -130.61 dB` | `250–2 kHz: -130.85 dB` | `2–8 kHz: -130.83 dB` | `8–24 kHz: -130.81 dB` (ruido blanco plano, sin componente `1/f` ni *hum* 50/60 Hz).
  - Autocorrelación: `lag1 = -0.00251`, `lag2 = -0.00055`, `lag3 = 0.00354`, `lag4 = -0.00167`.
- **Reproducibilidad y `reset()`:**
  - `first = -1.5296e-5`, `afterReset = 2.6287e-5 (same = false)` (el PRNG no se resincroniza), `freshInstance = -1.5296e-5 (repro = true)`.

### 7.2 SNR respecto a `0 VU` (`0.07071 rms`, `N = 65 536`)

| Modo | `gainDb` | Ruido RMS (dBFS) | SNR @ `0 VU` (dB) |
| :--- | ---: | :---: | :---: |
| `MIC` | `0 dB` | `1.8450e-5 (-94.68)` | `71.67 dB` |
| `MIC` | `15 dB` | `4.0590e-5 (-87.83)` | `64.82 dB` |
| `MIC` | `30 dB` | `6.2730e-5 (-84.05)` | `61.04 dB` |
| `MIC` | `36 dB` | `7.1586e-5 (-82.90)` | `59.89 dB` |
| `MIC` | `42 dB` | `8.0442e-5 (-81.89)` | `58.88 dB` |
| `LINE` (CH 1–2) | `0..30 dB` | `1.8450e-5 (-94.68)` | `71.67 dB` |
| `LINE` (CH 1–2) | `31 dB` | `1.9926e-5 (-94.01)` | `71.00 dB` |
| `LINE` (CH 1–2) | `36 dB` | `2.7306e-5 (-91.27)` | `68.26 dB` |
| `LINE` (CH 1–2) | `42 dB` | `3.6162e-5 (-88.83)` | `65.82 dB` |

*Observación (`APPROXIMATION` con limitación):* La ley `noiseGainMultiplier = 1 + effectiveGainDb * 0.08` (`PreampMtr642.ts:69`) crece apenas `+12.79 dB` al subir `+42 dB` de ganancia MIC (mucho más plana que un preamplificador analógico de EIN fijo) e introduce un vértice artificial en `LINE gainDb = 30 dB` (`Math.max(0, gainDb - 30)`).

---

## 8. Comportamiento del pad `LINE` de `−30 dB`

- **Aislamiento exclusivo a CH 1–2 (`VERIFIED_IMPLEMENTATION` / `VERIFIED_CONTEMPORARY`):**
  - `Mtr642MixerUnit.ts:200`: `const isLinePad = (i === 0 || i === 1) && ch.inputSource === 'line';`
  - **Medición CH 1 (`inputSource = 'line'`, `gain = 0`):** `0.01 → 0.000316` (**`-30.0000 dB`** exactos).
  - **Medición CH 3 (`inputSource = 'line'` forzado, `gain = 0`, EQ flat):** `0.01 → 0.01000` (**`-0.0002 dB`**, sin pad).
- **Compensación de ganancia unitaria en CH 1–2 (`gainDb = 30`):** `0 dB` netos y ruido idéntico al suelo base (`-94.68 dBFS`), sin penalización artificial.
- **Ambigüedad histórica pendiente (`PENDING`):** No existe esquemático que confirme si el atenuador físico de `−30 dB` precede o sigue a la etapa activa de ganancia en el circuito real; el DSP actual preserva exactamente la atenuación de señal y mantiene el escalado de ruido por ganancia neta sobre unidad.

---

## 9. Interacción entre bandas del EQ

Mediciones en `48 kHz` (`EqMtr642` en serie lineal):

| Combinación | Máximo (dB / lineal) | Frecuencia | Mínimo (dB) |
| :--- | :---: | :---: | :---: |
| `LO + MID` (`+18 / +18 / 0`) | `+18.006 dB` (`7.949×`) | `2 kHz` | — |
| `MID + HI` (`0 / +18 / +18`) | `+18.077 dB` (`8.014×`) | `2 kHz` | — |
| `LO + HI` (`+18 / 0 / +18`) | `+17.641 dB` (`7.621×`) | `20 Hz` | — |
| `ALL +18` (`+18 / +18 / +18`) | **`+18.084 dB` (`8.020×`)** | `2 kHz` | `+2.059 dB @ 315 Hz` |
| `ALL -18` (`-18 / -18 / -18`) | `-2.059 dB` | `315 Hz` | **`-18.084 dB`** |
| `SMILE` (`+18 / -18 / +18`) | `+17.633 dB` | `20 Hz` | `-17.916 dB` |
| `FROWN` (`-18 / +18 / -18`) | `+17.916 dB` | `2 kHz` | `-17.633 dB` |
| `ALL +15` (`+15 / +15 / +15`) | `+15.065 dB` | `2 kHz` | — |

- La cascada digital es estrictamente aditiva (`error = 2.077e-12 dB`).
- En un mezclador económico de 1984 con topología compartida en un solo op-amp (ej. Baxandall/Wien modificado), podrían existir desplazamientos de frecuencia o interacción de fases entre bandas; esto permanece **`PENDING`** hasta contar con esquemático o mediciones.

---

## 10. Suma de los seis canales, buses y `TAPE CUE` / `AUX 1`

### 10.1 Ruido sumado (`6` canales, `N = 65 536`)

| Escenario | Pan | `stereoOutL` RMS (dBFS) | Pico | Correlación L/R |
| :--- | :---: | :---: | :---: | :---: |
| Default (`CH 1–2 LINE 30`, `3–6 RET 0`) | `0` | `3.1895e-5 (-89.93 dBFS)` | `1.3484e-4` | `1.0000` (mono centrado esperado) |
| Todos `MIC gain = 0 dB` | `0` | `3.1895e-5 (-89.93 dBFS)` | — | `1.0000` |
| Todos `MIC gain = 42 dB` (peor caso) | `0` | `1.3906e-4 (-77.14 dBFS)` | `5.8791e-4` | `1.0000` |
| `CH 1–2 LINE 42`, `CH 3–6 RET 0` | `0` | `4.4483e-5 (-87.04 dBFS)` | — | `1.0000` |
| Paneo alterno (impares L, pares R) | `−1 / +1` | — | — | **`-0.00352`** (sin correlación cruzada) |

### 10.2 Suma de señal correlacionada y techo de faders

- **6 canales correlacionados a `0 VU` (`0.1`), `pan = 0`:** `stereoOutL_pk = 0.4235` (`+12.54 dB re 0 VU`, esperado `0.4243`).
- **Faders al máximo (`ch = 1.0`, `master = 1.0`):** `0.1 → 0.2655` (`+8.48 dB` total = `+4.24 dB` por etapa).

### 10.3 Comportamiento de `TAPE CUE` y `AUX 1` en CH 3–6 (`INFERRED` / `PENDING`)

- En `Mtr642MixerUnit.ts:285-292`:
  - `cueSig = inputs.tapeReturns[i - 2] * fader105mmToGain(ch.tapeCueLevel)` — **omite `PreampMtr642` y `EqMtr642`** (ruta directa desde cinta).
  - `aux1Sum += cueSig * fader105mmToGain(ch.aux1Send)` — **acopla `AUX 1` en serie a `tapeCueEnabled` y `tapeCueLevel`**.
  - Medición verificada (`ret = 0.2, cue = 0.5, aux1 = 0.75, eqHI = +18`): `monL = 0.10039` y `aux1Out = 0.10039`. Por tanto, deshabilitar `tapeCueEnabled` o bajar `tapeCueLevel` silencia también `AUX 1` en CH 3–6.
- En contraste, cuando `ch.inputSource === 'tape-return'`, la señal **sí atraviesa** `PreampMtr642` y `EqMtr642` (`Mtr642MixerUnit.ts:264-271`). Ambas decisiones deben verificarse contra el diagrama de bloques real del MTR 6-4-2 (`PENDING`).

---

## 11. Paridad realtime vs. offline y referencia aislada

Medición directa a `48 kHz` (`30` bloques × `128` muestras = `3 840` muestras, `CH 1 LINE gain=30`, `EQ LO+6/MID-3/HI+6`, `fader=0.75`, `master=0.75`, `pan=0`), comparando:
1. **`WorkletProcessorCore.process()`** (ruta en tiempo real).
2. **`Tascam244DspKernel.processBlock()`** (ruta exacta de `AudioEngineOfflineMixdownService.ts:325-464`).
3. **`Mtr642MixerUnit.processSample() * 2.5`** (referencia aislada compensando `internalToAudioScale = 2.5` en `TapeCoreKernel.ts:5694`).

| Caso | `rtPk` | `offPk` | `refPk × 2.5` | `maxDiffL` | `maxDiffR` | `rmsDiff` | `maxRtVsRef` | `maxOffVsRef` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `amp = 0.1`, `1 kHz`, `imm = true` | `0.159558` | `0.159558` | `0.159558` | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** |
| `amp = 1.0`, `1 kHz`, `imm = true` (saturación `tanh`) | `1.378124` | `1.378124` | `1.378124` | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** |
| `amp = 0.1`, `1 kHz`, `imm = false` | `0.159558` | `0.159558` | `0.159558` | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** | **`0.000e+0`** |

- **Cola offline silenciada (`offlineTapeReadMuted = true`, `TapeCoreKernel.ts:5729`):** `OFFLINE_TAIL_MUTED_MTR_NOISE_PK = 0.000e+0` (sin ruido MTR residual en colas).
- **Transición de EQ en vivo dentro de `WorkletProcessorCore` (`80 Hz`, `amp = 0.1`, `LOW 0 → +18 dB`):**
  - `immediate = false`: `firstOut = -0.000032`, `maxStep = 0.003705`, `peakAfter1024 = 0.914786`.
  - `immediate = true`: `firstOut = -0.000032`, `maxStep = 0.004164`, `peakAfter1024 = 0.912335`.
- **Nota de escala digital (`TapeCoreKernel.ts:5694`):** A `amp = 1.0` con EQ realzado y faders a `0.75`, el factor `internalToAudioScale = 2.5` produce `1.378124` (`+2.79 dBFS` digital). Dentro del motor en coma flotante no causa daño, pero conviene vigilar el *headroom* final si el usuario exporta sin atenuar.

---

## 12. Referencia de integración con ARIA STUDIOTRACK IIII R504

- **Separación de modos `MIC`/`LINE` verificada (`1 kHz`, `amp = 0.05`, `r504.stored = 'mic'`):**
  - `mtrOut = 0.04998`, `r504LineOut = 0.05009`, `returnStL = 0.05007`.
  - El modo almacenado del R504 permanece `'mic'` y **no sufre fuga ni sobreescritura** (`leaked = false`).
- **Puente de ruptura de realimentación de 1 muestra:** Introduce exactamente `20.83 µs` a `48 kHz` (`7.50°` @ `1 kHz`, `75.00°` @ `10 kHz`). Sin impacto en magnitud en lazos sin *comb-filtering* directo, aceptable como restricción de causalidad del bucle R504 ↔ MTR.
- **Integridad de componentes excluidos:** `aria-r504-head`, ecualización de 70 µs y Aria NR permanecen intactos y fuera del procesamiento de `PreampMtr642` / `EqMtr642`.

---

## 13. Matriz de parámetros y clasificación

| Componente | Parámetro | Valor actual | Clasificación | Base / Comentario |
| :--- | :--- | :---: | :---: | :--- |
| `PreampMtr642` | `inputImpedanceOhms` | `50 000 Ω` | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 (dato documental; sin modelado de carga en DSP). |
| `PreampMtr642` | `ch12LinePadDb` | `-30 dB` (CH 1–2) | `VERIFIED_CONTEMPORARY` / `VERIFIED_IMPLEMENTATION` | *HSR* jun. 1984; aislado exactamente a CH 1–2. |
| `PreampMtr642` | `topology` / `activeComponents` / `maxInputHeadroomDb` | `null` | `PENDING` | Ausencia de esquemático y mediciones de banco. |
| `PreampMtr642` | `approxMaxGainDb` | `42 dB` | `APPROXIMATION` | Rango operativo estimado; no es especificación verificada. |
| `PreampMtr642` | `approxSaturationKnee` | `1.35` (`tanh`) | `APPROXIMATION` | `soft-clip` simétrico impar sin oversampling. |
| `PreampMtr642` | `approxNoiseFloorRms` | `0.000032` | `DEFECT` (etiqueta) / `APPROXIMATION` | Aplicado como amplitud pico uniforme → RMS real `1.8475e-5 (-94.67 dBFS)`. |
| `PreampMtr642` | Ley de ruido por ganancia | `1 + effectiveGainDb * 0.08` | `APPROXIMATION` | Plana en alta ganancia MIC; vértice en `LINE = 30 dB`. |
| `PreampMtr642` | Suavizado de ganancia | Ninguno | `DEFECT` | Salto de `11.941 dB` en 1 muestra. |
| `PreampMtr642` | Acoplamiento AC (HPF) | Ninguno | `PENDING` / `APPROXIMATION` | DC pasa linealmente. |
| `EqMtr642` | `lowFreqHz` | `80 Hz` (lowshelf) | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984. |
| `EqMtr642` | `midFreqHz` | `2000 Hz` (peaking) | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 (banda ancha). |
| `EqMtr642` | `highFreqHz` | `12000 Hz` (highshelf) | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984. |
| `EqMtr642` | `gainRangeDb` | `±18 dB` | `APPROXIMATION` | Rango documentado ~±15–18 dB (*HSR* 1984 / *OTT* 1985). |
| `EqMtr642` | `approxMidQ` / `approxShelfQ` | `0.65` / `0.65` | `APPROXIMATION` | `BW_mid = 2.013 oct` (`Q_eff = 0.662`). |
| `EqMtr642` | Curva `HIGH` @ `44.1 / 48 kHz` | `+15.39 / +14.77 dB` @ `16 kHz` | `APPROXIMATION` (cramping) | Transformada bilineal RBJ sin *decramping*. |
| `EqMtr642` | Bypass + `resetState()` | Activo en `immediate && isNeutral` | `VERIFIED_IMPLEMENTATION` | `reenablePeak = 0.000e+0`. |
| `Mtr642MixerUnit` | `insertStatus` (6 TRS) | `'PENDING'` | `PENDING` | Deshabilitados y no instanciados. |
| `Mtr642MixerUnit` | `AUX 1` CH 3–6 vía `cueSig` | En serie con `tapeCue` | `INFERRED` / `DEFECT` menor | Pendiente verificar en hardware. |
| `Mtr642MixerUnit` | `TAPE CUE` salta PRE/EQ | Raw `tapeReturns` | `PENDING` | Pendiente verificar en esquemático. |
| R504 ↔ MTR 6-4-2 | Puente de causalidad | 1 muestra (`20.83 µs`) | `VERIFIED_IMPLEMENTATION` | Evita lazo algebraico instantáneo. |
| R504 Tape EQ / NR / Head | 70 µs / Aria NR / `aria-r504-head` | Fuera de alcance | `NOT_APPLICABLE` | Sin alteraciones ni reinterpretación. |

---

## 14. Defectos concretos detectados en la implementación actual

*(Ninguno de los defectos listados fue corregido en esta auditoría de solo lectura.)*

| ID | Severidad | Componente | Descripción verificada | Impacto práctico |
| :--- | :---: | :--- | :--- | :--- |
| **D1** | Menor (UX / audio en vivo) | `PreampMtr642.ts:72-77` | **Ausencia de suavizado de ganancia:** `setGainDb()` cambia `linearGain` instantáneamente (`+11.941 dB` en 1 muestra). | *Zipper noise* o clics durante ajuste en vivo o automatización del knob `GAIN`. |
| **D2** | Menor (calibración / estadística) | `PreampMtr642.ts:35, 94-97, 107` | **`approxNoiseFloorRms` usado como amplitud pico de ruido uniforme:** El RMS real es `1.8475e-5` (`-94.67 dBFS`, `-4.77 dB` bajo lo indicado), cresta `4.77 dB` y curtosis `1.80` (no gaussiano `3.00`). | Discrepancia de calibración nominal de `-4.77 dB` y textura estadística no térmica en aislamiento extremo. |
| **D3** | Menor (señal muy caliente) | `PreampMtr642.ts:113` | **`tanh` sin *oversampling*:** `10 kHz` / `15 kHz` a `amp ≥ 1.0` pliegan armónicos impares desde >`24 kHz` hacia la banda audible (`THD+alias = 4.03%` @ `1.0`, `12.04%` @ `2.0`). | Inaudible ≤ `0 VU` (`0.0457%`), pero áspero/metálico si se sobreexcita un canal con agudos fuertes. |
| **D4** | Menor (dependencia SR) | `EqMtr642.ts:71` + `BiquadFilter.ts` | ***Nyquist cramping* bilineal en `HIGH 12 kHz`:** pendiente `11.36 dB/oct` (vs `7.16` en `LOW`) y `+2.58 dB` (`44.1 kHz`) / `+1.96 dB` (`48 kHz`) extra en `16 kHz` respecto a `96 kHz`. | Coloración más aguda y comprimida cerca de Nyquist en sesiones de `44.1 / 48 kHz`. |
| **D5** | Menor (ergonomía / flujo) | `Mtr642MixerUnit.ts:285-292` | **`AUX 1` en CH 3–6 acoplado a `tapeCueEnabled` y `tapeCueLevel`:** mutear `TAPE CUE` o bajar su nivel también apaga/atenúa el envío `AUX 1`. | Posible sorpresa operativa si el usuario espera `AUX 1` independiente del monitoreo `TAPE CUE` (requiere contraste histórico). |
| **D6** | Trivial (caso borde) | `PreampMtr642.ts:73`, `EqMtr642.ts:55-57` | **`+Infinity` reinicia a `0` en lugar de saturar al máximo (`42` / `18`)** por el guard `Number.isFinite(v) ? v : 0`. | Sin impacto normal; solo afecta entradas programáticas corruptas. |

*(Defectos críticos históricos ya resueltos y confirmados en esta auditoría: correlación de ruido `max|r| = 0.00544`; penalización de ruido `LINE` en CH 1–2 `0.00 dB`; spike `BYPASS → ON` de EQ `0.000e+0`; propagación `immediate` de EQ en vivo; fuga `LINE/MIC` con R504 `leaked = false`; ruido residual en colas offline `0.000e+0`.)*

---

## 15. Aproximaciones razonables a conservar

1. **`EqMtr642` en cascada TDF-II con `MID Q = 0.65` (`BW = 2.013 oct`):** Musicalmente coherente con la descripción contemporánea de bandas muy anchas, simétrico y computacionalmente eficiente.
2. **Suavizado interno de `BiquadFilter` (~`12.65 ms`):** Reduce `9.4×` los transitorios en conmutaciones extremas de `+18 → -18 dB` sin alterar la respuesta estacionaria.
3. **Semillas PRNG deterministas independientes sin rebobinado en `reset()`:** Garantiza reproducibilidad por instancia e independencia total entre los 6 canales.
4. **Saturación suave progresiva `knee = 1.35`:** Transparente a `0 VU` (`0.0457%` THD) y con compresión gradual sin *hard-clipping* digital.
5. **Escala unitaria y aislamiento exacto del pad `−30 dB` en CH 1–2:** Fiel a la documentación histórica disponible.
6. **Puente de 1 muestra entre R504 y MTR 6-4-2:** Solución causal estable y determinista.

---

## 16. Datos físicos pendientes (`PENDING`)

1. **Esquemático electrónico completo del MTR 6-4-2 (1984):** topología exacta del preamplificador, referencias de op-amps/transistores y valores de condensadores de acoplo.
2. **Ubicación real del pad `−30 dB` en CH 1–2:** si precede o sigue a la etapa activa de ganancia y cómo afecta el EIN real.
3. **Curva de ruido real vs. posición de `GAIN`:** EIN medido (`dBu`), distribución espectral (peso de `1/f`, *hum* de fuente de alimentación) y ruido de bus sumador.
4. **Headroom máximo medido (`+dBu` antes del clip), asimetría armónica real y punto de saturación de EQ/faders.**
5. **Interacción física real entre bandas `LOW`/`MID`/`HIGH`** y rango máximo exacto (`±15 dB` vs `±18 dB`).
6. **Diagrama de bloques exacto de `TAPE CUE` y `AUX 1` en CH 3–6** (confirmar si `AUX 1` depende realmente de `tapeCueEnabled`/`tapeCueLevel` y si `TAPE CUE` bypassa PRE/EQ).
7. **Especificación e implementación futura de los 6 `INSERTS TRS`** (permanecen `PENDING` y deshabilitados).

---

## 17. Recomendaciones priorizadas para una intervención futura

1. **Prioridad 1 — Suavizado de ganancia en `PreampMtr642` (resuelve D1):** Añadir interpolación exponencial por muestra (ej. `τ ≈ 5–10 ms`, desactivable cuando `immediate = true`) en `linearGain` y `linePadLinear` para eliminar *zipper noise* durante movimientos de perilla y automatización, preservando paridad bit a bit en renders con `immediate = true`.
2. **Prioridad 2 — Corrección de calibración y distribución de ruido en `PreampMtr642` (resuelve D2):** Reemplazar el LCG uniforme por un generador gaussiano (p. ej. suma de uniformes o Box-Muller/Ziggurat) calibrado para que su RMS real coincida exactamente con `approxNoiseFloorRms` (o renombrar explícitamente la constante y ajustar el nivel solo tras confirmación auditiva).
3. **Prioridad 3 — Mitigación de *aliasing* en `tanh` (resuelve D3):** Evaluar *oversampling* `2×` o `4×` (o antiderivada ADAA1) **solo** cuando `|driven|` supere la región lineal, minimizando coste de CPU y manteniendo intacta la transparencia a `≤ 0 VU`.
4. **Prioridad 4 — *Decramping* del shelf `HIGH 12 kHz` en `EqMtr642` (resuelve D4):** Sustituir únicamente el cálculo de coeficientes del `highshelf` por una fórmula compensada en Nyquist (p. ej. Vicanek/Orfanidis) para que `44.1 / 48 kHz` coincidan con la pendiente analógica de referencia medida en `96 kHz`.
5. **Prioridad 5 — Verificación documental de `AUX 1` / `TAPE CUE` en CH 3–6 (resuelve D5):** Consultar *HSR* jun. 1984 / *OTT* mayo 1985 / manual antes de desacoplar `aux1Sum` de `tapeCueEnabled`/`tapeCueLevel`.
6. **Prioridad 6 — Detalle menor de bordes y documentación (resuelve D6):** Saturar `±Infinity` a `[min, max]` en lugar de `0` y mantener documentada la ganancia `internalToAudioScale = 2.5` respecto al margen de exportación digital.
7. **Fuera de prioridad hasta evidencia física:** No modificar `knee = 1.35`, `approxMaxGainDb = 42`, `Q = 0.65`, ni añadir asimetría armónica o interacción entre bandas inventada sin esquemático ni mediciones reales.

---

*Auditoría completada en modo estrictamente de solo lectura. No se modificó ningún archivo fuente, configuración, routing, sesión, test ni documentación previa.*
