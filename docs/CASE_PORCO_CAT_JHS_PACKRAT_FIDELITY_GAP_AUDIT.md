# C.A.S.E. — JHS PACK RAT (`fx:proco-rat`)
## Auditoría de Fidelidad Respecto del Pedal Físico JHS PackRat
### ETAPA 1 — READ-ONLY (Sin Modificaciones de Código)

> **Estado del documento:** Auditoría técnica diagnóstica (`READ-ONLY`). **No se modificó ningún archivo de código fuente, DSP, interfaz, catálogo ni documentación previa.**  
> **Nombre provisional de trabajo:** **JHS PACK RAT** *(nombre temporal para referencia técnica; **NO es el nombre comercial definitivo** de C.A.S.E., que se definirá más adelante)*.  
> **Producto existente auditado:** `fx:proco-rat` (`runtimeTypeId: 'proco-rat'`, anteriormente denominado `D.I.Y. PorCo Cat`, implementación en `ProCoRatDsp`). Sin duplicados, sin cambio de ID y manteniendo su disponibilidad comercial **`universal-included`**.

---

## 1. Fuentes de Referencia y Nivel de Evidencia

| Fuente | Tipo | Qué aporta | Limitación / alcance |
|---|---|---|---|
| **JHS Pedals — PackRat product page** (`jhspedals.info/products/packrat`) | Documentación oficial | Historia de los RAT, 9 modos, arquitectura analógica de 261 componentes y 40 interruptores, aclaraciones de OG/V2/White Face/BRAT/Turbo/Dirty/LA/Landgraff/Caroline/JHS. | No publica esquema completo ni tabla de orientación `Filter` para los 9 modos ni valores exactos de mods de terceros. |
| **Manual oficial JHS PackRat** (`JHS_PACKRAT_Manual_EN.pdf`) | Documentación oficial | 4 controles (`Volume`, `Filter`, `Distortion`, `Mode`), confirmación expresa de que `Filter` cambia de sentido según el modo (*«some modes get brighter as you turn this clockwise and some are reversed»*), alimentación 9 V DC centro negativo, 100 mA, true bypass. | No incluye curvas medidas ni valores de potenciómetros. |
| **JHS Show — *History of the ProCo RAT*** (`youtu.be/QfwpClT_26E`) | Explicación histórica del diseñador | Aclara equivalencias reales (V1≈V2 salvo Tone/Filter; White Face V3 = Big Box V2 = Black Face = RAT2; BRAT = Roadkill). | No aporta mediciones de laboratorio ni esquemas detallados. |
| **Bonedo — *JHS PackRat Test*** (`bonedo.de/artikel/jhs-packrat-test/`, 16/10/2022) | Prueba independiente con muestras | Observaciones tonales, diferencias de volumen entre modos (BRAT *deutlich leiser*; Turbo/LA/Landgraff/Caroline/JHS más fuertes), ajustes en reloj de las muestras y observación de orientación `Filter`. | Prueba perceptiva independiente; **no** es captura DI de laboratorio ni especificación eléctrica oficial de JHS. |
| **Sweetwater demo / *No Talking*** (`PO1roFRpByY`) | Referencia audiovisual | Comparación perceptual de los 9 modos y comparación con ajustes iguales. | Audio de video comprimido/microfoneado; no permite extraer THD/FR de laboratorio. |
| **ElectroSmash — ProCo RAT Analysis** (`electrosmash.mas-effects.com/proco-rat`) | Análisis electrónico secundario (circuito clásico) | `LM308` + `30 pF`, slew `~0.3 V/µs`, red de ganancia `Gv = 1 + Rdist/(47Ω‖560Ω)` con polos `47Ω/2.2µF (~1540 Hz)` y `560Ω/4.7µF (~60 Hz)`, `A100k` log, clipping `1N914`, filtro RC de 1.º orden `1.5k + 100k + 3.3nF` (`475 Hz .. ~32.1 kHz`), follower JFET `2N5458`. | Describe el RAT clásico base; **no** cubre las 8 variantes restantes. |
| **Esquemas complementarios** (`dirk-hendrik.com/proco_rat.pdf`, `generalguitargadgets.com/pdf/ggg_rat_sc.pdf`) | Ingeniería inversa de terceros | Contraste del circuito clásico RAT. | No sustituyen las unidades medidas por JHS. |
| **Informe externo adjunto** (`Paste_December_19__2026_-_3_19PM_734d2494`) | Síntesis de investigación previa | Recopila fuentes, cronología, tabla de ajustes y orientación `Filter` reportada por Bonedo. | Contrasta y señala explícitamente la falta de esquemas públicos para Landgraff, Wave Cannon V1 PackRat y JHS Mode. |

> **Nota sobre verificación cruzada:** Al contrastar la orientación de `Filter` entre el informe adjunto y búsquedas independientes en web, existe consenso claro en `OG V1` (CW = más brillante) y `White Face / Turbo / Dirty / LA / JHS` (CCW = más brillante), mientras que **BRAT (`Mode 3`), Landgraff (`Mode 6`) y Caroline (`Mode 7`) presentan discrepancia documental entre fuentes secundarias** (Bonedo reporta CW = más brillante en PackRat; algunas fuentes secundarias describen BRAT con Filter inverso). **Queda clasificado como `NOT_VERIFIED_EXTERNALLY` hasta contraste directo con el pedal físico o audio A/B controlado.**

---

## 2. Inspección del Código Existente (Estado Real)

Archivos inspeccionados (read-only):
- `src/dsp/effects/GuitarPedalDirtProcessors.ts` (`PORCO_CAT_MODE_SPECS`, `ProCoRatDsp`, líneas 49–817).
- `src/dsp/effects/UniversalProcessorDescriptors.ts` (descriptor `'proco-rat'`, líneas 328–364).
- `src/dsp/effects/UniversalProcessorCatalog.ts` (`procoRatCfg`, líneas 675–685, 1528–1530, 1929–1931).
- `src/ui/effects/FxParameterPanel.tsx` (etiqueta dinámica de `filter`, líneas 237–246).
- `src/ui/effects/fxVisualRegistry.ts` (`proco-rat`, líneas 435–460).
- `src/catalog/CommercialEntitlements.ts` y `src/catalog/MasterProductCatalog.ts` (solo comprobación read-only de preservación de ID y disponibilidad universal).

### Arquitectura actual en `ProCoRatDsp`
```text
input
  └─> [bufferedInput ? sample + 0.012*tanh(sample/ref)*ref : passiveIn LPF]
  └─> hpPre (HPF) -> fatBody (Peaking) -> ruetzShelf (HighShelf)     [ESTÁTICOS, independientes de dist!]
  └─> gain = (1.5 + dist * 32.0) * spec.gainScale                    [LINEAL, máx ~30.5 dB, NO A100k]
  └─> 4× OS:
        ├─> linear interp -> hard slew limiter (maxSlew = slewPerSec / (4*SR))
        ├─> clipModeStage(slew, mode)                                [rail tanh(x/4.6) + shaping por modo]
        └─> 2× cascaded 1-pole LPF (dsAlpha, fc nominal 18.5 kHz -> -3 dB real ~9.4 kHz @ 48k!)
  └─> jfetWarm = ds2 + k * tanh(ds2) * |ds2|                         [IMPAR/simétrica, genera H3 no H2]
  └─> postFilter (Biquad LPF 2.º orden, Q=0.64..0.78, fc cap 11.8..15.5 kHz)
  └─> StereoDcBlocker (15 Hz) -> trim (levelDb) -> transitionGain (coseno elevado 12 ms)
```

---

## 3. Mediciones Reales sobre `ProCoRatDsp` (48 kHz, Read-Only)

Ejecutadas directamente sobre el código actual sin modificar archivos:

