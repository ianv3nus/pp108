# C.A.S.E. — Fase Complementaria de Investigación Forense Electrónica
## ARIA STUDIOTRACK IIII R504 (1984) + MTR 6-4-2 (1984)
### INSERTS — PREAMPLIFICADORES — ECUALIZADORES — ROUTING ANALÓGICO

> **Alcance estricto:** Fase **exclusivamente investigativa y documental**. **No se ha modificado código fuente, DSP, AudioWorklet, configuraciones, perfiles, comentarios ni pruebas.** Los seis INSERTS de la MTR 6-4-2 permanecen deshabilitados en el código.
>
> **Documentos base (no repetidos desde cero):**
> - `/docs/ARIA_R504_PHYSICAL_RECONSTRUCTION.md`
> - `/docs/ARIA_R504_HEAD_RESEARCH.md`

---

## Taxonomía de Evidencia

| Etiqueta | Significado |
| :--- | :--- |
| `VERIFIED_PRIMARY` | Fuente primaria de fábrica (manual de servicio, esquema, BOM, hoja de datos OEM, placa física legible). |
| `VERIFIED_CONTEMPORARY` | Prensa técnica o anuncio coetáneo de la época (1984–1986) verificado directamente. |
| `VERIFIED_SECONDARY` | Fuente secundaria posterior (guía de propietario 2008, video de desmontaje, ficha comercial). |
| `INFERRED` | Deducción técnica derivada de arquitectura confirmada o leyes físicas estándar (no medición directa). |
| `APPROXIMATION` | Parámetro operativo DSP implementado en C.A.S.E. a falta de dato físico verificado. |
| `PENDING` | Dato no localizado o pendiente de esquema original / inspección o medición física. |

---

## 1. Resumen Ejecutivo

Esta investigación forense complementaria profundiza exclusivamente en las incógnitas electrónicas pendientes de ambos equipos de 1984 y logra **seis hallazgos nuevos verificables**:

1. **MTR 6-4-2 — Seis INSERTS confirmados (`VERIFIED_CONTEMPORARY`):** *Home & Studio Recording* (dic. 1986, `"The Next Step"`, `mu:zines #1255`) confirma expresamente que **los seis canales de entrada (CH 1–6)** disponen de zócalos de inserción independientes utilizables tanto en grabación como en mezcla; sumado a *HSR* (jun. 1984, `#4046`), la conexión TRS es **`Tip = Send`, `Ring = Return`, `Sleeve = masa`**. Permanece **`PENDING`** la posición eléctrica exacta (pre-EQ vs. post-EQ vs. pre-fader), la normalización interna y los niveles/impedancias de envío y retorno.
2. **MTR 6-4-2 — Routing de asignación de buses (`VERIFIED_CONTEMPORARY`):** *One Two Testing* (mayo 1985, `"Mixer Special"`) confirma que los dos pulsadores de grupo asignan a **1–2** o **3–4**, y que **cuando ambos pulsadores están afuera (`"out"`), la señal pasa directamente al bus estéreo L/R de mixdown**. Además se confirman dimensiones/peso (`13½" × 22½" × 4¾"`, `15 lbs 7 oz` ≈ `7,0 kg`, RRP `£258` en mayo 1985) y fabricante (**MTR Ltd.**, fundada por Tony Reeves, Hertfordshire, UK).
3. **MTR 6-4-2 — Separación estricta de la revisión `Series 2` (feb. 1986):** *HSR* (feb. 1986, `"Fast Forward"`) reporta una actualización posterior `Series 2` con circuitería de bajo ruido, interruptor de red con LED y controles de monitorización/pan añadidos; estos rasgos **no** se mezclan retrospectivamente con la unidad original de **1984**.
4. **MTR 6-4-2 — Comportamiento de ruido y headroom (`VERIFIED_CONTEMPORARY`):** *HSR* (dic. 1986, `#1255`) indica que el ruido *"solo aparece realmente cuando se usa mucha ganancia de micrófono"*, mientras entradas de línea y microfonía cercana operan sin problemas y con generoso headroom cualitativo. Los operacionales internos, valores de `EIN`/`THD`/headroom en dBu y la topología exacta del EQ siguen **`PENDING`**.
5. **ARIA R504 — Impedancia de entrada de micrófono (`VERIFIED_CONTEMPORARY`):** *One Two Testing* (abr. 1984, Tony Bacon, `#6517`) describe explícitamente **`"a mic input (low impedance)"`** frente a una entrada de línea para guitarra, bajo o sintetizador. Esto **invalida como valor de micrófono** el marcador provisional `50000 Ω` (`PENDING`) de `PreampAriaR504.ts` (y reafirma que no debe confundirse con el jack de alta impedancia `50 kΩ` verificado de la MTR 6-4-2).
6. **ARIA R504 — Cita textual exacta del bounce y discrepancia `PAN` (`VERIFIED_CONTEMPORARY`):** *OTT* (abr. 1984, `#6517`) documenta explícitamente que para hacer bounce de pistas 1–2 hacia 4 se conmutan 1–2 a `"Send"` con **PAN totalmente a la izquierda**, y 4 a `"Rec"` con **PAN totalmente a la derecha**. Esto sugiere funcionalmente (`INFERRED`, no confirmado en esquema) un bus interno direccional o estéreo L/R para bounce, en conflicto directo con la guía secundaria de 2008 (que pide PAN centrado).

**Criterio arquitectónico preservado:** en el entorno modular completo de C.A.S.E. los módulos `PRE` y `EQ` compatibles pueden intercambiarse mediante contratos explícitos; cuando cada equipo queda **aislado**, conserva estrictamente sus módulos originales de fábrica (`PreampAriaR504` + ausencia de EQ convencional en R504; `PreampMtr642` + `EqMtr642` en MTR 6-4-2).

---

## 2. Incertidumbres Heredadas de la Investigación Anterior

