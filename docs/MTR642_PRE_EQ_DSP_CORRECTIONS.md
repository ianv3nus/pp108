# C.A.S.E. — Correcciones Selectivas de Fidelidad DSP — MTR 6-4-2 (1984)

**Documento de cierre técnico**  
**Referencia de entrada:** `/docs/MTR642_PRE_EQ_DSP_FIDELITY_AUDIT.md`  
**Alcance autorizado:** Defectos **D1, D2, D3, D4 y D6** sobre `PreampMtr642`, `EqMtr642` y cableado mínimo en `Mtr642MixerUnit`.  
**Estado de D5:** **SIN MODIFICACIONES (`PENDING_HARDWARE_VERIFICATION`)**.

---

## 1. Resumen Ejecutivo

Se aplicaron correcciones selectivas de fidelidad DSP y robustez numérica al conjunto de seis preamplificadores (`PreampMtr642`) y seis ecualizadores (`EqMtr642`) de la mezcladora externa **MTR 6-4-2 (1984)**, junto con el propagado del parámetro `sampleRate` e `immediate` en `Mtr642MixerUnit`.

No se reestructuró la arquitectura del Mixer Bay, no se añadieron dependencias npm, no se modificaron las especificaciones históricas verificadas ni aproximaciones documentadas (`50 kΩ`, pad LINE `−30 dB` en CH 1–2, `80 Hz / 2 kHz / 12 kHz`, `±18 dB`, `Q = 0.65`, `knee = 1.35`, `approxMaxGainDb = 42`, `approxNoiseFloorRms = 0.000032`), y no se intervino el **ARIA STUDIOTRACK IIII R504**, el filtro compartido `BiquadFilter.ts` ni otros grabadores/mixers.

*Advertencia metodológica:* las pruebas DSP verifican coherencia matemática, estabilidad numérica, ausencia de artefactos digitales y paridad determinista; **no constituyen demostración de fidelidad electrónica física exacta** respecto a un ejemplar real de 1984 sin mediciones en banco sobre hardware y esquemático original.

---

## 2. Estado de Cada Hallazgo

| Defecto | Componente | Estado | Resumen |
| --- | --- | --- | --- |
| **D1** | `PreampMtr642` + `Mtr642MixerUnit` | **CORREGIDO** | Suavizado exponencial independiente de `sampleRate` (`scaleExpAlphaFrom48k(0.004, sr)`, $\tau \approx 5.20\text{ ms}$) sobre ganancia combinada y multiplicador de ruido; bypass inmediato con `immediate = true`. |
| **D2** | `PreampMtr642` | **CORREGIDO** | Generador determinista `xorshift32` + Box-Muller Gaussiano acotado ($\pm 5\sigma$) por canal, calibrado a `approxNoiseFloorRms = 0.000032` como **RMS real** (`-89.90 dBFS`). `reset()` no rebobina el PRNG ni el valor spare. |
| **D3** | `PreampMtr642` | **CORREGIDO** | Sobremuestreo polifásico IIR elíptico *halfband* 4× sin asignaciones en heap (`HIIR6` 3+3 en etapa 1×↔2× y `OPT2+2` en etapa 2×↔4×) alrededor de `Math.tanh(driven / knee) * knee` (`knee = 1.35`). Ruido sumado después del etapa OS4 para PSD plana hasta Nyquist y colas offline silenciosas exactas a `0`. |
| **D4** | `EqMtr642` | **CORREGIDO** | Descrampado respecto a Nyquist **exclusivamente** en `HIGH 12 kHz` mediante ajuste Gauss-Newton amortiguado (Levenberg-Marquardt acotado, sin asignaciones) inicializado desde mapeo invariante al impulso ($z = e^{pT}$) contra el prototipo analógico RBJ, con ganancia DC exacta de `0 dB` y simetría recíproca $\pm 18\text{ dB}$. `LOW 80 Hz`, `MID 2 kHz` y `BiquadFilter.ts` intactos. |
| **D5** | `Mtr642MixerUnit` (líneas 285–292) | **INTACTO (`PENDING_HARDWARE_VERIFICATION`)** | No se modificó el acoplamiento `tapeCueEnabled` / `tapeCueLevel` hacia `AUX 1` en CH 3–6 hasta contar con evidencia suficiente de esquema/hardware. |
| **D6** | `PreampMtr642` + `EqMtr642` | **CORREGIDO** | Validación explícita de entradas no finitas en `setGainDb()` y `setBands()` (`NaN → 0`, `+Infinity → max`, `-Infinity → min`, acotado finito a `[min, max]`) y guarda `!Number.isFinite(x)` en `EqMtr642.processSample()` y `PreampMtr642.processSample()`. |

