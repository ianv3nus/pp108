# C.A.S.E. — Investigación Técnica y Perfil Exclusivo de Cabezal: ARIA STUDIOTRACK IIII R504 (1984)

> **Estado global de reconstrucción:** `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`. No se localizó manual de servicio, esquema eléctrico, vista explotada, lista de piezas, plano del bloque de cabezales ni documentación del OEM de transporte (ni en inglés ni en japonés). Todo parámetro físico, magnético o eléctrico sin evidencia primaria permanece estrictamente `null` con estado `PENDING`.

---

## 1. Identificación histórica del R504

- **Denominación histórica canónica:** `ARIA STUDIOTRACK IIII R504` (verificada en la placa frontal `/public/assets/aistudio/ARIA_STUDIORACK_IIII_bae90ec8.webp`, cuatro barras verticales `IIII`).
- **Variantes documentadas:**
  - `Aria R504` / `"the 504"` — Tony Bacon, *One Two Testing*, abril de 1984 (pp. 80–81) y enero de 1985.
  - `Aria R504 Studiotrack III` — *Fourplay*, *One Two Testing*, junio de 1984 (variante/errata de número romano en prensa).
  - `ARIA STUDIOTRACK IIII R504` / `ARIA STUDIOTRACK IIII 504` — guía de propietario de 2008 (`boombox.sk`).
- **Fabricante y origen:** Aria (Arai & Co., Nagoya, Japón). Fabricado en Japón.
- **Año de lanzamiento:** 1984 (reseña británica en abril de 1984).
- **Precios históricos en Reino Unido (RRP):** £475 (abril de 1984), £474 (junio de 1984), £543 (enero de 1985).
- **Consumo y peso verificados:** 20 W y 7,5 kg (*Fourplay*, *One Two Testing*, junio de 1984).
- **Tensiones / variantes regionales / revisiones internas:** La guía de 2008 menciona `110V AC`, mientras la unidad reseñada en Reino Unido operaba en mercado UK; no se localizó tabla de variantes ni revisiones de PCB/hardware (`PENDING`).

## 2. Fuentes consultadas y hallazgos documentales

1. **Tony Bacon, *Aria R504 Four Track Cassette Deck*, *One Two Testing*, abril de 1984, pp. 80–81** (`muzines.co.uk/articles/aria-r504-four-track-cassette-deck/6517`) — texto completo verificado. Aporta: 3¾ ips, ±10 % pitch, CrO₂ 70 µs, Aria NR propietario sin interruptor ni marca Dolby/dbx, sensación mecánica `"clanky feel"`, eyección no amortiguada, motor ruidoso/zumbando, contador de 3 dígitos con `MEMORY STOP`, instrucción de bounce con pan L/R y crítica al reclamo de reducción total de ruido.
2. ***Fourplay*, *One Two Testing*, junio de 1984** (`muzines.co.uk/articles/fourplay/6555`) — extractos textuales verificados. Aporta: consumo 20 W, peso 7,5 kg, motor capstan FG servoasistido + motor(es) de carrete DC, respuesta de sistema `50 Hz–13 kHz`, S/N `70 dB` con NR, separación `-50 dB`, descripción cualitativa de wow & flutter (`"adequate"`), contexto de clase para THD (`1–1,5 %`), descripción genérica de bloque de cabezales de la clase de 4 pistas y principio textual de Aria NR (`"boosts mids and highs during recording and compresses them on playback"`).
3. **Tony Bacon, *Four-track Cassette Machines*, *One Two Testing*, enero de 1985** (`muzines.co.uk/articles/four-track-cassette-machines/11624`) — precio £543 y encuadre comparativo.
4. **PDF `aria_studiotrack_iiii_504.pdf` (`boombox.sk`, 9 páginas)** — **hallazgo crítico de procedencia:** sus metadatos internos acreditan `Creator: Aria Studiotrack IIII 504 - Microsoft Word`, `Author: Rick`, `CreationDate: D:20080522171109`, `Producer: Acrobat PDFWriter 4.05 for Windows NT`, y en pág. 9 menciona *"computer, MiniDisc recorder... or made into a CD"*. Por tanto, es una **guía rápida de propietario de 2008**, **NO** un manual de fábrica ni de servicio de 1984. No contiene especificaciones magnéticas, eléctricas, de cabezales ni de bias.
5. **Placa frontal local `/public/assets/aistudio/ARIA_STUDIORACK_IIII_bae90ec8.webp`** — verifica denominación `ARIA STUDIOTRACK IIII R504` y etiqueta textual literal de la puerta de cassette:
   - `"1. Tape speed 9.5 cm/s, 4-channel only. Tape recorded on this machine cannot be played by a normal deck and vice versa."`
   - `"2. C-120 cassette not recommended. For best results, use C-60 or C-90 chrome dioxide (CrO2) tape."`
   - Al ser una foto frontal de baja resolución sin escala, **no** se infiere ninguna dimensión física interna.