### 3.1 Barrido de `Distortion` — `OG V1` (330 Hz, `amp=0.05`, `filter=0.50`, `levelDb=0`)
| `dist` | RMS | Ganancia vs in | Pico | Crest | THD | H2/H1 | H3/H1 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `0.0754` | `+6.6 dB` | `0.0928` | `1.23` | `15.1%` | `0.007` | `0.150` |
| `0.25` | `0.0895` | `+8.1 dB` | `0.1046` | `1.17` | `30.6%` | `0.008` | `0.286` |
| `0.50` | `0.0913` | `+8.2 dB` | `0.1067` | `1.17` | `33.5%` | `0.008` | `0.307` |
| `0.75` | `0.0917` | `+8.3 dB` | `0.1071` | `1.17` | `34.2%` | `0.008` | `0.312` |
| `1.00` | `0.0919` | `+8.3 dB` | `0.1073` | `1.17` | `34.5%` | `0.008` | `0.314` |

**Hallazgo crítico:** El **75% superior** del recorrido de `Distortion` (`0.25 → 1.00`) apenas cambia `+0.2 dB` y `+3.9%` de THD porque la curva es **lineal**, arranca ya clippeando al `5%` (`15.1% THD`) y carece del taper logarítmico `A100k` real del RAT.

### 3.2 Respuesta frecuencial vs `Distortion` — `OG V1` (`amp=0.01`, `filter=1.0`, rel. a 1 kHz)
| `dist` | 100 Hz | 330 Hz | 1 kHz | 3 kHz |
|---:|---:|---:|---:|---:|
| `0.05` | `-4.3 dB` | `-3.3 dB` | `0.0 dB` | `+4.9 dB` |
| `0.50` | `-1.1 dB` | `-0.7 dB` | `0.0 dB` | `-0.1 dB` |
| `1.00` | `-0.4 dB` | `-0.2 dB` | `0.0 dB` | `-0.5 dB` |

*(La pequeña variación observada proviene únicamente del clipping aplanarando el espectro, NO de un polo de ganancia variable `1 + Rdist / Z_leg(f)`).*

### 3.3 Barrido de nivel de entrada (`dist=0.52`, `filter=0.38`, 330 Hz)
| Modo | `amp=0.005` | `amp=0.02` | `amp=0.08` | `amp=0.25` |
|---|---|---|---|---|
| M0 OG V1 | `RMS=0.0582 / THD=4%` | `0.0864 / 24%` | `0.0895 / 28%` | `0.0897 / 29%` |
| M2 Turbo V5 | `RMS=0.0421 / THD=2%` | `0.1154 / 15%` | `0.1435 / 34%` | `0.1475 / 38%` |
| M3 BRAT V6 | `RMS=0.0555 / THD=4%` | `0.0974 / 27%` | `0.1063 / 37%` | `0.1074 / 38%` |
| M4 Dirty V7 | `RMS=0.0554 / THD=25%` | `0.0603 / 36%` | `0.0609 / 38%` | `0.0609 / 38%` |
| M5 LA Metal | `RMS=0.0361 / THD=3%` | `0.1092 / 13%` | `0.1436 / 34%` | `0.1485 / 38%` |

*(Observación positiva: **Turbo V5** y **LA Metal** sí muestran mayor rango limpio en `0.005` que **Dirty V7**; observación negativa: **OG**, **Turbo** y **BRAT** comprimen demasiado pronto entre `0.02` y `0.08` porque `dist=0.52` ya aplica ganancia lineal excesiva).*

### 3.4 Nivel relativo a controles idénticos (`dist=0.50`, `filter=0.50`, `levelDb=0`, `amp=0.08`, 330 Hz)
| Modo | RMS | Dif. vs OG | Pico | THD | H2/H1 | H3/H1 | `fc` actual @ 0.50 |
|---|---:|---:|---:|---:|---:|---:|---:|
| M0 OG V1 | `0.0918` | `+0.00 dB` | `0.1072` | `34.3%` | `0.008` | `0.313` | `1820 Hz` (ASC) |
| M1 White Face V3 | `0.0944` | `+0.25 dB` | `0.1105` | `35.6%` | `0.008` | `0.320` | `2073 Hz` (REV) |
| M2 Turbo V5 | `0.1419` | `+3.78 dB` | `0.1644` | `32.3%` | `0.008` | `0.297` | `2073 Hz` (REV) |
| **M3 BRAT V6** | **`0.1051`** | **`+1.18 dB`** | `0.1245` | `35.1%` | `0.008` | `0.317` | `2004 Hz` (REV) |
| M4 Dirty V7 | `0.0595` | `-3.76 dB` | `0.0685` | `34.3%` | `0.008` | `0.311` | `1871 Hz` (REV) |
| M5 LA Metal | `0.1432` | `+3.86 dB` | `0.1742` | `33.3%` | `0.038` | `0.300` | `2268 Hz` (REV) |
| M6 Landgraff | `0.1122` | `+1.75 dB` | `0.1325` | `34.0%` | `0.065` | `0.303` | `2068 Hz` (REV) |
| M7 Wave Cannon V1 | `0.1247` | `+2.66 dB` | `0.1505` | `35.5%` | `0.052` | `0.314` | `2145 Hz` (REV) |
| M8 JHS Mode | `0.1076` | `+1.39 dB` | `0.1247` | `34.5%` | `0.008` | `0.313` | `2068 Hz` (REV) |

**Hallazgos críticos de nivel:**
1. **BRAT (`M3`) está `+1.18 dB` por encima de OG**, cuando la prueba independiente de Bonedo documenta que en el PackRat físico es **claramente más silencioso** (*deutlich leiser*).
2. **Turbo (`M2`)** está atenuado artificialmente con `* 0.72` (`+3.78 dB` vs OG en lugar de los ~`+8.2 dB` nominales LED/Si antes de `Volume`).
3. **Dirty (`M4`)** está amplificado artificialmente con `* 1.50` (`-3.76 dB` vs OG en lugar de los ~`-5.6 dB` nominales Ge/Si antes de `Volume`).

### 3.5 Simulación de ajustes de reloj publicados por Bonedo (`7h=0.0`, `12h=0.5`, `17h=1.0`, `amp=0.08`, 330 Hz)
| Modo | `Volume` (`levelDb`) | `Distortion` | `Filter` | `fc` resultante en DSP actual | RMS | THD |
|---|---:|---:|---:|---|---:|---:|
| M0 OG V1 | `-1.2 dB` (`14:00`) | `0.50` | `0.60` (`13:00`) | `2756 Hz` (ASC) | `0.0811` | `36.8%` |
| M1 WF V3 | `-1.2 dB` (`14:00`) | `0.30` | `0.30` (`10:00`) | `5625 Hz` (REV) | `0.0831` | `36.8%` |
| M2 Turbo V5 | `-6.0 dB` (`12:00`) | `0.70` | `0.40` (`11:00`) | `3254 Hz` (REV) | `0.0727` | `35.5%` |
| M3 BRAT V6 | `+1.2 dB` (`15:00`) | `0.70` | `0.70` (`14:00`) | **`1068 Hz` (REV)** | `0.1174` | `26.7%` |
| M4 Dirty V7 | `+1.2 dB` (`15:00`) | `1.00` | `0.70` (`14:00`) | `896 Hz` (REV) | `0.0641` | `21.1%` |
| M5 LA Metal | `+1.2 dB` (`15:00`) | `0.20` | `0.80` (`15:00`) | `980 Hz` (REV) | `0.1493` | `18.1%` |
| M6 Landgraff | `+1.2 dB` (`15:00`) | `0.40` | `0.30` (`10:00`) | **`5416 Hz` (REV)** | `0.1308` | `36.0%` |
| **M7 Wave Cannon V1** | `-1.2 dB` (`14:00`) | `0.50` | **`1.00` (Máx)** | **`560 Hz` (REV!)** | `0.0976` | **`11.1%`** |
| M8 JHS Mode | `-8.4 dB` (`11:00`) | `0.40` | `0.40` (`11:00`) | `3161 Hz` (REV) | `0.0412` | `35.8%` |

*(Señal reveladora: en **Wave Cannon V1 (`M7`)**, el ajuste `Filter = Máximo` usado en la demo de Bonedo colapsa en nuestro DSP a **`560 Hz` y `11.1% THD`** por asumir sentido inverso. Esto refuerza la urgencia de verificar la orientación real de `M3`, `M6` y `M7` contra el hardware).*

