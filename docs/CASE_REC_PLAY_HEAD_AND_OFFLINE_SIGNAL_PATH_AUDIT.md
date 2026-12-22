# C.A.S.E. — AUDITORÍA READ-ONLY DE LA CADENA REC/PLAY, CABEZALES Y MIXDOWN

## Revisión integral de los nueve modelos de C.A.S.E. — Ocho ROMs + ARIA R504 como expansión integrada

**Alcance:** Revisión técnica estrictamente **READ-ONLY** sobre el código fuente actual de C.A.S.E., ampliada y corregida para cubrir con el mismo rigor los **nueve modelos de equipo** del catálogo (`8` ROMs registradas + `1` expansión integrada `ARIA STUDIOTRACK IIII R504`).  
**Sin cambios de código:** No se modificó DSP, `AudioEngine`, `AudioWorklet`, cabezales, perfiles de cinta, routing, `PRE`/`EQ`, `MIXER BAY`, ROMs, persistencia ni pruebas. No se implementaron recomendaciones ni se inventaron parámetros físicos.  
**Política de cinta preservada sin excepciones:** Coloración inherente impresa durante `REC`, coloración de cabezal y circuito de reproducción aplicada en `PLAY`, material grabado estable en todas las pasadas posteriores, sin desgaste acumulativo, envejecimiento, estiramiento progresivo ni desmagnetización automática (`NORMAL_COERCIVITY_RETENTION = 1.0`), conservando el *wow/flutter* intrínseco del transporte.  
**Limitación explícita de validación:** No se ejecutaron pruebas Vitest, pruebas auditivas, mediciones en hardware físico ni ejecución real dentro de un `AudioWorklet` de navegador. Las mediciones cuantitativas reportadas provienen de ejecuciones `npx tsx -e` sobre módulos DSP puros a `48 kHz`.

### Leyenda de estados

| Estado | Significado |
|---|---|
| `VERIFIED` | Confirmado directamente en el código fuente y/o medición DSP pura ejecutada en Node (`tsx`). |
| `APPROXIMATION` | Implementado funcionalmente con modelo matemático aproximado o calibración operativa de prototipo documentada. |
| `INFERRED` | Parámetro deducido a partir de mediciones generales de sistema, no de esquemático ni hoja de cabezal OEM. |
| `PENDING` | Pendiente de manual de servicio, esquemático, medición física en banco o evidencia histórica (no se inventan valores). |
| `NOT_IMPLEMENTED` | Ausente en la implementación actual de código. |
| `IMPLEMENTED_NOT_CONNECTED` | Código existente pero no conectado en la ruta evaluada. |
| `DUPLICATED` | Etapa aplicada más de una vez sobre la misma señal. |
| `INCONSISTENT` | Comportamiento dispar entre modelos, rutas, código o comentarios. |
| `NOT_APPLICABLE` | No aplica por arquitectura real del equipo. |

---

## Cobertura de los nueve modelos de C.A.S.E. — Ocho ROMs + ARIA R504 como expansión integrada

El registro de código de C.A.S.E. distingue explícitamente entre las **8 ROMs iniciales cerradas** (`RomRegistry` / `BUILTIN_MACHINE_IDS` en `src/machines/MachineRegistry.ts:50-59`) y la **expansión modular integrada** (`EXPANSION_MACHINE_IDS = ['aria-r504']` en `src/machines/MachineRegistry.ts:63, 189-198`):

- **Ocho ROMs registradas (Etapa 4, `RomRegistry`):**
  1. `TEAC 144` (1979) — `rom:teac-144`
  2. `TASCAM 244` (1982) — `rom:tascam-244`
  3. `TASCAM 246` (1985) — `rom:tascam-246`
  4. `FOSTEX 250` (1981) — `rom:fostex-250`
  5. `Fostex X-15` (1983) — `rom:fostex-x15`
  6. `Yamaha MT44 System` (1983) — `rom:yamaha-mt44` *(grabador independiente; no atribuir `PRE`, `EQ`, faders ni BBD de `Yamaha MM30`)*
  7. `Clarion XD-5500 + XA-5500` (1983) — `rom:clarion-5500` *(un solo modelo dentro de los nueve; los recorridos internos de `XD-5500` y `XA-5500` se auditan por separado sin contar `XA-5500` como décimo modelo)*
  8. `CUTEC MR402` (1983) — `rom:cutec-mr402`
- **Una expansión integrada (`EXPANSION_MACHINE_IDS`, fuera de `RomRegistry`):**
  9. `ARIA STUDIOTRACK IIII R504` (1984) — `aria-r504` (`implementationStatus: 'full-dsp'`). **No** es una novena ROM y no se fuerza su inclusión artificial en `INITIAL_ROM_MACHINE_IDS`.
- **Mixers independientes (`MIXER BAY`, excluidos del recuento de nueve modelos de grabador/equipo):**
  - `MTR 6-4-2` (mixer 6×4×2 independiente; puede emparejarse con `ARIA R504` o `Yamaha MT44`).
  - `Yamaha MM30` (mixer 4 canales independiente con EQ gráfico 7 bandas y eco BBD; históricamente asociado a `Yamaha MT44` y utilizable en enlace cruzado con `ARIA R504`).

---

## 1. Resumen ejecutivo

1. **Cobertura corregida a nueve modelos (`VERIFIED`):** La versión previa del informe evaluaba las 8 ROMs en la matriz principal y relegaba `ARIA R504` a la sección de unidades aisladas. Esta revisión incorpora `ARIA STUDIOTRACK IIII R504` como **noveno modelo** con trazabilidad completa en todas las matrices, diagramas, hallazgos y recomendaciones, preservando su estatus de expansión integrada (sin convertirla en ROM).
2. **Hallazgo CRÍTICO confirmado en `ARIA R504` — omisión de `AriaNREncoder` en las 6 rutas de impresión offline / demo / transferencia / bounce / importación (`INCONSISTENT` / `NOT_IMPLEMENTED`):**
   - En tiempo real (`AriaR504System.ts:726`), `AriaNREncoder` está siempre activo al grabar, y en reproducción (`AriaR504System.ts:668`), `AriaNRDecoder` está siempre activo.
   - Sin embargo, ni `AudioEngine.createActiveRecordNrEncoder()` (`src/engine/AudioEngine.ts:1216-1259`) ni `resolveDefaultRecordNrForMachine()` / `createRecordNrEncoderForSystem()` (`src/machines/MachineTapeContract.ts:186-231`) contemplan `noiseReduction.system === 'aria-nr'`, devolviendo **`null`**.
   - Por tanto, en las **6 rutas de impresión** de `AudioEngine.ts` —`seedDemoCassetteContent()` (`1344`), `createPermanentReferenceCassetteBundle()` (`10113`), `executeTapeTransfer()` (`10502`), `bounceTracks()` (`19944`), `importExternalMixdownToTrackPair()` (`20186`) e `importFloat32ToTrack()` (`20326`)— el audio se imprime en cinta **sin codificación Aria NR**, pero al reproducirse (RT u offline) pasa igualmente por `AriaNRDecoder`, sufriendo atenuación HF no compensada.