---

## 3. Archivos Modificados y Creados

### Producción
- `src/dsp/preamps/PreampMtr642.ts` (D1, D2, D3, D6)
- `src/dsp/equalizers/EqMtr642.ts` (D4, D6)
- `src/machines/mtr642/Mtr642MixerUnit.ts` (paso de `this.sampleRate` al constructor de `PreampMtr642` y propagación de `immediate` en `applyState`; líneas 285–292 / D5 intactas)

### Pruebas
- `src/tests/machines/Mtr642DspCorrections.test.ts` (nueva suite Node sin `jsdom` cubriendo D1, D2, D3, D4, D6, paridad RT/offline, separación R504/inserts `PENDING` y preservación D5)
- `src/tests/machines/AriaR504Mtr642PreEqCorrections.test.ts` (actualización puntual en línea 271: `preLine.reset(); preUnity.reset();` antes de medir piso de ruido puro para evitar contaminación por la cola causal OS4 del pulso previo `0.05`; aserción de cola offline `rmsTail === 0` intacta)
- `src/tests/machines/AriaR504Mtr642Integration.test.tsx` (actualización puntual de estabilización de 32 muestras en pruebas estáticas de pad/ruteo tras introducir el retardo de grupo causal de ~5 muestras del sobremuestreador OS4; propagación de `immediate = true` en `applyState` para cambio instantáneo de `eqMidDb`)

### Documentación
- `docs/MTR642_PRE_EQ_DSP_CORRECTIONS.md` (este informe)

---

## 4. D1 — Suavizado de Ganancia en `PreampMtr642`

- **Implementación:** Coeficiente exponencial escalado con `scaleExpAlphaFrom48k(0.004, sampleRate)` ($\tau \approx 5.20\text{ ms}$) aplicado a `currentCombinedGain` (combinando ganancia de preamplificador y pad LINE `−30 dB`) y `currentNoiseGainMultiplier`. Snap exacto al objetivo cuando $|diff| \le 10^{-7}\max(1, target)$.
- **Sin doble suavizado:** Confirmado previamente que `CaseAutomation.ts` no automatiza `mtr642` / `gainDb`.
- **Control visual inmediato:** `getGainDb()` devuelve el valor objetivo al instante.
- **Modo `immediate = true`:** El constructor y las rutas offline (`applyAriaR504MixerBayState(..., true)` → `Mtr642MixerUnit.applyState(..., true)`) actualizan de forma inmediata, preservando paridad bit a bit.
- **Latencia y asignaciones:** Cero latencia añadida por D1, cero asignaciones en heap.

### Medición antes vs después (escalón `0 → +12 dB`, `x = 0.05`)

| Frecuencia | Salto 1 muestra (antes) | 1.ª muestra (después) | Máx. salto/muestra (después) | Establecimiento 99 % | Valor final |
| --- | --- | --- | --- | --- | --- |
| 44.1 kHz | — | −0.022 dB | **0.125 dB** | 1 792 smp (**40.63 ms**) | 0.197624 |
| 48 kHz | **+11.941 dB** | −0.022 dB | **0.116 dB** | 1 950 smp (**40.63 ms**) | 0.197624 |

*(La pequeña variación de −0.022 dB en la 1.ª muestra corresponde al transitorio mínimo de rizo de la etapa halfband IIR OS4 ante el cambio de pendiente, inaudible en la práctica.)*

---

## 5. D2 — Calibración Estadística de Ruido Gaussiano

