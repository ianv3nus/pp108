# C.A.S.E. — CASE REEL TAPE MACHINES: RTM / EMTEC SM468 (Tercera Formulación Magnética)

**Estado:** Incorporada como tercera formulación magnética seleccionable e independiente en `case-reel-tape`, junto a `FG456` (ref. Ampex/Quantegy 456) y `FG9` (ref. Quantegy GP9).  
**Módulos dedicados / actualizados:**
- Especificación formal y shaper magnético dedicado: `src/dsp/effects/Sm468Spec.ts`
- Integración en motor Studer A827 / A80 RC (`tapeType = 2`): `src/dsp/effects/ReelTapeMachinesProcessor.ts`
- Integración en motor AMPEX ATR-102 (`atrTapeType = 2`): `src/dsp/effects/AmpexAtr102Dsp.ts`, `src/dsp/effects/AmpexAtr102Spec.ts`
- Selectores de interfaz: `src/ui/routing/ReelTapeMachinesEditor.tsx`, `src/ui/routing/AmpexAtr102Panel.tsx`
- Descriptores universales: `src/dsp/effects/UniversalProcessorDescriptors.ts`
- Suite de pruebas: `src/tests/dsp/Sm468Formulation.test.ts`, `src/tests/dsp/ReelTapeMachinesProcessor.test.ts`

---

## 1. Origen, Identidad y Propiedades Documentadas

**SM468 (`Studio Master 468`)** es una formulación profesional de **alto bias** desarrollada bajo la línea histórica **AGFA / BASF / EMTEC / Recording The Masters (RTM)** para estudios, grabación multipista, mastering, radiodifusión y archivo.

Propiedades clave documentadas en ficha:
- Base con **backcoating** (estabilidad de bobinado y archivo).
- Buena uniformidad de nivel en altas frecuencias.
- **Print-through reducido** *(documentado como propiedad física; NO simulado mediante pre-eco/lookahead en tiempo real — ver sección 7)*.
- Velocidades documentadas exclusivamente: **7.5 ips, 15 ips y 30 ips**.
- **3.75 ips NO documentada**: nunca se extrapolan especificaciones de ficha hacia 3.75 ips.

### Fuentes Técnicas Consultadas
1. **EMTEC / BASF Studio Master 468 Technical Data**.
2. **Recording The Masters (RTM) Studio Master SM468 Technical Data**, edición **03/04/06**.
3. **RTM Machine Calibration** (referencia complementaria de niveles operativos).

---

## 2. Separación Estricta de Referencias Magnéticas y Condiciones de Ficha

Se preservan como magnitudes estrictamente independientes (nunca se mezclan ni redondean comercialmente):

| Magnitud / Referencia | Valor | Relación exacta `20·log10(f / f_ref)` | Uso en C.A.S.E. |
|---|---:|---:|---|
| **RLIEC SM468** (ficha RTM/EMTEC @ 1 kHz) | **320 nWb/m** | `0.0000 dB` (base de ensayo SM468) | Referencia de medición de la formulación |
| Referencia histórica NAB/EIA | **185 nWb/m** | `320 / 185 = +4.7596 dB` *(NO "+3 dB")* | Comparación histórica explícita |
| Fábrica **AMPEX ATR-102 (1977)** `0 VU` (`Cat. No. 4890407-01`) | **370 nWb/m** | `320 / 370 = -1.2610 dB` | Calibración intacta de la máquina ATR-102 |
| Nivel operativo interno C.A.S.E. | `-18 dBFS = 0 VU` | Independiente | Referencia digital interna del host |

### Condiciones de Ensayo de la Ficha RTM (NO son geometría obligatoria de cada máquina)
- Ancho de cinta de ensayo: **6.3 mm** (¼″ nominal).
- Ancho de pista de ensayo: **2.575 mm**.
- Gap cabezal REC de referencia: **7.0 µm**.
- Gap cabezal PLAY de referencia: **3.0 µm**.
- Ecualización de reproducción de referencia: **50 + 3180 µs** (7.5 y 15 ips) / **17.5 µs** (30 ips).

Estas condiciones describen únicamente el banco de medición publicado por RTM; no sustituyen ni reescriben los cabezales, EQ ni calibración propios de Studer A827, Studer A80 RC ni AMPEX ATR-102.

---

## 3. Parámetros Originales de Ficha (`SM468_SPEED_SPECS`)