3. **Separación REC/PLAY en los nueve modelos (`VERIFIED`):** En tiempo real, los nueve modelos separan la escritura `REC` de la lectura `PLAY`. `MagneticTapeStage.processPlaybackSample()` y `Mt44MagneticTapeChannel.processPlaybackSample()` no re-ejecutan saturación ni histéresis de grabación. En los equipos de 2 cabezales (y en `ARIA R504`, Pass 1 vs Pass 2 en `AriaR504System.ts:660-760`), una pista armada/grabando no reproduce simultáneamente desde cinta.
4. **Estabilidad sin desgaste acumulativo (`VERIFIED`):** Tanto en tiempo real como en `AudioEngineOfflineMixdownService.ts:705, 712` se usa `NORMAL_COERCIVITY_RETENTION = 1.0`. Las pruebas repetidas en Node arrojaron `maxDiff = 0.000e+0` en `TEAC 144`, `TASCAM 244`, `TASCAM 246` y **`ARIA R504`**.
5. **Brecha de cabezal en `TASCAM 246` (`INCONSISTENT` / `NOT_IMPLEMENTED`):** Sigue siendo el único de los 9 modelos que **carece de etapa dedicada de cabezal REC** y usa `PermalloyHeadStage` genérico en PLAY (sin pérdidas de núcleo causales).
6. **Brechas específicas de `ARIA R504` (`INCONSISTENT` / `PENDING`):**
   - Posee `PreampAriaR504`, `AriaR504RecordHeadStage`, `AriaR504PlaybackHeadStage` (ambos conectados en ruta activa `post-tape` y en `createMachineTapePrintChannel`), `AriaNREncoder`/`AriaNRDecoder` y `MagneticTapeStage` (`70 µs`).
   - Respeta honestamente `reconstructionStatus: 'PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL'` (sin inventar material, P/N OEM, gap físico, curvas ni inductancias).
   - **No** tiene `PhysicalTapeHeadCoupler` ni evaluación de `defects` conectados (`TapeCoreKernel.ts:1347-1354`, `AriaR504System.ts:633-634`).
   - Declara `eraseToRecGapMeters: 0.0085` (`AriaR504Config.ts:295`), pero escribe `ex * eraseResidualLinear + tapeFlux` directamente en `rawIdx` sin pasada adelantada de borrado ni `recordCompensationSamples` (`AriaR504System.ts:731-751`).
   - `PreampAriaR504.setInputMode()` almacena `inputMode`, pero `processSample()` no ramifica por él: la escala operativa `1.85` de `MIC` se aplica fuera del preamp en `AriaR504System.ts:714-715`, mientras `trimDb` permanece en `0 dB`.
7. **Asimetrías transversales en los nueve modelos (`INCONSISTENT`):**
   - Orden `REC`: `Clarion XD-5500` usa `pre-tape`; los otros 7 modelos con cabezal REC (más `Clarion XA-5500` y `ARIA R504`) usan `post-tape`; `TASCAM 246` usa `none`.
   - `PhysicalTapeHeadCoupler` ausente en `ARIA R504` y en el deck secundario `Clarion XA-5500` (`Clarion5500System.ts:554-557` solo lo pasa a `xd5500`).
   - `spacingLoss` fijado a `0` en **REC** en `Fostex X-15`, `Yamaha MT44`, `Clarion XA-5500` y `ARIA R504`.
   - Telemetría compartida entre `recordMeters` y `tapePlaybackMeters` en `Yamaha MT44` (durante grabación, tanto con `MM30` en `TapeCoreKernel.ts:5799-5804` como con `MTR 6-4-2` en `TapeCoreKernel.ts:5652-5657`) y en `Clarion XD-5500` (siempre, `TapeCoreKernel.ts:5933-5934`).
   - En `ARIA R504`, `lastRecordSamples[i] = afterLoop` (`AriaR504System.ts:728`) se toma **pre-`AriaNREncoder`, pre-`MagneticTapeStage` y pre-`AriaR504RecordHeadStage`**, a diferencia de la ruta clásica (`TapeCoreKernel.ts:5269`, post-NR/cinta/cabezal REC).
8. **Paridad RT / `AudioWorklet` / Offline / Exportación (`VERIFIED`):** Los 9 modelos corren sobre el mismo `Tascam244DspKernel` tanto en `WorkletProcessorCore.process()` como en `OfflineRenderer.renderKernelOffline()`. En `ARIA R504`, la paridad entre tamaños de bloque `128` y `256` verificó `maxDiff = 0.000e+0`. `encodePcmWav` (24-bit PCM lineal) no añade coloración oculta.

---

## 2. Arquitectura REC/PLAY identificada

### 2.1 Dos familias de ejecución dentro del mismo `Tascam244DspKernel`

1. **Ruta clásica integrada en `TapeCoreKernel.ts`** (4 ROMs):
   - `TEAC 144`, `TASCAM 244`, `FOSTEX 250`: instancian ternas dedicadas `recordHeads` + `previewRecordHeads` + `playbackHeads` (`TapeCoreKernel.ts:1495-1554`).
   - `TASCAM 246`: cae en el bloque `else` (`TapeCoreKernel.ts:1555-1563`), instanciando solo `PermalloyHeadStage` en PLAY y ningún cabezal en REC.
   - Loop `PLAY` (`TapeCoreKernel.ts:4215-4281`): `Tape/Coupler -> Defectos -> Diafonía -> PLAY_HEAD -> MagneticTapeStage.processPlaybackSample -> NR_DEC -> Insert`.
   - Loop `REC` (`TapeCoreKernel.ts:5195-5275`): `NR_ENC -> MagneticTapeStage.processRecordSample -> [REC_HEAD si existe] -> SparseTapeMedium`.
2. **Sistemas dedicados despachados desde `TapeCoreKernel.ts`** (4 ROMs + 1 expansión):
   - `FostexX15System` (`src/machines/fostexX15/FostexX15System.ts:1064-1262`)
   - `YamahaMt44System` → `Mt44RecorderUnit` (`src/machines/yamahaMt44/Mt44RecorderUnit.ts:764-954`)
   - `Clarion5500System` → `ClarionXd5500RecorderUnit` (`650-952`) + `ClarionXa5500StereoDeck` (`573-763`)
   - `CutecMr402System` (`src/machines/cutecMr402/CutecMr402System.ts:1250-1550`)
   - `AriaR504System` (`src/machines/ariaR504/AriaR504System.ts:537-782`), despachado en `TapeCoreKernel.ts:6172-6328` con soporte opcional para `MTR 6-4-2` (`processAriaR504WithMtr642Sample`) o `Yamaha MM30` (`processAriaR504WithMm30Sample`).

### 2.2 Ruta unificada de impresión offline / importación / demo / bounce

- `createMachineTapePrintChannel()` (`src/machines/MachineTapeContract.ts:526-635`) cubre **los 9 modelos** (incluido `case 'aria-r504'` en línea `514`, con `AriaR504RecordHeadStage` en posición `'post-tape'`).
- **Brecha crítica detectada:** los *helpers* de codificación NR que preceden a `createMachineTapePrintChannel()` —`resolveDefaultRecordNrForMachine()`, `createRecordNrEncoderForSystem()` (`MachineTapeContract.ts:186-231`) y `AudioEngine.createActiveRecordNrEncoder()` (`AudioEngine.ts:1216-1259`)— **no incluyen `'aria-nr'`** y devuelven `null`.

---

## 3. Auditoría específica obligatoria: ARIA STUDIOTRACK IIII R504 (1984)

### 3.1 Respuestas puntuales con evidencia de código

1. **¿Existe procesamiento REC propio del R504? — Sí (`VERIFIED`).**  
   En `AriaR504System.ts:704-760` (Pass 2): `PreampAriaR504` (`715`) → `INPUT LEVEL` (`717`) → mezcla bounce mono opcional (`720`) → loop U-Joint (`721-723`) → `AriaNREncoder` (`726`) → `MagneticTapeStage.processRecordSample` (`727`, fijo `70 µs`) → `AriaR504RecordHeadStage.processRecordSample` (`727`, `post-tape`) → escritura en `SparseTapeMedium` (`731-751`).