### 3.6 Slew-rate y filtro anti-imaging (`3.2 kHz`, `amp=0.08`, `dist=1.0`, `filter` abierto)
- `OG V1` (`108 000 / 192 000 = 0.5625` / submuestra): `RMS=0.0835`, `THD=26.0%`, `H3/H1=0.183`.
- `LA Metal` (`480 000 / 192 000 = 2.5000` / submuestra): `RMS=0.1347`, `THD=25.3%`, `H3/H1=0.241`.
- **Filtro anti-imaging `dsAlpha`:** dos polos de 1.º orden en cascada con `fc=18.5 kHz` a 192 kHz producen un **`-3 dB` efectivo cercano a `~9.4 kHz`**, atenuando agudos en todos los modos incluso con `Filter` completamente abierto.

---

## 4. Evaluación Detallada de los 9 Modos (Matriz de Fidelidad)

### 4.1 Tabla general de fidelidad por modo

| Modo | Área | Referencia física | Implementación actual (`ProCoRatDsp`) | Diferencia concreta | Estado |
|---|---|---|---|---|---|
| **1. OG V1** | Topología / op-amp / Filter / ganancia | LM308 + 30 pF (`~0.3 V/µs`), red `47Ω/2.2µF + 560Ω/4.7µF` dependiente de `dist` (`A100k`, máx ~67 dB), Si `1N914`, `Tone` CW-brillante, RC 1.º orden (`475 Hz..32 kHz`), JFET `2N5458` | Red pre-gain estática, `gain` lineal (`1.5..33.5×`, ~30.5 dB), slew 4× activo, Si `0.65` (`*1.18`), `Tone` CW-brillante (`exp=2.0`), Biquad 2.º orden cap `13.5 kHz` + `dsAlpha` (~9.4 kHz), `jfetWarm` impar | **Alta brecha en taper `Distortion`, falta de polos acoplados a `dist`, orden de `postFilter` (2.º vs 1.º) y caída prematura de `dsAlpha`.** Orientación `Tone` correcta. | `APPROXIMATION` |
| **2. White Face V3** | Equivalencia con OG / Filter | JHS aclara que es eléctricamente idéntico a V2/Black Face/RAT2; cambia orientación/taper del `Filter` (CCW-brillante) | Comparte arquitectura con leves cambios numéricos (`hp 71 vs 68 Hz`, `body 890 vs 850 Hz`, `thresh 0.67 vs 0.65`, `slew 112k vs 108k`, `exp 2.2 vs 2.0`), `Filter` inverso | Cumple el concepto (mismo circuito, giro inverso), pero arrastra las mismas brechas de `dist`/`dsAlpha`/Biquad y añade micro-diferencias no documentadas (`±0.25 dB`). | `APPROXIMATION` |
| **3. Turbo V5** | Clipping LED / headroom / salida | LEDs rojos (~1.6–1.9 V `Vf`), mayor margen limpio y **más salida nominal** (~+8 dB sobre Si antes de `Volume`), `Filter` inverso | LED `thresh=1.68`, pero atenuado con `* 0.72` (solo `+3.78 dB` vs OG), `dist` lineal que comprime pronto | Subestima el salto real de salida LED/Si; el rango limpio de overdrive bajo está acortado por el taper lineal de `dist`. | `APPROXIMATION` |
| **4. BRAT V6** | Buffer / soft+hard clip / nivel / Filter | Buffer de entrada, soft clip en op-amp + hard clip adicional, cambios de caps, **salida considerablemente menor que OG** (Bonedo), discrepancia en sentido `Filter` (Bonedo CW vs otras fuentes CCW) | `bufferedInput=true`, doble clipping (`softMixed` + `hardClipped` `0.78`), **`+1.18 dB` MÁS fuerte que OG**, `Filter` inverso fijo | **Inversión crítica de nivel** (más fuerte que OG en lugar de más bajo) y **orientación `Filter` sin verificar externamente** entre fuentes. | `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY` |
| **5. Dirty V7** | Germanio / saturación / salida / Filter | Diodos de germanio simétricos (`Vf` bajo), compresión/fuzz temprano, caps distintos, `Filter` inverso | `thresh=0.34`, `* 1.50` (`-3.76 dB` vs OG), `body 430 Hz`, `slew 94k`, `Filter` inverso (`410..11800 Hz`) | Diferencia de nivel real Ge/Si ligeramente suavizada por `* 1.50`; hereda `dist` lineal y `dsAlpha` ~9.4 kHz. | `APPROXIMATION` |
| **6. LA Metal (LM7)** | Sin diodos / op-amp rail / salida | Buffer transistor, sin diodos en etapa principal, distorsión por rieles de op-amp, salida alta, medios pronunciados, `Filter` inverso | `bufferedInput=true`, sin diodos (`opAmpRail=2.75`, `*0.58`), `fetAsym` en salida (`H2=0.038`), `slew 480k`, `+3.86 dB` vs OG, `body 1750 Hz +3.2 dB` | Concepto topológico bien encaminado; falta verificar forma exacta de saturación de riel real (`LM7`), ganancia/taper de `dist` y pérdida HF de `dsAlpha`. | `APPROXIMATION` |
| **7. Landgraff MO'D** | Topología / clipping / nivel / Filter | Derivado boutique punto a punto; **sin esquema completo público verificado** del ejemplar JHS. Bonedo: más volumen, medios equilibrados, CW-brillante | Pasivo, `posThresh=0.92 / negThresh=1.38` (`H2=0.065`), `+1.75 dB` vs OG, `Filter` inverso | Aproximación conductual honesta. **Orientación `Filter` potencialmente invertida** respecto de Bonedo. Sin esquema público completo. | `NOT_VERIFIED_EXTERNALLY` |
| **8. Caroline Wave Cannon V1** | Topología / adaptación PackRat / Filter | Adaptado por Philippe Herndon para PackRat; **no idéntico garantizado al V1 comercial**, valores exactos no públicos. Bonedo: menos ganancia percibida, medios equilibrados, CW-brillante | Buffer activo, `slew 360k`, asimétrico `0.74/1.56` (`H2=0.052`), `+2.66 dB` vs OG, `Filter` inverso (`560 Hz` @ máx!) | **Fallo funcional fuerte** bajo el ajuste `Filter=Máx` de Bonedo (`560 Hz` / `11.1% THD`). Falta documentación exacta de la adaptación PackRat. | `NOT_VERIFIED_EXTERNALLY` |
| **9. JHS Mode** | Mod All American / PackRat / nivel | Mod sobre Small Box RAT (2007–2018); más fuerte, grande y con medios-agudos claros; esquema completo no público; CCW-brillante (Bonedo) | Pasivo, `thresh=0.96`, `*0.94` (`+1.39 dB` vs OG), `slew 260k`, `body 1320 Hz`, `Filter` inverso | Orientación coherente con Bonedo; esquema exacto y magnitud real de salida no verificables sin unidad física. | `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY` |

### 4.2 Controles (PackRat físico vs. C.A.S.E.)

| Control | PackRat físico | C.A.S.E. actual | Diferencia / evaluación | Estado |
|---|---|---|---|---|
| **MODE** | Selector rotatorio analógico de 9 vías (conmutación real de componentes) | `version` (`0..8`), selector rotatorio `1..9` con fade coseno elevado de 12 ms | UX excelente, sin clics; el cambio físico es instantáneo (el fade 12 ms es mejora benigna de estabilidad DSP). | `VERIFIED` |
| **DISTORTION** | Potenciómetro log `A100k` sobre red `Gv(f) = 1 + Rdist / Z_leg(f)` (hasta ~67 dB) | Lineal `1.5 + dist * 32.0` (`~30.5 dB` máx), sin acoplamiento frecuencial con `dist` | **Defecto técnico de mayor impacto:** 75% superior casi plano (`+0.2 dB` de `0.25` a `1.0`). | `APPROXIMATION` (requiere corrección) |
| **FILTER** | RC pasivo de 1.º orden (`-6 dB/oct`, `1.5k + 100k + 3.3nF` → `475 Hz .. 32.1 kHz`); orientación y taper variables por modo | Biquad 2.º orden (`-12 dB/oct`, `Q=0.64..0.78`, cap `11.8..15.5 kHz`); solo `M0` ascendente, `M1–M8` inverso | **Defecto técnico + documental:** pendiente 2× más pronunciada, tope agudo recortado, y `M3/M6/M7` discrepan con Bonedo. | `NOT_VERIFIED_EXTERNALLY` |
| **VOLUME** | Control de salida analógico pasivo (preserva diferencias nativas de volumen entre modos) | Trim post-bloque `-18 .. +6 dB` (`default -2 dB`) + escalados manuales `clip*k` | Permite compensar, pero los multiplicadores (`Turbo *0.72`, `Dirty *1.50`, `BRAT *1.14`) **distorsionan las diferencias reales de nivel entre modos**. | `APPROXIMATION` (requiere corrección) |
| **Mezcla (`mix`)** | **No existe** en el PackRat físico | Control host C.A.S.E. (`0..1`, default `1.0`) | No altera el modo puro cuando permanece en `100% WET`; mantener separado como utilidad host. | `NOT_APPLICABLE` (utilidad host) |
| **Estéreo dual-mono** | **No existe** (pedal mono I/O) | Dual-mono (`isLeft`/`isRight`) | Capacidad del host C.A.S.E.; no degrada el modo mono. | `NOT_APPLICABLE` (utilidad host) |

