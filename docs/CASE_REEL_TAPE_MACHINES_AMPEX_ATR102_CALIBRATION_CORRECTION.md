# C.A.S.E. — AMPEX ATR-102 (1977): Corrección de Calibración de Flujo Magnético y Escala VU

**Referencia documental primaria:** *Ampex ATR-100 Series Operation & Maintenance Manual*, Catalog No. 4890407-01 (marzo de 1977).  
**Alcance:** Corrección técnica focalizada de la escala de flujo magnético, etiquetas VU y relación de excitación DSP del ATR-102 (`machine = 2`). Sin cambios en Studer A827, Studer A80 RC, rutas `INPUT/SYNC/REPRO/THRU`, transporte, cabezales, scrape-flutter idler ni selector de opciones (`atrCalFluxId: 0 | 1 | 2 | 3`).

---

## 1. Causa Raíz de la Discrepancia

La tabla anterior declaraba:

| ID | Etiqueta anterior | Flujo anterior | `driveGainLinear` anterior | Nivel real respecto a 355 nWb/m | Salto respecto al paso previo |
|---:|---|---:|---:|---:|---:|
| 0 | `+0 dB` | `77 nWb/m` | `77 / 355 = 0.216901` | `−13.27 dB` | — |
| 1 | `+3 dB` | `251 nWb/m` | `251 / 355 = 0.707042` | `−3.01 dB` | **+10.26 dB** |
| 2 | `+6 dB` | `355 nWb/m` | `1.000000` | `0.00 dB` | +3.01 dB |
| 3 | `+9 dB` | `502 nWb/m` | `502 / 355 = 1.414085` | `+3.01 dB` | +3.01 dB |

Se identificaron **dos errores concretos**:

1. **Truncamiento de `177 nWb/m` a `77 nWb/m`:** Los valores `251`, `355` y `502 nWb/m` procedían de una tabla secundaria con pasos de ~3 dB sobre `~177.5 nWb/m` (`177.5 × 10^(3/20) = 250.7`, `177.5 × 10^(6/20) = 354.2`, `177.5 × 10^(9/20) = 500.5`). El primer valor (`id=0`) quedó erróneamente como `77 nWb/m`, produciendo un salto real de **10.26 dB** entre `id=0` y `id=1` en lugar de 3 dB.
2. **Desalineación respecto a la referencia de fábrica del manual primario de 1977:** El código fijaba `355 nWb/m` como `driveGainLinear = 1.0` etiquetándolo como `+6 dB`, cuando el manual *Ampex Catalog No. 4890407-01* (marzo de 1977) especifica una calibración de fábrica de **`370 nWb/m = 0 VU`** en el medidor I/O (`370 nWb/m ≈ +6 dB` respecto a `185 nWb/m`; valor exacto `20 × log10(370 / 185) = +6.0206 dB`).

### Qué utilizaba realmente el DSP
`AmpexAtr102Dsp` ya aplicaba `this.fluxDriveGain = calSpec.driveGainLinear` y `this.fluxReproComp = 1.0 / this.fluxDriveGain` sobre la etapa magnética. Por tanto, el error en `id=0` (`77 / 355`) sí afectaba directamente al DSP (atenuación excesiva de `-13.27 dB` en la entrada del núcleo magnético y THD artificialmente bajo de `0.186%`). La interfaz (`AmpexAtr102Panel.tsx`) mostraba además `+{cal.offsetDb} ({cal.fluxNwbPerM})`, confundiendo un offset relativo en dB con una lectura VU referida a la calibración de fábrica.

---

## 2. Referencia Adoptada, Ecuaciones y Escala Final

**Referencia única de calibración:** `ATR102_FACTORY_REF_FLUX_NWB = 370` (`0 VU`, Cat. No. 4890407-01, marzo de 1977).

**Ecuaciones exportadas en `AmpexAtr102Spec.ts`:**
- `atr102FluxNwbToVuDb(fluxNwb) = 20 × log10(fluxNwb / 370)`
- `atr102VuDbToFluxNwb(vuDb) = 370 × 10^(vuDb / 20)`

**Escala coherente de 4 posiciones (`atrCalFluxId: 0 | 1 | 2 | 3`, conservando `DEFAULT_ATR102_PARAMS.atrCalFluxId = 2`):**

