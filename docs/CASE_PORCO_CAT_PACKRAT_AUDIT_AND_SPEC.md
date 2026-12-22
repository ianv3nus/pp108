# C.A.S.E. — JHS Pack Rat (`proco-rat`)
## Auditoría de Paridad Funcional y Sonora con JHS PackRat (9 Modos) y Especificación Técnica

> **Estado:** Implementado y verificado (compilación, lint, métricas DSP, catálogo, SSR, Chromium real en Preview y prueba de `AudioWorklet` en `OfflineAudioContext`).  
> **Identidad preservada:** Producto único existente en C.A.S.E. (`runtimeTypeId: 'proco-rat'`, `catalogId: 'fx:proco-rat'`, nombre oficial actual: **`JHS Pack Rat`**, renombrado desde `D.I.Y. PorCo Cat`). No se creó ningún producto paralelo, SKU duplicado ni efectos separados.  
> **Disponibilidad comercial:** **`universal-included`** — incluido en todas las versiones y modalidades comerciales de C.A.S.E. (modelos individuales, paquetes de modelos, `C.A.S.E. BASE`, `C.A.S.E. FULL FULL` y modalidades futuras), sin restringirse a `EXTRA FX`.

---

## 1. Estado Previo vs. Objetivo PackRat (9 Modos)

### Lo que existía antes
- **Identidad y registro:** `proco-rat` / `JHS Pack Rat` (antes `D.I.Y. PorCo Cat`) / `fx:proco-rat`, implementado en `ProCoRatDsp` (`src/dsp/effects/GuitarPedalDirtProcessors.ts`).
- **Modos previos (6):**
  1. `0` — `Si 1N914 (RAT 79)`
  2. `1` — `LED (Turbo RAT)`
  3. `2` — `Ge 1N34A (Dirty)`
  4. `3` — `MOSFET (Fat)`
  5. `4` — `Asimétrico (Si+LED)`
  6. `5` — `Lift (Sin Diodos)`
- **Controles previos (8 parámetros visibles):** `version` (6 modos), `dist`, `filter` (siempre inverso), `levelDb`, `capMod`, `opAmp`, `ruetz`, `mix`.
- **Brecha comercial previa:** `fx:proco-rat` no estaba marcado como `universal-included` ni incluido en `pkg:case-base`, paquetes de modelos ni paquetes `pkg:standalone-*`; figuraba solo bajo `extra-fx` / `case-full`.

### Lo que se completó
- Arquitectura multimodo ampliada a **9 circuitos diferenciados** (`PorCoCatMode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8`) con:
  - Etapa de entrada diferenciada (**carga pasiva** vs. **buffer JFET/transistor activo**).
  - Redes RC, cuerpo, realimentación y slew-rate por modo (oversampling interno 4×).
  - 9 topologías de clipping diferenciadas en `clipModeStage`.
  - Orientación y taper de `Filter` / `Tone` por modo (**ascendente** en Mode 0 `OG V1`, **inverso** en Modes `1–8`).
  - Transición suave de 12 ms con envolvente coseno elevado (zero allocations) al cambiar de modo en tiempo real.
- Controles visibles simplificados al flujo estilo PackRat con chasis oscuro texturizado de C.A.S.E. (badge `JHS PACK RAT`): `Mode` (`version`, selector rotatorio `1..9`), `Distortion` (`dist`), `Filter` (`filter`, con etiqueta dinámica `Tone (Brillo →)` en Modo 0 y `Filter (Recorte →)` en Modos 1–8), `Volume` (`levelDb`) y `BALANCE WET / DRY` (`mix` del host).
- Compatibilidad con sesiones antiguas: `UniversalDspProcessorInstance` ignora los antiguos parámetros `capMod`, `opAmp` y `ruetz` guardados en slots previos para evitar sobrescribir accidentalmente la topología auténtica de cada modo (p. ej. el op-amp rápido de L.A. Metal). `ProCoRatDsp.configure()` mantiene los overrides opcionales únicamente para llamadas DSP directas.
- Disponibilidad comercial universal garantizada en `CommercialEntitlements.ts` y `MasterProductCatalog.ts` con chequeo de integridad `PORCO_CAT_MISSING_IN_ACTIVE_PACKAGE`.

---

## 2. Matriz Completa de los 9 Circuitos

> **Nota de procedencia:** Solo los modos **0–4** corresponden a modelos oficiales ProCo. Los modos **5–8** son circuitos de terceros o modificaciones derivadas documentadas.