6. **Limitaciones de acceso:**
   - `manualslib.com/manual/1964966/Aria-Studiotrack-Iiii-R504.html`: HTTP 403; contenido cubierto por el PDF equivalente de `boombox.sk`.
   - `worldradiohistory.com/.../Mix-1984-07.pdf` (George Petersen, *Mix*, julio de 1984): HTTP 403 (Cloudflare). No se pudieron auditar los bytes directos del PDF; no se inventan citas textuales de esa fuente.
   - Búsquedas en inglés y japonés (`アリア`, `R504`, `STUDIOTRACK`, `Tetrakan`, OEMs `ALPS`/`Sankyo`/`Shinano`/`Tanashin`): sin manual de servicio, esquema, lista de piezas ni vista explotada.

## 3. Documentación pendiente

Permanecen **no localizados**: manual de servicio original, diagrama esquemático, vista explotada, lista de repuestos (BOM), plano del bloque de cabezales, tabla de alineación/calibración, documentación técnica de Aria Music, documentación de distribuidores históricos, documentación del OEM del transporte y fotografías internas con escala.

## 4. Arquitectura física del conjunto de cabezales

- **Borrado funcional:** presente (`VERIFIED` funcionalmente como grabador multipista de cassette).
- **Mapeo físico/electrónico:** 4 pistas unidireccionales en Compact Cassette mapeadas 1:1 a los canales electrónicos 1–4 (`VERIFIED`).
- **Configuración combinada vs separada (R/P):** *Fourplay* (junio de 1984) alude genéricamente al `"headblock (holding erase and combined record/playback head assembly)"` para la clase de 4 pistas, pero no existe plano ni fotografía interna exclusiva del R504 (`PENDING`).
- **Cantidad de conjuntos magnéticos, entrehierros, bobinados, orientación y separación física exacta:** `PENDING` (`null`). En el DSP se mantiene una separación operativa aproximada `eraseToRecGapMeters = 0.0085 m` (`APPROXIMATION`).

## 5. Geometría magnética

No existe documentación primaria ni fotografía interna escalada del bloque del R504. Permanecen en `PENDING` (`null`): ancho total del conjunto, ancho de sección magnética, ancho efectivo de pista específico del R504, banda de guarda, longitud física de entrehierro (R/P y borrado), profundidad de entrehierro, dimensiones polares, radio de contacto y ángulo de abrazo.

**Advertencia sobre `formatId`:** la clave `formatId: 'tascam-244-special-4-track'` en `AriaR504Config.ts` designa **exclusivamente** el contenedor Compact Cassette de 3,81 mm / 4 pistas unidireccionales en C.A.S.E.; **no** implica compartir cabezal ni geometría con TEAC `5600064600`.

## 6. Materiales y construcción

Todos los parámetros metalúrgicos permanecen en `PENDING` (`null`): material de núcleo R/P, material de borrado, grado de aleación/ferrita (ni permalloy, ferrite ni sendust están confirmados), espesor de laminaciones, recubrimiento superficial, resistencia al desgaste y material de blindaje.

## 7. Parámetros magnéticos

Todos en `PENDING` (`null`): `B_sat`, coercitividad `H_c`, permeabilidad inicial, permeabilidad efectiva, flujo residual y curva `B-H` medida.

## 8. Parámetros eléctricos

Todos en `PENDING` (`null`): resistencia DC (rec/play/erase), inductancia (rec/play/erase), impedancia a 1 kHz, capacitancia parásita, frecuencia de autorresonancia y número de espiras.

## 9. Cabezal de grabación