2. **¿Existe procesamiento PLAY propio del R504? — Sí (`VERIFIED`).**  
   En `AriaR504System.ts:630-699` (Pass 1a/1b): lectura `cubicHermiteRead` (`637`) → `applyTrackCrosstalk` a `-50 dB` (`645-652`) → `AriaR504PlaybackHeadStage.processPlaybackSample` (`666`) → `MagneticTapeStage.processPlaybackSample` (`667`, `70 µs`) → `AriaNRDecoder` (`668`) → loop U-Joint (`675-677`) → `OUTPUT LEVEL` (`679`). Durante parada/liberación de cabezal (`!isStopSettled`), drena `0` por `playHeads -> tapeStages -> nrDecoders` (`669-674`).
3. **¿Está el cabezal PLAY efectivamente conectado a la ruta de señal? — Sí (`VERIFIED`).**  
   `this.playHeads[i].processPlaybackSample(this.crosstalkBuf[i])` se ejecuta en `AriaR504System.ts:666` (y `getPlaybackHeadStage` lo expone en línea `420`).
4. **¿Existe etapa REC diferenciada o se reutiliza procesamiento genérico? — Etapa diferenciada dedicada (`VERIFIED`, parámetros `APPROXIMATION`).**  
   Usa `AriaR504RecordHeadStage` (`src/dsp/heads/AriaR504HeadStage.ts`), instanciado en `AriaR504System.ts:226-231` y también en `MachineTapeContract.ts:514`. No reutiliza `PermalloyHeadStage` genérico ni copia P/N de otros modelos.
5. **¿Está `PhysicalTapeHeadCoupler` ausente de la ruta activa y qué consecuencias reales tiene? — Sí, ausente (`VERIFIED` / `INCONSISTENT`).**  
   `TapeCoreKernel.ts:1347-1354` instancia `AriaR504System` sin llamar a `setHeadCoupler`, y `AriaR504System` carece de método `setHeadCoupler` y de evaluación de `defects`. En `AriaR504System.ts:633-634`, `spacingLoss` y `azimuthLossDb` se pasan siempre como `0`.  
   **Consecuencias reales:** en `ARIA R504` no se aplican pérdidas dinámicas de espaciado/azimut por acoplamiento cruzado de cintas entre máquinas distintas, ni incompatibilidad/modo laboratorio del coupler, ni eventos físicos de `TapeDefect` (dropouts/thumps/azimut local).
6. **¿Qué características magnéticas y electromagnéticas están implementadas? (`APPROXIMATION`)**  
   En `aria-r504-head` (`AriaR504HeadStage.ts:274-280, 326-375`): pérdida Wallace causal mínima-fase (`causal-minimum-phase-sinc-fit`, gap prototipo `1.5 µm` @ `3.75 ips`), pérdida de núcleo/eddy causal de 1.er orden (`18.5 kHz` REC / `20.5 kHz` PLAY), soporte de pérdidas de espaciado y tilt dinámico de azimut (hoy recibiendo `0`), diafonía del sistema `-50 dB` (`VERIFIED` a nivel sistema en *Fourplay / OTT jun. 1984*) y atenuación residual de borrado `-68 dB` (`APPROXIMATION`). En `MagneticTapeStage`: `70 µs` CrO₂ / High Bias, saturación MOL/SOL 2x oversampled, histéresis, ruido base y de modulación.
7. **¿Qué características siguen siendo aproximaciones? (`APPROXIMATION`)**  
   Gap efectivo operativo (`1.5 µm`), esquinas `core-loss` (`18.5 / 20.5 kHz`), `eraseToRecGapMeters` (`0.0085 m`), `eraseResidualDb` (`-68 dB`), *wow/flutter* (`0.08% DIN / 0.045% JIS`), `PreampAriaR504` (`harmonicColor`, pisos de ruido, `railLimit`, HPF `1.2 Hz`, escala `MIC 1.85` aplicada externamente en `AriaR504System.ts:714-715`), `Aria NR` completo (`1850 Hz`, `+8.5 dB` máx., ataque `4.5 ms`, release `48 ms`, knee `0.045`), y curvas `MagneticTapeStage` (`hfSplitterHz = 13 kHz`, `playbackEqShelfDb = -1.5 dB`).
8. **¿Qué características están pendientes de documentación? (`PENDING`)**  
   `aria-r504-head` mantiene explícitamente `reconstructionStatus: 'PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL'` (`AriaR504HeadStage.ts:50, 303`): P/N OEM, fabricante del cabezal/transporte, material de núcleo R/P y borrado, ancho físico de entrehierro, geometría de pistas/guard-bands, inductancias/resistencias DC/capacitancia parásita/autoresonancia, curva aislada de cabezal y *head bump* (mantenido en `0 dB`). En `PreampAriaR504`: impedancias exactas en Ω (`MIC` solo confirmado como `low-z`), sensibilidades y rango real `INPUT` (`trimDb` opera en `0 dB`). En `Aria NR`: IC/topología, frecuencia de transición, umbral, ratio, ataque/release y curva exacta. En `MIXER BAY`: calibración de nivel `LINE IN` (`PENDING`, enlace opera a `1.0`).
9. **¿El mixdown offline incorpora todas las etapas que corresponden al R504? — Sí en la ruta PLAY, con la salvedad crítica de impresión previa (`VERIFIED` / `INCONSISTENT`).**  
   `AudioEngineOfflineMixdownService.ts:672-701` fuerza `powerOn: true`, `footswitchClosed: false`, pistas `rec -> play` y aplica `applyAriaR504MixerBayState` cuando `activeMixerId` es `'mtr-642'` o `'yamaha-mm30'` (preservando la consola emparejada y la separación respecto del R504), con `NORMAL_COERCIVITY_RETENTION = 1.0`, `setMediumWowFlutterPercent()` y `muteOfflineTailSources` (`834-880`). Sin embargo, si el material en cinta provino de demo/import/bounce/referencia, faltó `AriaNREncoder` en el paso de impresión.
10. **¿Existe paridad efectiva entre tiempo real y offline? — Sí en PLAY del kernel (`VERIFIED`).**  
    `WorkletProcessorCore` (`lines 1757-1771, 2047-2104, 2497`) y `OfflineRenderer` ejecutan el mismo `Tascam244DspKernel` y `AriaR504System`. La medición `npx tsx -e` sobre `ARIA R504` verificó `rms = 0.17742`, `repeatMaxDiff = 0.000e+0` y `blk128vs256MaxDiff = 0.000e+0`. **Excepción crítica:** la paridad RT vs offline se rompe cuando se imprimen pistas vía `createActiveRecordNrEncoder()` / `createRecordNrEncoderForSystem()` (omiten `AriaNREncoder`).

### 3.2 Separación estricta de ecualización y NR en `ARIA R504`

| Bloque | Ubicación real | Alcance |
|---|---|---|
| **EQ de cinta 70 µs (CrO₂ / High Bias)** | `MagneticTapeStage` (`AriaR504System.ts:289-295, 456-468`) | Ecualización magnética fija de cinta (sin EQ convencional de canal en el R504). |
| **Aria NR propietario** | `AriaNREncoder` / `AriaNRDecoder` (`src/dsp/noise-reduction/AriaNR.ts`) | Reducción de ruido complementaria fija activa (no es Dolby B/C ni dbx, ni EQ de canal). |
| **EQ de `MTR 6-4-2` o `Yamaha MM30`** | `Mtr642MixerUnit` / `Mm30MixerUnit` vía `processAriaR504WithMtr642Sample` / `WithMm30Sample` | Pertenecen exclusivamente al mixer emparejado en `MIXER BAY`; jamás se transfieren ni se atribuyen al R504. |