| Modo | Etiqueta UI | Procedencia | Entrada | Topología de clipping / op-amp | Slew interno | Orientación `Filter` / Taper | Rango medido `[0 .. 1]` (Hz) | Carácter sonoro |
|---:|---|---|---|---|---:|---|---|---|
| `0` | `OG V1 (1979–83)` | Oficial ProCo | Pasiva | Si simétrico `1N914`, LM308 (30 pF) | `108 000` | **Ascendente (`Tone (Brillo →)`)**, exp `2.0` | `475 → 13 500` | Mordida clásica, grano medio focalizado, brillo horario |
| `1` | `White Face V3 (1984–86)` | Oficial ProCo | Pasiva | Base eléctrica prácticamente idéntica a OG V1, Si simétrico | `112 000` | **Inverso (`Filter (Recorte →)`)**, exp `2.2` | `13 500 → 475` | Equivalente a OG V1 con orientación inversa de filtro |
| `2` | `Turbo RAT (1989)` | Oficial ProCo | Pasiva | LEDs rojos simétricos (mayor `Vf`) | `118 000` | Inverso, exp `2.2` | `13 500 → 475` | Mayor headroom, compresión más tardía, más dinámica de púa |
| `3` | `BRAT (1997)` | Oficial ProCo | **Buffer JFET** | **Híbrido dual**: clipping suave en realimentación + Si duro + cambio de capacitores | `210 000` | Inverso, exp `1.95` | `14 200 → 540` | Medios adelantados, recorte más progresivo por doble etapa |
| `4` | `Dirty RAT (2004)` | Oficial ProCo | Pasiva | Germanio simétrico (menor `Vf`) + tilt de capacitores cálido | `94 000` | Inverso, exp `2.3` | `11 800 → 410` | Saturación temprana, compresión densa, grave/medio más cálido |
| `5` | `Ibanez L.A. Metal (1986)` | Tercero (Ibanez LM7) | **Buffer transistor** | **Sin diodos en etapa principal**: overdrive de rail de op-amp rápido + saturación asimétrica JFET | `480 000` | Inverso, exp `1.85` | `15 500 → 653` | Ataque rápido, medios-altos agresivos, mayor dinámica sin diodos |
| `6` | `Landgraff Mo'D (1999–00)` | Tercero (mod boutique) | Pasiva | Clipping asimétrico abierto + capacitores refinados | `138 000` | Inverso, exp `2.1` | `14 000 → 510` | Asimetría dinámica (`H2` presente), grano más abierto |
| `7` | `Wave Cannon V1 (2010)` | Tercero (Caroline / Philippe Herndon) | **Buffer activo** | Slew tipo TL071, limpieza tipo Ruetz/Shape, híbrido asimétrico LED/Si | `360 000` | Inverso, exp `2.0` | `14 800 → 560` | Definición moderna, graves controlados, recorte articulado |
| `8` | `JHS Mode` | Tercero (JHS All American / PackRat Mod) | Pasiva | Silicon abierto refinado, headroom equilibrado | `260 000` | Inverso, exp `2.05` | `14 400 → 523` | Claro en medios-bajos, respuesta equilibrada entre clásico y abierto |

---

## 3. Resultados de Verificación DSP y Catálogo

Pruebas ejecutadas sobre el código real (`src/dsp/effects/GuitarPedalDirtProcessors.ts`, `UniversalProcessorCatalog.ts`, `MasterProductCatalog.ts`, `Tascam244DspKernel`) con entrada senoidal de 330 Hz (`dist=0.65`, `filter=0.25`, `levelDb=0`, `mix=1`, 48 kHz):

| Modo | RMS | Pico | Crest | THD | H2/H1 | H3/H1 | Dyn | 80/800/3.2k | DC |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| M0 OG V1 | `0.0865` | `0.1048` | `1.21` | `19.6%` | `0.000` | `0.190` | `1.04` | `0.042/0.052/0.009` | `-4.6e-4` |
| M1 White Face V3 | `0.0972` | `0.1106` | `1.14` | `38.5%` | `0.000` | `0.331` | `1.08` | `0.041/0.062/0.068` | `-5.6e-4` |
| M2 Turbo RAT | `0.1479` | `0.1620` | `1.10` | `37.6%` | `0.000` | `0.326` | `1.32` | `0.029/0.044/0.076` | `-8.7e-4` |
| M3 BRAT | `0.1081` | `0.1240` | `1.15` | `38.3%` | `0.000` | `0.330` | `1.12` | `0.027/0.063/0.065` | `-6.2e-4` |
| M4 Dirty RAT | `0.0618` | `0.0696` | `1.13` | `38.5%` | `0.000` | `0.331` | `1.02` | `0.050/0.054/0.041` | `-3.6e-4` |
| M5 Ibanez L.A. Metal | `0.1479` | `0.1668` | `1.13` | `37.6%` | `0.019` | `0.326` | `1.41` | `0.014/0.037/0.090` | `-8.5e-4` |
| M6 Landgraff Mo'D | `0.1163` | `0.1320` | `1.13` | `38.4%` | `0.033` | `0.330` | `1.20` | `0.029/0.048/0.052` | `-6.9e-4` |
| M7 Wave Cannon V1 | `0.1282` | `0.1456` | `1.14` | `38.3%` | `0.023` | `0.329` | `1.17` | `0.031/0.064/0.068` | `-7.5e-4` |
| M8 JHS Mode | `0.1112` | `0.1250` | `1.12` | `38.3%` | `0.000` | `0.330` | `1.12` | `0.033/0.057/0.066` | `-6.5e-4` |