- **Posición en la cadena de impresión:** `post-tape` (mismo criterio que `teac-144`, `tascam-244`, `fostex-250`, `cutec-mr402`).
- **Corriente nominal de grabación:** `PENDING` (`null`).
- **Implementación DSP:** `AriaR504RecordHeadStage` aplica transferencia eléctrica→magnética unitaria (0 dB en DC/1 kHz) y pérdida causal de primer orden por núcleo/corrientes parásitas (`recordCoreLossCornerHz = 18500 Hz`, `APPROXIMATION`) escalada dinámicamente por velocidad de cinta y `spacingLossSeverity`. No incluye saturación, EQ de 70 µs ni Aria NR.

## 10. Cabezal de reproducción

- **Tensión de salida aislada / sensibilidad:** `PENDING` (`null`).
- **Head bump aislado:** `PENDING` (`null`). El filtro LF opcional arranca neutro (`headBumpGainDb = 0`, bypassed).
- **Implementación DSP:** `AriaR504PlaybackHeadStage` aplica modelo causal mínimo de Wallace ajustado a `|sinc(π f g / v)|` (`prototypeEffectiveGapMeters = 1.5 µm`, `APPROXIMATION` → `f_null = 63 500 Hz` a 3¾ ips), pérdida causal de primer orden por núcleo (`playbackCoreLossCornerHz = 20500 Hz`, `APPROXIMATION`) e inclinación dinámica por azimut (`nominalAzimuthLossDb = 0 dB`).

## 11. Cabezal de borrado

- **Material, corriente de borrado y erase ratio de fábrica:** `PENDING` (`null`).
- **Implementación operativa:** `AriaR504System` utiliza `eraseResidualDb = -68 dB` (`APPROXIMATION`) al sobrescribir muestras activas.

## 12. Bias y oscilador de borrado (separados del cabezal)

Clasificados estrictamente en el componente **`electronics`**, nunca dentro del cabezal. Topología, frecuencia del oscilador, forma de onda, corriente de bias y corriente de borrado permanecen `PENDING` (`null`). El modelado en C.A.S.E. usa linealización implícita (`implicit-linearization`) sin tono ultrasónico audible en PCM.

## 13. Alineación mecánica y montaje

Todos los datos de fábrica en `PENDING` (`null`): tolerancia de azimut, procedimiento de alineación, cenit, altura de cabezal, tensión de cinta y presión de contacto. En DSP se emplea `nominalAzimuthLossDb = 0` y `azimuthSensitivityScale = 1.0` (`APPROXIMATION`).

## 14. Relación con el transporte (separado del cabezal)

Clasificado en el componente **`transport`**:
- Velocidad nominal: `3¾ ips` (`9,525 cm/s` = `0,09525 m/s`, `VERIFIED`).
- Pitch variable: `±10 %` (`VERIFIED`).
- Arquitectura motriz: transporte lógico con motor capstan FG servoasistido y motor(es) de carrete DC (*Fourplay*, junio de 1984, `VERIFIED`).
- OEM del transporte: `PENDING` (`null`).
- Wow & flutter porcentual: `PENDING` (`null`); *Fourplay* solo indica `"adequate"`.
- Observaciones verificadas (*OTT* abril de 1984): sensación `"clanky"`, eyección sin amortiguamiento, motor audiblemente ruidoso/zumbando, contador mecánico de 3 dígitos con `MEMORY STOP`.

## 15. Formato de cinta e interacción con formulaciones

Compact Cassette 3,81 mm, 4 pistas unidireccionales, `C-60` y `C-90` recomendadas, `C-120` no recomendada, formulación High Bias / CrO₂ (Type II), EQ `70 µs` (`VERIFIED`). `AriaR504Config.ts` evalúa individualmente los 20 perfiles de `CompactCassetteLibrary` (`tdk-sa` referencia primaria `COMPATIBLE`; resto de Type II verificados `COMPATIBLE_WITH_LIMITATIONS`; Type II/III `PENDING` bloqueados; Type I/IV no compatibles). Cambiar de cassette no altera ni muta `ARIA_R504_HEAD_PROFILE`.

## 16. Respuesta en frecuencia

- **Sistema completo (`VERIFIED`, *Fourplay* junio 1984):** `50 Hz–13 kHz` (`"Aria quotes 50Hz to 13k"`). Tolerancia ±dB y nivel de referencia: `PENDING` (`null`).
- **Cabezal aislado (magnitud y fase):** `PENDING` (`null`). No se presenta la respuesta de sistema como si fuera medición aislada del cabezal.

## 17. Diafonía (Crosstalk)