| Equipo | Incertidumbre heredada | Estado tras esta fase forense |
| :--- | :--- | :--- |
| **MTR 6-4-2** | ¿Hay realmente 6 INSERTS independientes (CH 1–6)? | **Resuelta** (`VERIFIED_CONTEMPORARY`, HSR dic. 1986 `#1255`) |
| **MTR 6-4-2** | Punto exacto del INSERT (pre-PRE / post-PRE / pre-EQ / post-EQ / pre-fader) | **Abierta (`PENDING`)** — sin esquema ni mención textual explícita |
| **MTR 6-4-2** | Normalización interna TRS (half-plug, send-only, return-only, bypass) | **Abierta (`PENDING`)** — no verificable sin trazado físico/esquema |
| **MTR 6-4-2** | Niveles nominales/máximos e impedancias de INSERT | **Abierta (`PENDING`)** |
| **MTR 6-4-2** | Topología, ICs/transistores y diferencias eléctricas CH 1–2 vs. CH 3–6 (PRE) | **Parcial** (`50 kΩ`, `-30 dB` LINE CH 1–2, ruido en alta ganancia MIC confirmados; **ICs y esquema `PENDING`**) |
| **MTR 6-4-2** | Topología activa/pasiva, curva exacta y Q del EQ 3 bandas | **Parcial** (`80 Hz / 2 kHz / 12 kHz`, ~`±15–18 dB`, ancho amplio confirmados; **Q/esquema `PENDING`**) |
| **ARIA R504** | Topología, ICs/transistores, impedancias y ganancia del PRE MIC/LINE | **Parcial** (confirmado **MIC baja impedancia**; resto e ICs **`PENDING`**) |
| **ARIA R504** | Discrepancia `PAN` en bounce (L/R en 1984 vs. centro en 2008) | **Clarificada documentalmente, abierta eléctricamente (`PENDING`)** |

---

## 3. Registro Completo de Fuentes Nuevas y Reexaminadas

| Nombre | Fecha | Autor / Fabricante | Tipo de documento | URL / Referencia | Página / Sección | Dato relevante extraído | Confianza | Parámetros que respalda |
| :--- | :---: | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| *The Next Step* (*Home & Studio Recording*) | dic. 1986 | *HSR* (UK) | Artículo técnico contemporáneo | `muzines.co.uk/articles/the-next-step/1255` | Artículo completo (extractos verificados) | Confirma **inserts en las seis entradas** (grabación y mezcla); faders de largo recorrido; comportamiento de ruido (solo apreciable con alta ganancia MIC); generoso headroom en línea y micro cercano | Alta | MTR 6-4-2: cantidad de inserts (6), ruido/headroom cualitativo |
| *Mixer Special* (*One Two Testing*) | mayo 1985 | *One Two Testing* + Gateway Education Services | Comparativa técnica contemporánea | `muzines.co.uk` (referencia *OTT* mayo 1985) | Ficha *MTR Six-Four-Two (6/4/2)* | Precio **£258**, origen UK, **13½" × 22½" × 4¾"**, **15 lbs 7 oz** (~7,0 kg), pulsadores de grupo 1–2/3–4 (**ambos afuera → bus L/R**), AUX 1 pre/post en CH 1–2 y pre/Tape Cue en CH 3–6, AUX 2 mono post-fader | Alta | MTR 6-4-2: dimensiones, peso, lógica de routing, AUX 1/2 |
| *Fast Forward* (*Home & Studio Recording*) | feb. 1986 | *HSR* (UK) | Noticia de lanzamiento contemporánea | `muzines.co.uk` (*HSR* feb. 1986) | Columna *Fast Forward* | Anuncio de **MTR 6:4:2 Series 2** (bajo ruido, interruptor de red con LED, pan/volumen de monitor en canales) — permite separar revisión 1986 de la original 1984 | Alta | MTR 6-4-2: control de versiones históricas |
| *MTR 6-4-2 Mixer* (*Home & Studio Recording*) | jun. 1984 | Ian Gilby | Reseña técnica contemporánea | `muzines.co.uk` (`#4046`) | Reseña completa (extractos verificados) | Jacks traseros alineados por canal; **50 kΩ** jack MIC/LINE; **LINE −30 dB** en CH 1–2; CH 3–6 retornos de cinta + `TAPE CUE` + `Monitor Pan`; **EQ 80 Hz / 2 kHz / 12 kHz**, ~`15–18 dB` (banda ancha, contrastada con Yamaha RM804); **Insert TRS (`tip=send, ring=return`)**; doble salida de auriculares frontal | Alta | MTR 6-4-2: PRE, EQ, INSERT TRS, Tape Cue, auriculares |
| *Aria R504 Four Track Cassette Deck* (*One Two Testing*) | abr. 1984 | Tony Bacon | Reseña técnica contemporánea | `muzines.co.uk` (`#6517`) | pp. 80–81 (extractos textuales verificados) | **`"mic input (low impedance)"`** y línea para guitarra/bajo/sinte; cita textual exacta del **bounce** (`"Send"` + **PAN totalmente izq.** → `"Rec"` + **PAN totalmente der.**); zócalos RCA (*"effects interjection"*); 2 pares RCA de salida + 4 salidas RCA individuales + jack de pedal remoto | Alta | R504: impedancia baja MIC, controles, bounce/PAN 1984, E/S RCA |
| *Revisión cruzada ManualsLib* (guía *boombox.sk* 2008) | 2008 | *"Rick"* (no fábrica) | Guía de propietario secundaria | `manualslib.com/manual/1964966/...` *(HTTP 403 directo; resumen indexado)* | Setup/bouncing | Reitera jacks 1/4" frontales, RCA traseros, footswitch, VU individuales, solo/monitor y bouncing (se mantiene advertencia de procedencia 2008) | Baja | Solo contraste con prensa de 1984 |
| *Mix* (julio 1984) | jul. 1984 | George Petersen | Reseña contemporánea | `worldradiohistory.com/.../Mix-1984-07.pdf` | No accesible | HTTP 403 (Cloudflare). **No auditada** en bytes directos; no se inventan citas. | Nula (bloqueada) | Ninguno |
| *Transanalog* (inventario) | — | Tercero comercial | Ficha de catálogo | `transanalog.com` | Base de manuales | Lista físico *Aria R504 Service Manual* (*Fair Condition*). **No obtenido ni examinado.** | Media (solo existencia) | Existencia física de manual de servicio |
| *GroupDIY / Tapeheads / Gearspace / Sound On Sound / Reddit / japonés* | Varios | Comunidades técnicas | Búsquedas forenses negativas | Varios | — | **Sin esquemas, PCB legibles ni listas de IC** publicadas para MTR 6-4-2 ni Aria R504. | Baja (ausencia de hallazgo) | Confirma escasez real de documentación primaria |

*(Nota sobre atribución de la reseña de abril de 1984 del R504: un resumen de índice atribuyó erróneamente la entrada a E&MM, pero la fuente documentada de `mu:zines #6517` es Tony Bacon, One Two Testing, abril de 1984, pp. 80–81.)*

---

## 4. Reconstrucción Forense de los Seis INSERTS — MTR 6-4-2 (1984)