### 3.3 Persistencia y emparejamiento `MIXER BAY`

- **Persistencia (`VERIFIED`):** `src/session/MachineSessionExtensions.ts:39-59, 806-807` y `src/session/Session.ts:442-446, 906-915` persisten y normalizan `'aria-r504'` y `mixerBay`.
- **Emparejamiento (`VERIFIED`):** `processAriaR504WithMtr642Sample` (`MixerConnectionProfiles.ts:275-338`) y `processAriaR504WithMm30Sample` (`360-414`) usan puente de 1 muestra para evitar realimentación algebraica, fuerzan `LINE` de forma no destructiva durante la muestra (`setPairedLineInputOverride`) y retornan los 4 `LINE OUT` individuales (nunca `MIXDOWN OUT`).
- **Observaciones menores verificadas:**
  - `AudioEngine.ts:1370-1382`: `seedDemoCassetteContent()` deja `nrMode: undefined` para `aria-r504` (y también para `teac-144`, `tascam-244`, `tascam-246` y `fostex-250`).
  - `TapeCoreKernel.ts:6225`: `offlineTapeReadMuted` silencia el ruido de `MTR 6-4-2` en colas offline; en modo autónomo o con `MM30`, el silencio de cola depende de `muteOfflineTailSources()` fijando `outputLevel: 0` (`AudioEngineOfflineMixdownService.ts:836-845`).
  - `AriaR504System.ts:728`: `lastRecordSamples[i]` refleja `afterLoop` (pre-NR/cinta/cabezal REC), no `tapeFlux`.

---

## 4. Diagrama textual de la cadena de señal (los nueve modelos)

### 4.1 Ruta clásica (`TEAC 144`, `TASCAM 244`, `FOSTEX 250`, `TASCAM 246`)

```text
[REC] Entrada/Bus -> NR Enc (Dolby B / DBX II / Dolby C)
      -> MagneticTapeStage.processRecordSample()
      -> REC_HEAD post-tape [TEAC 144 | TASCAM 244 | FOSTEX 250]  (TASCAM 246: OMITIDO)
      -> SparseTapeMedium

[PLAY] SparseTapeMedium/Coupler -> Defectos -> Crosstalk
       -> PLAY_HEAD [144 | 244 | 250 | PermalloyHeadStage genérico en 246]
       -> MagneticTapeStage.processPlaybackSample() -> NR Dec -> Tape Insert -> Mixer/LineOut
```

### 4.2 `Clarion XD-5500 + XA-5500` (1 modelo, 2 decks internos)

```text
[XD-5500 REC — pre-tape] In/Send -> Dolby B Enc (opc.) -> Xd5500RecHead -> MagneticTapeStage -> Borrado + Tape
[XD-5500 PLAY]           Tape/Coupler -> Crosstalk -> Defectos -> Xd5500PbHead -> MagneticTapeStage -> Dolby B Dec

[XA-5500 REC — post-tape] In -> MPX -> Dolby B Enc -> MagneticTapeStage -> Xa5500RecHead -> Tape
[XA-5500 PLAY]            Tape (sin coupler/crosstalk) -> Defectos -> Xa5500PbHead -> MagneticTapeStage -> Dolby B Dec
```

### 4.3 Sistemas dedicados `post-tape` (`Fostex X-15`, `Yamaha MT44`, `CUTEC MR402`, `ARIA R504`)

```text
[REC — post-tape]
Fostex X-15:  Ch A/B -> Dolby B Enc -> MagneticTapeStage -> X15RecHead -> Borrado + Tape
Yamaha MT44:  LINE IN -> RecLevel -> Dolby B/C Enc -> Mt44Tape -> Mt44RecHead -> FerriteEraseAndWrite -> Tape
CUTEC MR402:  MIC/LINE (+ bounce HF comp) -> MagneticTapeStage -> Mr402RecHead -> Borrado + Tape
ARIA R504:    PreampAriaR504 -> InputLevel (+ bounce mono) -> U-Joint -> AriaNREncoder* -> MagneticTapeStage -> AriaR504RecHead -> Tape
              (* AriaNREncoder ACTIVO en RT; OMITIDO en rutas offline demo/import/bounce/ref por devolver null!)

[PLAY]
Fostex X-15:  Tape/Coupler -> Crosstalk -> Defectos -> X15PbHead -> MagneticTapeStage -> Dolby B Dec -> EQ Out -> Insert
Yamaha MT44:  Tape/Coupler -> Crosstalk -> Defectos -> Mt44PbHead -> Mt44Tape -> Dolby B/C Dec -> LINE OUT 1–4
CUTEC MR402:  Tape/Coupler -> Crosstalk -> Defectos -> Mr402PbHead -> MagneticTapeStage -> Insert -> EQ -> OutLevel
ARIA R504:    Tape (sin coupler/defectos) -> Crosstalk (-50 dB) -> AriaR504PbHead -> MagneticTapeStage (70 µs) -> AriaNRDecoder -> U-Joint -> OutLevel
```

### 4.4 Tiempo real, `AudioWorklet`, mixdown offline y exportación

```text
AudioWorkletProcessor ('tascam-244-processor') -> WorkletProcessorCore.process()
  -> Tascam244DspKernel.processBlock()   [mismo kernel que OfflineRenderer / blockSize 128]
  -> Capture RT opcional: kernelLineOutL/R
Offline: prepareOfflineMixdownContext() [play/safe, wow/flutter, NORMAL_COERCIVITY_RETENTION=1.0]
  -> renderKernelOffline/Async (useLineOut: true) -> Cola FX opc. -> output-offline-render (si != 1)
  -> encodePcmWav (24-bit PCM lineal, clamp [-1, 1], dither TPDF opc.)
```

---

## 5. Matriz consolidada obligatoria de los nueve modelos