- **Sistema completo (`VERIFIED`, *Fourplay* junio 1984):** `-50 dB` (`"and the rest at -50dB"`). Frecuencia de prueba: `PENDING` (`null`).
- **Implementación DSP:** `AriaR504Config.ts` fija `crosstalkFloorDb = -50`, `ARIA_R504_HEAD_PROFILE.crosstalkAttenuationDb = 50`, y `AriaR504System.ts` aplica diafonía adyacente mediante la función compartida `applyTrackCrosstalk` con ganancia lineal `10^(-50/20) ≈ 0,00316228` usando buffers prealocados (cero asignaciones en el lazo de audio).

## 18. Distorsión, ruido y pérdidas

- **S/N de sistema con Aria NR (`VERIFIED`, *Fourplay* junio 1984):** `70 dB`; ponderación: `PENDING` (`null`).
- **THD de sistema individual del R504:** `PENDING` (`null`). Contexto de clase en *Fourplay*: `1–1,5 %` a 315 Hz o 1 kHz / 0 VU (no asignado como medición individual del R504).
- **Ruido aislado del cabezal / Barkhausen:** `PENDING` (`null`).
- **Pérdidas implementadas en el cabezal:** Wallace causal mínimo, pérdida dinámica por `spacingLossSeverity`, núcleo/corrientes parásitas de primer orden y tilt dinámico por azimut.

## 19. Relación con el sistema propietario Aria NR

Clasificado estrictamente en **`electronics-nr`** (`src/dsp/noise-reduction/AriaNR.ts`), **sin** procesamiento NR dentro del cabezal (`embeddedInHeadStage: false`).
- **Principio confirmado (*Fourplay*, junio 1984):** *"the new Aria has its own system that boosts mids and highs during recording and compresses them on playback."*
- **Conflicto de fuentes resuelto:** foros modernos afirman que el R504 no tiene NR por carecer de marcas o interruptor Dolby/dbx; las reseñas contemporáneas de 1984 demuestran un sistema propietario fijo integrado sin botón de bypass.
- **Discrepancia en bounce documentada:** *OTT* (abril de 1984) indica PAN a izquierda/derecha, mientras la guía de 2008 (pág. 8) indica PAN al centro al tratarse de canales mono. `AriaR504System` implementa bounce mono centrado sin realce HF automático ni doble NR.

## 20. Implementación DSP en C.A.S.E. y separación de componentes

- **Perfil exclusivo inmutable:** `ARIA_R504_HEAD_PROFILE` (`headId: 'aria-r504-head'`, `exclusiveToMachineId: 'aria-r504'`, `deepFreeze`).
- **Etapas de cabezal:** `AriaR504RecordHeadStage` y `AriaR504PlaybackHeadStage` en `src/dsp/heads/AriaR504HeadStage.ts` (escalar + bloque con cero asignaciones de heap, retrocompatibles con firma `(sampleRate, trackIndex, params?)`).
- **Configuración y sistema:** `src/machines/ariaR504/AriaR504Config.ts` (añadido bloque `recording`, `eraseToRecGapMeters`, `crosstalkFloorDb = -50`, `publishedSnrDb = 70`) y `src/machines/ariaR504/AriaR504System.ts` (diafonía compartida `applyTrackCrosstalk`).
- **Integración con `TapeCoreKernel`:** `src/machines/MachineTapeContract.ts` (`headModelId: 'aria-r504'`, `recordTapeEqOverrideMicroseconds: 70`, `buildAriaR504HeadStageParams`) y `src/dsp/tape/TapeCoreKernel.ts` (`ariaR504RecordHeads`, `previewAriaR504RecordHeads`, `ariaR504PlaybackHeads`, `getAriaR504RecordHeadStage`, `getAriaR504PlaybackHeadStage`, reset/dispose).
- **Aislamiento de regresión:** intactas las 8 ROMs cerradas (`listRegisteredMachines().length === 8`), sus 8 perfiles de cabezal, `CompactCassetteLibrary` y Etapas 1–9.

## 21. Tabla maestra de parámetros