### 4.1 Existencia y distribución
- **Confirmación de cantidad (`VERIFIED_CONTEMPORARY`):** **Sí, existen seis (6) conectores INSERT independientes**, uno en cada canal de entrada (`CH 1–6`), situados en el panel trasero inclinado alineados con cada tira de canal (*HSR* jun. 1984 `#4046` + *HSR* dic. 1986 `#1255`: *"a separate effect can be independently patched into all six inputs (during recording or mixdown)"*).
- **Diferenciación respecto de AUX:** **no** deben confundirse con los dos envíos auxiliares (`AUX 1`, `AUX 2`). Cada INSERT actúa exclusivamente sobre un canal individual.
- **Identidad eléctrica entre CH 1–2 y CH 3–6:** **parcialmente abierta (`PENDING`)**. Ambos grupos exponen un conector INSERT TRS en la misma posición trasera de tira, pero sin esquema eléctrico no está verificado al 100 % si la red de resistencias/desacoplo de los canales de retorno de cinta (CH 3–6) es idéntica a la de CH 1–2.

### 4.2 Topología eléctrica y normalización TRS
- **Pinout confirmado (`VERIFIED_CONTEMPORARY`, *HSR* jun. 1984 `#4046`):**
  - `Tip` = **Send** (salida de envío del canal)
  - `Ring` = **Return** (entrada de retorno al canal)
  - `Sleeve` = **Masa (Ground)**
- **¿Inserto serie o paralelo?:** Funcionalmente descrito como inserto de procesador individual por canal (`"external effects device to be patched directly into a single input channel and back"`), compatible con topología **serie desbalanceada** TRS estándar (`INFERRED` de la función y del pinout `tip=send / ring=return`, **sin** confirmación por esquema).
- **Comportamiento de normalización interna:** **`PENDING`** (sin esquema, sin fotografía de contactos del jack ni prueba de continuidad):
  - En ausencia de conector insertado: ruta interna normalmente cerrada (si usa jack conmutado estándar — `INFERRED`, no verificado en PCB).
  - *Half-click / send-only / return-only / bypass automático / persistencia de send durante return*: **estrictamente `PENDING`** hasta prueba física con plug TS/TRS en banco.

### 4.3 Posición exacta en la ruta de señal
- **Estado: `PENDING` (no declarar pre-EQ ni post-EQ como hecho verificado).**
- Ninguna fuente contemporánea (*HSR* jun. 1984, *OTT* mayo 1985, *HSR* dic. 1986) ni esquema accesible declara literalmente si el punto de ruptura del INSERT está ubicado:
  - Antes del PRE *(improbable físicamente para inserto TRS de nivel de línea — `INFERRED`, pero no imposible sin esquema)*
  - **Entre PRE y EQ (`post-PRE / pre-EQ`)** — hipótesis común en mesas británicas de los años 80.
  - **Entre EQ y fader (`post-EQ / pre-fader`)** — también habitual.
  - **Después del fader (`post-fader`)** — poco probable si la reseña destaca su uso indistinto *"during recording or mixdown"* con control de nivel por fader.
- Por rigor forense, la posición respecto de `PRE`, `EQ`, `LED PPI`, `AUX 1/2`, `fader`, `PAN` y asignación a grupos permanece **`PENDING`**.

### 4.4 Parámetros eléctricos
- Nivel nominal de envío/retorno, nivel máximo (headroom), impedancia de salida de envío, impedancia de entrada de retorno, ganancia de lazo, ruido añadido, THD, ancho de banda, diafonía y comportamiento ante cargas bajas: **todos `PENDING`** (ninguna fuente pública los cuantifica). No se infiere `-10 dBV` ni `+4 dBu` solo por usar conector TRS de 1/4".

### 4.5 Implementación física y cableado
- Ubicación física: panel trasero inclinado, alineados con el resto de conectores de cada canal (`VERIFIED_CONTEMPORARY`).
- Tipo de zócalo (abierto de lámina conmutada vs. cerrado tipo Cliff/Rean), cableado a PCB (soldado directo vs. cableado plano), resistencias serie de protección (`100 Ω`–`1 kΩ` típicas) y condensadores de acoplamiento: **`PENDING`** (sin fotos internas legibles).

### 4.6 Contrato funcional futuro requerido por C.A.S.E. *(solo especificación documental — NO implementado)*
Antes de autorizar una implementación fiel en una fase futura, el contrato de cada uno de los seis INSERTS independientes (`ch-1..ch-6:insert`) requeriría definir explícitamente:
- `sendTap` (dependiente del punto físico verificado: `post-pre` vs. `post-eq` vs. `post-fader`).
- `returnInject` (reemplazo serie normalizado vs. comportamiento ante `send-only`).
- `jackMode` (`unplugged` / `send-only` / `full-trs-loop`) y `bypass` limpio sin clics.
- `sendLevelTrim` / `returnLevelTrim`, gestión de clipping y manejo estrictamente `mono`.
- `latencyCompensation` (0 muestras para procesadores causales / compensación opcional si aplica).
- Persistencia independiente por canal (6 estados separados, nunca acoplados a `AUX 1/2`).
- **Estado actual en código:** deshabilitados (`insertStatus: 'PENDING'`). **No habilitar todavía.**

---

## 5. Reconstrucción Forense del Preamplificador Original — MTR 6-4-2 (1984)

### 5.1 Diferencias documentadas CH 1–2 vs. CH 3–6
- **CH 1–2 (`VERIFIED_CONTEMPORARY`, *HSR* jun. 1984 `#4046` & *OTT* mayo 1985):**
  - Entrada jack de micrófono de alta impedancia: **`50 kΩ`** (apta también para línea reduciendo ganancia).
  - Entrada dedicada **`LINE` con atenuación nominal `-30 dB`** (sintetizadores, guitarras, cajas de ritmo).
  - Conmutador `MIC / LINE` por canal.
- **CH 3–6 (`VERIFIED_CONTEMPORARY`, *HSR* jun. 1984 `#4046` & *OTT* mayo 1985):**
  - Entrada jack de micrófono de alta impedancia: **`50 kΩ`**.
  - Conmutador `MIC / Tape Return` hacia el retorno de cinta dedicado del grabador de 4 pistas, con zócalo **`TAPE LINE OUT`** asociado para enviar hacia pista.
  - **Nota clave:** aunque CH 3–6 comparten la entrada jack de `50 kΩ` con CH 1–2, **no está confirmado por esquema** si la red de entrada del retorno de cinta es idéntica a la atenuación `-30 dB` de `LINE` en CH 1–2 (`PENDING`).

### 5.2 Ruido, headroom y topología interna
- **Comportamiento de ruido (`VERIFIED_CONTEMPORARY`, *HSR* dic. 1986 `#1255`):** *"noise only really rears its ugly head when a lot of mic gain is employed, whereas line inputs and close-miking present no problems."*
- **Headroom:** descrito cualitativamente como generoso en uso real (`VERIFIED_CONTEMPORARY`), pero sin cifra en dBu/dBV (`PENDING`).
- **Pendientes estrictos (`PENDING`):** topología interna (par diferencial discreto vs. entrada directa a operacional), ganancia mínima/máxima en dB, sensibilidad nominal en mV, nivel máximo de entrada, impedancia de salida, tensión de alimentación (`±12 V` / `±15 V` no confirmada), `EIN`, `THD`, respuesta en frecuencia, valores de condensadores/resistencias de realimentación, filtros subsónicos y ley del potenciómetro `MIC/LINE GAIN`.

