# C.A.S.E. — Reconstrucción Física y Electrónica Documental Ampliada
## ARIA STUDIOTRACK IIII R504 (1984) + MTR 6-4-2 (1984)

> **Alcance de esta fase:** Exclusivamente documental y de auditoría técnica. **No se ha modificado código, DSP, configuraciones, perfiles, routing, componentes ni comportamiento de la aplicación.** Las 6 inserciones de la MTR 6-4-2 permanecen deshabilitadas en el código pese al hallazgo documental reportado en la Sección 10/13.

> **Estado global de documentación primaria:**
> - **ARIA STUDIOTRACK IIII R504 (1984):** `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`. Existe una ficha comercial listando un ejemplar físico (*Transanalog*, condición *Fair*), pero el manual de servicio **NO ha sido obtenido ni examinado**.
> - **MTR 6-4-2 (1984):** `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`. No se localizó esquema eléctrico ni manual de servicio digitalizado; sí existe reseña técnica contemporánea detallada (*Home & Studio Recording*, junio de 1984, Ian Gilby, `mu:zines #4046`) y referencias de *E&MM* (1984–1986).

---

## Taxonomía Obligatoria de Evidencia

Cada parámetro documentado en este informe se clasifica mediante exactamente una de las siguientes seis etiquetas:

| Etiqueta | Definición estricta |
| :--- | :--- |
| `VERIFIED_PRIMARY` | Dato extraído de fuente primaria de fábrica del fabricante (manual de servicio, esquema eléctrico, hoja de datos OEM, BOM, placa física original fotografiada legible). |
| `VERIFIED_CONTEMPORARY` | Dato publicado en prensa técnica contemporánea de la época (1984–1986) o anuncio oficial coetáneo auditado directamente. |
| `VERIFIED_SECONDARY` | Dato reportado por fuente secundaria verificable (documentación de usuario posterior, video de desmontaje técnico, base comercial, catálogo secundario) — con advertencia de procedencia. |
| `INFERRED` | Conclusión técnica derivada lógicamente de arquitectura confirmada o de leyes físicas estándar (ej. relación IEC II 70 µs ↔ 2273,6 Hz), nunca presentada como medición directa de fábrica. |
| `APPROXIMATION` | Parámetro DSP operativo conservador adoptado en C.A.S.E. para mantener continuidad matemática/audible mientras falta el dato físico real. |
| `PENDING` | Dato no localizado en fuentes verificables o pendiente de manual de servicio / medición física en banco. |

---

## 1. Regla Arquitectónica Fundamental de C.A.S.E.: PRE y EQ Originales e Intercambiables

Antes de reconstruir ambos equipos se fija la separación arquitectónica obligatoria dentro de C.A.S.E.:

### A. C.A.S.E. como entorno completo y modular
- Los módulos **PRE** y **EQ** pueden intercambiarse entre máquinas únicamente cuando exista compatibilidad técnica verificada por contratos eléctricos y DSP (niveles nominales, impedancias, conexiones, cantidad de canales, routing y características físicas pertinentes).
- Cada módulo PRE y EQ debe permanecer registrado como **componente independiente** (`PreampAriaR504`, `PreampMtr642`, `EqMtr642`, etc.).
- La intercambiabilidad **no** implica que cualquier módulo pueda conectarse arbitrariamente a cualquier máquina ni que deba alterarse retrospectivamente la identidad histórica de fábrica.
- Los componentes originales de cada modelo deben seguir identificados, disponibles y recuperables.

### B. Cada modelo aislado como producto independiente
- Conserva estrictamente su **configuración original de fábrica**.
- Utiliza exclusivamente sus PRE, EQ, cabezales, circuitos, routing y comportamiento electrónico propios.
- **ARIA STUDIOTRACK IIII R504 (aislado):** utiliza `PreampAriaR504` (propio), cabezal `aria-r504-head` (exclusivo), `MagneticTapeStage` (`70 µs` High Bias CrO₂), `AriaNR` (propietario fijo) y **carece de EQ convencional por canal** (`equalizer = 'none'`). **No** hereda ni incorpora el PRE ni el EQ de la MTR 6-4-2.
- **MTR 6-4-2 (aislado):** mezcladora externa independiente 6→4→2. Utiliza exclusivamente `PreampMtr642` y `EqMtr642`. **No** comparte arquitectura, topología ni componentes con Yamaha MM30 ni con ningún otro mezclador.

---

## 2. Resumen Ejecutivo Documental