| Velocidad | RBIEC | Bias recom. | EQ ref. play | MOL 3% | MOL 1% | SOL 10 kHz | SOL 16 kHz | Sens. 1 kHz | Sens. 10 kHz | THD @ RLIEC | THD @ +4 dB |
|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **3.75 ips** | N/D | N/D | N/D | N/D | N/D | N/D | N/D | N/D | N/D | N/D | N/D |
| **7.5 ips** | `-1.5 dB` | `0 dB` | `50 + 3180 µs` | `+7.5 dB` | `+4.5 dB` | `+1.0 dB` | `N/A` | `+0.5 dB` | `+1.5 dB` | `0.34%` | `0.72%` |
| **15 ips** | `-2.0 dB` | `0 dB` | `50 + 3180 µs` | `+12.0 dB` | `+8.5 dB` | `+12.0 dB` | `+8.5 dB` | `+0.5 dB` | `+1.5 dB` | `0.12%` | `0.28%` |
| **30 ips** | `-1.5 dB` | `0 dB` | `17.5 µs` | `+12.0 dB` | `+9.0 dB` | `+12.5 dB` | `+10.5 dB` | `+0.5 dB` | `+1.5 dB` | `0.06%` | `0.26%` |

---

## 4. Modelado DSP Específico y Aislamiento de `FG456` / `FG9`

Para diferenciar físicamente a **SM468** sin reutilizar ni modificar el comportamiento de `FG456` ni `FG9`:

1. **Curva magnética dedicada (`evalSm468MagneticShaper`, zero-allocation):**
   $$f(u) = \frac{u}{\left(1 + |u|^p\right)^{1/p}}$$
   - Pendiente unitaria en el origen ($f'(0) = 1$), estrictamente monótona, acotada en $(-1, 1)$ y dominancia impar limpia.
   - Con $p = 3.00$ (7.5 ips), $3.06$ (15 ips) y $3.22$ (30 ips), logra un piso de THD bajo en señales moderadas y una separación de **`~3.3–3.7 dB`** entre **1% y 3% THD** (a diferencia de la rodilla `tanh` de ~5.2 dB propia de `FG456`/`FG9`), reflejando la progresión documentada en la ficha RTM/EMTEC.
2. **Parámetros por velocidad documentada (`getSm468DspSpeedParams`):**
   - `refSatScale`: `3.45` (7.5 ips), `5.10` (15 ips), `5.58` (30 ips), con factor geométrico `machScale = 1.03` en ATR-102.
   - `slewMult`: `0.42` (7.5 ips — caída marcada de SOL 10 kHz), `1.12` (15 ips), `1.32` (30 ips).
   - `eddyMult`: `0.62` (7.5 ips), `1.08` (15 ips), `1.24` (30 ips).
   - `hissOffsetDb`: `-0.60 dB` (7.5), `-0.95 dB` (15), `-1.15 dB` (30); `modNoiseDepth`: `0.00050 / 0.00038 / 0.00028`.
   - `biasHighHfLossDb`: `1.65 / 1.18 / 0.88 dB` acoplado con la ponderación de `RBIEC` (`-1.5 / -2.0 / -1.5 dB`).
   - Shelf de sensibilidad (`sm468SensShelf`): `+0.5 dB` @ 1 kHz y `+0.50 dB` extra @ `5800 Hz` (compensando la menor pérdida por espaciado `hfThicknessFactor = 1.02` frente a `FG456 = 1.18`, para un neto de `~+1.5–1.6 dB` @ 10 kHz).
   - En **3.75 ips** (`documented: false`): `sm468SensShelf` queda en bypass (`sensitivityGainLinear = 1.0`, `sensitivityHfShelfDb = 0.0`) y la UI de ATR-102 muestra aviso explícito ámbar: `"SM468 NO documentado a 3.75 ips (PENDING — usar 7.5/15/30 ips)"`.
3. **Aislamiento estricto en ruta caliente:**
   - En `ReelTapeMachinesProcessor.ts`, el shaper y shelf SM468 están estrictamente protegidos por `if (this.tapeIdx === 2)`.
   - En `AmpexAtr102Dsp.ts`, el shaper y shelf SM468 están estrictamente protegidos por `if (this.tapeType === 2)`.
   - `FG456` (`0`), `FG9` (`1`), Ampex 456, HO+9 y la calibración `370 nWb/m = 0 VU` del ATR-102 permanecen **intactos y sin modificación**.
4. **Estabilidad no destructiva:** sin envejecimiento, desgaste, desmagnetización automática ni degradación acumulativa por pasadas repetidas.

---

## 5. Resultados Medidos Reales (`npx tsx`, 48 kHz)

*(Nota: Vitest no está instalado en este entorno; todas las mediciones se ejecutaron directamente con `npx tsx` sobre los motores reales).*

### Comparativa entre formulaciones en Studer A827 (15 ips, 1 kHz, `wowFlutter = 0`, `NR = -80`)
| Formulación | THD @ 0 VU | THD @ +4 VU | MOL 1% | MOL 3% | Brecha 1%→3% | Relación H3/H2 @ 0 VU | Hiss estático RMS (`NR = 0 dB`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`FG456`** | `0.355%` | `0.834%` | `4.85 dB` | `10.10 dB` | `5.25 dB` | `2.36` | `-87.89 dBFS` |
| **`SM468`** | **`0.059%`** | **`0.231%`** | **`8.35 dB`** | **`11.95 dB`** | **`3.60 dB`** | **`5.97`** | **`-88.78 dBFS`** |
| **`FG9`** | `0.107%` | `0.257%` | `10.13 dB` | `15.31 dB` | `5.18 dB` | `2.52` | `-89.51 dBFS` |

### Sensibilidad relativa `SM468` vs `FG456` (A827, 15 ips, `-14 VU`)
- **1 kHz:** **`+0.512 dB`** (ancla ficha: `+0.5 dB`)
- **10 kHz:** **`+1.634 dB`** (ancla ficha: `+1.5 dB`)
- **16 kHz:** **`+2.691 dB`**

### SM468 en todas las máquinas y velocidades
| Máquina | Velocidad | Documentada | THD @ 0 VU | THD @ +4 VU | MOL 1% | MOL 3% | Brecha 1%→3% |
|---|---:|---|---:|---:|---:|---:|---:|
| Studer A827 | 15 ips | Sí | `0.059%` | `0.231%` | `8.35 dB` | `11.95 dB` | `3.60 dB` |
| Studer A827 | 30 ips | Sí | `0.042%` | `0.183%` | `8.74 dB` | `12.05 dB` | `3.31 dB` |
| Studer A80 RC-2-1/2" | 15 ips | Sí | `0.059%` | `0.234%` | `8.33 dB` | `11.92 dB` | `3.59 dB` |
| Studer A80 RC-2-1/2" | 30 ips | Sí | `0.043%` | `0.183%` | `8.74 dB` | `12.05 dB` | `3.31 dB` |
| AMPEX ATR-102 | 3.75 ips | **No (`PENDING`)** | `0.251%` | `0.428%` | `5.24 dB` | `8.05 dB` | `2.81 dB` |
| AMPEX ATR-102 | 7.5 ips | Sí | `0.220%` | `0.784%` | `4.78 dB` | `8.52 dB` | `3.74 dB` |
| AMPEX ATR-102 | 15 ips | Sí | `0.083%` | `0.285%` | `8.04 dB` | `11.81 dB` | `3.77 dB` |
| AMPEX ATR-102 | 30 ips | Sí | `0.068%` | `0.238%` | `8.43 dB` | `11.95 dB` | `3.53 dB` |

---

## 6. Matriz de Compatibilidad por Máquina (`SM468_MACHINE_COMPATIBILITY`)

| Máquina | Formato | Velocidades documentadas | No documentadas | Notas de cabezales, EQ y calibración | Estado |
|---|---|---|---|---|---|
| **Studer A827** | 2″ · 16 pistas (multitrack) | 15 ips, 30 ips | Ninguna | Cabezal virtual A827 (~2.6 µm, pista 1.78 mm) ≠ cabezal de ensayo RTM (3 µm / 2.575 mm). Conserva EQ NAB/CCIR/AES y bias propio. | `APPROXIMATION` |
| **Studer A80 RC-2-1/2"** | ½″ · 2 pistas (mastering) | 15 ips, 30 ips | Ninguna | Cabezal virtual A80 RC (~1.65 µm, pista 5.3 mm) ≠ ensayo RTM. Conserva EQ, transformadores E/S y bias propio. | `APPROXIMATION` |
| **AMPEX ATR-102 (1977)** | ¼″ · 2 pistas estéreo (mastering) | 7.5 ips, 15 ips, 30 ips | **3.75 ips (`PENDING`)** | Ancho ¼″ (6.35 mm) afín a ficha RTM (6.3 mm); cabezales ATR-102 (7.2 / 1.8 µm, 2.03 mm) ≠ ensayo RTM. Conserva `370 nWb/m = 0 VU` (`Cat. 4890407-01`) y transporte servo sin pinch roller. | `APPROXIMATION` |

---

## 7. Clasificación de Evidencia (`VERIFIED / APPROXIMATION / PENDING`)

| Aspecto | Estado | Fundamento |
|---|---|---|
| Identidad SM468 y referencia `RLIEC = 320 nWb/m @ 1 kHz` (+4.7596 dB vs 185; −1.2610 dB vs 370) | **`VERIFIED`** | RTM SM468 Technical Data (ed. 03/04/06) y EMTEC/BASF Studio Master 468 Technical Data. |
| Condiciones de ensayo de ficha (`6.3 mm`, `2.575 mm`, `7 µm / 3 µm`, `50+3180 µs` / `17.5 µs`) | **`VERIFIED`** | Condiciones publicadas de laboratorio RTM (no extrapoladas como cabezales de cada máquina). |
| Bias `RBIEC` (`-1.5 / -2.0 / -1.5 dB`) y exclusión explícita de `3.75 ips` | **`VERIFIED`** | Ficha técnica RTM SM468. |
| Anclas nominales MOL / SOL / Sensibilidad / THD @ 7.5, 15 y 30 ips | **`VERIFIED`** | Valores publicados bajo condiciones de ensayo RTM. |
| Curva soft-power `f(u)=u/(1+|u|^p)^(1/p)`, histéresis, shelf sensibilidad y ruido/modulación | **`APPROXIMATION`** | Ajuste continuo sobre el núcleo DSP existente para reproducir rodilla y progresión THD entre anclas. |
| Adaptación por máquina (Studer A827 / A80 RC / ATR-102) | **`APPROXIMATION`** | Sin mediciones de banco físico con bobinas reales SM468 en esas unidades. |
| **Print-through reducido** | **`PENDING`** | No implementado como pre-eco/post-eco temporal (requeriría lookahead de varios segundos incompatible con el PDC actual). |
| **Mediciones en banco físico real y mapeo absoluto `nWb/m → dBFS`** | **`PENDING`** | Requiere barrido físico, B-H, THD/IMD, SOL y ruido con bobina SM468 real en hardware físico. |

---

## 8. Regresión Bit-Exacta, Paridad RT/Offline y Limitaciones

### Verificación automatizada ejecutada (`npx tsx`)
- **Regresión bit-exacta Studer `FG456` / `FG9`** (comparación `sum` / `sumSq` contra hashes capturados antes de incorporar SM468):
  - `A827 15 FG456`: `sum = -0.0168775263861711`, `sumSq = 178.760360997950` → **`BIT_EXACT = true`**
  - `A827 30 FG9`: `sum = 1.34124698878423`, `sumSq = 193.906338091341` → **`BIT_EXACT = true`**
  - `A80 15 FG456`: `sum = 1.85064684669221`, `sumSq = 178.525090399231` → **`BIT_EXACT = true`**
  - `A80 30 FG9`: `sum = 1.83560038819291`, `sumSq = 193.685661108782` → **`BIT_EXACT = true`**
- **Paridad tiempo real / offline:** `maxDiff = 0`.
- **Estabilidad no destructiva (10 pasadas de reproducción):** `maxDiff = 0`.
- **Suite escrita:** `src/tests/dsp/Sm468Formulation.test.ts` (15 áreas de cobertura: registro, persistencia, separación RLIEC 320 nWb/m, exclusión 3.75 ips, sensibilidad, curvas MOL/THD, aislamiento de ruido vía `setNoiseIsolationMask`, paridad RT/offline, estabilidad no destructiva y compatibilidad heredada FG456/FG9). `ReelTapeMachinesProcessor.test.ts` actualizado a `['FG456', 'FG9', 'SM468']`.

### Limitaciones honestas
- **Vitest no está instalado** en `node_modules/.bin/`; la verificación de comportamiento DSP se ejecutó vía `npx tsx`, no mediante `vitest run`.
- **Sin validación visual/navegador/Preview, perceptual/auditiva ni de banco físico real** en este entorno.
- **Mapeo absoluto `nWb/m → dBFS` pendiente** de calibración de referencia de consola externa.