### 5.3 Identificación de componentes activos y pasivos
- **Ningún número de parte verificado (`PENDING`).** No se atribuyen `TL071`, `TL072`, `TL074`, `NE5532`, `RC4558` ni `JRC4558`, ni referencias de transistores, resistencias o condensadores. La afirmación genérica en resultados secundarios de búsqueda sobre *"op-amps típicos de la época"* no constituye evidencia de este PCB.

---

## 6. Reconstrucción Forense del Ecualizador Original de Tres Bandas — MTR 6-4-2 (1984)

### 6.1 Datos verificados contemporáneamente (`VERIFIED_CONTEMPORARY`)
- Fuente: Ian Gilby, *Home & Studio Recording*, junio de 1984 (`mu:zines #4046`):
  - **LOW:** `80 Hz` (frecuencia fija).
  - **MID:** `2 kHz` (frecuencia fija).
  - **HIGH:** `12 kHz` (frecuencia fija).
  - **Rango de realce/atenuación:** aproximadamente **`±18 dB`** (otras síntesis del artículo expresan *"roughly 15 dB to 18 dB"*; se documenta esta ligera variación de redacción).
  - **Ancho de banda:** explícitamente descrito como **muy amplio** (comparado favorablemente por el reseñista frente al Yamaha RM804, que compartía frecuencias nominales prácticamente idénticas pero con respuesta *"peaky"*). *Nota:* esta comparación **no** implica circuito compartido con Yamaha.

### 6.2 Incógnitas de topología, componentes y ubicación
- **Topología (activo Baxandall / Wien / gyrator vs. pasivo), tipo exacto de filtros (shelving vs. peaking en extremos), interacción entre bandas, factor Q real, pendientes en dB/oct, fase y simetría boost/cut:** **`PENDING`**.
- **Componentes (ICs, valores R/C, potenciómetros lineales/con retén):** **`PENDING`**. *(Nota: los detentados centrales de EQ aparecen mencionados en contextos de revisión posterior `Series 2` de 1986; no se asumen en la unidad de 1984 sin verificación.)*
- **Posición en el routing (`INFERRED` / `VERIFIED_CONTEMPORARY` parcial):** posterior a la etapa de entrada `PRE`, y antes del `fader` y la asignación a buses (además el LED `PPI` actúa como indicador de pico de canal — ubicación exacta pre-EQ vs. post-EQ del detector `PPI` y del `INSERT` sigue **`PENDING`**).

### 6.3 Estado del modelo de respuesta matemática
- **Tipo de curva actual en `EqMtr642.ts`:** `lowshelf @ 80 Hz`, `peaking @ 2 kHz`, `highshelf @ 12 kHz`, rango `±18 dB`, **`Q = 0,65`**.
- **Clasificación honesta:** **curva aproximada (`APPROXIMATION`)** — coherente cualitativamente con *"wide EQ bandwidths"*, **no** derivada de esquema ni de medición física. Requiere barrido de magnitud y fase en banco.

---

## 7. Reconstrucción Forense del Preamplificador Original MIC/LINE — ARIA STUDIOTRACK IIII R504 (1984)

### 7.1 Nuevos datos verificados contemporáneamente
- Fuente: Tony Bacon, *One Two Testing*, abril de 1984, pp. 80–81 (`mu:zines #6517`):
  - **Entrada `MIC`:** jack frontal 1/4" descrito explícitamente como **`"low impedance"`** (`VERIFIED_CONTEMPORARY`).
  - **Entrada `LINE`:** jack frontal 1/4" independiente para guitarra, bajo o sintetizador (`VERIFIED_CONTEMPORARY`).
  - **Controles por canal:** selector `REC / PLAY / SEND`, control rotativo `INPUT`, control concéntrico `OUT / PAN`, vúmetro analógico `VU` (`VERIFIED_CONTEMPORARY`).
  - **Sin LED `OVERLOAD` separado:** la lectura visual recae exclusivamente en los 4 VU (`VERIFIED_CONTEMPORARY`).
  - **Sin EQ convencional por canal:** confirmado nuevamente (`VERIFIED_CONTEMPORARY`).

### 7.2 Auditoría crítica contra `PreampAriaR504.ts` y `AriaR504System.ts`
- **`inputImpedanceOhms = 50000` (`PENDING`):** **¡Alerta de inconsistencia física para MIC!** Al verificarse que la entrada de micrófono del R504 es de **baja impedancia** (*OTT* abr. 1984), un valor de `50 kΩ` **no** corresponde a una entrada MIC de baja impedancia (valor típico de época: rango de cientos de ohmios a pocos kΩ, **exacto `PENDING`**). Tampoco debe heredarse el `50 kΩ` verificado del MTR 6-4-2.
- **No verificados (`PENDING` / `APPROXIMATION`):**
  - Topología discreta vs. integrada vs. mixta (si MIC y LINE comparten etapa o usan etapas distintas).
  - Relación física entre control `INPUT` y nivel de grabación (`REC LEVEL`), y si existe atenuador previo o lazo de realimentación variable.
  - Sensibilidades nominales (`0.001 V` MIC / `0.316 V` LINE en DSP).
  - Techo máximo (`3.16 V` en DSP).
  - `trimRangeDb = 40 dB` en DSP.
  - `harmonicColor = 0.008` en DSP.
  - `electronicNoiseInternal` / `inputReferredNoiseInternal` en DSP.
  - HPF de acoplamiento AC a `1,2 Hz` en DSP.
  - `extSourceScale = 1.85` (~`+5,3 dB` MIC vs. LINE en `AriaR504System.ts`) — notablemente menor que una diferencia física típica MIC/LINE (30–50 dB); es solo un escalado operativo de sesión.
- **Componentes internos (ICs, transistores, R/C, alimentación):** **totalmente `PENDING`** (ni *Tetrakan* ni foros ni fuentes japonesas arrojan códigos legibles auditables).

---

## 8. Reconstrucción Forense de PAN, Monitorización y Bounce — ARIA R504 (1984)

### 8.1 Comparación textual de las dos fuentes en conflicto
1. **Tony Bacon, *One Two Testing*, abril de 1984 (`mu:zines #6517`, `VERIFIED_CONTEMPORARY`):**
   > *"Supposing you'd recorded bass and drum machine on to tracks 1 and 2. To send them combined to, say, 4, all you do is switch their select controls to 'Send' and the pan controls fully left, while those of 4 are set to 'Rec' and panned fully right. Record and play on the transport will roll the tape and combine the tracks on to 4, with relative levels pre-arranged and switches set for monitoring."*