### Hallazgos numéricos clave
- **Equivalencia eléctrica OG V1 vs. White Face V3 a corte igualado:** `OG V1 @ filter=0.75` → `RMS=0.0949, H3/H1=0.331` frente a `White Face V3 @ filter=0.25` → `RMS=0.0972, H3/H1=0.331` (misma base sonora con dirección de perilla invertida).
- **Diferenciación por pares:** los 36 pares entre los 9 modos son distintos; el par más cercano es `M6 vs M8` (`NRMS = 8.1%`).
- **Respuesta 3.2 kHz en extremos `[0, 1]`:**
  - `M0 ASC`: `0.0018 @0` → `0.0843 @1`
  - `M1 REV`: `0.0863 @0` → `0.0018 @1`
  - `M4 REV`: `0.0544 @0` → `0.0009 @1`
  - `M5 REV`: `0.1298 @0` → `0.0052 @1`
- **Inmunidad a parámetros legacy en sesiones antiguas:** salida bit-a-bit idéntica en `UniversalDspProcessorInstance` al pasar `{ capMod: 2, opAmp: 1, ruetz: 1 }`.
- **Conmutación sin clics:** salto máximo muestra-a-muestra en cambios en vivo `OG V1 ↔ White Face V3 @ filter=0` y `White Face V3 ↔ L.A. Metal` = `0.06378`.
- **Estabilidad y paridad:** mono/estéreo, extremos de parámetros, invariancia de tamaño de bloque `[16..512]` en `Tascam244DspKernel` y determinismo verificados sin `NaN`/`Infinity`.
- **Regresión de procesadores pares:** humo verificado en `line-transformer`, `case-reel-tape`, `geloso-g257-tape`, `geloso-g257-tube-amp`, `boss-sd1`, `boss-ps3` y `ehx-pog`.
- **Integridad de catálogo:** 17 paquetes activos auditados, 0 errores, 0 SKUs duplicados (`pkg:case-base=45`, `pkg:case-empty=45`, `pkg:extra-fx=57`, `pkg:extra-tapes=34`, `pkg:geloso-extra-fx=2`). Derechos de Geloso y `case-reel-tape` intactos.

---

## 4. Verificación en Navegador Real (Preview) y AudioWorklet

Ejecutado en Chromium real vía Playwright contra `http://localhost:3000`:
- `proco-rat` (`JHS Pack Rat`, antes `D.I.Y. PorCo Cat`) aparece entre las 47 opciones del Insert Input de CH 1.
- Modal abierto con `data-fx-identity="proco-rat"`, insignia `JHS PACK RAT`, controles `Distortion`, `Tone (Brillo →)` / `Filter (Recorte →)`, `Volume`, `BALANCE WET / DRY` y selector `Mode` de 9 posiciones.
- **Hallazgo real corregido en Preview:** inicialmente el noveno chip del selector rotatorio mostraba el texto `"JHS Mode"` mientras los chips `1..8` mostraban índices numéricos (`FxHardwareControls.tsx` evaluaba `optLabel.length > 8` por chip y `"JHS Mode"` mide exactamente 8 caracteres). Se ajustó a `options.some((o) => o.length > 8)` para renderizar chips uniformes `1..9`, manteniendo el nombre completo en el readout superior, `title` y `aria-label`.
- Re-verificación tras reinicio del servidor dev: chips `1..9` uniformes, conmutación `Mode 0 → Tone (Brillo →)` y `Mode 8 → Filter (Recorte →)` con readout `JHS Mode`, persistencia del modo `8` al cerrar y reabrir el modal, ausencia de parámetros legacy (`Cap. Entrada`, `Op-Amp / Slew`, `Ruetz Mod`) y cero errores en consola. (Nota: posteriormente se renombró la etiqueta visible a `JHS Pack Rat` / badge `JHS PACK RAT` manteniendo el ID `proco-rat`).
- `AudioWorklet` / `OfflineAudioContext`: confirmado en Chromium (`hasWorklet: true`, compilación y render de procesador `AudioWorkletProcessor` a 48 kHz con salida `0.25`, `length: 4800`). *Limitación del entorno:* el contenedor headless carece de interfaz física de salida de audio para escucha subjetiva real y latencia hardware en vivo.