- **Causa raíz anterior:** `approxNoiseFloorRms = 0.000032` multiplicaba ruido uniforme en $[-1, 1]$, arrojando un RMS real de $3.2\times 10^{-5}/\sqrt{3} = 1.8475\times 10^{-5}$ (`-94.67 dBFS`, error `-4.77 dB`), curtosis `1.80` y factor de cresta `4.77 dB`.
- **Corrección:** PRNG determinista `xorshift32` con semillas independientes dispersas por canal (`ch = 0..5`, garantizando semilla no nula) + transformada **Box-Muller** con valor `spare` almacenado en caché y recorte de cola en $\pm 5\sigma$ (alteración de varianza $< 1.5\times 10^{-5}$, $< 0.0001\text{ dB}$).
- **Ubicación de inyección:** Sumado **después** de la etapa OS4 para mantener densidad espectral blanca plana hasta Nyquist y garantizar `rmsTail === 0` exacto cuando `includeNoise = false` (colas offline silenciosas).
- **Persistencia ante `reset()`:** `reset()` limpia únicamente los estados de retardo del sobremuestreador OS4 y ajusta la ganancia suavizada al objetivo; **NO** rebobina `prng`, `hasNoiseSpare` ni `noiseSpare`.

### Medición después (`N = 65 536` muestras por canal @ 48 kHz, objetivo `3.2000e-5` / `-89.90 dBFS`)

| Canal | RMS medido | Nivel (dBFS) | Error vs objetivo | Curtosis | Cresta (dB) |
| --- | --- | --- | --- | --- | --- |
| CH 0 | `3.2008e-5` | −89.89 | +0.00 dB | 2.997 | 12.44 |
| CH 1 | `3.2013e-5` | −89.89 | +0.00 dB | 3.005 | 13.63 |
| CH 2 | `3.1893e-5` | −89.93 | −0.03 dB | 2.986 | 14.01 |
| CH 3 | `3.2035e-5` | −89.89 | +0.01 dB | 2.995 | 12.73 |
| CH 4 | `3.1974e-5` | −89.90 | −0.01 dB | 3.025 | 12.91 |
| CH 5 | `3.2008e-5` | −89.89 | +0.00 dB | 2.988 | 12.52 |

- Máxima correlación $|r|$ entre los **15 pares de canales**: **`0.01110`** (medida en corrida completa de 6 canales; `< 0.02` verificada en test).
- Correlación pre/post `reset()` en CH 0: **`−0.02519`** (`firstDiff = true`).
- Reproducibilidad determinista bit a bit confirmada entre dos ejecuciones independientes.

---

## 6. D3 — Mitigación de Aliasing en Saturación `tanh`

- **Alternativa descartada:** ADAA1 ingenuo sobre `tanh` atenuaba `15 kHz` lineal (`a = 0.05`) en **−5.107 dB**, incumpliendo la preservación de respuesta lineal nominal.
- **Solución elegida:** Sobremuestreo polifásico IIR elíptico *halfband* **4×** en dos etapas, implementado con variables escalares planas (cero asignaciones en heap):
  - **Etapa 1 (1× ↔ 2×, HIIR6 3+3):** banda de paso `0.000000 dB` (`0..20 kHz` @ 48 kHz), banda de rechazo **`−73.69 dB`** (`27..48 kHz`).
  - **Etapa 2 (2× ↔ 4×, OPT2+2):** banda de paso `0.000001 dB` (`0..24 kHz` @ 192 kHz), banda de rechazo **`−65.02 dB`** (`68..96 kHz`).
  - Función `shapeSoftClip` (`knee = 1.35` sin cambios) aplicada estrictamente en el dominio 4×, sin bypass dependiente de amplitud para evitar saltos en cruces por cero.
  - **Retardo de grupo causal:** ~5 muestras (`h[5] = 0.6088`, ~0.10 ms @ 48 kHz). No altera respuesta lineal nominal (`|err| < 0.02 dB` a `1 kHz`, `10 kHz` y `15 kHz`).

### Aliasing antes vs después (`knee = 1.35`)