| ID | Etiqueta VU | Flujo exacto (nWb/m) | Display UI | Error de redondeo display | `driveGainLinear` exacto | Drive rel. (dB) | Paso respecto al anterior | Estado evidencia |
|---:|---|---:|---:|---:|---:|---:|---:|---|
| 0 | `−6 VU` | `185.4393` | `185` | `−0.0206 dB` | `0.501187` | `−6.0000 dB` | — | `APPROXIMATION` |
| 1 | `−3 VU` | `261.9399` | `262` | `+0.0020 dB` | `0.707946` | `−3.0000 dB` | `+3.000000 dB` | `APPROXIMATION` |
| 2 | **`0 VU`** | **`370.0000`** | **`370`** | **`0.0000 dB`** | **`1.000000`** | **`0.0000 dB`** | **`+3.000000 dB`** | **`VERIFIED`** |
| 3 | `+3 VU` | `522.6389` | `523` | `+0.0060 dB` | `1.412538` | `+3.0000 dB` | `+3.000000 dB` | `APPROXIMATION` |

**Conversiones matemáticas adicionales (solo documentales; NO añadidas al selector):**
- `+6 VU` → `370 × 10^(6/20) = 738.25 nWb/m` (`≈ 738 nWb/m`; nota: `370 × 2 = 740 nWb/m` corresponde a `+6.0206 dB`).
- `+9 VU` → `370 × 10^(9/20) = 1042.8017 nWb/m` (`≈ 1043 nWb/m`).

No se afirma que `−6`, `−3` o `+3 VU` sean posiciones de fábrica del ATR-102 de 1977: solo `0 VU = 370 nWb/m` está directamente verificado en el manual primario; los otros tres pasos son conversiones matemáticas exactas de 3 dB alrededor de esa referencia. La relación histórica `185 nWb/m` corresponde a `−6.0206 dB` respecto a `370 nWb/m`.

---

## 3. Archivos Modificados

- `src/dsp/effects/AmpexAtr102Spec.ts`: constantes `ATR102_FACTORY_REF_FLUX_NWB = 370`, helpers `atr102VuDbToFluxNwb` y `atr102FluxNwbToVuDb`, nueva estructura `Atr102CalibrationLevelSpec` (`vuDb`, `fluxNwbPerM`, `displayFluxNwbPerM`, `shortLabel`, `driveGainLinear` exacto), tabla `ATR102_CALIBRATION_LEVELS`, comentarios y entrada de evidencia actualizados.
- `src/dsp/effects/AmpexAtr102Dsp.ts`: comentarios alineados con `370 nWb/m = 0 VU` y método `getActiveCalVuDb()` añadido; la relación `fluxDriveGain = calSpec.driveGainLinear` y `fluxReproComp = 1.0 / this.fluxDriveGain` opera con la razón exacta sin redondeo.
- `src/ui/routing/AmpexAtr102Panel.tsx`: encabezado actualizado a `ref. 370 nWb/m = 0 VU` y botones alimentados directamente desde `cal.shortLabel` / `cal.displayFluxNwbPerM` (`-6 (185)`, `-3 (262)`, `0 (370)`, `+3 (523)`).
- `src/dsp/effects/UniversalProcessorDescriptors.ts`: etiqueta de `atrCalFluxId` actualizada a `ATR Flujo Cal. (0=-6/185, 1=-3/262, 2=0/370, 3=+3/523 nWb/m)`.
- `src/tests/dsp/AmpexAtr102Dsp.test.ts`: pruebas de conversión matemática exacta, pasos uniformes de 3 dB, redondeo display `< 0.03 dB`, coherencia DSP/spec (`getActiveCalVuDb` y `getActiveCalFluxNwbPerM`), monotonicidad THD y dominancia `H3 > H2`.
- `docs/CASE_REEL_TAPE_MACHINES_AMPEX_ATR102_IMPLEMENTATION.md`: tabla de calibración y evidencia actualizadas.

---

## 4. Mediciones Reales Antes / Después (Node/TSX @ 48 kHz)

Condiciones idénticas: **1 kHz @ +6 VU de entrada**, **15 ips NAB**, **Ampex 456**, `atrWowFlutterPct = 0`, `atrScrapePct = 0`, `atrCrosstalkPct = 0`, `atrNoiseReductionDb = -80`, `atrHumMode = 0`, ventana Goertzel 9600 muestras desde índice 12000.