| Parámetro | Valor | Unidad | Componente al que pertenece | Fuente | Estado de certeza | Método de implementación | Observaciones |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `headId` | `aria-r504-head` | ID | Cabezal (identidad C.A.S.E.) | Arquitectura C.A.S.E. | VERIFIED | Constante `deepFreeze` | Exclusivo e inmutable para `aria-r504` |
| Denominación canónica | `ARIA STUDIOTRACK IIII R504` | texto | Equipo / Identificación | Placa frontal `.webp` | VERIFIED | Metadato en `identification` | Variantes: `Aria R504`, `Studiotrack III`, `504` |
| Fabricante / Origen | Aria (Arai & Co., Nagoya, Japón) | texto | Equipo / Identificación | Fuentes históricas 1984 | VERIFIED | Metadato en `identification` | Lanzamiento 1984 |
| Consumo eléctrico | `20` | W | Equipo / Alimentación | *Fourplay*, OTT jun. 1984 | VERIFIED | Metadato en `identification` | Menor consumo de su clase |
| Peso | `7,5` | kg | Equipo / Chasis | *Fourplay*, OTT jun. 1984 | VERIFIED | Metadato en `identification` | Unidad de red más ligera de su clase |
| Revisiones / Variantes regionales | `null` | — | Equipo / Hardware | No localizado | PENDING | `param(null, 'PENDING')` | Sin manual de servicio |
| OEM / P/N / P/N alt. cabezal | `null` | — | Cabezal | No localizado | PENDING | `param(null, 'PENDING')` | Sin BOM ni plano de cabezal |
| OEM transporte | `null` | — | Transporte | No localizado | PENDING | `param(null, 'PENDING')` | No se atribuye a ALPS/Sankyo/Tanashin sin prueba |
| Arquitectura R/P (combinado vs separado) | `null` | — | Cabezal | No verificado en R504 | PENDING | `param(null, 'PENDING')` | *Fourplay* cita el bloque combinado solo de forma genérica |
| Nº conjuntos / entrehierros / bobinados | `null` | — | Cabezal | No localizado | PENDING | `param(null, 'PENDING')` | Sin vista explotada |
| Ancho cabezal / sección / pista / guarda | `null` | mm | Cabezal (geometría) | No localizado | PENDING | `param(null, 'PENDING')` | `formatId` es solo contenedor CC 3,81 mm |
| Longitud física entrehierro R/P | `null` | m | Cabezal (geometría) | No localizado | PENDING | `param(null, 'PENDING')` | No se copia de otros modelos |
| Entrehierro efectivo prototipo | `1.5e-6` | m | Cabezal (modelo DSP) | Estimación operativa | APPROXIMATION | Wallace causal `|sinc|` | `f_null = 63 500 Hz` a 3¾ ips |
| Separación borrado→grabación | `0.0085` | m | Cabezal / Bloque | Estimación operativa | APPROXIMATION | `eraseToRecGapMeters` | Sin plano mecánico |
| Profundidad entrehierro / polos / radio / abrazo | `null` | m / mm / ° | Cabezal (geometría) | No localizado | PENDING | `param(null, 'PENDING')` | Sin plano mecánico |
| Material núcleo R/P y borrado | `null` | — | Cabezal (materiales) | No localizado | PENDING | `param(null, 'PENDING')` | Permalloy/ferrite/sendust no confirmados |
| `B_sat`, `H_c`, `µ_i`, `µ_eff`, flujo residual | `null` | T / A/m / Wb | Cabezal (magnetismo) | No localizado | PENDING | `param(null, 'PENDING')` | Sin curva B-H |
| `R_dc`, `L`, `Z@1kHz`, `C_p`, `f_sr`, espiras | `null` | Ω / mH / pF / Hz | Cabezal (eléctrico) | No localizado | PENDING | `param(null, 'PENDING')` | Sin hoja de datos ni esquema |
| Esquina pérdida núcleo grabación | `18500` | Hz | Cabezal (REC DSP) | Estimación operativa | APPROXIMATION | Polo-cero 1.er orden causal | Escalada por velocidad y spacing |
| Esquina pérdida núcleo reproducción | `20500` | Hz | Cabezal (PLAY DSP) | Estimación operativa | APPROXIMATION | Polo-cero 1.er orden causal | Escalada por velocidad y spacing |
| Head bump (ganancia por defecto) | `0` | dB | Cabezal (PLAY DSP) | Sin medición aislada | APPROXIMATION | Biquad LF desactivado | Referencia neutra 58 Hz, Q 1,2 |
| Erase ratio de fábrica | `null` | dB | Cabezal de borrado | No localizado | PENDING | `param(null, 'PENDING')` | — |
| Atenuación residual de borrado | `-68` | dB | Cabezal / Sistema | Estimación operativa | APPROXIMATION | Factor lineal en escritura | `AriaR504System.ts` |
| Oscilador bias/borrado (freq, mA, forma onda) | `null` | Hz / mA | Electrónica | No localizado | PENDING | `implicit-linearization` | Separado del cabezal |
| Azimut / cenit / altura / tensión / presión | `null` | arcmin / mm / g | Alineación / Mecánica | No localizado | PENDING | `param(null, 'PENDING')` | Modelo nominal neutro 0 dB |
| Velocidad nominal | `3.75` (`0.09525`) | ips (m/s) | Transporte | Placa frontal / OTT abr. 1984 | VERIFIED | `TransportEngine` | Doble velocidad CC |
| Rango de pitch | `±10` | % | Transporte | OTT abr. 1984 | VERIFIED | `pitchRangeFraction = 0.1` | Escala `f_null` y núcleo |
| Arquitectura motriz | Capstan FG servo + reel DC | — | Transporte | *Fourplay*, OTT jun. 1984 | VERIFIED | `TransportEngine` | Motor ruidoso reportado en OTT abr. 1984 |
| Wow & flutter porcentual | `null` | % | Transporte | *Fourplay* solo `"adequate"` | PENDING | `0.08/0.045 %` operativo en `Config` | No confirmado como cifra de fábrica |
| Formato de cinta y pistas | CC 3,81 mm, 4 pistas unidir. | mm / pistas | Cinta | Placa frontal / OTT abr. 1984 | VERIFIED | `SparseTapeMedium` | C-60/C-90 recomendadas; C-120 no recomendada |
| Formulación y EQ de cinta | High Bias CrO₂, `70` | µs | Cinta / Electrónica | Placa frontal / OTT abr. 1984 | VERIFIED | `MagneticTapeStage` (`70 µs`) | Referencia operativa `tdk-sa` |
| Respuesta en frecuencia (sistema) | `50–13000` | Hz | Sistema completo | *Fourplay*, OTT jun. 1984 | VERIFIED | Metadato de referencia | Tolerancia ±dB y nivel `PENDING` |
| Curva de respuesta / fase aislada cabezal | `null` | dB / ° | Cabezal | No localizado | PENDING | `param(null, 'PENDING')` | Sin medición de banco |
| Separación / diafonía (sistema) | `-50` | dB | Sistema / Cabezal | *Fourplay*, OTT jun. 1984 | VERIFIED | `applyTrackCrosstalk` (`0.00316228`) | Frecuencia de prueba `PENDING` |
| Relación S/N con Aria NR (sistema) | `70` | dB | Sistema + Aria NR | *Fourplay*, OTT jun. 1984 | VERIFIED | Metadato `validationTargets` | Ponderación `PENDING` |
| THD individual R504 | `null` | % | Sistema completo | No desglosado | PENDING | `param(null, 'PENDING')` | Contexto clase *Fourplay*: `1–1,5 %` |
| Topología / parámetros Aria NR | `null` | — | Electrónica (NR) | No localizado | PENDING | `AriaNREncoder`/`AriaNRDecoder` | Aproximación: split `1850 Hz`, max `8.5 dB`, atk `4.5 ms`, rel `48 ms` |