---

## 5. Lo que Ya Está Bien y NO Debe Modificarse

1. **Identidad única y catálogo:** `proco-rat` / `fx:proco-rat`, sin duplicados y con disponibilidad comercial **`universal-included`**.
2. **Transición sin clics entre modos:** envolvente coseno elevado de 12 ms con cero asignaciones (`stepModeTransitionEnvelope`).
3. **Aislamiento de parámetros legacy:** `UniversalProcessorCatalog.ts` ignora `capMod`, `opAmp` y `ruetz` de sesiones antiguas para no contaminar el circuito del modo activo.
4. **Estructura de 4+1 controles y selector `1..9`:** `Mode`, `Distortion`, `Filter` (con etiqueta dinámica por modo), `Volume` + `BALANCE WET / DRY` separado.
5. **Infraestructura de oversampling 4× y compatibilidad mono/estéreo/RT/offline:** base sólida (solo mejorar el filtro anti-imaging, no eliminar el 4× OS).
6. **Diferenciación conceptual de topologías:** separación `passiveIn` vs `bufferedInput`, doble etapa `soft+hard` en BRAT y ausencia de diodos en LA Metal (el problema no es la idea sino la calibración física).

---

## 6. Lo que Necesita Corrección vs. Limitaciones Documentales

### Defectos técnicos reales en código (corregibles sin hardware)
1. **P1 — Taper y modelo de ganancia de `Distortion`:** reemplazar ganancia lineal `1.5 + dist * 32.0` por ley audio/log (`A100k`) con red de realimentación dependiente de frecuencia (`47Ω/2.2µF` + `560Ω/4.7µF` en OG/WF/Turbo/Dirty, y variantes por modo).
2. **P2 — Filtro anti-imaging 4× (`dsAlpha`):** reemplazar los dos polos en cascada (`-3 dB ~9.4 kHz @ 48k`) por un filtro de orden superior/FIR o Butterworth de fase limpia con banda pasante plana hasta `~18–20 kHz`.
3. **P3 — Orden y rango del control `Filter`:** usar filtro RC de 1.º orden (`-6 dB/oct`, rango completo `475 Hz .. ~30 kHz` acotado solo por Nyquist/OS) en lugar de Biquad 2.º orden cap `11.8–15.5 kHz`.
4. **P4 — Calibración de niveles nativos entre modos (sin auto-normalización):** eliminar/recalibrar los escalados artificiales (`BRAT` debe quedar más bajo que `OG`; `Turbo` más alto; `Dirty` más bajo), conservando diferencias reales.
5. **P5 — Simulación del follower JFET `2N5458`:** reemplazar `ds2 + k*tanh(ds2)*|ds2|` (impar/H3) por asimetría real de fuente común / follower que modele armónicos pares (`H2`) sutiles y respuesta bajo carga.
6. **P6 — Calibración del modelo `LM308` / op-amps:** alinear `slewPerSec` y ancho de banda de lazo abierto a las unidades reales de ganancia/tensión (y acoplar el lazo de clipping con la etapa de ganancia cuando sea viable en 4× OS).

### Limitaciones documentales / externas (no resolubles solo con código)
1. **Orientación definitiva de `Filter` en `M3 (BRAT)`, `M6 (Landgraff)` y `M7 (Wave Cannon V1)`:** discrepancia entre Bonedo y fuentes secundarias; requiere verificación contra unidad física o captura audiovisual controlada del PackRat.
2. **Esquemas exactos de `M6 (Landgraff MO'D)`, `M7 (Wave Cannon V1 adaptación PackRat)` y `M8 (JHS Mode)`:** no hay documentación pública completa componente por componente.
3. **Comparación A/B con señal DI idéntica:** no se dispone en este entorno de capturas DI del PackRat físico ni de salida de audio física para escucha subjetiva.

---

## 7. Protocolo Reproducible de Validación (Cuando Existan Referencias DI)

1. **Misma señal DI** (48 kHz, 24-bit): acordes abiertos, palm muting, notas sostenidas, barrido dinámico (`-36 dBFS` a `-6 dBFS`) y pulso de transitorio.
2. **Comparación A (sin normalizar):** idénticas posiciones de reloj (`Volume`, `Distortion`, `Filter`, `Mode`) para medir diferencias reales de nivel entre los 9 modos.
3. **Comparación B (nivelada):** igualar LUFS/RMS únicamente para comparar balance tonal, picos armónicos y cola de recorte.
4. **Comparación C (dinámica y transitorios):** medir umbral de inicio de saturación, factor de cresta, compresión envolvente, H2/H3/H4/H5, THD y suelo de ruido.
5. **Mismo amplificador / IR** (solo para escucha perceptiva; nunca sustituir la medición DI directa).

---

## 8. Plan de Remediación Ordenado por Impacto (Para Etapa 2)

| Prioridad | Acción concreta | Impacto | Riesgo |
|---:|---|---|---|
| **1** | Rehacer la red de ganancia `Distortion` (`A100k` log + polos `47Ω/2.2µF` y `560Ω/4.7µF` dentro del lazo de ganancia) | **Muy alto** | Medio |
| **2** | Reemplazar `dsAlpha` (`-3 dB ~9.4 kHz`) por anti-imaging que preserve agudos hasta `~18–20 kHz` | **Alto** | Bajo |
| **3** | Cambiar `postFilter` de Biquad 2.º orden cap `11.8–15.5 kHz` a RC 1.º orden (`-6 dB/oct`) con taper por modo | **Alto** | Bajo |
| **4** | Verificar externamente y corregir la orientación `Filter` de `M3 (BRAT)`, `M6 (Landgraff)` y `M7 (Wave Cannon V1)` (y sincronizar la etiqueta dinámica `Tone`/`Filter` en `FxParameterPanel.tsx`) | **Alto** | Bajo |
| **5** | Recalibrar niveles relativos entre modos sin auto-normalización (especialmente `BRAT < OG`, `Turbo > OG`, `Dirty < OG`) | **Medio-Alto** | Bajo |
| **6** | Corregir `jfetWarm` a asimetría real H2 y refinar respuesta `LM308` / `OP07` / `TL071` / `JRC5534` | **Medio** | Bajo |
| **7** | Refinar `Landgraff`, `Wave Cannon V1` y `JHS Mode` usando solo referencias documentadas + validación auditiva cuando haya muestras DI | **Medio** | Bajo (limitado por documentación) |
| **8** | Re-ejecutar suite completa (barridos de `dist`, nivel de entrada, Bonedo clock settings, `BRAT < OG`, RT/offline AudioWorklet y Preview) | **Obligatorio** | Ninguno |

---

## 9. Declaración de Cumplimiento READ-ONLY
- No se modificó ningún archivo en `src/` ni en `docs/` existentes.
- No se alteró el ID técnico `fx:proco-rat` ni la disponibilidad comercial universal.
- No se instalaron dependencias ni se fabricaron mediciones A/B contra hardware físico.

---

# ETAPA 2 — REMEDIACIÓN SELECTIVA DE FIDELIDAD DSP