---

## 5. Clasificación de Fidelidad (`VERIFIED` / `APPROXIMATION` / `PENDING`)

| Aspecto | Estado | Detalle honesto |
|---|---|---|
| Identidad única `proco-rat` / `fx:proco-rat` / `JHS Pack Rat` | `VERIFIED` | Sin duplicados ni SKUs paralelos. |
| Disponibilidad comercial universal (`universal-included`) | `VERIFIED` | Matriz `PORCO_CAT_UNIVERSAL_COMMERCIAL_MATRIX`, `resolvePorCoCatEntitlement()`, `withUniversalIncluded()` y auditoría `PORCO_CAT_MISSING_IN_ACTIVE_PACKAGE`. Nota: `pkg:geloso-extra-fx` se preserva con 2 ítems específicos de Geloso; `resolvePorCoCatEntitlement('geloso-extra-fx')` devuelve `entitled: true`. |
| 9 modos diferenciados eléctricamente y sonoramente | `VERIFIED` | 36/36 pares distintos; par más cercano `M6 vs M8` (`NRMS=8.1%`). |
| Orientación `Tone` ascendente (OG V1) vs `Filter` inverso (Modos 1–8) | `VERIFIED` | Medido en Hz y en respuesta a 3.2 kHz, y reflejado en la etiqueta dinámica de UI. |
| Topologías oficiales ProCo (OG V1, White Face V3, Turbo LED, BRAT buffer+híbrido, Dirty Ge) | `APPROXIMATION` (base topológica real) | Diferencias estructurales documentadas reproducidas en DSP conductual; sin modelado SPICE transistor-a-transistor de componentes parasitarios exactos de unidad individual. |
| Topología Ibanez L.A. Metal (buffer + op-amp rail sin diodos + JFET half-wave) | `APPROXIMATION` (base topológica real) | Reproducida la ausencia de diodos de recorte en la etapa principal y la respuesta más rápida/agresiva. |
| Mods de terceros (Landgraff Mo'D, Caroline Wave Cannon V1, JHS Mode) | `APPROXIMATION` | Modelos conductuales transparentes basados en diferencias documentadas de filtrado, asimetría, slew y headroom; no se reclaman valores propietarios no verificados. |
| UI en Chromium real + uniformidad `1..9` + persistencia en sesión | `VERIFIED` | Probado tras `restart_dev_server` con cero errores de consola. |
| Compilación (`compile_applet`) y tipos (`lint_applet`) | `VERIFIED` | Ambos exitosos sin errores. |
| Prueba de escucha subjetiva A/B frente a hardware físico JHS PackRat | `PENDING` | No ejecutable en entorno headless sin hardware de audio ni unidades físicas. |
| Carga del `tascam-244-processor` con audio físico en tiempo real en navegador con hardware | `PENDING` | Confirmado `AudioWorklet` + `OfflineAudioContext` en Chromium; el disparo de audio físico real queda pendiente de validación en estación de usuario. |

---

## 6. Disponibilidad Comercial Universal

- **Constantes y resolvers (`src/catalog/CommercialEntitlements.ts`):**
  - `PORCO_CAT_RUNTIME_TYPE_ID = 'proco-rat'`
  - `PORCO_CAT_CATALOG_ID = 'fx:proco-rat'`
  - `PORCO_CAT_UNIVERSAL_COMMERCIAL_MATRIX` (modelos individuales, paquetes de modelos, `C.A.S.E. BASE`, `C.A.S.E. FULL FULL` y cualquier otra modalidad comercial).
  - `resolvePorCoCatEntitlement()` e `isPorCoCatEntitledInModality()` retornan siempre `entitled: true` y `commercialAvailability: 'included'`.
- **Catálogo maestro (`src/catalog/MasterProductCatalog.ts`):**
  - `fx:proco-rat` marcado como `commercialDistribution: 'universal-included'` y `commercialModel: 'bundled-core'`.
  - Helper `withUniversalIncluded()` aplicado a todos los `standalonePackages`, `pkg:case-base`, `pkg:case-full-full`, `pkg:extra-fx`, `pkg:extra-tapes`, `pkg:pre-eq-exchange-pack` y `pkg:universal-modules-pack`.
  - Los derechos de Geloso (`pkg:geloso-extra-fx`) y `case-reel-tape` no fueron alterados.