| Equipo | Fabricante / País | Año | Arquitectura | Manual de servicio examinado | Fuente principal verificada |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **ARIA STUDIOTRACK IIII R504** | Aria (Arai & Co., Nagoya, Japón) | 1984 | Grabador rack 4 pistas Compact Cassette (sin mezclador completo integrado) | **NO** *(listado comercial en Transanalog, no obtenido)* | Placa frontal `.webp`; *One Two Testing* abr. 1984 (#6517), jun. 1984 (#6555), ene. 1985 (#11624) |
| **MTR 6-4-2** | MTR Ltd. (Reino Unido) | 1984 | Mezcladora externa analógica 6 canales / 4 grupos / 2 buses estéreo | **NO** | *Home & Studio Recording* jun. 1984 (`mu:zines #4046`, Ian Gilby); *E&MM* feb. 1984 / dic. 1985 / feb. 1986 |

---

## 3. Inventario de Fuentes y Auditoría de Procedencia

### 3.1 Fuentes auditadas y accesibles

1. **Placa frontal local `/public/assets/aistudio/ARIA_STUDIORACK_IIII_bae90ec8.webp`** (`VERIFIED_PRIMARY`, alcance limitado a rotulación frontal visible):
   - Confirma denominación `ARIA STUDIOTRACK IIII R504` (cuatro barras `IIII`).
   - Confirma etiqueta literal en puerta de cassette:
     - `"1. Tape speed 9.5 cm/s, 4-channel only. Tape recorded on this machine cannot be played by a normal deck and vice versa."`
     - `"2. C-120 cassette not recommended. For best results, use C-60 or C-90 chrome dioxide (CrO2) tape."`
   - Limitación: baja resolución, vista únicamente frontal, sin escala ni vista interna del bloque de cabezales o PCB.
2. **Tony Bacon, *Aria R504 Four Track Cassette Deck*, *One Two Testing*, abril de 1984, pp. 80–81** (`mu:zines #6517`, `VERIFIED_CONTEMPORARY`):
   - Velocidad 3¾ ips, pitch ±10 %, CrO₂ 70 µs, Aria NR propietario sin interruptor Dolby/dbx, sensación mecánica `"clanky feel"`, eyección no amortiguada, motor audiblemente ruidoso/zumbando, contador de 3 dígitos con `MEMORY STOP`, instrucción de bounce con pan L/R, RRP £475.
3. ***Fourplay*, *One Two Testing*, junio de 1984** (`mu:zines #6555`, `VERIFIED_CONTEMPORARY`):
   - Consumo `20 W`, peso `7,5 kg`, RRP £474, motor capstan FG servoasistido + motor(es) de carrete DC, respuesta de sistema `50 Hz–13 kHz`, S/N `70 dB` con NR, diafonía/separación `-50 dB` (`"and the rest at -50dB"`), wow & flutter descrito solo como `"adequate"`, rango de clase THD `1–1,5 %` (a 315 Hz o 1 kHz / 0 VU, no desglosado por máquina), y principio textual de Aria NR (`"boosts mids and highs during recording and compresses them on playback"`).
4. **Tony Bacon, *Four-track Cassette Machines*, *One Two Testing*, enero de 1985** (`mu:zines #11624`, `VERIFIED_CONTEMPORARY`):
   - Precio £543 y encuadre comparativo de mercado UK.
5. **Ian Gilby, *MTR 6-4-2 Mixer*, *Home & Studio Recording*, junio de 1984** (`mu:zines #4046`, `VERIFIED_CONTEMPORARY`):
   - RRP £226 (IVA incluido), fabricación británica, chasis metálico prensado marrón con laterales de madera de pino, conectores jack en panel trasero inclinado, 6 entradas (CH 1–2 MIC/LINE; CH 3–6 MIC/retorno de cinta), impedancia de entrada jack `50 kΩ`, atenuación LINE `-30 dB` (CH 1–2), EQ fijo de 3 bandas (`12 kHz`, `2 kHz`, `80 Hz`, ~`±18 dB`, ancho de banda amplio), indicador LED rojo **`PPI`** de pico, `AUX 1` pre/post / foldback cue, `AUX 2` post-fader mono send/return con pan y asignación a grupos, **y mención explícita a zócalos `Insert` en cada canal con jack estéreo (`tip = send`, `ring = return`)**.
6. ***Electronics & Music Maker* (E&MM)** (`mu:zines`, `VERIFIED_CONTEMPORARY`):
   - Febrero de 1984 (cobertura Frankfurt Musik Messe): lanzamiento de la gama MTR incluyendo **MTR 6:4:2** (~£226).
   - Diciembre de 1985 y febrero de 1986: anuncios comerciales y listado de índice.

### 3.2 Fuentes secundarias, comerciales y con restricciones de acceso

1. **Catálogo comercial *Transanalog* (`transanalog.com`)** (`VERIFIED_SECONDARY` **solo como existencia de ítem**):
   - Lista un ejemplar físico de **`Aria R504 Service Manual`** clasificado en condición *Fair*.
   - **Advertencia crítica:** Este hallazgo prueba únicamente que el manual existe comercialmente en un inventario de terceros. **No** equivale a haber obtenido, leído ni auditado su contenido técnico.
2. **PDF `aria_studiotrack_iiii_504.pdf` (`boombox.sk`, 9 páginas)** (`VERIFIED_SECONDARY` de procedencia tardía):
   - Metadatos PDF: `Creator: Aria Studiotrack IIII 504 - Microsoft Word`, `Author: Rick`, `CreationDate: D:20080522171109`, `Producer: Acrobat PDFWriter 4.05 for Windows NT`. Menciona MiniDisc, CD y ordenador en pág. 9.
   - Es una guía rápida de usuario redactada en **2008**, **no** un manual de fábrica de 1984.
3. **Serie de video *Tetrakan — Fix & Use Tape Recorders* (`Aria Studiotrack IIII R504 | Tear down`, YouTube `0iHl5-_WBiA` y blog *Tetrakan Super Monobloc*)** (`VERIFIED_SECONDARY` no auditable cuadro a cuadro en esta sesión):
   - Confirma el procedimiento de desmontaje para acceso al transporte y correas (retirar carcasa exterior, perillas frontales, placa metálica frontal y separadores para alcanzar tornillos de montaje del transporte).
   - Limitación: al no inspeccionarse fotogramas internos de forma directa, **no** se extrae ningún número de pieza, modelo de motor, código de IC ni identificación visual del material del cabezal.
4. **Fuentes bloqueadas o sin resultados útiles:**
   - `manualslib.com/manual/1964966/...`: HTTP 403.
   - `worldradiohistory.com/.../Mix-1984-07.pdf` (*Mix*, julio de 1984): HTTP 403 (Cloudflare); sin auditoría directa de bytes.
   - Búsquedas en japonés (`アリア`, `R504`, `Studiotrack`, `カセット`, `ヘッド`, `MTR`): solo referencias históricas/generales y menciones de mantenimiento (correas/rodillos), sin manual de servicio, esquema ni hoja de datos de cabezales.

---

## 4. Reconstrucción Física del ARIA STUDIOTRACK IIII R504 (1984)

### 4.1 Chasis, formato físico y alimentación
- Formato rack 19" con chasis metálico rígido y 4 secciones verticales de canal (`VERIFIED_CONTEMPORARY` / placa frontal).
- Peso: **7,5 kg** (`VERIFIED_CONTEMPORARY`, *Fourplay* jun. 1984).
- Consumo eléctrico: **20 W** (`VERIFIED_CONTEMPORARY`, *Fourplay* jun. 1984).
- Alimentación: etiqueta `110V AC` citada en la guía de 2008 (`VERIFIED_SECONDARY`, variante regional); unidad reseñada en UK operaba en red británica (`VERIFIED_CONTEMPORARY`). Tabla de transformadores/versiones regionales: `PENDING`.

### 4.2 Transporte y mecánica
- Velocidad nominal fija: **3¾ ips = 9,525 cm/s = 0,09525 m/s** (`VERIFIED_PRIMARY` etiqueta frontal / `VERIFIED_CONTEMPORARY`).
- Pitch variable: **±10 %** (`VERIFIED_CONTEMPORARY`, OTT abr. 1984).
- Arquitectura motriz: transporte lógico con motor capstan FG servoasistido + motor(es) de carrete DC (`VERIFIED_CONTEMPORARY`, *Fourplay* jun. 1984).
- Número exacto de motores: no especificado literalmente (texto indica motor capstan + motor(es) de carrete DC) → `PENDING` (DSP usa `1` como referencia simplificada `APPROXIMATION`).
- Correas de goma accesibles solo tras desmontar carcasa, perillas, panel frontal y separadores (`VERIFIED_SECONDARY`, *Tetrakan*).
- Comportamiento mecánico reportado: tacto `"clanky feel"`, eyección de puerta sin amortiguamiento y motor ruidoso/zumbando perceptible en sala (`VERIFIED_CONTEMPORARY`, OTT abr. 1984).
- Contador mecánico de 3 dígitos con `MEMORY STOP` a `000` (`VERIFIED_CONTEMPORARY`).
- Wow & flutter porcentual: **`PENDING`** (*Fourplay* solo indica `"adequate"`).
- Fabricante OEM del transporte: **`PENDING`** (sin atribución a ALPS, Sankyo, Shinano ni Tanashin).

### 4.3 Conjunto de cabezales (Resumen vinculado a `ARIA_R504_HEAD_RESEARCH.md`)
- Borrado funcional presente y mapeo 4 pistas unidireccionales 1:1 a canales 1–4 (`VERIFIED_CONTEMPORARY` / `VERIFIED_PRIMARY` etiqueta).
- Configuración R/P (combinada vs. discreta de 3 cabezales): **`PENDING`** (*Fourplay* describe `"headblock (holding erase and combined record/playback head assembly)"` de manera genérica para la clase).
- OEM del cabezal, P/N, material de núcleo (permalloy/ferrita/sendust), laminación, recubrimiento, entrehierro físico, profundidad de entrehierro, ancho de pista/guarda, `R_dc`, `L`, `C_p`, autorresonancia, `B_sat`, `H_c`, `µ_i`, `µ_eff`, tolerancias de azimut/cenit y tensión de cinta: todos **`PENDING`**.
- **Nota sobre `formatId: 'tascam-244-special-4-track'`:** designa únicamente el contenedor lógico Compact Cassette de 3,81 mm / 4 pistas unidireccionales dentro de C.A.S.E. **No** implica compartir cabezal ni geometría con TEAC `5600064600`.

### 4.4 Panel frontal, controles y conectores documentados
- Por canal (1–4): selector de entrada (`MIC` / `LINE`), control de nivel `INPUT`, control concéntrico **`OUT-PAN`**, selector de modo (`REC` / `PLAY` / `SEND`), vúmetro analógico `VU` individual (`VERIFIED_CONTEMPORARY` / `VERIFIED_SECONDARY` guía 2008). **Ausencia de perillas/controles de EQ convencional** (ver Sección 5.3).
- Sección maestra / transporte: controles lógicos de transporte, `PITCH ±10 %`, contador 3 dígitos + `MEMORY STOP`, selector `MONITOR` (1–4 / `MIX`), `MONITOR LEVEL`, `OUTPUT LEVEL`.
- Conectores documentados: 4× `MIC IN` (jack 1/4"), 4× `LINE IN` (jack 1/4"), 4× `LINE OUT` (RCA), 4× `EFFECT SEND` / 4× `EFFECT RETURN` (RCA con puente `U-Joint`), `MONITOR OUT L/R` (RCA), `MIXDOWN OUT L/R` (RCA), 2× `PHONES` (jack 1/4"), `REMOTE FOOT SWITCH` (jack 1/4", NO) (`VERIFIED_SECONDARY` / `VERIFIED_CONTEMPORARY`).

---

## 5. Reconstrucción Electrónica del ARIA STUDIOTRACK IIII R504 (1984)

### 5.1 Preamplificadores (`electronics` — `PreampAriaR504`)
- Entradas independientes `MIC` y `LINE` por canal (`VERIFIED_CONTEMPORARY`).
- Topología interna, semiconductores (transistores discretos vs. ICs operacionales), impedancia exacta de entrada, sensibilidad nominal en mV/dBu, rango exacto del pote `INPUT` en dB, headroom, ruido equivalente referido a entrada (`EIN`), THD propio y esquema de acoplamiento AC: **`PENDING`**.
- Sin LED de `OVERLOAD` separado por canal; la lectura de nivel se realiza en los 4 VU (`VERIFIED_CONTEMPORARY` / placa frontal).

### 5.2 Oscilador de bias y borrado (`electronics`)
- Categoría de formulación: **High Bias / CrO₂ (Type II)** (`VERIFIED_PRIMARY` etiqueta frontal / `VERIFIED_CONTEMPORARY`).
- Frecuencia del oscilador de bias/borrado, topología (push-pull / Hartley / etc.), forma de onda, corriente de bias y corriente de borrado: **`PENDING`**.
- Relación de borrado (`erase ratio`) de fábrica: **`PENDING`**.

### 5.3 Ecualización de cinta (70 µs) vs. Ausencia de EQ convencional por canal
- **Ecualización de cinta de 70 µs (`VERIFIED_CONTEMPORARY` + etiqueta CrO₂):** estándar IEC II para High Bias / CrO₂, cuya constante de tiempo $\tau = 70\text{ }\mu\text{s}$ define una frecuencia de esquina teórica $f_c = \frac{1}{2\pi \cdot 70\times 10^{-6}} \approx 2273{,}6\text{ Hz}$ (`INFERRED` de la norma IEC II; implementación exacta de la red RC de rec/play del R504: `PENDING`).
- **EQ convencional por canal (graves/medios/agudos):** **no existe documentación de controles de EQ por canal** en la unidad (solo `INPUT`, `OUT-PAN`, `REC`/`PLAY`/`SEND`, `VU`). El R504 fue concebido como grabador rack de 4 pistas destinado a usarse junto a un mezclador externo. Se documenta como **ausente / sin evidencia de EQ convencional** (estado en código: `hasEq: false`, `topology: 'none'`). **Prohibido inventar EQ de canal para el R504.**

### 5.4 Sistema propietario Aria NR (`electronics-nr` — `AriaNR`)
- Existencia y principio funcional (`VERIFIED_CONTEMPORARY`, *Fourplay*, OTT jun. 1984): `"the new Aria has its own system that boosts mids and highs during recording and compresses them on playback."`
- Naturaleza operativa: **activo fijo** sin interruptor de bypass ni marca Dolby/dbx (`VERIFIED_CONTEMPORARY`, OTT abr. 1984).
- **Aclaración de conflicto histórico:** foros modernos afirman que el R504 carece de NR por no llevar logotipo ni botón Dolby/dbx; las fuentes contemporáneas de 1984 confirman un sistema propietario permanente.
- Circuito interno (IC propietario o red discreta), frecuencia de transición, curva de realce de grabación, umbral, ratio, tiempos de ataque/liberación, constantes de compresión/expansión y si actúa por banda ancha o banda dividida: **`PENDING`**.

### 5.5 Ruta de bounce y discrepancia de panorámica
- Función de bounce interno mono mediante bus `SEND -> REC` (`VERIFIED_CONTEMPORARY`).
- Discrepancia histórica documentada:
  - *One Two Testing* (abr. 1984) indica mover `PAN` a izquierda/derecha en bounce.
  - Guía de propietario 2008 (`boombox.sk`, pág. 8) indica `PAN` al centro al ser canales mono.
  - **Estado real:** la electrónica exacta de suma de bounce sigue `PENDING` sin esquema; el modelo DSP adopta suma mono centrada sin realce HF automático.

---

## 6. Diferenciación Estricta de Sistemas de Filtrado, Ecualización y Reducción de Ruido

| Sistema | Equipo | Naturaleza técnica | Función en la cadena | Estado documental | ¿Es EQ convencional de canal? |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **EQ de cinta 70 µs** | ARIA R504 | Red de preénfasis/deénfasis fija de grabación/reproducción (estándar IEC II CrO₂, esquina teórica ≈ 2273,6 Hz) | Compensar la característica magnética de la cinta Type II / CrO₂ y reducir ruido de alta frecuencia inherente al medio | `VERIFIED_CONTEMPORARY` (70 µs) / `INFERRED` (2273,6 Hz) / `PENDING` (circuito RC exacto) | **NO** |
| **Aria NR** | ARIA R504 | Reducción de ruido propietaria complementaria fija (énfasis de medios/agudos en grabación + compresión en reproducción) | Mejorar la relación señal/ruido del sistema (70 dB publicados con NR) | `VERIFIED_CONTEMPORARY` (principio activo fijo) / `PENDING` (IC, curva, split, ataque/release, ratio) | **NO** |
| **EQ convencional por canal** | ARIA R504 | — (controles Bass/Mid/Treble o paramétrico por canal) | No existe en el panel ni en la documentación del R504 | Ausente / `PENDING` (no documentado; diseñado para mezclador externo) | *(No existe en R504)* |
| **EQ fijo de 3 bandas** | MTR 6-4-2 | Ecualizador de consola analógica por canal: LOW `80 Hz` (shelving), MID `2 kHz` (banda ancha), HIGH `12 kHz` (shelving), rango ~`±18 dB` | Moldeo tonal de entrada y retorno de cinta dentro del mezclador externo MTR 6-4-2 | `VERIFIED_CONTEMPORARY` (frecuencias y ~±18 dB en HSR jun. 1984) / `APPROXIMATION` (Q y pendientes) / `PENDING` (topología RC/op-amp exacta) | **SÍ (solo en MTR 6-4-2, NO en R504)** |

---

## 7. Reconstrucción Física del MTR 6-4-2 (1984)

- **Identificación:** MTR 6-4-2 (también estilizado `MTR 6:4:2` en prensa E&MM feb. 1984). Fabricante: **MTR Ltd. (Reino Unido)**. Año: **1984**. RRP UK: **£226** IVA incluido (`VERIFIED_CONTEMPORARY`, HSR jun. 1984 / E&MM feb. 1984).
- **Chasis y ergonomía:** caja utilitaria de metal prensado color marrón con laterales gruesos de madera de pino; panel trasero ligeramente inclinado con todos los conectores jack alineados por canal (`VERIFIED_CONTEMPORARY`, HSR jun. 1984).
- **Alimentación:** cable de red integrado; la reseña señala ausencia de interruptor de encendido separado en configuraciones reseñadas (`VERIFIED_CONTEMPORARY`). Tensión/consumo exacto/esquema de fuente (`±15 V` típico): `PENDING`.
- **Controles físicos:** 6 canales de entrada lado a lado + sección maestra a la derecha. Faders de canal (documentados en `Mtr642MixerUnit.ts` como `105 mm`; confirmación literal de longitud exacta en el texto de HSR jun. 1984: `PENDING` de verificación directa en facsímil).
- **Dimensiones y peso:** **`PENDING`**.

---

## 8. Reconstrucción Electrónica del MTR 6-4-2 (1984)

- **Arquitectura de canales y buses (`VERIFIED_CONTEMPORARY`, HSR jun. 1984):**
  - **6 canales de entrada**, **4 grupos de grabación**, **2 buses estéreo principales** (6-4-2).
  - **Canales 1–2:** entradas externas conmutables `MIC` / `LINE` (atenuación `-30 dB` en `LINE`).
  - **Canales 3–6:** entradas conmutables `MIC` / retorno de cinta dedicado (`tape return`) con salida de línea a cinta (`TAPE LINE OUT`), permitiendo trabajar con un grabador de 4 pistas sin reconectar cables.
- **Preamplificadores (`PreampMtr642`):**
  - Impedancia de entrada jack: **`50 kΩ`**, adecuada para micrófonos de alta impedancia y niveles de línea reduciendo ganancia (`VERIFIED_CONTEMPORARY`, HSR jun. 1984).
  - Atenuación `LINE` en CH 1–2: **`-30 dB`** (`VERIFIED_CONTEMPORARY`, HSR jun. 1984).
  - Rango exacto de ganancia (`MIC/LINE GAIN`), headroom, ruido (`EIN`), THD, transistores/operacionales (TL072/TL074/NE5532/4558 son únicamente referencias típicas de la época, **no verificadas en el MTR 6-4-2**): **`PENDING`**.
- **Ecualización fija de 3 bandas (`EqMtr642`):**
  - **LOW:** `80 Hz` shelving (`VERIFIED_CONTEMPORARY`, HSR jun. 1984).
  - **MID:** `2 kHz` banda ancha (`VERIFIED_CONTEMPORARY`, HSR jun. 1984 — Ian Gilby destaca el ancho de banda muy amplio para evitar carácter excesivamente "peaky").
  - **HIGH:** `12 kHz` shelving (`VERIFIED_CONTEMPORARY`, HSR jun. 1984).
  - **Rango:** aproximadamente **`±18 dB`** (`VERIFIED_CONTEMPORARY`, HSR jun. 1984).
  - Factor Q exacto, pendientes (6 vs. 12 dB/oct), simetría boost/cut y topología activa (Baxandall/Wien/gyrator): **`PENDING`**.
- **Auxiliares y monitorización (`VERIFIED_CONTEMPORARY`, HSR jun. 1984):**
  - **AUX 1:** envío mono foldback/cue con salida `AUX 1 OUT` trasera; selector pre/post-fader en canales 1–2 y función `TAPE CUE` + `MONITOR PAN` independiente en canales 3–6.
  - **AUX 2:** envío mono fijo post-fader con jacks traseros dedicados `Send` y `Return`; `Aux 2 Return` con nivel, `Pan` y botones de asignación a cualquiera de los 4 grupos (y bus estéreo según ruta).
  - **Retorno 2 pistas (`2 TRACK IN`):** monitorización sin reconectar cables.
- **Inserciones de canal (`HALLAZGO CRÍTICO DE DISCREPANCIA`):**
  - La reseña de *Home & Studio Recording* (junio de 1984, `mu:zines #4046`) **sí documenta zócalos `Insert` por canal en jack estéreo TRS (`tip = send`, `ring = return`)** (`VERIFIED_CONTEMPORARY`).
  - No especifica con diagrama esquemático el punto eléctrico exacto (pre-EQ vs. post-EQ vs. post-fader), impedancias ni niveles de inserción (`PENDING`).
  - **Acción en esta fase:** **NO** se habilitan en código; solo se registra la discrepancia frente a la nota actual de `Mtr642MixerUnit.ts`.
- **Medición y utilidades:**
  - LED rojo **`PPI`** (*Peak Programme Indicator*) de pico por canal (`VERIFIED_CONTEMPORARY`, HSR jun. 1984). Sin vúmetros de aguja por canal.
  - PFL y talkback: no documentados en la MTR 6-4-2.
  - **Especificaciones eléctricas de banco (THD, respuesta en frecuencia, diafonía entre buses, headroom, SNR/ruido residual):** **`PENDING`**.

---

## 9. Interacción Física y Eléctrica: R504 + MTR 6-4-2

- El **R504** no incluye mezclador completo ni EQ por canal: expone 4 salidas `LINE OUT` (RCA), 4 entradas `LINE IN` / `MIC IN` (jack 1/4") y monitorización propia.
- La **MTR 6-4-2** conecta de forma complementaria:
  - `TAPE LINE OUT 1–4` (desde los 4 grupos de la MTR 6-4-2) → `LINE IN 1–4` del R504.
  - `LINE OUT 1–4` (RCA off-tape del R504) → retornos dedicados en canales `3–6` de la MTR 6-4-2.
- **Observación de niveles/conectores reales:** el R504 usa RCA en `LINE OUT` y jacks 1/4" en `LINE IN`; la MTR 6-4-2 usa exclusivamente jacks 1/4" en su panel trasero (`VERIFIED_CONTEMPORARY`). La adaptación de cableado e impedancia exacta (`-10 dBV` vs. `0 dBu` nominales) no está medida ni documentada en manual primario (`PENDING`).
- **Independencia estricta:** el acoplamiento es externo (como dos unidades de estudio separadas). Ningún circuito PRE o EQ de la MTR 6-4-2 forma parte del R504 aislado.

---

## 10. Auditoría Documental de Parámetros DSP Implementados (Sin Modificar Código)

### 10.1 Auditoría del ARIA STUDIOTRACK IIII R504

| Módulo / Archivo | Parámetro DSP actual | Valor implementado | Estado en código | Clasificación documental real | Hallazgo de auditoría |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AriaR504HeadStage.ts` | `prototypeEffectiveGapMeters` | `1.5e-6` m (1,5 µm) | `APPROXIMATION` | `APPROXIMATION` | Coherente y honesto (`f_null = 63,5 kHz` a 3¾ ips). Dato físico real `PENDING`. |
| `AriaR504HeadStage.ts` | `recordCoreLossCornerHz` | `18500` Hz | `APPROXIMATION` | `APPROXIMATION` | Conservador de 1.er orden; no deriva de inductancia medida (`PENDING`). |
| `AriaR504HeadStage.ts` | `playbackCoreLossCornerHz` | `20500` Hz | `APPROXIMATION` | `APPROXIMATION` | Conservador de 1.er orden; independiente de grabación (`PENDING`). |
| `AriaR504HeadStage.ts` | `headBumpGainDb` / `headBumpFreqHz` / `Q` | `0 dB` / `58 Hz` / `1.2` | `APPROXIMATION` | `APPROXIMATION` | Correctamente neutralizado (bypassed a 0 dB) al no existir medición aislada. |
| `AriaR504HeadStage.ts` | `nominalAzimuthLossDb` / `azimuthSensitivityScale` | `0 dB` / `1.0` | `APPROXIMATION` | `APPROXIMATION` | Referencia nominal neutra; tolerancia de fábrica `PENDING`. |
| `AriaR504HeadStage.ts` | `crosstalkAttenuationDb` / `crosstalkFloorDb` | `50` dB (`-50 dB`) | `VERIFIED` | `VERIFIED_CONTEMPORARY` *(sistema)* / `PENDING` *(cabezal aislado)* | *Fourplay* cita `-50 dB` a **nivel sistema** sin frecuencia de prueba. En DSP se aplica como diafonía adyacente (`0.00316228`). Debe mantenerse la advertencia sistema ≠ cabezal. |
| `AriaR504HeadStage.ts` / `Config.ts` | `eraseResidualDb` | `-68` dB | `APPROXIMATION` | `APPROXIMATION` | `erase ratio` de fábrica `PENDING`. |
| `AriaR504HeadStage.ts` / `Config.ts` | `eraseToRecGapMeters` | `0.0085` m (8,5 mm) | `APPROXIMATION` | `APPROXIMATION` | Sin plano mecánico del bloque (`PENDING`). |
| `AriaR504Config.ts` | `wowFlutterPeakDinPercent` / `wowFlutterRmsJisPercent` | `0.08 %` / `0.045 %` | `APPROXIMATION` | `APPROXIMATION` | *Fourplay* solo dice `"adequate"`; sin cifra porcentual de fábrica (`PENDING`). |
| `AriaR504Config.ts` | `playbackEqCornerHz` | `2274` Hz | `VERIFIED` | `INFERRED` | Correcto teóricamente desde IEC II `70 µs` (`2273,6 Hz`), aunque el circuito RC real está `PENDING`. |
| `AriaR504Config.ts` | `playbackEqShelfDb` | `-1.5` dB | `APPROXIMATION` | `APPROXIMATION` | Valor por defecto de `MagneticTapeStage` en C.A.S.E.; no verificado en hardware R504. |
| `AriaR504Config.ts` | `solDriveScale` | `1.45` | `APPROXIMATION` | `APPROXIMATION` | Valor por defecto de `MagneticTapeStage` en C.A.S.E.; no medido sobre R504. |
| `AriaR504Config.ts` | `hfSplitterHz` | `13000` Hz | `APPROXIMATION` | `APPROXIMATION` | Alineado al límite de sistema `13 kHz` (*Fourplay*), sin tolerancia ±dB. |
| `AriaR504Config.ts` | `bias.frequencyHz` | `0` (`PENDING`) | `PENDING` | `PENDING` | Honestamente sin inventar frecuencia ultrasónica. |
| `AriaR504Config.ts` | `publishedSnrDb` | `70` dB | `VERIFIED` | `VERIFIED_CONTEMPORARY` *(sistema + NR)* | Ponderación no declarada (`PENDING`). |
| `AriaR504System.ts` | `extSourceScale` (`mic` vs `line`) | `1.85` vs `1.0` | Comentario `APPROXIMATION` | `APPROXIMATION` | Relación real de sensibilidad `MIC/LINE` en dB está `PENDING` (típico 30–50 dB en hardware; `1.85` ≈ +5,3 dB es escala operativa interna de trabajo). |
| `AriaNR.ts` | `approxSplitFreqHz` | `1850` Hz | `APPROXIMATION` | `APPROXIMATION` | Principio real confirmado (`VERIFIED_CONTEMPORARY`), pero parámetros exactos (`split`, `curve`, `ratio`, `threshold`, `attack`, `release`, IC) están `PENDING`. |
| `AriaNR.ts` | `approxMaxBoostDb` | `8.5` dB | `APPROXIMATION` | `APPROXIMATION` | Aproximación matemática reversible. |
| `AriaNR.ts` | `approxEnvelopeAttackMs` / `ReleaseMs` | `4.5` ms / `48` ms | `APPROXIMATION` | `APPROXIMATION` | Aproximación matemática reversible. |
| `AriaNR.ts` | `approxKneeLevel` | `0.045` | `APPROXIMATION` | `APPROXIMATION` | Aproximación matemática reversible. |
| `PreampAriaR504.ts` | `inputImpedanceOhms` | `50000` Ω | `PENDING` | `PENDING` | Aproximación operativa; impedancia real del R504 no documentada (no confundir con los `50 kΩ` verificados de la MTR 6-4-2). |
| `PreampAriaR504.ts` | `micNominalVolts` / `lineNominalVolts` / `maxInputVolts` | `0.001` / `0.316` / `3.16` V | `APPROXIMATION` | `APPROXIMATION` | Estimaciones operativas estándar (`-60 dBV` / `-10 dBV` / `+10 dBV`), sin medición de banco. |
| `PreampAriaR504.ts` | `trimRangeDb` | `40` dB | `APPROXIMATION` | `APPROXIMATION` | Rango real de `INPUT` no publicado. |
| `PreampAriaR504.ts` | `harmonicColor` / `electronicNoiseInternal` / `inputReferredNoiseInternal` | `0.008` / `1.8e-5` / `1.8e-7` | `APPROXIMATION` | `APPROXIMATION` | Sin THD/EIN medidos del preamplificador R504. |
| `PreampAriaR504.ts` | Filtro HPF de acoplamiento AC | `1.2` Hz | `APPROXIMATION` | `APPROXIMATION` | Sin esquema de capacitores de acoplamiento. |

### 10.2 Auditoría de la MTR 6-4-2

| Módulo / Archivo | Parámetro DSP actual | Valor implementado | Estado en código | Clasificación documental real | Hallazgo de auditoría |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PreampMtr642.ts` | `inputImpedanceOhms` | `50000` Ω | `VERIFIED` | `VERIFIED_CONTEMPORARY` | Respaldado por *Home & Studio Recording* (jun. 1984, `mu:zines #4046`). |
| `PreampMtr642.ts` | `ch12LinePadDb` | `-30` dB | `VERIFIED` | `VERIFIED_CONTEMPORARY` | Respaldado por *Home & Studio Recording* (jun. 1984, `mu:zines #4046`). |
| `PreampMtr642.ts` | `approxMaxGainDb` / `approxSaturationKnee` / `approxNoiseFloorRms` | `42` dB / `1.35` / `3.2e-5` | `APPROXIMATION` | `APPROXIMATION` | Headroom, ganancia máxima real y EIN están `PENDING`. |
| `EqMtr642.ts` | `lowFreqHz` / `midFreqHz` / `highFreqHz` | `80 Hz` / `2000 Hz` / `12000 Hz` | `VERIFIED` | `VERIFIED_CONTEMPORARY` | **Confirmado** en *Home & Studio Recording* (jun. 1984, `mu:zines #4046`). No requiere degradación a `APPROXIMATION`, pero sí aclarar que proviene de reseña contemporánea y no de esquema de fábrica. |
| `EqMtr642.ts` | `gainRangeDb` | `±18` dB | `VERIFIED` | `VERIFIED_CONTEMPORARY` *(aprox. publicada)* | Reseña dice *"around 18dB of cut and boost"*. Tolerancia exacta y simetría boost/cut `PENDING`. |
| `EqMtr642.ts` | `approxMidQ` / `approxShelfQ` | `0.65` / `0.65` | `APPROXIMATION` | `APPROXIMATION` | Coherente con la descripción *"very wide EQ bandwidths"*, pero Q real no medido (`PENDING`). |
| `Mtr642MixerUnit.ts` | `insertsStatus` | `null` (`PENDING`, deshabilitadas) | `PENDING` | **`VERIFIED_CONTEMPORARY` (existencia física)** / `PENDING` (punto exacto en circuito) | **DISCREPANCIA DOCUMENTAL:** el comentario de código dice que no está confirmada su existencia, pero HSR jun. 1984 (`#4046`) **sí menciona `Insert` TRS (`tip=send, ring=return`) por canal**. **No habilitado en código** en esta fase exclusivamente documental. |
| `Mtr642MixerUnit.ts` | `faderLengthMm` | `105` mm | `VERIFIED` | `VERIFIED_CONTEMPORARY` / verificar facsímil | Consta en ficha técnica; requiere verificación directa en el facsímil original si se audita ergonomía física. |
| `Mtr642MixerUnit.ts` | `ppiThreshold` | `NOMINAL_0VU_INTERNAL * 2.5` (~`+8 dB`) | Sin tag | `APPROXIMATION` | Umbral exacto en dBu/dBV del LED `PPI` real está `PENDING`. |
| `Mtr642MixerUnit.ts` | `fader105mmToGain` (`pow(c/0.75, 1.7)`) | Ley exponencial | Sin tag | `APPROXIMATION` | Ley de taper real del potenciómetro deslizante (A/B log) `PENDING`. |

---

## 11. Tabla Maestra Independiente — ARIA STUDIOTRACK IIII R504 (1984)

| Parámetro | Valor | Unidad | Estado de evidencia | Fuente | Justificación | Confianza | Limitaciones |
| :--- | :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| Denominación canónica | `ARIA STUDIOTRACK IIII R504` | texto | `VERIFIED_PRIMARY` | Placa frontal `.webp` | Rotulación original visible (`IIII`) | Alta | Variantes `III`/`504` aparecen en prensa |
| Fabricante / origen | Aria (Arai & Co., Nagoya, Japón) | texto | `VERIFIED_CONTEMPORARY` | OTT abr./jun. 1984 | Marca y origen históricos | Alta | Sin catálogo japonés de fábrica |
| Año de lanzamiento | `1984` | año | `VERIFIED_CONTEMPORARY` | OTT abr. 1984 | Primera reseña UK auditada | Alta | Fecha exacta de inicio de producción en Japón no conocida |
| Peso | `7,5` | kg | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | Dato publicado de comparativa | Alta | — |
| Consumo eléctrico | `20` | W | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | Dato publicado de comparativa | Alta | — |
| Velocidad nominal | `3,75` (`9,525`) | ips (cm/s) | `VERIFIED_PRIMARY` | Etiqueta frontal `.webp` / OTT abr. 1984 | Rotulado `"9.5 cm/s"` en puerta | Alta | Solo velocidad fija doble |
| Pitch variable | `±10` | % | `VERIFIED_CONTEMPORARY` | OTT abr. 1984 | Rango declarado en reseña | Alta | Tolerancia real no medida |
| Formulación recomendada | CrO₂ / High Bias (Type II), C-60/C-90 | — | `VERIFIED_PRIMARY` | Etiqueta frontal `.webp` | Texto literal `"chrome dioxide (CrO2)"`, C-120 no recomendada | Alta | Sin marca específica de fábrica documentada |
| Ecualización de cinta | `70` | µs | `VERIFIED_CONTEMPORARY` | OTT abr. 1984 + etiqueta CrO₂ | Estándar IEC II Type II | Alta | Esquina `2273,6 Hz` es `INFERRED`; red RC real `PENDING` |
| Arquitectura motriz | Capstan FG servo + reel DC | — | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | Descrita en ficha técnica | Media-Alta | Nº exacto de motores y OEM `PENDING` |
| Wow & flutter porcentual | `null` (`"adequate"`) | % | `PENDING` | *Fourplay*, OTT jun. 1984 | Solo calificación verbal sin % | Baja | DSP usa `0,08 % / 0,045 %` (`APPROXIMATION`) |
| Respuesta en frecuencia (sistema) | `50–13 000` | Hz | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | `"Aria quotes 50Hz to 13k"` | Media | Tolerancia ±dB y nivel ref. `PENDING`; ≠ cabezal aislado |
| Diafonía / separación (sistema) | `-50` | dB | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | `"and the rest at -50dB"` | Media | Frecuencia de prueba `PENDING`; ≠ cabezal aislado |
| Relación S/N con Aria NR (sistema) | `70` | dB | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | `"Aria 70dB... with NR"` | Media | Ponderación (A / IHF-A / DIN) `PENDING` |
| THD individual (sistema) | `null` | % | `PENDING` | *Fourplay*, OTT jun. 1984 | Solo rango de clase `1–1,5 %` | Baja | No atribuible individualmente al R504 |
| Aria NR (principio) | Realce rec mids/highs + compresión play | — | `VERIFIED_CONTEMPORARY` | *Fourplay*, OTT jun. 1984 | Sistema propietario fijo activo | Alta | Topología, split, ratio, atk/rel e IC `PENDING` |
| EQ convencional por canal | Ausente | — | `VERIFIED_CONTEMPORARY` | OTT abr. 1984 / guía 2008 / panel | Sin perillas ni etapa EQ en canal | Alta | Confirmado como grabador sin mezclador completo |
| OEM / P/N / material / `g` / `L` / `R_dc` cabezal | `null` | varios | `PENDING` | Sin manual de servicio | No publicado en fuentes auditadas | Nula | DSP usa `1,5 µm`, `18,5/20,5 kHz` (`APPROXIMATION`) |
| Frecuencia / corriente bias y borrado | `null` | Hz / mA | `PENDING` | Sin manual de servicio | No publicado | Nula | Modelo `implicit-linearization` |
| `PreampAriaR504` (impedancia/EIN/headroom/IC) | `null` | Ω / dBu / dB | `PENDING` | Sin manual de servicio | No publicado | Nula | DSP usa `50 kΩ` (`PENDING`) y escalas `APPROXIMATION` |

---

## 12. Tabla Maestra Independiente — MTR 6-4-2 (1984)

| Parámetro | Valor | Unidad | Estado de evidencia | Fuente | Justificación | Confianza | Limitaciones |
| :--- | :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| Denominación | `MTR 6-4-2` (`6:4:2`) | texto | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 / E&MM feb. 1984 | Modelo histórico británico | Alta | — |
| Fabricante / origen | MTR Ltd. (Reino Unido) | texto | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 / E&MM 1984 | Fabricación británica | Alta | — |
| Año / Precio UK | `1984` / `£226` | año / GBP | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 / E&MM feb. 1984 | RRP incluyendo IVA | Alta | — |
| Arquitectura | 6 canales / 4 grupos / 2 buses estéreo | — | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 | CH 3–6 actúan como retornos de cinta | Alta | — |
| Chasis | Metal prensado marrón + madera de pino | — | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 | Descripción física directa | Alta | Dimensiones y peso `PENDING` |
| Impedancia de entrada jack | `50` | kΩ | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Apta para micro alta impedancia / línea | Alta | Respuesta en entrada balanceada/baja Z `PENDING` |
| Atenuación `LINE` (CH 1–2) | `-30` | dB | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Conmutable `MIC`/`LINE` | Alta | Tolerancia real no medida |
| EQ fijo LOW | `80` (shelving) | Hz | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Publicado por Ian Gilby | Alta | Pendiente/Q y circuito `PENDING` |
| EQ fijo MID | `2000` (banda ancha) | Hz | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Publicado por Ian Gilby | Alta | Q exacto `PENDING` (DSP usa `0,65`) |
| EQ fijo HIGH | `12 000` (shelving) | Hz | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Publicado por Ian Gilby | Alta | Pendiente/Q y circuito `PENDING` |
| Rango EQ | `±18` (aprox.) | dB | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | `"around 18dB of cut and boost"` | Media-Alta | Exactitud/simetría en extremos `PENDING` |
| Inserciones de canal | Jack estéreo TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Existencia reportada en reseña | Media-Alta | **No habilitadas en código**; punto exacto (pre/post-EQ) y niveles `PENDING` |
| AUX 1 | Pre/post-fader mono / `TAPE CUE` | — | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Foldback cue | Alta | Nivel nominal de salida `PENDING` |
| AUX 2 | Post-fader mono `Send`/`Return` + pan/grupos | — | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Envío compartido de efectos | Alta | Nivel nominal `PENDING` |
| Medición por canal | LED rojo `PPI` de pico | — | `VERIFIED_CONTEMPORARY` | HSR jun. 1984 (`#4046`) | Sin VU meters de canal | Alta | Umbral exacto de disparo `PENDING` |
| Operacionales / semiconductores | `null` | — | `PENDING` | Sin esquema | No verificados en fuentes primarias | Nula | No se asumen TL072/NE5532/4558 |
| THD / SNR / headroom / respuesta en frecuencia | `null` | varios | `PENDING` | Sin manual ni banco | No publicados en extractos auditados | Nula | Medición física necesaria |

---

## 13. Discrepancias y Conflictos Documentales

1. **Manual de servicio R504 (*Transanalog* vs. disponibilidad pública):** *Transanalog* lista comercialmente un `Aria R504 Service Manual`, pero no es de acceso público y no fue obtenido ni examinado. No debe confundirse con disponer del manual.
2. **Guía de propietario R504 (2008) vs. manual de 1984:** `boombox.sk/files/PDF/aria_studiotrack_iiii_504.pdf` es un documento redactado en Word en mayo de 2008 (`Author: Rick`), no un manual original de fábrica.
3. **Existencia de Aria NR:** foros modernos afirman erróneamente que el R504 no tiene reducción de ruido; *One Two Testing* (abr. y jun. 1984) confirman un sistema propietario fijo activo.
4. **PAN en bounce del R504:** *OTT* (abr. 1984) instruye pan a L/R; la guía 2008 (pág. 8) instruye pan centrado. Sin esquema, la topología exacta de suma de bounce permanece `PENDING`.
5. **Inserciones de canal en MTR 6-4-2:** `Mtr642MixerUnit.ts` documenta que las 6 inserciones no están confirmadas (`PENDING`, ocultas/deshabilitadas), mientras *Home & Studio Recording* (jun. 1984, `mu:zines #4046`) **sí describe zócalos `Insert` con jack estéreo (`tip = send`, `ring = return`)**. Mantener deshabilitadas en código hasta decisión de una fase futura y verificación de su ubicación exacta en el canal (pre-EQ vs. post-EQ).
6. **Etiqueta `VERIFIED` de `EQ` en `Mtr642MixerUnit.ts`:** respaldada por prensa contemporánea (*HSR* jun. 1984), aunque **no** por esquema de fábrica; conviene recordar que `Q = 0,65` y las curvas biquad son aproximaciones.

---

## 14. Preguntas Clave de Verificación (Referencia de Cierre)

Las 17 preguntas obligatorias quedan respondidas en forma concisa y trazable en el informe final de cierre correspondiente a esta reconstrucción documental.

---

## 15. Matriz de Identidad de Componentes Originales (Arquitectura C.A.S.E.)

| Máquina / Equipo | Módulo original | Tipo | Estado documental | ¿Intercambiable en entorno modular C.A.S.E.? | ¿Obligatorio cuando la máquina queda aislada? |
| :--- | :--- | :---: | :--- | :--- | :---: |
| **ARIA STUDIOTRACK IIII R504** | `PreampAriaR504` | PRE | `PENDING` (topología/EIN/headroom); `APPROXIMATION` (DSP) | Sí, sujeto a contratos eléctricos/DSP de compatibilidad | **SÍ (exclusivo de fábrica)** |
| **ARIA STUDIOTRACK IIII R504** | `none` *(sin EQ convencional de canal)* | EQ | Ausente / no documentado | N/A (EQ de cinta `70 µs` y `Aria NR` **no** son módulos de EQ de consola) | **SÍ (sin EQ por canal)** |
| **ARIA STUDIOTRACK IIII R504** | `aria-r504-head` | HEAD | `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL` | **NO** (exclusivo e inmutable de `aria-r504`) | **SÍ (exclusivo de fábrica)** |
| **MTR 6-4-2** | `PreampMtr642` | PRE | `VERIFIED_CONTEMPORARY` (`50 kΩ`, `-30 dB` LINE) / `PENDING` (IC/EIN) | Sí, sujeto a contratos eléctricos/DSP de compatibilidad | **SÍ (exclusivo de fábrica)** |
| **MTR 6-4-2** | `EqMtr642` | EQ | `VERIFIED_CONTEMPORARY` (`80 Hz / 2 kHz / 12 kHz`, ~`±18 dB`) / `APPROXIMATION` (Q) | Sí, sujeto a contratos eléctricos/DSP de compatibilidad | **SÍ (exclusivo de fábrica)** |

---

## 16. Evaluación de Compatibilidad Modular (Nota Arquitectónica)

- Los preamplificadores (`PreampAriaR504`, `PreampMtr642`) y el ecualizador (`EqMtr642`) están correctamente aislados en archivos independientes bajo `src/dsp/preamps/` y `src/dsp/equalizers/`.
- **Prohibición histórica:** cuando `aria-r504` se ejecuta como producto aislado, no puede sustituirse `PreampAriaR504` por `Preamp244`, ni acoplarse `EqMtr642` como si fuera nativo del R504.
- **Restricción MTR 6-4-2:** no fusionar `PreampMtr642` ni `EqMtr642` con Yamaha MM30 ni otros mezcladores.

---

## 17. Riesgos de Reconstrucción y Fidelidad

1. **Riesgo de sobreajuste a prensa:** tratar `50 Hz–13 kHz`, `-50 dB` y `70 dB` del R504 como mediciones de cabezal aislado distorsionaría la cadena física real.
2. **Riesgo de confusión de etapas:** modelar `Aria NR` como EQ estático o duplicar `70 µs` en consola produciría una respuesta irreal.
3. **Riesgo en `MTR 6-4-2`:** asumir op-amps (`TL072`/`NE5532`) o valores de Q/pendiente exactos sin esquema introduce coloraciones arbitrarias.
4. **Riesgo en `PreampAriaR504`:** la impedancia `50000 Ω` actual coincide numéricamente con la de la MTR 6-4-2, pero en el R504 carece de respaldo documental y podría corresponder a otra impedancia de entrada real.

---

## 18. Información Faltante Prioritaria (Búsqueda Futura)

1. **Adquisición/examen del `Aria R504 Service Manual`** (referencia comercial detectada en `transanalog.com`).
2. **Auditoría directa del artículo de *Mix* (julio de 1984)** sobre el R504 (actualmente HTTP 403 en `worldradiohistory.com`).
3. **Inspección técnica directa de los videos de desmontaje *Tetrakan*** (capturas de placas PCB, códigos de IC de Aria NR y preamp, etiquetas del motor capstan y del bloque de cabezales).
4. **Esquema eléctrico o manual de servicio de la MTR 6-4-2** (MTR Ltd., UK), incluyendo topología del EQ de 3 bandas, punto exacto de inserción TRS y referencias de op-amps.

---

## 19. Protocolo de Mediciones Físicas Necesarias (Banco de Laboratorio)

En caso de acceder a una unidad física **R504** y/o **MTR 6-4-2** funcionales:

### ARIA STUDIOTRACK IIII R504
1. **Cabezales (aislados):** inspección macro con escala calibrada (tipo combinado vs. discreto, ancho de pista y guarda, aspecto de núcleo), medición con puente LCR (`R_dc`, `L` a 100 Hz / 1 kHz / 10 kHz, capacitancia parásita, autorresonancia), prueba de cinta de calibración para respuesta de reproducción aislada y *head bump*, prueba de *erase ratio* en dB.
2. **Bias y borrado:** osciloscopio / frecuencímetro sobre punto de prueba de cabezal (frecuencia exacta, forma de onda, distorsión armónica del oscilador, corriente RMS de bias y borrado).
3. **Preamplificador:** impedancia real de entrada MIC/LINE, ganancia mínima/máxima en dB, punto de recorte (1 % THD), EIN ponderado/sin ponderar, respuesta en frecuencia sin cinta.
4. **Aria NR:** barrido de amplitud por frecuencia (entrada→salida pre-cinta en grabación y pos-cinta en reproducción) a −40 / −30 / −20 / −10 / 0 / +6 dB para reconstruir curva de realce, frecuencia de transición, ratio, umbral y constantes de ataque/liberación; identificación visual del IC/circuito en PCB.
5. **Transporte y sistema:** wow & flutter DIN peak / JIS RMS con cinta patrón de 3,15 kHz, espectro del zumbido mecánico/eléctrico del motor, diafonía adyacente a 1 kHz / 3,15 kHz / 10 kHz, THD a 315 Hz / 1 kHz @ 0 VU y relación S/N con ponderación explícita (A / IHF-A / sin ponderar).

### MTR 6-4-2
1. **Canal completo:** impedancia de entrada real, atenuación exacta `LINE` (`-30 dB`), ganancia máxima de `MIC/LINE GAIN`, THD, ruido residual / EIN, headroom máximo antes de clipping y umbral exacto de encendido del LED `PPI`.
2. **EQ de 3 bandas:** barridos de respuesta en magnitud y fase en posiciones mínimo/centro/máximo para LOW, MID y HIGH (determinación real de Q, pendientes, asimetría y posibles interacciones entre bandas).
3. **Inserciones TRS:** trazado físico de continuidad para confirmar ubicación exacta (pre-EQ vs. post-EQ vs. post-fader), impedancia de salida send/entrada return y nivel nominal de operación.
4. **Electrónica interna:** fotografía de alta resolución de PCB para identificar ICs operacionales, tensiones de fuente de alimentación y topología de buses de suma.

---

## 20. Registro de Decisiones de Preservación en Esta Fase

- **Cero modificaciones** a archivos `.ts`, `.tsx`, `.css`, `.json` o suites de prueba.
- **Inserciones MTR 6-4-2:** permanecen estrictamente deshabilitadas/ocultas pese a su mención documental en HSR jun. 1984.
- **Identidad R504:** preservada sin mezclar con TEAC/Tascam 244, ni atribuir PRE/EQ de la MTR 6-4-2.
- **Etiquetas de evidencia:** ningún valor `APPROXIMATION`, `INFERRED` ni `PENDING` fue ascendido artificialmente a `VERIFIED_PRIMARY`.

---

## 21. Referencias Cruzadas del Repositorio

- `/docs/ARIA_R504_HEAD_RESEARCH.md` — Investigación previa detallada del cabezal exclusivo `aria-r504-head`.
- `/src/dsp/heads/AriaR504HeadStage.ts` — Perfil inmutable y etapas REC/PLAY del cabezal.
- `/src/dsp/noise-reduction/AriaNR.ts` — Implementación aproximada de `Aria NR`.
- `/src/dsp/preamps/PreampAriaR504.ts` — Preamplificador independiente `PreampAriaR504`.
- `/src/machines/ariaR504/AriaR504Config.ts` — Configuración y matriz de compatibilidad Compact Cassette.
- `/src/machines/ariaR504/AriaR504System.ts` — Sistema de ejecución 4 pistas y bounce mono.
- `/src/dsp/preamps/PreampMtr642.ts` — Preamplificador independiente `PreampMtr642`.
- `/src/dsp/equalizers/EqMtr642.ts` — EQ fijo 3 bandas independiente `EqMtr642`.
- `/src/machines/mtr642/Mtr642MixerUnit.ts` — Unidad mezcladora externa `MTR 6-4-2`.
- `/src/machines/mtr642/Mtr642Types.ts` — Tipos de estado y telemetría `MTR 6-4-2`.

---

## 22. Conclusión Estructurada

1. **Confirmado:** Identidad canónica, origen, año, consumo (`20 W`), peso (`7,5 kg`), velocidad (`3¾ ips`), pitch (`±10 %`), cinta CrO₂ `70 µs` (C-60/C-90), motor capstan FG servo + carrete DC, principio activo fijo de `Aria NR`, ausencia de EQ convencional por canal y especificaciones de **sistema** (`50 Hz–13 kHz`, `-50 dB` diafonía, `70 dB` S/N con NR) en el R504; y arquitectura `6-4-2`, precio (`£226`), chasis, `50 kΩ`, `-30 dB` LINE, EQ fijo `80 Hz / 2 kHz / 12 kHz` (~`±18 dB`), AUX 1/2, LED `PPI` e **inserciones de canal TRS (`tip=send, ring=return`)** en la MTR 6-4-2.
2. **Parcialmente reconstruido:** Procedimiento de desmontaje del transporte R504 (*Tetrakan*), mapeo físico-eléctrico general de ambos equipos y acoplamiento externo R504 ↔ MTR 6-4-2.
3. **Aproximaciones utilizables con reservas:** Modelo Wallace causal (`1,5 µm`), pérdidas de núcleo (`18,5/20,5 kHz`), borrado (`-68 dB`), separación (`8,5 mm`), parámetros dinámicos de `AriaNR`, `PreampAriaR504`, `wow & flutter` (`0,08 / 0,045 %`), `Q = 0,65` en `EqMtr642`, ley de fader y umbral `PPI`.
4. **Pendiente (sin fuente primaria):** Manual de servicio del R504 examinado (solo listado en *Transanalog*), esquema/BOM/OEM/material/geometría/parámetros eléctricos y magnéticos del cabezal R504, frecuencia y corriente de bias/borrado, circuito interno de `Aria NR` y `PreampAriaR504`, THD y ponderaciones exactas; y en la MTR 6-4-2, esquemático, op-amps, THD/SNR/headroom, punto exacto de inserción TRS y curvas de fase/Q reales.
5. **Mediciones físicas necesarias:** Ejecución del protocolo de banco descrito en la Sección 19 sobre ejemplares físicos verificables de ambos equipos.

---

## 23. Actualización Aditiva — Fase Complementaria Forense Electrónica

La profundización sobre los seis **INSERTS TRS** de la MTR 6-4-2, preamplificadores originales de ambos equipos, EQ de 3 bandas, separación histórica de la revisión *Series 2* (1986), impedancia baja de MIC del R504 y cita textual del bounce/`PAN` (1984 vs. 2008) se documenta íntegramente en **`/docs/ARIA_R504_MTR642_ELECTRONIC_RECONSTRUCTION.md`**.

Hallazgos clave incorporados (sin cambios de código ni habilitación de INSERTS):
- **MTR 6-4-2:** confirmados los **6 INSERTS independientes** en CH 1–6 (*Home & Studio Recording*, dic. 1986, `mu:zines #1255`) con TRS `tip=send / ring=return` (`#4046`); dimensiones/peso (`13½" × 22½" × 4¾"`, `15 lbs 7 oz`, £258, *OTT* mayo 1985); routing con ambos pulsadores `"out"` → bus L/R; ruido solo notable en alta ganancia MIC; revisión `Series 2` (feb. 1986) separada de la unidad de 1984.
- **ARIA R504:** confirmada entrada **MIC de baja impedancia** (*OTT* abr. 1984, `#6517`) — incompatible conceptualmente con el valor provisional `50000 Ω` (`PENDING`) de `PreampAriaR504.ts`; documentada cita textual exacta del procedimiento de bounce con `PAN` izquierda/derecha (1984) frente a `PAN` centrado (guía 2008).
- **Auditoría técnica profunda PRE/EQ R504:** ver **`/docs/ARIA_R504_PRE_EQ_TECHNICAL_AUDIT.md`** para la auditoría línea a línea de `PreampAriaR504`, `AriaR504System`, `MagneticTapeStage` (`stageConfig = undefined` → `hfSplitterHz = 3200 Hz`), `AriaNR`, `AudioEngine` y `AudioEngineOfflineMixdownService` (solo lectura, sin cambios de código).