## 22. Pruebas realizadas y cobertura

Suite nueva **`src/tests/machines/AriaR504HeadProfile.test.ts`**:
- **Integridad:** identidad exclusiva `aria-r504-head`, `deepFreeze`, todos los campos sin fuente en `PENDING`/`null`, campos verificados respaldados, separación cabezal/transporte/cinta/bias/Aria NR, cambio de cassette sin mutación del cabezal, validación `MachineTapeContract`, instanciación exclusiva en `Tascam244DspKernel` (12 etapas Aria R504, 0 de otras máquinas), y 8 ROMs cerradas intactas.
- **Consistencia matemática DSP** *(verifican coherencia del modelo matemático implementado, **NO** fidelidad medida sobre hardware real de fábrica)*: barrido DC/1 kHz/16 kHz, ausencia de head bump artificial, `evaluateAriaR504WallaceGapLoss`, variación de velocidad `±10 %`, `spacingLossSeverity`, azimut dinámico, equivalencia escalar/bloque `< 1e-12`, silencio estable, ausencia de `NaN`/`Inf`, saturación/compresión magnética con `tdk-sa` y diafonía adyacente `-50 dB` en `AriaR504System`.
- **Aria NR:** respuesta espectral plana en graves vs énfasis en agudos, seguimiento complementario, reducción de hiss en pausas, no doble procesamiento en cabeza aislada ni en sistema, paridad realtime/offline y bounce `SEND -> REC`.