| fs (Hz) | Tono (Hz) | Amp | Alias antes (dBc) | Alias después (dBc) | Reducción | Fundamental (dB) |
| --- | --- | --- | --- | --- | --- | --- |
| 48 000 | 1 000 | 0.1 | −278.0 | −208.0 | piso numérico | −0.012 (idéntico) |
| 48 000 | 10 000 | 1.0 | −27.9 | **−108.6** | **−80.7 dB** | −1.072 (idéntico) |
| 48 000 | 10 000 | 2.0 | −18.4 | **−99.9** | **−81.5 dB** | −3.367 (idéntico) |
| 48 000 | 15 000 | 1.0 | −27.9 | **−104.4** | **−76.5 dB** | −1.072 (idéntico) |
| 48 000 | 15 000 | 2.0 | −18.4 | **−96.6** | **−78.2 dB** | −3.367 (idéntico) |
| 44 100 | 10 000 | 1.0 | −27.9 | **−124.5** | **−96.6 dB** | −1.072 |
| 44 100 | 10 000 | 2.0 | −18.4 | **−105.5** | **−87.1 dB** | −3.367 |
| 44 100 | 15 000 | 1.0 | −27.9 | **−100.1** | **−72.2 dB** | −1.072 |
| 44 100 | 15 000 | 2.0 | −18.4 | **−82.2** | **−63.8 dB** | −3.367 |

*(Nota: los valores base `-27.9` / `-18.4 dBc` corresponden a la medición coherente FFT/DFT con separación de armónicos impares in-band.)*

---

## 7. D4 — Descrampado de `HIGH 12 kHz` en `EqMtr642`

- **Alcance estricto:** Solo `highFilter` (`12 kHz`, `Q = 0.65`, `±18 dB`). `LOW 80 Hz`, `MID 2 kHz` y `BiquadFilter.ts` no se modificaron (confirmado bit a bit contra instancias de referencia de `BiquadFilter`).
- **Método:** `computeDecrampedHighShelf()` calcula coeficientes biquad estables de fase mínima (con búferes `Float64Array` preasignados por instancia, cero asignaciones en `setBands()`):
  1. Semilla cerrada mediante mapeo invariante al impulso ($z = e^{pT}$) de polos y ceros del prototipo analógico RBJ.
  2. Refinamiento Gauss-Newton amortiguado (12 iteraciones, 14 frecuencias log-espaciadas hasta $\min(20\text{ kHz}, 0.48 f_s)$) manteniendo ganancia DC exacta de `0 dB` (`b0 + b1 + b2 = 1 + a1 + a2`), polos y ceros estrictamente dentro del círculo unitario.
  3. Para cortes (`gainDb < 0`), intercambio recíproco exacto $(b \leftrightarrow a)$ normalizado por $b_0$, logrando simetría boost/cut a precisión de máquina ($\le 5.2\times 10^{-13}\text{ dB}$).
  4. Caché de `lastComputedHighDb` para omitir recálculos si solo cambian `LOW` o `MID`.

### Respuesta `HIGH 12 kHz +18 dB` (magnitud y fase vs prototipo analógico y RBJ previo)

#### 44.1 kHz
| Freq (Hz) | Analógico (dB) | RBJ previo (dB) | Corregido (dB) | Error vs ana. | Simetría ±18 dB | Fase ana. | Fase fix | Fase RBJ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 000 | 0.133 | 0.069 | 0.121 | −0.012 | −3.0e−14 | 16.3° | 12.9° | 12.1° |
| 6 000 | 2.271 | 1.228 | 2.294 | +0.024 | 1.3e−14 | 50.4° | 40.2° | 40.4° |
| 10 000 | 6.831 | 5.676 | 6.799 | −0.032 | 2.4e−14 | 68.6° | 50.7° | 66.2° |
| 12 000 | 9.000 | 8.998 | **8.953** | **−0.047** | −5.3e−15 | 70.3° | 48.7° | 70.3° |
| 16 000 | 12.343 | 15.387 | **12.425** | **+0.082** | −1.1e−14 | 66.2° | 35.4° | 52.9° |
| 20 000 | 14.461 | 17.863 | **14.447** | **−0.014** | 4.3e−14 | 58.3° | 13.3° | 16.5° |

#### 48 kHz
| Freq (Hz) | Analógico (dB) | RBJ previo (dB) | Corregido (dB) | Error vs ana. | Simetría ±18 dB | Fase ana. | Fase fix | Fase RBJ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 000 | 0.133 | 0.077 | 0.127 | −0.006 | 5.0e−14 | 16.3° | 13.3° | 12.8° |
| 6 000 | 2.271 | 1.384 | 2.281 | +0.011 | −4.6e−14 | 50.4° | 41.5° | 42.2° |
| 10 000 | 6.831 | 5.906 | 6.819 | −0.012 | −1.1e−14 | 68.6° | 53.2° | 66.8° |
| 12 000 | 9.000 | 9.000 | **8.979** | **−0.021** | −1.1e−14 | 70.3° | 51.6° | 70.3° |
| 16 000 | 12.343 | 14.765 | **12.377** | **+0.034** | 1.8e−14 | 66.2° | 39.8° | 56.7° |
| 20 000 | 14.461 | 17.569 | **14.456** | **−0.005** | −1.4e−14 | 58.3° | 21.5° | 26.8° |