2. **Guía de usuario `boombox.sk` (mayo de 2008, `VERIFIED_SECONDARY`, no fábrica):**
   - Describe `PAN` al **centro** durante bounce argumentando que las pistas son mono.

### 8.2 Evaluación funcional separada de las 4 funciones de `PAN`

| Función | Comportamiento documentado | Estado | Notas forenses |
| :--- | :--- | :---: | :--- |
| **1. `PAN` de monitorización (`MONITOR`)** | Posiciona los canales en el campo estéreo de auriculares / `MONITOR OUT L/R` cuando se selecciona `MIX` (frente a escucha individual 1–4). | `VERIFIED_CONTEMPORARY` | Coincide con ambos textos; ley de paneo (−3 dB vs. −4,5 dB vs. −6 dB) **`PENDING`**. |
| **2. `PAN` de mezcla (`MIXDOWN`)** | Posiciona canales en los dos pares de salida RCA (`MIXDOWN OUT L/R`). | `VERIFIED_CONTEMPORARY` | Control concéntrico `OUT / PAN` (`OUT` = nivel de salida del canal; `PAN` = panorama). |
| **3. `PAN` de grabación (`REC` normal)** | No hay evidencia de que el paneo modifique una pista externa individual al grabar directo a su propia pista; en el bounce descrito en 1984, la pista en `REC` se panea **a la derecha** para escucharla separada o evitar realimentación/suma errónea en el bus izquierdo. | `INFERRED` / `PENDING` | Hipótesis coherente con dos buses internos (`L` / `R`), **no confirmada en esquema**. |
| **4. `PAN` durante `BOUNCE` (`SEND → REC`)** | Conflicto abierto: **1984 exige `SEND` a izquierda y `REC` a derecha**; **2008 indica `PAN` centrado**. | **CONFLICTO / `PENDING`** | **No** se cambia el código DSP todavía. La prueba física definitiva consiste en hacer bounce real con `PAN` a izquierda, centro y derecha midiendo la señal que llega a la pista destino y a `MONITOR L/R`. |

### 8.3 Otros detalles verificados de ruta del R504 (`OTT` abr. 1984 `#6517`)
- **Efectos por canal (*"effects interjection"*):** pares de zócalos **RCA phono** (entrada/salida, normalmente puenteados con U-Joint según la documentación de usuario).
- **Salidas traseras:** 2 pares RCA (`MONITOR OUT L/R`, `MIXDOWN OUT L/R`) + **4 salidas RCA individuales** (para usar con mezclador externo) + jack de pedal remoto (`REMOTE FOOT SWITCH`).
- **Posición exacta de `EFFECT SEND/RETURN` y de `Aria NR` respecto del `U-Joint`:** **`PENDING`** (sin esquema).

---

## 9. Diagramas de Bloques Funcionales por Equipo

### 9.1 MTR 6-4-2 (1984) — *Diagrama funcional inferido / reconstruido desde prensa contemporánea (NO es esquema original)*

```text
  [CH 1–2]                                                [CH 3–6]
  MIC (50 kΩ) / LINE (-30 dB)                             MIC (50 kΩ) / TAPE RETURN (off-tape)
           │                                                       │
           ▼                                                       ▼
  ┌─────────────────┐                                     ┌─────────────────┐
  │ PRE (MIC/LINE)  │  (IC/topología PENDING)             │ PRE / RET STAGE │  (idéntico a CH1-2? PENDING)
  └────────┬────────┘                                     └────────┬────────┘
           │                                                       │
           ├───────────[ ? INSERT TRS (Tip=Send, Ring=Ret) ? ]─────┤   ← POSICIÓN EXACTA PENDING
           │             (6 jacks independientes confirmados;      │     (¿pre-EQ? ¿post-EQ? ¿pre-fader?)
           ▼              normalización interna PENDING)           ▼
  ┌─────────────────┐                                     ┌─────────────────┐
  │ EQ 3 BANDAS     │  80 Hz / 2 kHz / 12 kHz             │ EQ 3 BANDAS     │  (banda ancha; Q/curva PENDING)
  │ (~±15–18 dB)    │                                     │ (~±15–18 dB)    │
  └────────┬────────┘                                     └────────┬────────┘
           ├──► LED rojo PPI (tap exacto pre/post-EQ PENDING)      ├──► LED rojo PPI
           ├──► AUX 1 (PRE/POST fader → mono foldback)             ├──► AUX 1 (PRE / TAPE CUE → Mon Pan)
           ▼                                                       ▼
  ┌─────────────────┐                                     ┌─────────────────┐
  │ FADER (canal)   │  (taper real PENDING)               │ FADER (canal)   │
  └────────┬────────┘                                     └────────┬────────┘
           ├──► AUX 2 (post-fader mono → Send/Ret)                 ├──► AUX 2 (post-fader mono)
           ▼                                                       ▼
       [  PAN  ]                                               [  PAN  ]
           │                                                       │
           ▼                                                       ▼
  ┌─────────────────────────────────────────────────────────────────────────┐
  │ PULSADORES DE ASIGNACIÓN: [1-2] [3-4]  (ambos "OUT" → BUS L/R MIXDOWN)  │
  └──────────┬─────────────────────┬──────────────────────────┬─────────────┘
             ▼                     ▼                          ▼
     GRUPOS 1–2 (TAPE OUT)  GRUPOS 3–4 (TAPE OUT)    BUS ESTÉREO L/R + PHONES (×2)
                                                     (2 TRACK IN en monitorización)
```

### 9.2 ARIA STUDIOTRACK IIII R504 (1984) — *Diagrama funcional inferido / reconstruido desde prensa contemporánea (NO es esquema original)*

```text
  POR CANAL (1–4) — SIN EQ CONVENCIONAL DE CANAL:

  MIC IN (1/4", baja Z — Ω exactos PENDING) ──┐
                                              ├─► [ PRE MIC/LINE + INPUT ]  (IC/topología PENDING)
  LINE IN (1/4", guitarra/bajo/sinte)       ──┘              │
                                                             ▼
                                      [ SELECTOR: REC / PLAY / SEND ]
                                                             │
     ┌───────────────────────────┬───────────────────────────┴─────────────────────────┐
     │ MODO REC                  │ MODO PLAY                                           │ MODO SEND (BOUNCE)
     ▼                           ▼                                                     ▼
  [ U-Joint? ] (posición PENDING)[ Cabezal PLAY + EQ 70 µs + Aria NR DEC ]     [ Cabezal PLAY + EQ 70 µs + Aria NR DEC ]
     │                           │                                                     │
  [ Aria NR ENC (fijo) ]         ▼                                                     ▼
     │                     [ U-Joint RCA? ] (posición PENDING)                   [ OUT / PAN ]  (conflicto 1984 L/R
  [ EQ 70 µs CrO₂ + Bias ]       │                                                     │         vs 2008 centro!)
     │                           ├──► LINE OUT RCA (individual)                        ▼
  [ Cabezal REC → Cinta ]        ├──► VU individual                           [ Bus interno BOUNCE → pista REC ]
                                 └──► [ OUT / PAN ] → MIXDOWN / MONITOR L/R
                                                                              (Ruta eléctrica exacta: PENDING)

  LEYENDA DE SEPARACIÓN:
  - EQ de cinta 70 µs (IEC II CrO₂) ≠ EQ convencional por canal.
  - Aria NR (propietario fijo) ≠ EQ convencional por canal.
  - No incluye PRE ni EQ del MTR 6-4-2.
```