| ID | Antes (`THD / H2 / H3`) | Después (`THD / H2 / H3`) | Ganancia pequeña señal después (−18 VU) | Interpretación |
|---:|---|---|---:|---|
| 0 | `0.186% / 0.049% / 0.180%` (`77 nWb/m`, −13.27 dB) | **`0.477% / 0.112% / 0.464%`** (`185.44 nWb/m`, −6.00 dB) | `−0.0009 dB` | Corregido el salto erróneo de −10.26 dB. |
| 1 | `0.816% / 0.154% / 0.801%` (`251 nWb/m`, −3.01 dB) | **`0.818% / 0.154% / 0.803%`** (`261.94 nWb/m`, −3.00 dB) | `−0.0014 dB` | Ajuste fino de +0.0103 dB. |
| 2 | `1.466% / 0.208% / 1.451%` (`355 nWb/m`, 0.00 dB) | **`1.466% / 0.208% / 1.451%`** (`370.00 nWb/m`, 0.00 dB) | `−0.0024 dB` | Referencia de fábrica preservada en `drive = 1.0`. |
| 3 | `2.660% / 0.270% / 2.646%` (`502 nWb/m`, +3.01 dB) | **`2.655% / 0.270% / 2.641%`** (`522.64 nWb/m`, +3.00 dB) | `−0.0043 dB` | Ajuste fino de −0.0103 dB. |

La ganancia a pequeña señal permanece alineada dentro de `< 0.005 dB` en todas las posiciones mientras el punto de saturación/THD escala de forma estrictamente monótona con `H3 > H2` en los cuatro niveles.

---

## 5. Resultados de Verificación y No Regresión

- **Conversiones y pasos uniformes (`npx tsx`):** PASS (`ref=370`, `default calId=2`, `370 -> 0 VU`, `185 -> -6.0206 dB`, `-6 -> 185.44`, `+6 -> 738.25`, `+9 -> 1042.80`, pasos `3.000000 dB`, `dispErr < 0.03 dB`).
- **Saturación y coherencia DSP (`npx tsx`):** PASS (`getActiveCalVuDb` y `getActiveCalFluxNwbPerM` coinciden con `ATR102_CALIBRATION_LEVELS`, `H3 > H2`, THD estrictamente creciente).
- **Paridad RT / Offline (`npx tsx`, 4096 muestras con semilla fija):** `maxDiff = 0`.
- **Ciclo de vida diferido (`npx tsx`):** `host init atrNull = true`, `machine = 2 -> atr active`, `machine = 1 -> atr released`.
- **No regresión Studer A827 / A80 RC:** `ReelTapeMachinesProcessor.ts` no fue modificado en esta corrección. Ejecución en `npx tsx` con `atrNull = true` en los cuatro casos:
  - `A827 15 FG456`: `sum = -0.0168775263861711`, `sumSq = 178.760360997950`, `atrNull = true`
  - `A827 30 FG9`: `sum = 1.34124698878423`, `sumSq = 193.906338091341`, `atrNull = true`
  - `A80 15 FG456`: `sum = 1.85064684669221`, `sumSq = 178.525090399231`, `atrNull = true`
  - `A80 30 FG9`: `sum = 1.83560038819291`, `sumSq = 193.685661108782`, `atrNull = true`
  - *(Nota honesta: la señal/semilla exacta usada para capturar las sumas hash de la iteración anterior no quedó registrada en el resumen de contexto, por lo que no se comparó contra esas sumas antiguas; no se modificó ningún archivo Studer y el entorno no es un repositorio git para emitir `git diff`.)*
- **Vitest:** no está instalado en `node_modules/.bin/` en este entorno; la suite `src/tests/dsp/AmpexAtr102Dsp.test.ts` fue actualizada y sus aserciones matemáticas/DSP fueron ejecutadas mediante `npx tsx`.

---

## 6. Limitaciones y Pendientes

- **Mapeo físico absoluto (`nWb/m → dBFS` interno):** `PENDING` — se mantiene la correspondencia nominal relativa a `NOMINAL_0VU_INTERNAL` hasta contar con medición física.
- **Validación visual en Preview / navegador / audio real:** `PENDING`.
- **Validación acústica/perceptual y banco de medición en hardware AMPEX ATR-102 (1977) físico:** `PENDING`.