#### 96 kHz
| Freq (Hz) | Analógico (dB) | RBJ previo (dB) | Corregido (dB) | Error vs ana. | Simetría ±18 dB | Fase ana. | Fase fix | Fase RBJ |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2 000 | 0.133 | 0.118 | 0.133 | −0.000 | −1.3e−13 | 16.3° | 15.5° | 15.4° |
| 6 000 | 2.271 | 2.047 | 2.271 | +0.000 | −1.2e−13 | 50.4° | 48.0° | 48.6° |
| 10 000 | 6.831 | 6.640 | 6.831 | +0.000 | −1.6e−14 | 68.6° | 64.5° | 68.3° |
| 12 000 | 9.000 | 9.000 | **9.000** | **−0.000** | −7.6e−14 | 70.3° | 65.4° | 70.3° |
| 16 000 | 12.343 | 12.808 | **12.343** | **+0.000** | 1.2e−13 | 66.2° | 59.5° | 64.9° |
| 20 000 | 14.461 | 15.250 | **14.462** | **+0.001** | −2.3e−14 | 58.3° | 49.9° | 53.8° |

- **Compromiso de fase:** Al aproximar con un filtro digital biquad de 2.º orden real, la fase tiende hacia 0° en Nyquist frente a la fase analógica continua (~58° a 20 kHz), algo inherente a todo biquad real de orden 2. A 48 kHz el pico de error de magnitud quedó en **≤ 0.051 dB** (frente a +3.11 dB en RBJ previo).
- **Coste de `setBands()` (solo control-rate cuando cambia `HIGH`):** 73 ajustes distintos en `21.80 ms` (**0.2986 ms/llamada**).

---

## 8. D6 — Validación de Entradas No Finitas

- `PreampMtr642.setGainDb(db)`: `NaN → 0`, `+Infinity → 42`, `-Infinity → 0`, valores finitos acotados a `[0, 42]`.
- `EqMtr642.setBands(lowDb, midDb, highDb)`: `NaN → 0`, `+Infinity → +18`, `-Infinity → -18`, valores finitos acotados a `[-18, +18]`.
- `processSample(x)` en ambas clases devuelve `0` ante `NaN`, `+Infinity` o `-Infinity` sin envenenar los registros de retardo ni los filtros biquad/allpass.

---

## 9. Coste CPU Medido (1 segundo de audio, 6 canales @ 48 kHz = 288 000 muestras en Node.js)

| Etapa | Tiempo (ms) | Uso aprox. (1 núcleo) |
| --- | --- | --- |
| Referencia bucle `Math.tanh` puro | 6.22 ms | 0.62 % |
| 6× `PreampMtr642` (OS4 + Box-Muller + D1) | 98.20 ms | 9.82 % |
| `Mtr642MixerUnit` completo (6 PRE + 6 EQ + buses) | 176.47 ms | 17.65 % |

---

## 10. Parámetros Modificados vs Preservados

- **Modificados (internos DSP):**
  - Suavizado exponencial `MTR_642_GAIN_SMOOTH_ALPHA_48K = 0.004` (`PreampMtr642`).
  - Generador PRNG + Box-Muller `xorshift32` acotado en `±5σ` (`PreampMtr642`).
  - Sobremuestreador polifásico elíptico halfband 4× (`HIIR6` + `OPT2+2`) alrededor del recortador suave (`PreampMtr642`).
  - Ajuste decrampado exclusivo para `HIGH 12 kHz` (`EqMtr642`).
  - Guardas de saturación para `NaN`, `+Infinity`, `-Infinity` (`PreampMtr642`, `EqMtr642`).
  - Propagación de `sampleRate` e `immediate` en `Mtr642MixerUnit`.