> **Estado:** Remediación interna implementada y verificada cuantitativamente en entorno Node/TypeScript (build + lint + suites de integridad/paridad).  
> **Identidad preservada:** `fx:proco-rat` / `runtimeTypeId: 'proco-rat'`, `commercialDistribution: 'universal-included'`, nombre provisional de trabajo **JHS PACK RAT**, sin duplicados ni dependencias externas añadidas.  
> **Alcance preservado:** Se mantuvieron intactos el selector de 9 modos con fade coseno elevado de 12 ms sin asignaciones RT, el aislamiento de parámetros legacy (`capMod`, `opAmp`, `ruetz`), la estructura 4+1 controles (`Mode`, `Distortion`, `Filter`, `Volume` + `BALANCE WET / DRY`), los chips 1–9, oversampling base 4×, separación `passiveIn`/`bufferedInput` y la arquitectura de L.A. Metal sin diodos principales.

## 10. Archivos Modificados en Etapa 2

1. `src/dsp/effects/GuitarPedalDirtProcessors.ts` — Remediación selectiva exclusiva de `PORCO_CAT_MODE_SPECS` y `ProCoRatDsp` + clases privadas (`OnePoleRcLowpass`, `OnePoleRcHighpass`, `AntiAliasCheby2`, `PROCO_RAT_FILTER_ASCENDING_BY_MODE`). Ningún otro pedal fue modificado.
2. `src/ui/effects/fxVisualRegistry.ts` — Exportación pura `PROCO_RAT_UI_FILTER_ASCENDING_BY_MODE` / `isProCoRatFilterAscendingUi(mode)` sincronizada con la tabla DSP.
3. `src/ui/effects/FxParameterPanel.tsx` — La etiqueta dinámica `Tone (Brillo →)` / `Filter (Recorte →)` consume `isProCoRatFilterAscendingUi(activeRatMode)` en lugar de `activeRatMode === 0`.
4. `src/tests/dsp/UniversalProcessorLibrary.test.ts` — Pruebas cuantitativas permanentes de Etapa 2 para `fx:proco-rat`.
5. `docs/CASE_PORCO_CAT_JHS_PACKRAT_FIDELITY_GAP_AUDIT.md` — Registro histórico preservado de Etapa 1 + esta sección de remediación de Etapa 2.

## 11. Resumen Técnico de Cambios DSP por Componente

| Componente | Problema de Etapa 1 | Remediación de Etapa 2 | Estado de evidencia |
|---|---|---|---|
| **Distortion (`A100k` + red dual RC)** | Ganancia lineal `1.5 + dist * 32.0` (15% THD al 5%, +0.2 dB en 0.25–1.00) + estantes estáticos. | Potenciómetro logarítmico `mapAudioPotA100k` (~12% @ 50%) acoplado en 4× OS a `Gv(s) = 1 + R_dist * (Y1(s) + Y2(s))` con `OnePoleRcHighpass` (`47Ω/2.2µF` y `560Ω/4.7µF` en modos RAT; red distinta en `M5 LA Metal`, valores adaptados en `M3`/`M7`). Ruetz mod desplaza físicamente `R1: 47Ω → 1kΩ`. | `APPROXIMATION` (fórmula clásica RAT `VERIFIED`; variantes de mods `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY`). |
| **Oversampling 4× y anti-imaging (`dsAlpha`)** | Dos polos 1.º orden (`-3 dB ~9.4 kHz @ 48k`) + interpolación lineal (caída `sinc²` e IMD `48k - f`). | `AntiAliasCheby2` privado (Chebyshev Tipo II de 12.º orden, 6 biquads `Float64`, `stopAtten = 56 dB`, `stopFreq = 0.505 * SR`), usado tanto en upsampling zero-stuffed 4× como en decimación. Cero latencia algorítmica de framing, cero asignaciones RT, sin tocar filtros compartidos. | `VERIFIED` (medido a 44.1 / 48 / 88.2 / 96 kHz). |
| **Post-Filter (`-6 dB/oct`)** | Biquad 2.º orden (`-12 dB/oct`), tope artificial `11.8–15.5 kHz`. | `OnePoleRcLowpass` bilinear/TPT de 1.er orden (`-6 dB/oct`) ejecutado a 4× SR con redes `1.5 kΩ + 100 kΩ + C` (`3.3 nF` en M0/M1/M2 → `475 Hz .. 32.15 kHz`). | `VERIFIED` (red clásica RAT y pendiente medida). |
| **Orientación `Filter`/`Tone` por modo** | Solo M0 ascendente; M1–M8 inversos (discrepancia en M3, M6, M7 y colapso en M7@max). | Tabla explícita única `PROCO_RAT_FILTER_ASCENDING_BY_MODE` sincronizada con UI (`FxParameterPanel.tsx`). M0, M3, M6, M7: CW (`Tone (Brillo →)`); M1, M2, M4, M5, M8: CCW (`Filter (Recorte →)`). | M0/M1/M2/M4/M5: `VERIFIED` (consenso). M3/M6/M7: `NOT_VERIFIED_EXTERNALLY` (provisional Bonedo). M8: `APPROXIMATION`. |
| **Calibración de niveles nativos** | Escalados arbitrarios (`Turbo *0.72`, `Dirty *1.50`, `BRAT *1.14`) invertían `BRAT > OG` y comprimían `Turbo`/`Dirty`. | Eliminados normalizadores arbitrarios. Factor físico compartido `RAT_INPUT_VOLT_SCALE = 0.30` y `RAT_POST_CLIP_TO_INTERNAL = 0.145`. Relaciones naturales restauradas sin auto-normalización: `Turbo > OG`, `WF ≈ OG`, `BRAT < OG`, `Dirty < OG`. | Si/LED/Ge: `VERIFIED` (Vf relativos). Magnitud exacta de `BRAT` y mods boutique: `APPROXIMATION`. |
| **JFET `2N5458` (`jfetWarm`)** | `tanh(x)*|x|` impar (generaba `H3`, `H2 = 0.000`). | Modelo cuadrático simplificado `safeX - k2 * safeX^2` (`safeX` acotado a `[-3.2, 3.2]`) seguido del capacitor de acople AC (`StereoDcBlocker` 15 Hz), generando `H2` par sutil (en baja saturación `H2 > H3`). **No es una simulación física exacta del `2N5458`.** | `APPROXIMATION` (curvatura cuadrática estimada; `k2` empírico, no modelo Spice/físico exacto). |
| **Op-amps / slew-rate** | `108k..480k` acoplados a escala no física. | Valores por modo en **V/s normalizados del modelo interno** (escala `RAT_INPUT_VOLT_SCALE = 0.30`, aplicados a `4×` OS como `maxSlewPerSubSample = slewPerSec / osRate`): `M0/M1/M2 = 180k`, `M3 = 240k`, `M4 = 160k`, `M5 = 1.2M`, `M6 = 210k`, `M7 = 900k`, `M8 = 280k` (overrides legacy: `LM308+30pF = 180k`, `LM308+100pF = 90k`, `OP07/rápido = 950k`, `TL071 = 900k`, `JRC5534 = 1.2M`). *(Nota: hoja de datos típica OP07 es ~0.3 V/µs; el override `opAmp=2` se mantiene rápido para compatibilidad con la etiqueta heredada).* | `APPROXIMATION` (unidades normalizadas del modelo, no V/µs físicos en banco). |

## 12. Comparativa Cuantitativa Antes vs. Después (48 kHz)

### 12.1 Barrido de `Distortion` — `OG V1` (330 Hz, `amp=0.05`, `filter=0.50`, `levelDb=0`)
| `dist` | RMS Antes | RMS Después | THD Antes | THD Después | Ganancia Después | H2/H1 Después | H3/H1 Después |
|---:|---:|---:|---:|---:|---:|---:|---:|
| `0.05` | `0.0754` | `0.0043` | `14.7%` | **`0.1%`** | `-18.2 dB` | `0.001` | `0.000` |
| `0.25` | `0.0895` | `0.0263` | `30.6%` | **`1.0%`** | `-2.6 dB` | `0.004` | `0.009` |
| `0.50` | `0.0912` | `0.0690` | `33.9%` | **`11.6%`** | `+5.8 dB` | `0.008` | `0.115` |
| `0.75` | `0.0916` | `0.0850` | `34.7%` | **`28.1%`** | `+7.6 dB` | `0.005` | `0.257` |
| `1.00` | `0.0918` | `0.0880` | `35.1%` | **`34.1%`** | `+7.9 dB` | `0.004` | `0.292` |