---

## 10. Diagramas de Circuito

**No existen diagramas esquemáticos de circuito confirmados.** Dado que no se localizó manual de servicio examinado, esquema de fábrica ni fotografía de PCB legible para ninguno de los dos equipos, **se omite deliberadamente dibujar esquemas a nivel de transistores/ICs/resistencias/condensadores**, cumpliendo la regla estricta de no inventar circuitos ficticios.

---

## 11. Matrices de Reconstrucción Electrónica Separadas

### 11.1 Matriz — ARIA STUDIOTRACK IIII R504 (1984)

| Bloque / Componente | Valor / Arquitectura | Unidad | Estado | Fuente | Justificación | Confianza | Limitación |
| :--- | :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **PRE MIC original** | Entrada jack 1/4", **baja impedancia**; topología/IC desconocidos | Ω / — | `VERIFIED_CONTEMPORARY` (baja Z) / `PENDING` (Ω e IC) | *OTT* abr. 1984 (`#6517`) | Literal: `"mic input (low impedance)"` | Alta (baja Z) / Nula (Ω, IC) | Falta esquema / medición Z, EIN, THD |
| **PRE LINE original** | Entrada jack 1/4" (guitarra/bajo/sinte); topología/Z desconocidas | Ω / dBV | `VERIFIED_CONTEMPORARY` (función) / `PENDING` (eléctrico) | *OTT* abr. 1984 (`#6517`) | Función declarada sin cifras | Media | Falta sensibilidad, Z, headroom, IC |
| **Control `INPUT`** | Nivel rotativo por canal; rango dB desconocido | dB | `VERIFIED_CONTEMPORARY` (existencia) / `PENDING` (rango) | *OTT* abr. 1984 (`#6517`) | Sin hoja de especificaciones | Alta (exist.) / Nula (dB) | Sin curva ni rango en dB |
| **Ruta `REC`** | Grabación directa por canal hacia pista 1–4 | — | `VERIFIED_CONTEMPORARY` | *OTT* abr. 1984 (`#6517`) | Arquitectura 4 pistas | Alta | Posición exacta `U-Joint` `PENDING` |
| **Ruta `PLAY`** | Reproducción de pista 1–4 hacia `LINE OUT` / `MIX` / `MON` | — | `VERIFIED_CONTEMPORARY` | *OTT* abr. 1984 (`#6517`) | Selector `REC/PLAY/SEND` | Alta | Impedancia/nivel de `LINE OUT` `PENDING` |
| **Ruta `SEND`** | Conmutación interna para bounce sin cables | — | `VERIFIED_CONTEMPORARY` | *OTT* abr./jun. 1984 | Confirmado sin patch externo | Alta | Topología de suma interna `PENDING` |
| **`PAN`** | Rotativo concéntrico con `OUT`; L/R en bounce (1984) vs. centro (2008) | — | `VERIFIED_CONTEMPORARY` (exist.) / `PENDING` (ley y bounce) | *OTT* abr. 1984 vs. guía 2008 | Conflicto abierto sin esquema | Baja (eléctrico) | Requiere prueba física de bounce |
| **`OUT`** | Rotativo de nivel de salida por canal | dB | `VERIFIED_CONTEMPORARY` | *OTT* abr. 1984 (`#6517`) | Panel confirmado | Alta | Rango y ley taper `PENDING` |
| **Bounce** | Interno `SEND → REC` sin latiguillos | — | `VERIFIED_CONTEMPORARY` (exist.) / `PENDING` (PAN/suma) | *OTT* abr. 1984 (`#6517`) | Cita textual exacta L→R | Media | Falta esquema de bus |
| **EQ de cinta `70 µs`** | Estándar IEC II CrO₂ (`f_c ≈ 2273,6 Hz`) | µs / Hz | `VERIFIED_CONTEMPORARY` (`70 µs`) / `INFERRED` (`2273,6 Hz`) | Etiqueta frontal + *OTT* abr. 1984 | Norma IEC II (**≠ EQ consola**) | Alta | Red RC real `PENDING` |
| **`Aria NR`** | Sistema propietario fijo activo (énfasis REC + compresión PLAY) | — | `VERIFIED_CONTEMPORARY` (principio) / `PENDING` (parám.) | *Fourplay*, *OTT* jun. 1984 | **≠ EQ convencional** | Alta (exist.) / Nula (IC/curva) | Sin curva, umbral, ratio, atk/rel |
| **Cabezal grabación** | `aria-r504-head` (exclusivo; P/N, material, `L`, `R_dc` desconocidos) | varios | `PENDING` (físico) | Ver `ARIA_R504_HEAD_RESEARCH.md` | Sin manual de servicio | Nula | DSP usa `18,5 kHz` (`APPROXIMATION`) |
| **Cabezal reproducción** | `aria-r504-head` (exclusivo; entrehierro real `PENDING`) | m / Hz | `PENDING` (físico) | Ver `ARIA_R504_HEAD_RESEARCH.md` | Sin manual de servicio | Nula | DSP usa `1,5 µm`, `20,5 kHz` (`APPROXIMATION`) |
| **Borrado y bias** | High Bias CrO₂; frecuencia/corriente/erase ratio desconocidos | Hz / mA / dB | `PENDING` | Sin manual de servicio | Componente `electronics` | Nula | Modelo `implicit-linearization` |

### 11.2 Matriz — MTR 6-4-2 (1984)