| Modelo | Tipo de registro | Cadena REC | Cabezal REC | Medio magnético | Cabezal PLAY | Cadena PLAY | Coupler | Transporte | Tiempo real | AudioWorklet | Mixdown offline | Paridad | Brechas | Estado general |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **TEAC 144 (1979)** | ROM (`rom:teac-144`) | `NR -> Tape -> RecHead` (`post-tape`) | `Teac144RecordHeadStage` (`60574550`, `VERIFIED` impl / `APPROXIMATION`) | `MagneticTapeStage` 70 µs, MOL/SOL 2x, histéresis, sin desgaste | `Teac144PlaybackHeadStage` (`60574550`, bump `+1.4 dB @ 58 Hz`) | `Tape -> Crosstalk -> PbHead -> Tape -> Dolby B Dec -> Insert` | `VERIFIED` (REC y PLAY) | `3.75 ips`, ±15% pitch, wow/flutter intrínseco | `VERIFIED` | `VERIFIED` (mismo kernel) | `VERIFIED` (`remix`, `128`, `lineOut`) | `VERIFIED` (`maxDiff = 0.000e+0` rep.) | Comentario stale `TapeCoreKernel.ts:5268`; Wallace biquad vs causal sinc | `VERIFIED` |
| **TASCAM 244 (1982)** | ROM (`rom:tascam-244`) | `DBX II -> Tape -> RecHead` (`post-tape`) | `Tascam244RecordHeadStage` (`5600064600`, `APPROXIMATION`) | `MagneticTapeStage` 70 µs, MOL/SOL 2x, histéresis, sin desgaste | `Tascam244PlaybackHeadStage` (`5600064600`, bump `+1.1 dB @ 68 Hz`) | `Tape -> Crosstalk -> PbHead -> Tape -> DBX II Dec -> Insert` | `VERIFIED` (REC y PLAY) | `3.75 ips`, ±15% pitch, wow/flutter intrínseco | `VERIFIED` | `VERIFIED` | `VERIFIED` | `VERIFIED` (`maxDiff = 0.000e+0` rep.) | Ninguna crítica; parámetros OEM físicos parciales | `VERIFIED` |
| **TASCAM 246 (1985)** | ROM (`rom:tascam-246`) | `DBX II -> Tape` (**sin REC head**, `none`) | `NOT_IMPLEMENTED` (`null`) | `MagneticTapeStage` 70 µs, dual speed, sin desgaste | `PermalloyHeadStage` genérico (sin `core-loss`, bump `+0.55 dB @ 74 Hz`) | `Tape -> Crosstalk -> Permalloy -> Tape -> DBX II Dec -> Insert` | `VERIFIED` (solo PLAY) | `3.75 / 1.875 ips`, ±12% pitch + switch, wow/flutter | `VERIFIED` (sin REC head) | `VERIFIED` (sin REC head) | `VERIFIED` (PLAY genérico) | `VERIFIED` (`maxDiff = 0.000e+0` rep.) | Falta REC head dedicado y `core-loss` en PLAY (`INCONSISTENT`) | `INCONSISTENT` |
| **FOSTEX 250 (1981)** | ROM (`rom:fostex-250`) | `Dolby C -> Tape -> RecHead` (`post-tape`) | `Fostex250RecordHeadStage` (`APPROXIMATION`) | `MagneticTapeStage` 70 µs, MOL/SOL 2x, sin desgaste | `Fostex250PlaybackHeadStage` (`gap 1.1 µm`, bump `0 dB` `PENDING`) | `Tape -> Crosstalk -> PbHead -> Tape -> Dolby C Dec -> Insert` | `VERIFIED` (REC y PLAY) | `3.75 ips`, wow/flutter intrínseco | `VERIFIED` | `VERIFIED` | `VERIFIED` | `VERIFIED` (código y medición head) | JSDoc `1.8 µm` vs real `1.1 µm`; head bump `PENDING` | `VERIFIED` (head bump `PENDING`) |
| **Fostex X-15 (1983)** | ROM (`rom:fostex-x15`) | `Dolby B -> Tape -> RecHead` (`post-tape`) | `FostexX15RecordHeadStage` (`APPROXIMATION`) | `MagneticTapeStage` 70 µs @ `1.875 ips`, sin desgaste | `FostexX15PlaybackHeadStage` (`gap 1.45 µm`, `-57.58 dB @ 16 kHz`, bump `0 dB` `PENDING`) | `Tape -> Crosstalk -> PbHead -> Tape -> Dolby B Dec -> EQ Out -> Insert` | `VERIFIED` PLAY (`spacing=0` REC) | `1.875 ips`, pitch y wow/flutter intrínseco | `VERIFIED` | `VERIFIED` | `VERIFIED` (`recAssign: 'safe'`) | `VERIFIED` (código y medición head) | `spacingLoss=0` fijo en REC (`1103`); head bump `PENDING` | `VERIFIED` (head bump `PENDING`) |
| **Yamaha MT44 System (1983)** | ROM (`rom:yamaha-mt44`; independiente de MM30) | `Dolby B/C -> Mt44Tape -> RecHead` (`post-tape`) | `YamahaMt44RecordHeadStage` (`APPROXIMATION`) | `Mt44MagneticTapeChannel` (`+4.2 dB @ 4.5 kHz` pre/de-énfasis, sin desgaste) | `YamahaMt44PlaybackHeadStage` (`gap 0.85 µm`, bump `0 dB` `PENDING`) | `Tape -> Mt44Crosstalk -> PbHead -> Mt44Tape -> Dolby B/C Dec -> LINE OUT` | `VERIFIED` PLAY (`spacing=0` REC) | `1.875 ips`, CM270A, wow/flutter intrínseco | `VERIFIED` | `VERIFIED` | `VERIFIED` (pistas en `play`) | `VERIFIED` (código y medición head) | JSDoc `1.15 µm` vs `0.85 µm` (`225, 635`); `spacing=0` REC (`843`); medidores acoplados (`5652-5657`, `5799-5804`); `mt-lvl-trim` `PENDING` | `VERIFIED` (head bump `PENDING`) |
| **Clarion XD-5500 + XA-5500 (1983)** | ROM (`rom:clarion-5500`; 1 modelo, 2 decks) | **XD:** `Dolby B -> RecHead -> Tape` (**`pre-tape`**)<br>**XA:** `MPX -> Dolby B -> Tape -> RecHead` (`post-tape`) | `ClarionXd5500RecordHeadStage` / `ClarionXa5500RecordHeadStage` (`APPROXIMATION`) | `MagneticTapeStage` 70 µs (XD `3.75`; XA `1.875/3.75`), sin desgaste | `ClarionXd5500PlaybackHeadStage` (`2.1 µm`) / `ClarionXa5500PlaybackHeadStage` (`1.5 µm`, bump `0 dB` `PENDING`) | **XD:** `Tape -> Crosstalk -> PbHead -> Tape -> Dolby B Dec`<br>**XA:** `Tape -> PbHead -> Tape -> Dolby B Dec` | **XD:** `VERIFIED` (REC y PLAY)<br>**XA:** `NOT_IMPLEMENTED` | **XD:** `3.75 ips`<br>**XA:** `1.875 / 3.75 ips` (pitch `±15%` vs doc `~±10%` en `ClarionXa5500HeadStage.ts:574`) | `VERIFIED` | `VERIFIED` | `VERIFIED` (`punchInArmed: false`, `play`) | `VERIFIED` (`maxDiff = 7.451e-9` sin enc) | Orden `pre-tape` XD; `inputScale` tardío `MachineTapeContract.ts:614-616`; sin coupler/crosstalk en XA; medidores acoplados (`5933-5934`); head bump `PENDING` | `INCONSISTENT` |
| **CUTEC MR402 (1983)** | ROM (`rom:cutec-mr402`) | `MIC/LINE (+ bounce HF comp) -> Tape -> RecHead` (`post-tape`) | `CutecMr402RecordHeadStage` (`APPROXIMATION`) | `MagneticTapeStage` 70 µs sin NR ni EQ de canal, sin desgaste | `CutecMr402PlaybackHeadStage` (`gap 1.8 µm`, bump `0 dB` `PENDING`) | `Tape -> Crosstalk -> PbHead -> Tape -> Insert -> EQ -> OutLevel` | `VERIFIED` (REC y PLAY) | `3.75 ips` ±10%, wow/flutter intrínseco | `VERIFIED` | `VERIFIED` | `VERIFIED` (`status: 'play'`) | `VERIFIED` (código y medición head) | Head bump `PENDING` | `VERIFIED` (head bump `PENDING`) |
| **ARIA STUDIOTRACK IIII R504 (1984)** | Expansión integrada (`EXPANSION_MACHINE_IDS`, no es ROM) | `Preamp -> INPUT (+bounce) -> Loop -> AriaNR* -> Tape -> RecHead` (`post-tape`) | `AriaR504RecordHeadStage` (`aria-r504-head`, `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`) | `MagneticTapeStage` 70 µs CrO₂ (`hfSplitter 13 kHz`), sin desgaste | `AriaR504PlaybackHeadStage` (`gap prot. 1.5 µm`, bump `0 dB` `PENDING`) | `Tape -> Crosstalk -50 dB -> PbHead -> Tape -> AriaNR Dec -> Loop -> OutLevel` | **`IMPLEMENTED_NOT_CONNECTED`** (ausente en `AriaR504System`) | `3.75 ips`, ±10% pitch, Memory Stop 000, wow/flutter `APPROXIMATION` | `VERIFIED` (con `AriaNREncoder`) | `VERIFIED` (`ariaR504PunchInRec`) | `VERIFIED` (PLAY + `MTR`/`MM30`) | **PLAY:** `VERIFIED` (`0.000e+0`)<br>**Print offline:** **`INCONSISTENT`** | **`AriaNREncoder` omitido en 6 rutas de impresión (`null`)**; sin `headCoupler` ni `defects`; sin offset `eraseToRecGapMeters` ni `recordCompensationSamples`; `MIC 1.85` fuera del preamp; `lastRecordSamples` pre-NR/cinta/REC head; specs `aria-r504-head` `PENDING` | **`INCONSISTENT` (crítico en print offline)** |