Además, se mantiene la suite existente `AriaR504Mtr642Integration.test.tsx` y las suites de regresión de Etapas 1–9.

## 23. Limitaciones de fidelidad

1. **Sin documentación primaria de servicio:** sin esquema, BOM, plano de cabezal ni medición física en banco, no puede declararse una reconstrucción física completa del cabezal del R504.
2. **Parámetros aproximados identificados explícitamente:** `prototypeEffectiveGapMeters` (1,5 µm), `recordCoreLossCornerHz` (18,5 kHz), `playbackCoreLossCornerHz` (20,5 kHz), `eraseResidualDb` (-68 dB), `eraseToRecGapMeters` (8,5 mm) y los parámetros dinámicos de `AriaNR` son aproximaciones matemáticas conservadoras y reversibles.
3. **Especificaciones de sistema ≠ cabezal aislado:** `50 Hz–13 kHz`, `-50 dB` y `70 dB` provienen de *Fourplay* (junio de 1984) para el sistema completo, sin tolerancias ±dB, frecuencia de prueba ni ponderación declaradas.
4. **Cobertura parcial de prensa de 1984:** `Mix` (julio de 1984, `worldradiohistory.com`) devolvió HTTP 403 y no pudo auditarse en bytes directos; el PDF de `boombox.sk` es una guía de propietario de 2008.
5. **Validación futura recomendada:** cuando aparezca un manual de servicio o una unidad física R504 medible, sustituir únicamente los campos `PENDING`/`APPROXIMATION` afectados en `ARIA_R504_HEAD_PROFILE` y `ARIA_NR_PROFILE` sin alterar el contrato ni las otras máquinas.

---

## 24. Actualización documental cruzada (Reconstrucción física ampliada)

Para la reconstrucción física y electrónica ampliada conjunta del **ARIA STUDIOTRACK IIII R504 (1984)** y del mixer externo **MTR 6-4-2 (1984)** —incluyendo auditoría detallada de parámetros DSP, diferenciación `70 µs` / `Aria NR` / EQ convencional / EQ 3 bandas y matriz de componentes originales modulares vs. aislados— consultar **`/docs/ARIA_R504_PHYSICAL_RECONSTRUCTION.md`**.

Hallazgos documentales añadidos respecto de la versión inicial de este informe:
- **Listado comercial *Transanalog*:** el sitio `transanalog.com` lista un ejemplar físico de *Aria R504 Service Manual* (condición *Fair*). Esto confirma la existencia comercial del documento, pero **NO** equivale a haberlo obtenido ni examinado; todos los campos sin fuente primaria continúan estrictamente en `PENDING`.
- **Referencia secundaria *Tetrakan*:** la serie de video *Aria Studiotrack IIII R504 | Tear down* (`0iHl5-_WBiA`, blog *Tetrakan Super Monobloc*) confirma que el acceso al transporte y correas requiere retirar carcasa exterior, perillas, panel frontal metálico y separadores. No se extraen números de parte, modelos de motor ni material de cabezal al no auditarse fotogramas internos directamente en esta sesión.
- **Discrepancia documental MTR 6-4-2 (sin cambios de código):** la reseña de *Home & Studio Recording* (junio de 1984, `mu:zines #4046`) confirma la presencia de zócalos `Insert` TRS (`tip = send`, `ring = return`) por canal y respalda las frecuencias `80 Hz / 2 kHz / 12 kHz` (~`±18 dB`) como `VERIFIED_CONTEMPORARY`. Las inserciones permanecen deshabilitadas en el código durante esta fase exclusivamente documental.

- **Fase complementaria forense electrónica:** consultar **`/docs/ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md`** para el análisis ampliado de los seis `INSERTS` del MTR 6-4-2 (*HSR* dic. 1986 `#1255`), la separación de la versión `Series 2` (1986), la verificación de entrada **MIC de baja impedancia** del R504 (*OTT* abr. 1984 `#6517`) y la cita textual exacta del procedimiento de bounce con `PAN` izquierda/derecha. Ningún archivo de código fue modificado.


