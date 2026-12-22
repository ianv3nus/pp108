# C.A.S.E. — CASE REEL TAPE MACHINES: AMPEX ATR-102 (1977)

**Estado:** Incorporado como tercera máquina independiente de `case-reel-tape` (junto a Studer A827 y Studer A80 RC-2-1/2").  
**Módulos dedicados:**
- Especificación y clasificación de evidencia: `src/dsp/effects/AmpexAtr102Spec.ts`
- Motor DSP independiente (zero-allocation): `src/dsp/effects/AmpexAtr102Dsp.ts`
- Interfaz original inspirada en panel Ampex: `src/ui/routing/AmpexAtr102Panel.tsx`
- Suite de pruebas: `src/tests/dsp/AmpexAtr102Dsp.test.ts`

---

## 1. Identidad del Modelo y Configuración Inicial

| Campo | Valor | Estado |
|---|---|---|
| Nombre canónico | `AMPEX ATR-102 (1977)` | `VERIFIED` |
| Categoría | Professional Mastering Tape Recorder | `VERIFIED` |
| Cinta / Formato | ¼″ (6.35 mm), 2 pistas estéreo | `VERIFIED` |
| Carretes soportados | NAB/EIA hasta 14″ | `VERIFIED` |
| Transporte | Servo cerrado sin pinch roller | `VERIFIED` |
| Cabezales funcionales | ERASE, RECORD, REPRODUCE (3 conjuntos separados) | `VERIFIED` arq. / `APPROXIMATION` valores |
| Velocidades (pares duales) | 3.75/7.5, 7.5/15, **15/30 ips (ref., activa 15 ips)** | `VERIFIED` |
| EQ inicial | NAB 15 ips (3180 µs / 50 µs) | `VERIFIED` |
| Formulación inicial | Ampex 456 (compat. verificada `FG456`) | `VERIFIED` clase / `APPROXIMATION` curva |
| Calibración flujo inicial | `0 VU · 370 nWb/m` (Cat. No. 4890407-01, marzo 1977) | `VERIFIED` ref. fábrica / `PENDING` mapeo físico dBFS |
| I/O inicial | Línea desbalanceada de fábrica (1977) | `VERIFIED` |
| Ruta inicial | `REPRO` | `VERIFIED` |

No se incluye ATR-104 (4 pistas) ni cabezales de 1″ como configuración original. No se creó ROM ni efecto universal genérico ni se modificó la distribución comercial.

---

## 2. Arquitectura Independiente y Zero-Regression en Studer

- `AmpexAtr102Dsp` es una clase DSP totalmente separada de `ReelTapeMachinesDsp`. Reutiliza únicamente primitivas matemáticas/filtros genéricos (`BiquadFilter`, `fastTanh`, `HalfBand2xStage`, `MatchedLowpass2Pole`, `MatchedShelf1Pole`).
- `ReelTapeMachinesDsp` instancia `AmpexAtr102Dsp` **de forma diferida (lazy)** únicamente cuando `machine === 2`, y lo libera (`this.atr102 = null`) al volver a A827 (`0`) o A80 RC (`1`).
- Verificación de regresión bit-exacta contra línea base previa (4096 muestras estéreo con semilla determinista):
  - `A827 15 FG456`: **MATCH exacto** (`atrNull: true`)
  - `A827 30 FG9`: **MATCH exacto** (`atrNull: true`)
  - `A80 RC 15 FG456`: **MATCH exacto** (`atrNull: true`)
  - `A80 RC 30 FG9`: **MATCH exacto** (`atrNull: true`)

---

## 3. Transporte Servo, Scrape-Flutter Idler y Cabezales

### Transporte (`ATR102_TRANSPORT_SPEC`)
- Capstan servo controlado (`capstanServoLocked: true`), **sin pinch roller** (`hasPinchRoller: false`).
- Motores independientes de suministro y recogida con brazos de tensión constante y telemetría de posición (`tensionArmNorm`, `dynamicTensionNorm`).
- Tape lifters acoplados automáticamente en `FF`, `RW` y `SPOOL` (`tapeLiftersEngaged: true`).
- Rueda temporizadora (`tapeTimerSeconds`) sincronizada con el estado y dirección del transporte.
- Sin desgaste, envejecimiento, estiramiento progresivo ni desmagnetización automática.

### Scrape-Flutter Idler (`APPROXIMATION`)
- Modelado como un componente independiente entre los cabezales `RECORD` y `REPRODUCE` (no actúa en `SYNC` ni en `INPUT`).
- Contribuye modulación de fase estrecha y micro-AM sutil (`max delta @ 3 kHz = 0.000416` al 80% de deslizador), estrictamente separada de wow, flutter, tensión y ruido de modulación.

### Tres Cabezales Independientes (`ATR102_HEADS`)
- **ERASE**: doble gap ferrita (~125 µm, ancho pista 2.35 mm, residual únicamente en estado `REC`).
- **RECORD**: gap ancho ~7.2 µm, ancho pista 2.03 mm (0.080″), resonancia inductiva ~19.5 kHz, contorno ~52 Hz @ 15 ips (utilizado en modo `SYNC`).
- **REPRODUCE**: gap estrecho de mastering ~1.8 µm, ancho pista 2.03 mm (0.080″), resonancia ~31.5 kHz, contorno ~42 Hz @ 15 ips (utilizado en modo `REPRO`, no destructivo).

---

## 4. Resultados Medidos Reales (Node/TSX @ 48 kHz)

### Respuesta en frecuencia por ruta (dB rel. -12 VU, 15 ips NAB)
| Ruta | 100 Hz | 1 kHz | 10 kHz | 16 kHz |
|---|---:|---:|---:|---:|
| `INPUT` (solo electrónica) | 0.00 | 0.00 | +0.14 | -0.18 |
| `SYNC` (cabezal REC 7.2 µm) | +0.39 | -0.01 | -0.45 | -6.92 |
| `REPRO` (cabezal REPRO 1.8 µm) | +0.20 | -0.01 | +0.94 | -0.61 |
| `THRU` (bypass real) | 0.00 | 0.00 | 0.00 | 0.00 |

### Respuesta por velocidad (REPRO)
| Velocidad | 40 Hz | 1 kHz | 10 kHz | 16 kHz |
|---|---:|---:|---:|---:|
| 3.75 ips | -0.05 | -0.15 | -6.43 | -15.97 |
| 7.5 ips | +0.31 | -0.05 | +0.11 | -5.07 |
| 15 ips | +1.13 | -0.01 | +0.94 | -0.61 |
| 30 ips | -0.14 | 0.00 | +0.31 | -0.34 |

### Calibración de flujo magnético (ref. fábrica 1977: `370 nWb/m = 0 VU`, Cat. No. 4890407-01)
Medido con 1 kHz @ +6 VU de entrada, 15 ips, Ampex 456 (`wow/flutter = 0`, `scrape = 0`, `crosstalk = 0`, `NR = -80 dB`, `hum = OFF`):

| ID | Etiqueta VU | Flujo exacto (nWb/m) | Display UI | Drive rel. (dB) | THD % | H2 % | H3 % | Ganancia pequeña señal (−18 VU) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 0 | −6 VU | 185.44 | 185 | −6.0000 | 0.477 | 0.112 | 0.464 | −0.0009 dB |
| 1 | −3 VU | 261.94 | 262 | −3.0000 | 0.818 | 0.154 | 0.803 | −0.0014 dB |
| 2 | **0 VU (fábrica)** | **370.00** | **370** | **0.0000** | **1.466** | **0.208** | **1.451** | **−0.0024 dB** |
| 3 | +3 VU | 522.64 | 523 | +3.0000 | 2.655 | 0.270 | 2.641 | −0.0043 dB |

Notas: `370 nWb/m` equivale a `+6.0206 dB` respecto a `185 nWb/m`. Conversiones de referencia adicionales (no añadidas como opciones del selector): `+6 VU ≈ 738 nWb/m` (exacto `738.25`), `+9 VU ≈ 1043 nWb/m` (exacto `1042.80`). Ver informe completo en `docs/CASE_REEL_TAPE_MACHINES_AMPEX_ATR102_CALIBRATION_CORRECTION.md`.

### Electrónica, EQ, Crosstalk, Ruido, Estabilidad y CPU
- **Unbalanced 1977 vs Balanced Accessory XFMR** (`INPUT`, 50 Hz, +12 VU): `H3 = 0.438%` vs `0.518%`.
- **NAB vs IEC** (15 ips, 3.5 kHz): `H3 = 1.895%` (NAB 50 µs) vs `1.659%` (IEC 35 µs). A 30 ips resuelve a `IEC2_AES_30` (`∞ / 17.5 µs`, revisión posterior documentada).
- **Crosstalk ¼″ 2T** (L→R @ 100%): `100 Hz = -38.11 dB` vs `8 kHz = -84.19 dB`.
- **Ruido RMS (NR = 0 dB)**: `15 ips = -89.76 dBFS`, `30 ips = -90.53 dBFS`, `THRU = -240.00 dBFS`.
- **Hum 60 Hz aislado**: `-107.13 dBFS`.
- **Estabilidad no destructiva (10 pasadas REPRO)**: `maxDiff = 0`.
- **Paridad RT / Offline**: `maxDiff = 0`.
- **Rendimiento CPU (10 s estéreo @ 48 kHz en TSX)**: `REPRO = 1117.3 ms (11.17% de 1 núcleo)` | `THRU = 79.0 ms`.
- **Latencia PDC**: `177 muestras` @ 48 kHz / 4x OS (`169` @ 2x OS), consistente con `estimateUniversalSlotLatencySamples`.

---

## 5. Estado de Verificación (por separado)

- **Implementación de código:** COMPLETA (`AmpexAtr102Spec.ts`, `AmpexAtr102Dsp.ts`, `AmpexAtr102Panel.tsx`, integración en `ReelTapeMachinesProcessor.ts`, `UniversalProcessorCatalog.ts`, `UniversalProcessorDescriptors.ts`, `ReelTapeGroupManager.ts`, `MasterProductCatalog.ts`, `ReelTapeMachinesEditor.tsx`, `ProcessorEditModal.tsx`).
- **Pruebas automatizadas:** Suite `src/tests/dsp/AmpexAtr102Dsp.test.ts` creada; verificaciones numéricas reales y regresión bit-exacta de Studer ejecutadas vía `npx tsx` (Vitest no está instalado en `node_modules` de este entorno).
- **Validación visual en Preview:** PENDIENTE de inspección interactiva del usuario en el modal `CASE Reel Tape Machines → ATR-102 ¼" 2T`.
- **Validación de audio en navegador:** PENDIENTE de prueba interactiva con AudioWorklet real y señal del usuario.
- **Escucha perceptual:** PENDIENTE de evaluación crítica en monitores/auriculares de referencia.
- **Mediciones físicas en hardware real:** `PENDING` (unidad física AMPEX ATR-102 1977 con cinta Ampex 456 fresca, curvas B-H, scrape-flutter real y diafonía medida).

---

## 6. Clasificación Honesta `VERIFIED / APPROXIMATION / PENDING`

- `VERIFIED`: Identidad ATR-102 (1977) ¼″ 2T, carretes hasta 14″, ausencia de pinch roller, arquitectura servo, pares duales de velocidad, estándares NAB/IEC e IEC2/AES @ 30 ips, electrónica desbalanceada estándar vs accesorio balanceado, rutas INPUT/SYNC/REPRO/THRU, calibración de fábrica `370 nWb/m = 0 VU` (Ampex Cat. No. 4890407-01, marzo 1977), paridad RT/offline, estabilidad no destructiva.
- `APPROXIMATION`: Escalones de usuario `−6 / −3 / +3 VU` como conversiones matemáticas exactas de 3 dB respecto a `370 nWb/m`, curva magnética B-H/histéresis propia ATR-102, gaps/inductancias nominales ERASE/REC/REPRO, curva de scrape-flutter idler, constante exacta de diafonía por fringing LF, transformadores del módulo accesorio I/O.
- `PENDING`: Mapeo físico absoluto `nWb/m → dBFS` interno, mediciones físicas en banco sobre un AMPEX ATR-102 real de 1977 y validación perceptual en estudio.