---

## 6. Matriz de coloración efectivamente implementada (cabezales y etapas)

Medición cuantitativa **READ-ONLY** vía `npx tsx -e` a `48 kHz` (`amp = 0.25`, 4800 muestras, settle 2400, `headEngagement = 1`, `spacing = 0`):

### 6.1 Respuesta de magnitud — Cabezales PLAY (dB)

| Cabezal PLAY | 60 Hz | 100 Hz | 1 kHz | 6.3 kHz | 10 kHz | 14 kHz | 16 kHz |
|---|---:|---:|---:|---:|---:|---:|---:|
| **TEAC 144** (`60574550`) | `+1.39` | `+0.54` | `0.00` | `-0.05` | `-0.15` | `-0.49` | `-1.00` |
| **TASCAM 244** (`5600064600`) | `+1.02` | `+0.63` | `-0.01` | `-0.66` | `-1.71` | `-3.49` | `-4.68` |
| **TASCAM 246** (`PermalloyHeadStage`) | `+0.45` | `+0.38` | `0.00` | `0.00` | `-0.05` | `-0.37` | `-1.05` |
| **FOSTEX 250** | `0.00` | `0.00` | `0.00` | `-0.08` | `-0.21` | `-0.42` | `-0.56` |
| **Fostex X-15** (`1.875 ips`) | `0.00` | `0.00` | `-0.06` | `-2.46` | `-6.80` | `-17.39` | **`-57.58`** |
| **Yamaha MT44** (`1.875 ips`) | `0.00` | `0.00` | `0.00` | `-0.18` | `-0.47` | `-0.96` | `-1.26` |
| **Clarion XD-5500** (`3.75 ips`) | `0.00` | `0.00` | `-0.01` | `-0.28` | `-0.73` | `-1.51` | `-2.02` |
| **Clarion XA-5500** (`1.875 ips`) | `0.00` | `0.00` | `-0.06` | `-2.60` | `-7.29` | `-19.80` | **`-29.96`** |
| **Clarion XA-5500** (`3.75 ips`) | `0.00` | `0.00` | `-0.01` | `-0.60` | `-1.56` | `-3.21` | `-4.30` |
| **CUTEC MR402** (`3.75 ips`) | `0.00` | `0.00` | `0.00` | `-0.20` | `-0.53` | `-1.10` | `-1.46` |
| **ARIA R504** (`aria-r504-head`, `3.75 ips`) | `0.00` | `0.00` | `0.00` | `-0.14` | `-0.38` | `-0.78` | `-1.05` |

### 6.2 Respuesta de magnitud — Cabezales REC (dB)

| Cabezal REC | 60 Hz | 100 Hz | 1 kHz | 6.3 kHz | 10 kHz | 14 kHz | 16 kHz |
|---|---:|---:|---:|---:|---:|---:|---:|
| **TEAC 144 REC** | `0.00` | `0.00` | `0.00` | `-0.13` | `-0.38` | `-0.91` | `-1.35` |
| **TASCAM 244 REC** | `0.00` | `0.00` | `0.00` | `-0.06` | `-0.18` | `-0.48` | `-0.76` |
| **TASCAM 246 REC** | — | — | — | — | — | — | **No implementado** |
| **FOSTEX 250 REC** | `0.00` | `0.00` | `0.00` | `-0.03` | `-0.08` | `-0.19` | `-0.28` |
| **Fostex X-15 REC** | `0.00` | `0.00` | `-0.01` | `-0.17` | `-0.36` | `-0.56` | `-0.63` |
| **Yamaha MT44 REC** | `0.00` | `0.00` | `0.00` | `0.00` | `-0.01` | `-0.03` | `-0.06` |
| **Clarion XD-5500 REC** | `0.00` | `0.00` | `0.00` | `-0.02` | `-0.06` | `-0.15` | `-0.23` |
| **Clarion XA-5500 REC** (`1.875`) | `0.00` | `0.00` | `0.00` | `-0.14` | `-0.31` | `-0.50` | `-0.58` |
| **CUTEC MR402 REC** | `0.00` | `0.00` | `0.00` | `-0.02` | `-0.05` | `-0.13` | `-0.20` |
| **ARIA R504 REC** (`aria-r504-head`) | `0.00` | `0.00` | `0.00` | `-0.02` | `-0.05` | `-0.12` | `-0.18` |

### 6.3 Estabilidad de reproducción (sin desgaste acumulativo)

- `TEAC 144`: `rms1 = 0.55391`, `rms2 = 0.55391`, `maxDiff = 0.000e+0` (`VERIFIED`)
- `TASCAM 244`: `rms1 = 0.54189`, `rms2 = 0.54189`, `maxDiff = 0.000e+0` (`VERIFIED`)
- `TASCAM 246`: `rms1 = 0.54126`, `rms2 = 0.54126`, `maxDiff = 0.000e+0` (`VERIFIED`)
- `ARIA R504` (verificado adicionalmente en esta revisión sobre cinta impresa con `AriaNREncoder` + dos instancias frescas independientes sobre el mismo `SparseTapeMedium`): `steady RMS = 0.09995`, `repeatMaxDiff = 0.000e+0`, `tapeMutationMaxDiff = 0.000e+0`, y respuestas aisladas de `AriaR504PlaybackHeadStage` / `AriaR504RecordHeadStage` idénticas a las tablas §6.1 y §6.2 (`VERIFIED`). *(Referencia previa de kernel: `rms = 0.17742`, `repeatMaxDiff = 0.000e+0`, `blk128vs256MaxDiff = 0.000e+0`.)*

---

## 7. Rendimiento, latencia y asignación de memoria

- **Cero asignaciones en ruta crítica (`VERIFIED` por inspección):** `TapeCoreKernel`, `PreampAriaR504`, `AriaNR`, `AriaR504System`, `ClarionXd5500RecorderUnit`, `ClarionXa5500StereoDeck`, `FostexX15System`, `CutecMr402System` y `Mt44RecorderUnit` operan sobre buffers *scratch* preasignados.
- **`WorkletProcessorCore.ts:2471-2481`:** solo asigna `Float32Array` transferibles durante captura activa de mixdown RT.
- **2x oversampling:** limitado a `MagneticTapeStage.processRecordSample()` (no se ejecuta en `PLAY`).
- **SRC en `AudioWorklet`:** inactivo cuando la tasa de hardware coincide con la de sesión; activo con `inResamplers`/`outResamplerL/R` cuando difieren.
- **Atajos *idle*:** activos en todos los subsistemas cuando transporte y medidores están asentados.

---

## 8. Revisión de conclusiones y recomendaciones priorizadas