| Bloque / Componente | Valor / Arquitectura | Unidad | Estado | Fuente | Justificación | Confianza | Limitación |
| :--- | :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **PRE de CH 1–2** | Jack `50 kΩ` MIC/LINE + entrada `LINE -30 dB` | Ω / dB | `VERIFIED_CONTEMPORARY` (Z, pad) / `PENDING` (IC, EIN, THD) | *HSR* jun. 1984 (`#4046`) | Especificación publicada | Alta (Z/pad) / Nula (IC) | Sin esquema ni mediciones |
| **PRE de CH 3–6** | Jack `50 kΩ` MIC + retorno de cinta dedicado (`TAPE LINE OUT`) | Ω / — | `VERIFIED_CONTEMPORARY` (función/Z) / `PENDING` (IC, equivalencia) | *HSR* jun. 1984 (`#4046`) | No asumir idéntico a CH 1–2 | Media-Alta | Falta esquema de entrada retorno |
| **EQ de tres bandas** | `80 Hz` / `2 kHz` / `12 kHz`, ~`±15–18 dB`, ancho amplio | Hz / dB | `VERIFIED_CONTEMPORARY` (freq/rango) / `PENDING` (topología/Q) | *HSR* jun. 1984 (`#4046`) | Comparado con RM804 | Alta (freq) / Baja (curva) | `Q = 0,65` es `APPROXIMATION` |
| **INSERT CH 1** | Jack trasero TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` (exist./TRS) / `PENDING` (tap/Z/norm.) | *HSR* jun. 1984 (`#4046`) + dic. 1986 (`#1255`) | Confirmado en los 6 canales | Alta (exist.) / Nula (eléctr.) | **Deshabilitado en código** |
| **INSERT CH 2** | Jack trasero TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` / `PENDING` | *HSR* jun. 1984 + dic. 1986 | Ídem CH 1 | Alta / Nula | **Deshabilitado en código** |
| **INSERT CH 3** | Jack trasero TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` / `PENDING` | *HSR* jun. 1984 + dic. 1986 | Confirmado en las 6 entradas | Alta / Nula | Equivalencia con CH 1–2 `PENDING` |
| **INSERT CH 4** | Jack trasero TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` / `PENDING` | *HSR* jun. 1984 + dic. 1986 | Ídem CH 3 | Alta / Nula | **Deshabilitado en código** |
| **INSERT CH 5** | Jack trasero TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` / `PENDING` | *HSR* jun. 1984 + dic. 1986 | Ídem CH 3 | Alta / Nula | **Deshabilitado en código** |
| **INSERT CH 6** | Jack trasero TRS (`tip=send`, `ring=return`) | — | `VERIFIED_CONTEMPORARY` / `PENDING` | *HSR* jun. 1984 + dic. 1986 | Ídem CH 3 | Alta / Nula | **Deshabilitado en código** |
| **AUX 1** | Mono; pre/post en CH 1–2; pre / `TAPE CUE` en CH 3–6 | — | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 + *OTT* mayo 1985 | Foldback cue | Alta | Nivel nominal `PENDING` |
| **AUX 2** | Mono post-fader; `Send`/`Return` + nivel, pan y grupos | — | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 + *OTT* mayo 1985 | Retorno compartido efectos | Alta | Nivel nominal `PENDING` |
| **Faders** | Largo recorrido (`105 mm` citado en ficha previa) | mm | `VERIFIED_CONTEMPORARY` (largo recorrido) / `PENDING` (taper) | *HSR* dic. 1986 | Confirmado tipo largo | Media-Alta | Verificar `105 mm` en facsímil |
| **PAN** | Principal por canal + `Monitor Pan` dedicado en CH 3–6 | — | `VERIFIED_CONTEMPORARY` | *HSR* jun. 1984 (`#4046`) | Independiente del paneo a cinta | Alta | Ley de paneo `PENDING` |
| **Buses 1–4** | 2 pulsadores (`1-2`, `3-4`) con paneo impar/par | — | `VERIFIED_CONTEMPORARY` | *OTT* mayo 1985 | Grupos hacia grabador | Alta | Impedancia/nivel salida `PENDING` |
| **Salidas L/R** | Bus principal estéreo (ambos pulsadores `"out"`) + 2× auriculares | — | `VERIFIED_CONTEMPORARY` | *OTT* mayo 1985 + *HSR* jun. 1984 | Doble jack frontal de phones | Alta | Impedancia/headroom `PENDING` |

---

## 12. Resumen de Parámetros Eléctricos Verificados

- **ARIA R504 (`VERIFIED_PRIMARY` / `VERIFIED_CONTEMPORARY`):** velocidad `3¾ ips` (`9,525 cm/s`), pitch `±10 %`, cinta CrO₂ `70 µs`, consumo `20 W`, peso `7,5 kg`, respuesta sistema `50 Hz–13 kHz`, diafonía sistema `-50 dB`, S/N sistema con Aria NR `70 dB`, **entrada MIC de baja impedancia**.
- **MTR 6-4-2 (`VERIFIED_CONTEMPORARY`):** impedancia jack `50 kΩ`, atenuación `LINE` CH 1–2 `-30 dB`, EQ `80 Hz / 2 kHz / 12 kHz` (~`±15–18 dB`), **6 zócalos `INSERT` TRS (`tip=send, ring=return`)**, dimensiones `13½" × 22½" × 4¾"`, peso `15 lbs 7 oz` (~`7,0 kg`), precio UK `£226` (jun. 1984) / `£258` (mayo 1985).

## 13. Resumen de Parámetros Aproximados (DSP Actual)

Todos los parámetros no publicados permanecen como `APPROXIMATION`: en R504 (`1,5 µm`, `18,5/20,5 kHz`, `-68 dB`, `8,5 mm`, `wow/flutter 0,08/0,045 %`, `AriaNR` `1850 Hz / 8,5 dB / 4,5 ms / 48 ms`, `PreampAriaR504` sensibilidades/color/ruido/`trimRangeDb 40`/HPF `1,2 Hz`, `extSourceScale 1,85`, `playbackEqShelfDb -1,5`, `solDriveScale 1,45`); en MTR 6-4-2 (`Q = 0,65`, `approxMaxGainDb 42`, `approxSaturationKnee 1,35`, `approxNoiseFloorRms 3,2e-5`, ley de fader y umbral `PPI`).

## 14. Resumen de Parámetros Pendientes

- **Ambos equipos:** esquemas eléctricos, listas de piezas, referencias exactas de ICs/transistores, tensiones de fuente, curvas reales de THD/EIN/headroom/fase, impedancias exactas de salida y niveles nominales en dBu/dBV.
- **MTR 6-4-2:** punto eléctrico exacto de los 6 `INSERT`, normalización TRS, equivalencia CH 1–2 vs. CH 3–6, topología/Q del EQ, umbral exacto del LED `PPI`.
- **ARIA R504:** impedancia exacta en Ω del MIC (baja Z), esquema de `PRE MIC/LINE`, `Aria NR`, bias/borrado, cabezal aislado y topología real del bounce/`PAN`.

---

## 15. Comparación Directa con el Código DSP Actual (Sin Modificaciones)