*(Además, `dist=0.15` → `0.3%`, `dist=0.40` → `4.1%`, `dist=0.65` → `22.7%`, `dist=0.90` → `32.6%`. Progresión continua desde limpio/edge-of-breakup hasta saturación plena; `H2 > H3` en zona limpia gracias a la etapa JFET cuadrática).*

### 12.2 Respuesta frecuencial acoplada a `Distortion` — `OG V1` (`amp=0.005`, `filter=1.0`, rel. a 1 kHz)
| `dist` | 100 Hz | 330 Hz | 1 kHz | 3 kHz | 8 kHz |
|---:|---:|---:|---:|---:|---:|
| `0.05` | `-11.3 dB` | `-6.4 dB` | `0.0 dB` | `+3.9 dB` | `+4.4 dB` |
| `0.50` | `-14.5 dB` | `-7.3 dB` | `0.0 dB` | `+3.8 dB` | `+4.2 dB` |
| `0.75` | `-13.3 dB` | `-6.3 dB` | `0.0 dB` | `+1.8 dB` | `+1.8 dB` |
| `1.00` | `-7.6 dB` | `-2.0 dB` | `0.0 dB` | `+0.3 dB` | `+0.1 dB` |

### 12.3 Niveles nativos relativos a ajustes idénticos (sin auto-normalización, 330 Hz, `filter=0.50`, `levelDb=0`)
| Modo | Dif. vs OG Antes (`dist=0.50`) | Dif. vs OG Después (`dist=0.50, amp=0.08`) | Dif. vs OG Después (`dist=0.85, amp=0.14`) | Estado orientación Filter |
|---|---:|---:|---:|---|
| **M0 OG V1** | `+0.00 dB` | `+0.00 dB` | `+0.00 dB` | CW (`VERIFIED`) |
| **M1 White Face V3** | `+0.25 dB` | **`+0.04 dB`** | **`+0.07 dB`** | CCW (`VERIFIED`) |
| **M2 Turbo V5** | `+3.78 dB` | **`+4.65 dB`** (`THD 4.9%`) | **`+8.06 dB`** | CCW (`VERIFIED`) |
| **M3 BRAT V6** | `+1.18 dB` *(invertido)* | **`-5.49 dB`** | **`-4.75 dB`** | CW (`NOT_VERIFIED_EXTERNALLY`) |
| **M4 Dirty V7** | `-3.76 dB` | **`-4.82 dB`** | **`-5.59 dB`** | CCW (`VERIFIED`) |
| **M5 LA Metal** | `+3.86 dB` | **`+2.58 dB`** (`THD 3.6%`) | **`+11.58 dB`** | CCW (`VERIFIED`) |
| **M6 Landgraff MO'D** | `+1.75 dB` | `+1.13 dB` | `+2.89 dB` | CW (`NOT_VERIFIED_EXTERNALLY`) |
| **M7 Wave Cannon V1** | `+2.66 dB` | `+2.59 dB` | `+4.28 dB` | CW (`NOT_VERIFIED_EXTERNALLY`) |
| **M8 JHS Mode** | `+1.39 dB` | `+2.59 dB` | `+3.42 dB` | CCW (`APPROXIMATION`) |

*(Ajuste crítico de Bonedo en `M7 Wave Cannon V1` con `Filter=1.00`: antes `fc=560 Hz / 11.1% THD` por inversión errónea; después **`fc=37894 Hz (CW) / 17.7% THD`**).*

### 12.4 Anti-imaging / Banda pasante (`dist=0.05`, `amp=0.0005`, `Filter` abierto) y pendiente de `Filter`
- **Banda pasante `M3` (buffered, rel. a 1 kHz):**
  - `44.1 kHz`: `5k=+2.95`, `10k=+2.98`, `16k=+2.66`, **`18k=+1.96 dB`**
  - `48.0 kHz`: `5k=+2.95`, `10k=+2.97`, `16k=+2.64`, **`18k=+2.46 dB`**, **`19k=+2.24 dB`**, **`20k=+1.01 dB`** *(antes en M0: `18k=-36.25 dB`, `20k=-54.11 dB`)*
  - `88.2 kHz`: `5k=+2.94`, `10k=+2.92`, `18k=+2.37`, `20k=+2.19 dB`
  - `96.0 kHz`: `5k=+2.94`, `10k=+2.92`, `18k=+2.37`, `20k=+2.18 dB`
- **Banda pasante `M0` (pasivo con carga RC 1.er orden `18 kHz`, @ 48 kHz):** `10k=+4.12`, `16k=+2.29`, `18k=+0.87`, `19k=-0.33`, `20k=-2.92 dB`.
- **Pendiente aislada `postFilter` (`filter=0.0` vs `1.0`, `M0`, 48 kHz):**
  - `475 Hz = -3.01 dB`, `1k→2k = -5.37 dB/oct`, `2k→4k = -5.81 dB/oct`, `4k→8k = -5.85 dB/oct`, `8k→16k = -5.54 dB/oct` *(antes `4k→8k = -16.75 dB/oct`)*.
- **Aliasing / rechazo de imágenes (`AntiAliasCheby2`, 4× OS @ 48 kHz):**
  - Respuesta medida del filtro: `1 kHz = 0.00 dB`, `18 kHz = -0.01 dB`, `20 kHz = -0.65 dB`, `24 kHz = -46.60 dB`, `35.2 kHz = -61.62 dB`, `45.3 kHz = -57.53 dB`.
  - Con señal real no lineal: `5031 Hz (dist=0.50, amp=0.05)` → `TotalAlias = -57.8 dBc` (`H6 = -106.4 dBc`, `H8 = -104.6 dBc`, `H7 = -62.2 dBc`); `2971 Hz (dist=1.00, amp=0.20)` → `TotalAlias = -53.4 dBc`; `1237 Hz (dist=1.00, amp=0.20)` → `TotalAlias = -43.3 dBc`. *(Nota: en `5031 Hz dist=1.00 amp=0.20`, los armónicos ultra-altos `H37`/`H39` rebasan Nyquist de `4×` OS = `96 kHz` y pliegan en torno a `3–6 kHz` a `-31.5 dBc`; limitación inherente del factor base 4× preservado).*

### 12.5 Dinámica, transitorios y factor de cresta (`dist=0.55`, `filter=0.45`, envolvente de púa)
- `M4 Dirty V7`: `atkCrest=1.11`, `dynAtk/Sus=0.6 dB` (compresión temprana).
- `M0 OG V1` / `M1 WF V3`: `atkCrest=1.14 / 1.13`, `dynAtk/Sus=2.4 / 2.5 dB`.
- `M2 Turbo V5`: `atkCrest=1.24`, `dynAtk/Sus=7.2 dB` (mayor rango dinámico LED).
- `M5 LA Metal`: `atkCrest=1.60`, `dynAtk/Sus=11.3 dB` (sin diodos principales).
- `M6 Landgraff` / `M7 Wave Cannon V1`: `atkCrest=1.47 / 1.42`, `dynAtk/Sus=5.1 / 4.9 dB`.
- `M8 JHS Mode`: `atkCrest=1.15`, `dynAtk/Sus=4.0 dB`.

## 13. Pruebas de Integridad y Paridad Ejecutadas