### 8.1 Prioridad crítica (comprometen la cadena REC/PLAY o el resultado final)

1. **`ARIA R504` — Omisión de `AriaNREncoder` en las 6 rutas offline de impresión (`AudioEngine.ts:1216-1259`, `MachineTapeContract.ts:186-231`):** `seedDemoCassetteContent()` (`1344`), `createPermanentReferenceCassetteBundle()` (`10113`), `executeTapeTransfer()` (`10502`), `bounceTracks()` (`19944`), `importExternalMixdownToTrackPair()` (`20186`) e `importFloat32ToTrack()` (`20326`) imprimen **sin** `AriaNREncoder`, mientras `PLAY` aplica siempre `AriaNRDecoder`. Incorporar soporte de `'aria-nr'` en ambos helpers de codificación (y revisar la coherencia de `nrMode` en `seedDemoCassetteContent`).

### 8.2 Prioridad alta (etapas físicas relevantes ausentes o desconectadas)

2. **`TASCAM 246` — Cabezal REC dedicado y pérdidas de núcleo (`core-loss`) en PLAY:** sustituir `PermalloyHeadStage` genérico en `TapeCoreKernel.ts:1555-1563, 4236-4237, 5223-5265` y `MachineTapeContract.ts:157-184` cuando exista definición aprobada para el 246.
3. **`ARIA R504` — Conectar `PhysicalTapeHeadCoupler` y evaluación de `defects`:** hoy `TapeCoreKernel.ts:1347-1354` no pasa `headCoupler` y `AriaR504System.ts:633-634` fija `spacingLoss=0` y `azimuthLossDb=0`.
4. **`ARIA R504` — Implementar desplazamiento físico de borrado (`eraseToRecGapMeters`) y `recordCompensationSamples`:** hoy borra y escribe en el mismo `rawIdx` (`AriaR504System.ts:731-751`), a diferencia del resto de grabadores multipista.
5. **`Clarion XD-5500` — Orden `pre-tape` y `inputScale` en `MachineTapeContract.ts:614-616`:** confirmar/documentar si el orden `pre-tape` del XD-5500 es intencional frente al `post-tape` del resto del catálogo; en paralelo, aplicar `inputScale` antes de `preTapeHead.processRecordBlock` para blindar paridad si en el futuro se añade no-linealidad.
6. **Común (`Fostex X-15`, `Yamaha MT44`, `Clarion XA-5500`, `ARIA R504`) — `spacingLoss` en REC y coupler en `XA-5500`:** propagar `spacingLossSeverity` en REC y decidir la conexión de `headCoupler` en `ClarionXa5500StereoDeck` (`Clarion5500System.ts:554-557`).

### 8.3 Prioridad media (consistencia de implementación y telemetría)

7. **Común (`Yamaha MT44`, `Clarion XD-5500`) — Separar taps de `recordMeters` y `tapePlaybackMeters`** en `TapeCoreKernel.ts:5652-5657` (`MT44 + MTR 6-4-2`), `5799-5804` (`MT44 + MM30`) y `5933-5934` (`Clarion XD-5500`), sin alterar el audio.
8. **`ARIA R504` — Unificar el escalado `MIC`/`LINE` con `PreampAriaR504` y alinear tap `lastRecordSamples`:** hoy `PreampAriaR504.setInputMode()` se guarda sin usarse en `processSample()` (escala operativa `1.85` aplicada fuera en `AriaR504System.ts:714-715`), y `lastRecordSamples[i]` (`AriaR504System.ts:728`) mide `afterLoop` (pre-NR/cinta/REC head) en vez de `tapeFlux` como en la ruta clásica (`TapeCoreKernel.ts:5269`).
9. **Común (`FOSTEX 250`, `Yamaha MT44`, `Clarion XA-5500`, `TapeCoreKernel`) — Corregir comentarios/JSDoc desalineados:** `Fostex250HeadStage.ts:581` (`1.8 µm` → `1.1 µm`), `YamahaMt44HeadStage.ts:225, 635` (`1.15 µm` → `0.85 µm`), `ClarionXa5500HeadStage.ts:574-576` (`~±10%` histórico vs `±15%` en `ClarionXa5500StereoDeck.ts:41, 289`), y `TapeCoreKernel.ts:5268` (menciona solo `TEAC 144` cuando también cubre `TASCAM 244` y `FOSTEX 250`).

### 8.4 Prioridad documental (requieren manuales de servicio, mediciones o evidencia histórica — NO inventar ni implementar sin fuente)

10. **`ARIA R504` (`PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`):** P/N y material de `aria-r504-head`, fabricante OEM de cabezal y transporte, ancho físico del entrehierro, geometría de pistas/guard-bands, parámetros eléctricos/magnéticos, curva aislada de cabezal, *head bump* aislado, impedancias exactas `MIC`/`LINE`, rango real `INPUT`, parámetros reales de `Aria NR`, frecuencia de bias y porcentaje real de *wow/flutter*.
11. **Común (7 modelos con *head bump* en `0 dB`):** `FOSTEX 250`, `Fostex X-15`, `Yamaha MT44`, `Clarion XD-5500`, `Clarion XA-5500`, `CUTEC MR402` y `ARIA R504` esperan mediciones aisladas OEM.
12. **`MTR 6-4-2` ↔ `MT44` y `MTR/MM30` ↔ `ARIA R504`:** calibración eléctrica `mt-lvl-trim` y nivel nominal `LINE IN` del R504 permanecen `PENDING` (operan en ganancia unitaria `1.0`).

### 8.5 Prioridad de validación (fuera de alcance actual)

13. Ejecución de suite **Vitest** completa (incluyendo pruebas de `AriaR504HeadProfile`, `MachineTapeContract`, `FostexX15HeadStage` y equivalentes).
14. Pruebas reales en **navegador con `AudioWorklet`** (identidad y SRC, captura RT, cancelación y colas offline).
15. **Pruebas auditivas** comparativas en los 9 modelos (especialmente impacto de la ausencia de `AriaNREncoder` en import/demo/bounce del R504).
16. **Validación contra hardware físico** cuando haya acceso a unidades reales o mediciones de banco.

---

## 9. Evidencia técnica clave (archivos, clases, métodos y líneas)