| Archivo actual | Parámetro / Lógica actual | Estado en código | Evaluación forense tras esta fase |
| :--- | :--- | :--- | :--- |
| `PreampAriaR504.ts` | `inputImpedanceOhms: 50000` | `PENDING` | **Inconsistente para MIC:** *OTT* abr. 1984 confirma **MIC de baja impedancia**. Mantener `PENDING` (no asumir valor exacto en Ω sin medición). |
| `PreampAriaR504.ts` | `micNominalVolts`, `lineNominalVolts`, `maxInputVolts`, `trimRangeDb`, `harmonicColor`, ruido, HPF `1,2 Hz` | `APPROXIMATION` | Sin respaldo documental de fábrica; continúan como aproximaciones provisionales. |
| `AriaR504System.ts` | `extSourceScale = 1.85` (MIC vs. LINE) | `APPROXIMATION` | Escala operativa interna (~`+5,3 dB`); no representa relación física MIC/LINE real. |
| `AriaR504System.ts` | Bounce mono con `PAN` centrado | Sin tag | **Diverge del procedimiento de 1984** (*OTT* abr. 1984 exige `SEND` izq. / `REC` der.) y coincide con la guía secundaria 2008. No modificar hasta verificación física. |
| `AriaNR.ts` | `1850 Hz`, `8,5 dB`, `4,5 ms`, `48 ms`, `0,045` | `APPROXIMATION` | Principio real confirmado; parámetros dinámicos e IC siguen `PENDING`. |
| `Mtr642MixerUnit.ts` | `insertsStatus: null` (`PENDING`, comentario: "no está confirmada") | `PENDING` | **Comentario desactualizado documentalmente:** existen 6 `INSERT` TRS (`tip=send, ring=return`) confirmados (`HSR` jun. 1984 + dic. 1986). **No se modifica el archivo ni se habilitan** hasta confirmar punto exacto/normalización en banco o esquema. |
| `Mtr642MixerUnit.ts` | `assignStereoMix` booleano independiente | Sin tag | **Sutil diferencia de UX/routing:** en el equipo real (*OTT* mayo 1985), ambos pulsadores de grupo `"out"` dirigen la señal al bus L/R mixdown. |
| `Mtr642MixerUnit.ts` | `eqBands: 80 Hz / 2 kHz / 12 kHz (±18 dB)` | `VERIFIED` | Respaldado como **`VERIFIED_CONTEMPORARY`** (*HSR* jun. 1984), no como `VERIFIED_PRIMARY`. |
| `EqMtr642.ts` | `approxMidQ = 0.65`, `approxShelfQ = 0.65` | `APPROXIMATION` | Coherente con *"wide EQ bandwidths"*; Q y pendientes reales `PENDING`. |
| `PreampMtr642.ts` | `inputImpedanceOhms: 50000`, `ch12LinePadDb: -30` | `VERIFIED` | Respaldado como **`VERIFIED_CONTEMPORARY`** (*HSR* jun. 1984). |

---

## 16. Discrepancias que Permanecen Abiertas

1. **R504 — `PAN` durante bounce:** *OTT* abr. 1984 (L/R) vs. guía 2008 (centro).
2. **R504 — `PreampAriaR504` impedancia provisional `50 kΩ` vs. `MIC` de baja impedancia documentado en 1984.**
3. **MTR 6-4-2 — `INSERT` TRS:** existencia en CH 1–6 confirmada por prensa de 1984/1986, frente a comentario `PENDING` / deshabilitado en código; **tap exacto y normalización siguen abiertos**.
4. **MTR 6-4-2 — `±18 dB` vs. `15–18 dB`:** pequeña variación entre extractos de la reseña de 1984.
5. **MTR 6-4-2 — `1984` original vs. `Series 2` (1986):** cambios de bajo ruido, LED de red, pan/volumen monitor y posibles detentados centrales de EQ no deben mezclarse con la versión de 1984.

---

## 17. Protocolo de Mediciones Físicas Necesarias (Cierre en Laboratorio)

### MTR 6-4-2 (unidad original de 1984 — no Series 2)
1. **INSERTS CH 1–6:** prueba con plug TS/TRS y generador + osciloscopio:
   - Sin conector (normalización cerrada).
   - Solo `Tip` conectado (`send-only` — verificar si corta ruta).
   - Solo `Ring` conectado (`return-only`).
   - Lazo completo `Tip → carga/procesador → Ring` (verificar si `send` sigue activo durante `return`, nivel nominal 0 dB/clipping, impedancia de salida send e impedancia de entrada return).
   - Barrido con EQ en mínimo/máximo y fader abajo/arriba para determinar inequívocamente si el `INSERT` es **pre-EQ, post-EQ o post-fader**, y comparar CH 1–2 vs. CH 3–6.
2. **PRE CH 1–2 y CH 3–6:** impedancia real MIC/LINE/Tape Return, atenuación exacta `LINE`, ganancia mín./máx., EIN, THD y headroom en dBu. Inspección visual y fotográfica de PCB (códigos de ICs, transistores, tensiones de riel).
3. **EQ 3 bandas:** barrido de magnitud y fase (mín./centro/máx.) para LOW/MID/HIGH, interacción entre bandas y simetría boost/cut; confirmación del punto de toma del LED `PPI`.

### ARIA STUDIOTRACK IIII R504 (1984)
1. **PRE MIC/LINE e `INPUT`:** impedancia real de `MIC IN` (baja Z en Ω) y `LINE IN`, ganancia mín./máx. del control `INPUT`, sensibilidad nominal, headroom (1 % THD), EIN y respuesta sin cinta. Fotografía de PCB para identificar topología (discreta vs. IC) y códigos de componentes.
2. **Prueba definitiva de `PAN` y `BOUNCE`:** grabar tono patrón en pista 1 (`SEND`), armar pista 4 (`REC`), medir señal recibida en pista 4 y en `MONITOR L/R` / `MIXDOWN L/R` con `PAN` de pista 1 y pista 4 en **izquierda, centro y derecha**, registrando niveles exactos en dB.
3. **Posición del `U-Joint` (`EFFECT SEND/RETURN`):** abrir puente `U-Joint` e inyectar tono en `RETURN` en modos `REC`, `PLAY` y `SEND` para determinar su posición respecto a `Aria NR`, `PRE` y `OUT/PAN`.
4. **Cabezales, bias y `Aria NR`:** ejecutar el protocolo LCR / cinta de calibración / osciloscopio / barrido multinivel descrito en la Sección 19 de `/docs/ARIA_R504_PHYSICAL_RECONSTRUCTION.md`.

---

## Nota Cruzada — Auditoría Técnica Profunda PRE/EQ R504

La auditoría línea a línea de `PreampAriaR504`, `AriaR504System`, `MagneticTapeStage` (`70 µs`), `AriaNR` y la paridad realtime/offline se encuentra documentada en **`/docs/ARIA_R504_PRE_EQ_TECHNICAL_AUDIT.md`** (sin modificaciones de código ni de parámetros DSP).