- **Catálogo, entitlement y paridad UI/DSP (9 modos):** `PASS` (`fx:proco-rat`, `universal-included`, 5 parámetros: 4 físicos + `mix`).
- **Determinismo, finitud (sin NaN/Inf) y DC block** en `44.1 / 48 / 88.2 / 96 kHz × 9 modos`: `PASS`.
- **Paridad mono / estéreo dual-mono y `reset()` repetible** (`< 1e-12`): `PASS`.
- **Continuidad entre bloques y paridad RT (128 muestras) / offline (1024 / buffer completo):** `PASS` (`maxDiff = 0`).
- **Transición de modo 12 ms sin clics (`0→1→...→8→0`):** `PASS` (`maxStep = 0.02162`).
- **Barridos continuos de `Distortion` y `Filter` sin discontinuidades:** `PASS` (`maxJumpDist = 0.01008`, `maxJumpFilt = 0.01428`).
- **Aislamiento de parámetros legacy (`capMod`, `opAmp`, `ruetz`):** `PASS` (`maxDiff = 0`).
- **Aislamiento multi-instancia (Turbo + Dirty simultáneos):** `PASS` (`maxDiff = 0`).
- **Mezcla host `mix=0` (dry puro):** `PASS`.
- **Rendimiento CPU estéreo (4× OS + 2× Cheby2 + RC dual + RC 1.er orden):** `0.3508 ms / bloque de 128 muestras` (`13.15%` del presupuesto RT a 48 kHz; instancia mono ~half).
- **Build & Type-check:** `npm run build` (`vite build`) y `npm run lint` (`tsc --noEmit`) ejecutados al cierre de la etapa.

## 14. Limitaciones Externas e Incertezas Documentadas (No Resolubles Solo en Código)

1. **`NOT_VERIFIED_EXTERNALLY` — Orientación `Filter` en `M3 (BRAT)`, `M6 (Landgraff MO'D)` y `M7 (Wave Cannon V1)`:** Se adoptó provisionalmente el sentido CW (`Tone (Brillo →)`) reportado por Bonedo, pero requiere verificación contra el pedal físico o audio A/B controlado.
2. **`NOT_VERIFIED_EXTERNALLY` — Esquemas completos de `M6`, `M7` y `M8`:** No existen esquemas públicos completos verificables de las unidades exactas usadas por JHS en el PackRat; las topologías permanecen clasificadas como `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY`.
3. **`NOT_VERIFIED_EXTERNALLY` — Verificación A/B física DI y escucha subjetiva:** Sin capturas DI del PackRat físico no es posible certificar equivalencia perceptual final.
4. **Límites del entorno automatizado (sin escucha física ni runner `vitest`):** En el cierre de Etapa 2 **sí se validó el Preview real en Chromium** (`playwright-cli`, `chrome-headless-shell-1247`, `http://127.0.0.1:3000`) con `AudioWorklet` real activo (`48 kHz`), los 9 modos, controles 4+1 + `mix`, instancias simultáneas, persistencia en IndexedDB (`case_projects_v1`) y restauración visual exacta tras recargar vía `Abrir proyecto` (0 errores / 0 advertencias). Permanecen fuera de alcance del servidor Linux: **escucha subjetiva física** por monitores/auriculares y la ejecución de `vitest` (el binario no está instalado en `node_modules/.bin`).

---

# CIERRE DE ETAPA 2 — VALIDACIÓN FINAL DE IMPLEMENTACIÓN

> **Resultado de inspección de código:** **0 defectos internos reproducidos. 0 modificaciones de código, DSP, interfaz o catálogo realizadas durante este cierre.**  
> **Build y verificación estática:** Heredados de la implementación de Etapa 2 sin cambios posteriores (`vite build` y `tsc --noEmit` exitosos).

## 15. Revisión de Criterios de Etapa 2 (Evidencia Confirmada)

| Área revisada | Confirmación en código actual (`ProCoRatDsp` / UI) | Clasificación |
|---|---|---|
| **Distortion `A100k` y redes RC dependientes del control** | `mapAudioPotA100k` (`A100K_TAPER_MID = 0.12`, ~12% @ 50%) acoplado en 4× OS a `OnePoleRcHighpass` (`47Ω/2.2µF` + `560Ω/4.7µF` en modos RAT; red específica en `M5 LA Metal` con `hasDualRcFeedback: false`). | `APPROXIMATION` (fórmula clásica RAT `VERIFIED`; variantes de mods `APPROXIMATION` / `NOT_VERIFIED_EXTERNALLY`) |
| **Separación anti-imaging vs. `postFilter` tonal** | `AntiAliasCheby2` privado (12.º orden / 6 biquads `Float64`, `stopAttenDb = 56`, `stopFreqHz = min(osRate*0.45, max(2000, SR*0.505))`) en `upAntiAlias` y `antiAlias`, independiente de `OnePoleRcLowpass`. | `VERIFIED` |
| **Respuesta de 1.er orden del `postFilter`** | `OnePoleRcLowpass` TPT/ZDF de 1.er orden (`-6 dB/oct`): `475 Hz = -3.01 dB`, `2k→4k = -5.81 dB/oct`, `4k→8k = -5.85 dB/oct` @ 48 kHz. | `VERIFIED` |
| **Tabla única de orientación Filter/Tone y paridad DSP/UI** | `PROCO_RAT_FILTER_ASCENDING_BY_MODE` (`[true, false, false, true, false, false, true, true, false]`) en `GuitarPedalDirtProcessors.ts` idéntica a `PROCO_RAT_UI_FILTER_ASCENDING_BY_MODE` en `fxVisualRegistry.ts`, consumida por `FxParameterPanel.tsx`. | M0/M1/M2/M4/M5: `VERIFIED`; M3/M6/M7: `NOT_VERIFIED_EXTERNALLY` (provisional Bonedo); M8: `APPROXIMATION` |
| **Niveles nativos sin auto-normalización** | Escalas físicas compartidas `RAT_INPUT_VOLT_SCALE = 0.30` y `RAT_POST_CLIP_TO_INTERNAL = 0.145`. Relaciones confirmadas: `Turbo > OG`, `WF ≈ OG`, `BRAT < OG`, `Dirty < OG`. | Si/LED/Ge: `VERIFIED`; magnitudes exactas de mods: `APPROXIMATION` |
| **Modelo JFET y armónicos pares (`H2`)** | `applyJfetStage`: `safeX - k2 * safeX * safeX` (`safeX ∈ [-3.2, 3.2]`) + `StereoDcBlocker` (15 Hz). Produce `H2 > H3` en zona limpia. **No es simulación física exacta del `2N5458`.** | `APPROXIMATION` |
| **Slew-rate de op-amps** | Definido en `V/s normalizados del modelo interno` (`RAT_INPUT_VOLT_SCALE = 0.30`) a `4×` OS (`maxSlewPerSubSample = slewPerSec / osRate`). Valores por modo: `M0/M1/M2=180k`, `M3=240k`, `M4=160k`, `M5=1.2M`, `M6=210k`, `M7=900k`, `M8=280k`. | `APPROXIMATION` |
| **Oversampling `4×` y aliasing residual** | Base `4×` preservada. Con `5031 Hz (dist=0.50, amp=0.05)`: `-57.8 dBc`; `2971 Hz (dist=1.00, amp=0.20)`: `-53.4 dBc`; `1237 Hz (dist=1.00, amp=0.20)`: `-43.3 dBc`. **Límite residual:** en `5031 Hz dist=1.00 amp=0.20`, `H37/H39` superan Nyquist de `4×` OS (`96 kHz`) y pliegan en `3–6 kHz` a **`-31.5 dBc`**. | `VERIFIED` (medido con límite inherente 4× documentado) |
| **Continuidad, determinismo, mono/estéreo, RT/offline y aislamiento** | Suites Node/TypeScript registradas en §13 (`maxDiff = 0` en RT/offline, legacy y multi-instancia; `12 ms` `maxStep = 0.02162`). | `VERIFIED` |

## 16. Aclaración Expresa de Mediciones de Frecuencia (`A` vs. `B`)

Se separan explícitamente las dos mediciones para no confundir el filtro anti-imaging con el perfil tonal del circuito completo (`48 kHz`, `dist=0.05`, `filter=1.0`, `amp=0.0005`, rel. a `1 kHz`):

- **A. Filtro anti-imaging aislado (`AntiAliasCheby2`):**
  - Una etapa (`AA_1x`): `1 kHz = 0.00 dB`, `18 kHz = -0.01 dB`, `19 kHz = -0.08 dB`, `20 kHz = -0.65 dB`, `24 kHz = -46.60 dB`, `35.2 kHz = -61.62 dB`.
  - Doble etapa en cascada (`upAntiAlias` + `antiAlias`, `AA_2x`): `18 kHz = -0.02 dB`, `19 kHz = -0.16 dB`, `20 kHz = -1.30 dB`.