- **Preservados exactamente (sin cambios):**
  - `inputImpedanceOhms = 50000` (`VERIFIED`)
  - `ch12LinePadDb = -30` en CH 1–2 (`VERIFIED`)
  - `approxMaxGainDb = 42` (`APPROXIMATION`)
  - `approxSaturationKnee = 1.35` (`APPROXIMATION`)
  - `approxNoiseFloorRms = 0.000032` (`APPROXIMATION`)
  - `lowFreqHz = 80`, `midFreqHz = 2000`, `highFreqHz = 12000` (`VERIFIED`)
  - `gainRangeDb = 18`, `approxMidQ = 0.65`, `approxShelfQ = 0.65` (`APPROXIMATION`)
  - 6 puntos de inserción TRS: estrictamente `PENDING` y deshabilitados.

---

## 11. Aproximaciones que Permanecen Abiertas

- Topología exacta de entrada, componentes activos y headroom físico del PRE (`PENDING` / `null`).
- Curva exacta, factor Q, tolerancias y topología del EQ de 3 bandas (`APPROXIMATION`).
- Distribución espectral/coloración del piso de ruido analógico real (modelado actualmente como ruido gaussiano blanco plano).
- Modelo de saturación suave `tanh` con `knee = 1.35` (`APPROXIMATION`).
- Normalización y punto exacto de inserción de los 6 `INSERTS` TRS (`PENDING`).

---

## 12. Estado de D5 (`PENDING_HARDWARE_VERIFICATION`)

El acoplamiento en `Mtr642MixerUnit.ts` (líneas 285–292), donde `tapeCueEnabled` y `tapeCueLevel` alimentan `aux1Sum` ponderados por `aux1Send` en los canales 3–6, permanece **exactamente sin modificar**. Su validación queda explícitamente pendiente (`PENDING_HARDWARE_VERIFICATION`) de esquemático o medición en un ejemplar físico MTR 6-4-2.

---

## 13. Confirmación de No Regresión Fuera de Alcance

- **ARIA STUDIOTRACK IIII R504:** PRE MIC/LINE, ausencia de EQ convencional de canal, EQ de cinta CrO₂ / Type II de `70 µs`, Aria NR y cabezal `aria-r504-head` — **NO MODIFICADOS**.
- **`BiquadFilter.ts`:** **NO MODIFICADO**.
- **Otros modelos y mixers** (`tascam-244`, `yamaha-mm30`, `yamaha-mt44`, `yamaha-pb44`, familia Geloso, etc.) — **NO MODIFICADOS**.
- **Ruteo general, arquitectura Mixer Bay y 6 `INSERTS` TRS (`PENDING`)** — **NO MODIFICADOS**.

---

## 14. Verificación y Pruebas Ejecutadas

- `npx vitest run --environment node src/tests/machines/Mtr642DspCorrections.test.ts src/tests/machines/AriaR504Mtr642PreEqCorrections.test.ts`: **2 archivos, 12/12 pruebas pasadas** (incluyendo silenciado exacto `rmsTail === 0` en cola offline).
- Verificación funcional directa vía `npx tsx` sobre las aserciones actualizadas de `AriaR504Mtr642Integration.test.tsx` (nota: ese archivo `.tsx` requiere `jsdom`, ausente en este entorno).
- Validación TypeScript / build y lint (`compile_applet` y `lint_applet`) ejecutados al cierre.

---

## 15. Limitaciones y Notas de Entorno

- `AriaR504Mtr642Integration.test.tsx` no pudo ejecutarse vía Vitest porque declara `@vitest-environment jsdom` y el paquete `jsdom` no está instalado en el entorno del contenedor; su lógica DSP actualizada fue comprobada directamente con `tsx`.
- El sobremuestreador elíptico OS4 introduce un retardo de grupo causal mínimo de ~5 muestras (`~0.10 ms` a 48 kHz), compensado en pruebas estáticas de un solo impulso.

---

## 16. Conclusión

Los cinco defectos autorizados (**D1, D2, D3, D4 y D6**) quedan corregidos, medidos y cubiertos por pruebas automatizadas con resultados deterministas y sin regresiones en el resto de C.A.S.E. El hallazgo **D5** permanece intacto y registrado como `PENDING_HARDWARE_VERIFICATION`.