| Archivo | Símbolo / Región | Líneas | Hallazgo |
|---|---|---:|---|
| `src/machines/MachineRegistry.ts` | `BUILTIN_MACHINE_IDS` / `EXPANSION_MACHINE_IDS` | `50–63`, `189–198` | 8 ROMs cerradas + `aria-r504` como expansión modular. |
| `src/machines/rom/RomRegistry.ts` | `assertRomHeadsImmutable` / `evaluateStage5*` | `175–415` | Inmutabilidad de cabezales en las 8 ROMs. |
| `src/machines/ariaR504/AriaR504Config.ts` | `ARIA_R504_HARDWARE_CONFIG` / `TAPE_CONFIG` | `38–54`, `257–405` | `70 µs`, `aria-nr`, `eraseToRecGapMeters: 0.0085`, `crosstalk: -50 dB`, sin EQ. |
| `src/machines/ariaR504/AriaR504System.ts` | `applyState` / `setCassetteProfile` / `processSample` | `258–300`, `440–470`, `537–782` | Cadena REC/PLAY propia, `MIC 1.85` externo, `trimDb = 0`, `lastRecordSamples` pre-NR (`728`), sin coupler/defects ni offset de borrado. |
| `src/dsp/preamps/PreampAriaR504.ts` | `PreampAriaR504` | `89–235` | Etapa dedicada independiente; `inputMode` guardado sin ramificar en `processSample`. |
| `src/dsp/heads/AriaR504HeadStage.ts` | `ARIA_R504_HEAD_PROFILE` / `Record` / `Playback` | `299–666`, `859–1049`, `1065–1435` | `PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`; parámetros desconocidos en `null`/`PENDING`; `eraseToRecGapMeters: 0.0085` en `448–452`. |
| `src/dsp/noise-reduction/AriaNR.ts` | `AriaNREncoder` / `AriaNRDecoder` | `1–257` | NR propietario complementario (`APPROXIMATION`, no es Dolby/dbx). |
| `src/machines/modular/MixerConnectionProfiles.ts` | `processAriaR504WithMtr642Sample` / `WithMm30Sample` | `275–414` | Puente 1 muestra, override `LINE` no destructivo, retornos individuales `LINE OUT 1–4`. |
| `src/dsp/tape/TapeCoreKernel.ts` | Instanciación / Loops RT / `processAriaR504Block` | `1347–1354`, `1495–1563`, `4215–4281`, `5195–5275`, `5652–5657`, `5799–5804`, `5933–5934`, `6172–6328` | Ruta clásica (`246` sin REC head), `aria-r504` sin `setHeadCoupler`, telemetría acoplada en `MT44+MTR`, `MT44+MM30` y `XD-5500`. |
| `src/machines/MachineTapeContract.ts` | `resolveDefaultRecordNrForMachine` / `createRecordNrEncoderForSystem` / `createMachineTapePrintChannel` | `157–231`, `514–515`, `526–635` | `aria-r504` sí tiene REC head `post-tape` en `printChannel`, pero falta `'aria-nr'` en codificador NR (`null`); orden `inputScale` en `614–616`. |
| `src/engine/AudioEngine.ts` | `createActiveRecordNrEncoder` / `seedDemoCassetteContent` / 6 rutas de impresión | `1216–1259`, `1261–1385`, `10113`, `10502`, `19944`, `20186`, `20326` | Omisión de `AriaNREncoder` (`null`) en demo, referencia, transferencia, bounce, re-grabación e importación. |
| `src/engine/WorkletProcessorCore.ts` | Manejo `ariaR504*` y `process()` | `1757–1771`, `2047–2104`, `2291–2505` | Ejecución RT unificada sobre `Tascam244DspKernel`, SRC opcional, captura `lineOut`. |
| `src/engine/AudioEngineOfflineMixdownService.ts` | `prepareOfflineMixdownContext` / `muteOfflineTailSources` / `renderStereoMixdown*` | `531–744`, `834–880`, `951`, `1042`, `1102` | `NORMAL_COERCIVITY_RETENTION = 1.0`, `wow/flutter`, pistas en `play`, soporte `MTR`/`MM30`, `blockSize: 128`, `encodePcmWav`. |
| `src/session/Session.ts` / `MachineSessionExtensions.ts` | Persistencia `aria-r504` y `mixerBay` | `442–446`, `906–915` / `39–60`, `806–810` | Serialización y normalización de estado de expansión y `MIXER BAY`. |
| `src/audio/wavEncoder.ts` | `encodeWavSampleBlock` / `encodePcmWav` | `330–418` (`398`) | Exportación PCM lineal sin EQ, saturación ni compresión. |

---

## 10. Respuestas expresas de cierre (§9)

1. **¿Fueron efectivamente evaluados los nueve modelos?** Sí: las 8 ROMs registradas más `ARIA STUDIOTRACK IIII R504` como expansión integrada (sin convertirla en novena ROM y sin contar `XA-5500`, `MTR 6-4-2` ni `Yamaha MM30` como modelos adicionales de grabador).
2. **¿Tenía `ARIA R504` cobertura suficiente en la auditoría anterior?** No: aparecía solo de forma parcial como unidad aislada fuera de la matriz principal y no se habían auditado `PreampAriaR504`, `AriaNR`, `processAriaR504WithMtr642Sample`, `WorkletProcessorCore`, persistencia ni `createActiveRecordNrEncoder()`.
3. **¿Qué conclusiones anteriores siguen siendo válidas?** Separación REC/PLAY, ausencia de desgaste acumulativo (`NORMAL_COERCIVITY_RETENTION = 1.0`), respuestas diferenciadas de los cabezales PLAY, brecha de `TASCAM 246` (sin REC head ni `core-loss`), orden `pre-tape` en `Clarion XD-5500`, aislamiento de `Yamaha MT44` respecto de `MM30`, inmutabilidad de cabezales en `RomRegistry` y exportación WAV lineal.
4. **¿Qué conclusiones necesitaban corrección o ampliación?** La cobertura global pasó de 8 a 9 modelos; la paridad de impresión offline/demo/bounce/import ya **no** puede declararse `VERIFIED` de forma global debido a la omisión de `AriaNREncoder` en `ARIA R504`; y se incorporaron las brechas propias del R504 (coupler/defects ausentes, sin offset `eraseToRecGapMeters`/`recordCompensationSamples`, `MIC 1.85` fuera del preamp).
5. **¿Qué brechas REC/PLAY corresponden a cada modelo?** Detalladas individualmente en la matriz de 9 filas (§5): `TASCAM 246` (sin REC head ni `core-loss`), `ARIA R504` (`AriaNREncoder` omitido en 6 rutas offline, sin coupler/defects, sin offset de borrado, `MIC 1.85` externo, `lastRecordSamples` pre-NR/cinta/REC head), `Clarion XD-5500 + XA-5500` (`pre-tape` XD, `inputScale` tardío, sin coupler/crosstalk XA, medidores acoplados), `Fostex X-15` (`spacing=0` REC), `Yamaha MT44` (`spacing=0` REC, medidores acoplados con `MM30` y `MTR 6-4-2`, JSDoc), `FOSTEX 250` (JSDoc), `TEAC 144` (comentario stale, Wallace biquad), `CUTEC MR402` (solo head bump `PENDING`).
6. **¿Qué recomendaciones aplican a `ARIA R504`?** Prioridad crítica #1 (`AriaNREncoder` en las 6 rutas offline), Prioridad alta #3 (`PhysicalTapeHeadCoupler`/`defects`) y #4 (`eraseToRecGapMeters`/`recordCompensationSamples`), Prioridad media #8 (unificar `MIC`/`LINE` en `PreampAriaR504` y tap `lastRecordSamples`), y Prioridad documental #10 y #12.
7. **¿Qué recomendaciones son comunes a varios modelos?** Prioridad alta #6 (`spacingLoss` en REC), Prioridad media #7 (medidores acoplados) y #9 (comentarios JSDoc), Prioridad documental #11 (*head bump* en `0 dB` en 7 modelos) y #12 (niveles `MIXER BAY`), y Prioridad de validación #13–#16.
8. **¿Qué recomendaciones son específicas de una máquina?** `TASCAM 246` (#2), `ARIA R504` (#1, #3, #4, #8, #10) y `Clarion XD-5500` (#5).
9. **¿Qué cuestiones requieren documentación histórica adicional?** Todo lo marcado `PENDING` en `aria-r504-head` / `PreampAriaR504` / `Aria NR` (`PARTIAL_DOCUMENTATION_NO_SERVICE_MANUAL`), mediciones aisladas de *head bump* en 7 modelos, especificaciones de cabezal `TASCAM 246`, confirmación de orden `pre-tape` en `Clarion XD-5500` y calibraciones `mt-lvl-trim` / `LINE IN` de `MIXER BAY`.
10. **¿Qué validaciones siguen pendientes?** Pruebas Vitest completas, ejecución real en `AudioWorklet` de navegador, pruebas auditivas y validación con hardware físico.