- **B. Circuito `M3 (BRAT V6)` completo (`rDist = 417.75 Ω`, `postFilter fc = 36587.3 Hz`):**

| Frecuencia | `AA_1x` | `AA_2x` | `pre(HP+PK)` | `Gv_dualRC` | `postFilter` (1.º orden) | Suma analítica | `M3` completo medido | Δ (warping bilineal) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `100 Hz` | `-0.00 dB` | `-0.00 dB` | `-3.91 dB` | `-8.90 dB` | `0.00 dB` | `-12.81 dB` | `-12.91 dB` | `-0.10 dB` |
| `330 Hz` | `-0.00 dB` | `-0.00 dB` | `-1.38 dB` | `-5.68 dB` | `0.00 dB` | `-7.06 dB` | `-7.06 dB` | `-0.01 dB` |
| `1 kHz` | `0.00 dB` | `0.00 dB` | `0.00 dB` | `0.00 dB` | `0.00 dB` | `0.00 dB` | `0.00 dB` | `0.00 dB` |
| `2 kHz` | `0.00 dB` | `0.00 dB` | `-0.89 dB` | `+2.94 dB` | `-0.01 dB` | `+2.03 dB` | `+2.04 dB` | `0.00 dB` |
| `5 kHz` | `-0.00 dB` | `-0.00 dB` | `-1.49 dB` | `+4.49 dB` | `-0.08 dB` | `+2.93 dB` | `+2.95 dB` | `+0.02 dB` |
| `10 kHz` | `-0.00 dB` | `-0.00 dB` | `-1.57 dB` | `+4.77 dB` | `-0.31 dB` | `+2.90 dB` | `+2.97 dB` | `+0.07 dB` |
| `14 kHz` | `-0.00 dB` | `-0.00 dB` | `-1.58 dB` | `+4.82 dB` | `-0.59 dB` | `+2.65 dB` | `+2.77 dB` | `+0.12 dB` |
| `16 kHz` | `-0.00 dB` | `-0.00 dB` | `-1.58 dB` | `+4.83 dB` | `-0.76 dB` | `+2.50 dB` | `+2.64 dB` | `+0.14 dB` |
| **`18 kHz`** | **`-0.01 dB`** | **`-0.02 dB`** | **`-1.58 dB`** | **`+4.84 dB`** | **`-0.94 dB`** | **`+2.30 dB`** | **`+2.46 dB`** | **`+0.16 dB`** |
| `19 kHz` | `-0.08 dB` | `-0.16 dB` | `-1.58 dB` | `+4.85 dB` | `-1.03 dB` | `+2.07 dB` | `+2.24 dB` | `+0.17 dB` |
| `20 kHz` | `-0.65 dB` | `-1.30 dB` | `-1.58 dB` | `+4.85 dB` | `-1.13 dB` | `+0.84 dB` | `+1.01 dB` | `+0.18 dB` |

**Conclusión:** El valor **`+2.46 dB @ 18 kHz` en `M3`** **no es una anomalía del filtro anti-imaging** (`AA_1x = -0.01 dB`, `AA_2x = -0.02 dB`). Proviene de la pendiente natural de realimentación **dual RC (`Gv_dualRC = +4.84 dB`)** menos el escalón de referencia `pre(HP+PK)` (`-1.58 dB`) menos la caída suave de 1.er orden del `postFilter` (`-0.94 dB` a `36.59 kHz`). No se aplicó ninguna corrección artificial.

## 17. Validación Real en Preview (Chromium) y `AudioWorklet`

Ejecutada en el servidor vivo `http://127.0.0.1:3000` mediante `playwright-cli` (`chrome-headless-shell-1247`, `1440×900`):

- **Carga del efecto y catálogo:** `JHS Pack Rat` localizado en `Matriz Avanzada → Catálogo DSP` (`Distorsión / OD / Fuzz`, 5 parámetros: Mode, Distortion, Filter, Volume, Mezcla). **`VERIFIED`**
- **Selección de los 9 modos y conmutación con etiquetas dinámicas:** Chips `1–9` verificados con estado `pressed` y etiqueta sincronizada (`0 OG V1`, `3 BRAT`, `6 Landgraff Mo'D`, `7 Wave Cannon V1` → `Tone (Brillo →)`; `1 White Face V3`, `2 Turbo RAT`, `4 Dirty RAT`, `5 Ibanez L.A. Metal`, `8 JHS Mode` → `Filter (Recorte →)`). **`VERIFIED`**
- **Controles 4+1 y `mix` host + 2 instancias simultáneas:** Insertadas simultáneamente en `CH 1` y `CH 2` (`Post-Preamplificador (Virtual)`). Modificaciones independientes comprobadas (ej. `CH 2`: `Wave Cannon V1`, `Distortion = 79%`, `Volume = -2.0 dB`, `WET 100%`; `CH 1`: `Turbo RAT`, `Distortion = 52%`, `Volume = 1.5 dB`, `WET 60%`). **`VERIFIED`**
- **`AudioWorklet` real en ejecución:** Activado con `Montar Ref. 20s` + `PLAY` con ambas instancias activas. El panel `Diagnóstico` reportó `Backend: audioworklet (running)`, `Sesión: 48kHz REF · Hardware: 48000 Hz → Motor 48000 Hz`, `tascam244Worklet.ts?worker&url` y avance real del transporte (`00:11 / 14:59`). **`VERIFIED`**
- **Persistencia y restauración exacta tras recarga (`reload`):** Al pulsar `Guardar`, la sesión se almacenó en IndexedDB (`case_projects_v1`). Tras `playwright-cli reload` dentro de la misma sesión de navegador, C.A.S.E. inicia por diseño una sesión limpia de `TEAC 144`; al abrir **`Abrir proyecto → Sesión TEAC 144 → Abrir`**, `In2: JHS Pack Rat` reapareció en `CH 1` conservando exactamente **`Mode: Wave Cannon V1 (2010)` (chip 8 activo)**, **`Tone (Brillo →): 38%`**, **`Distortion: 79%`**, **`Volume: -2.0 dB`** y **`WET 100%`**. **`VERIFIED`**
- **Consola del navegador:** `Total messages: 3 (Errors: 0, Warnings: 0)` (solo `[INFO]` estándar de React DevTools). **`VERIFIED`**
- **No verificable en este entorno:** escucha subjetiva física por altavoces/auriculares (`PENDING` externo) y ejecución del runner `vitest` (paquete no instalado).

## 18. Invariantes Preservados

- ID único `fx:proco-rat` (`runtimeTypeId: 'proco-rat'`), sin duplicados.
- Disponibilidad comercial `universal-included`.
- 9 modos y su identidad intactos.
- Transición de modo de `12 ms` sin clics ni asignaciones RT.
- Aislamiento estricto de parámetros legacy (`capMod`, `opAmp`, `ruetz`).
- Estructura física 4+1 (`Mode`, `Distortion`, `Filter`, `Volume` + `mix` host independiente en `100% WET` por defecto).
- Chips numerados `1–9` y presentación visual intacta.
- Oversampling base `4×`, separación `passiveIn`/`bufferedInput`, y `LA Metal` sin diodos principales.
- Compatibilidad mono, estéreo, `AudioWorklet`, RT y offline preservada.
- Cero modificaciones a otros efectos, filtros compartidos, catálogo comercial o dependencias.

## 19. Veredicto Final de Cierre de Etapa 2

**`IMPLEMENTATION COMPLETE — EXTERNAL VALIDATION NOT VERIFIED`**

La implementación interna, la separación frecuencial `A`/`B`, las pruebas cuantitativas y la validación interactiva real en Chromium/Preview con `AudioWorklet` y persistencia IndexedDB están **completas y sin defectos internos**. Permanecen explícitamente clasificados como no verificados externamente: la orientación final de `Filter` en `M3`/`M6`/`M7` (provisional Bonedo), los esquemas completos de `M6`/`M7`/`M8`, las capturas DI A/B contra hardware físico, la escucha auditiva subjetiva y la ejecución de `vitest` (no instalado).
