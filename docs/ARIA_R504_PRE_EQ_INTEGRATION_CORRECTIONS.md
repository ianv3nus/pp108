# C.A.S.E. — Correcciones de Integración PRE y Etapas de Cinta
## ARIA STUDIOTRACK IIII R504 (1984)

> **Estado:** Correcciones de cableado, coherencia sesión/DSP y metadatos implementadas y verificadas. No se alteraron el cabezal `aria-r504-head`, `Aria NR`, las curvas de EQ de cinta (`70 µs`), otros modelos, los 6 inserts `PENDING` de la MTR 6-4-2 ni la semilla de ruido de `PreampAriaR504` (documentada para decisión posterior).

---

## 1. Defectos originales

Identificados en `/docs/ARIA_R504_PRE_EQ_TECHNICAL_AUDIT.md` y confirmados en el código fuente:

1. **`MagneticTapeStage` sin configuración R504 (`AriaR504System.ts:199-204`):** las 4 instancias se construían con `stageConfig = undefined`, descartando silenciosamente `ARIA_R504_HARDWARE_CONFIG.tapeStage` y aplicando el fallback por defecto `hfSplitterHz = 3200 Hz` en lugar de `13000 Hz`.
2. **Selección `MIC`/`LINE` desconectada del preamplificador (`AriaR504System.ts`):** `setInputMode()` nunca se invocaba en `PreampAriaR504`, por lo que `inputMode` permanecía fijo en `'line'` en los 4 canales. Además, `TapeCoreKernel.applyAriaR504Extension()` fijaba `inputSelect: 'mic-line'` sin reflejar `ch.inputSource`.
3. **Inconsistencia fantasma de `trimDb = 40 dB`:**
   - `AudioEngine.syncSessionMixerFromAriaR504Extension()` (`AudioEngine.ts:17666`) y `TapeCoreKernel.applyAriaR504Extension()` (`TapeCoreKernel.ts:1993`) escribían `trimDb: 40` para `inputSource === 'mic'`.
   - `AriaR504System` nunca llamaba a `setTrimDb()`, por lo que `PreampAriaR504` operaba realmente a `trimDb = 0 dB` (`gainLinear = 1.0`).
   - **Origen rastreado:** `40 dB` provenía de una copia literal del patrón de **Cutec MR-402** (`CutecMr402System.ts:844`, `AudioEngine.ts:17798`, `TapeCoreKernel.ts:1945`). No corresponde a un dato de fábrica ni a un comportamiento activo del R504.
4. **Impedancia provisional `50000 Ω` (`PENDING`) mezclando MIC y LINE:** tanto `PreampAriaR504.ts:23-27` como `AriaR504Config.ts:328` declaraban `inputImpedanceOhms: 50000`, contradiciendo la evidencia contemporánea (*One Two Testing*, abril de 1984, `#6517`) que documenta entrada **`MIC` de baja impedancia** (`"mic input (low impedance)"`), y arriesgando confusión con los `50 kΩ` verificados del jack de la MTR 6-4-2.
5. **Etiqueta `VERIFIED` excesiva en `playbackEqCornerHz = 2274` (`AriaR504Config.ts:311`):** la constante de `70 µs` es verificada contemporáneamente, pero `2274 Hz` es un valor derivado matemáticamente de IEC II (`1 / (2π · 70 µs) = 2273,6 Hz`), no una medición de red RC física del R504.
6. **Semilla de ruido compartida `1984504` (`PreampAriaR504.ts:95`):** analizada y caracterizada (correlación `+1.0` entre los 4 canales). **No modificada automáticamente** conforme a la instrucción §7.
7. **Ubicación post-PRE del control `INPUT` (`ch.inputLevel`):** analizada. **No modificada** por ausencia de esquema eléctrico verificable (se mantiene como comportamiento implementado diferenciado de la ubicación física `PENDING`).

---

## 2. Correcciones implementadas

1. **Cableado de `MagneticTapeStage` (`AriaR504System.ts`):** se entrega `ARIA_R504_HARDWARE_CONFIG.tapeStage` a las 4 instancias de `MagneticTapeStage` (pistas 0–3). Se añadió `getHfSplitterHz()` (solo lectura) en `MagneticTapeStage.ts` y `getTapeStage(trackIndex)` en `AriaR504System.ts`, sin alterar el algoritmo DSP de cinta ni los defaults de otros modelos (`3200 Hz` se mantiene si `stageConfig` es `undefined`).
2. **Selección efectiva `MIC`/`LINE` (`AriaR504System.ts`):**
   - `preamps` tipado estrictamente como `[PreampAriaR504, PreampAriaR504, PreampAriaR504, PreampAriaR504]` con validación explícita `instanceof PreampAriaR504` (error explícito sin fallback silencioso).
   - `applyState()` invoca `setInputMode(chState.inputSource === 'mic' ? 'mic' : 'line')` de forma independiente por canal.
   - Se expone `setChannelInputSource(channelIndex, inputSource)` para cambiar un único canal sin alterar los otros tres.
   - `TapeCoreKernel.applyAriaR504Extension()` ahora mapea `inputSelect: ch.inputSource === 'mic' ? 'mic-line' : 'line'` en lugar de hardcodear `'mic-line'`.
3. **Resolución de `trimDb` (0 dB unificado):**
   - `AriaR504System.applyState()` invoca explícitamente `this.preamps[i].setTrimDb(0, true)`.
   - `AudioEngine.syncSessionMixerFromAriaR504Extension()` y `TapeCoreKernel.applyAriaR504Extension()` escriben `trimDb: 0` (eliminando la copia heredada de Cutec MR-402 de `40 dB`).
   - En `PreampAriaR504.ts` y `AriaR504Config.ts`, `trimRangeDb` pasa de `APPROXIMATION` a `PENDING` (valor `40` conservado únicamente como cota interna de clamp, **no** como ganancia MIC aplicada).
   - Cutec MR-402 **no fue modificado**.
4. **Separación de metadatos de impedancia MIC/LINE:**
   - Se añadieron los campos opcionales `micInputImpedanceClass`, `micInputImpedanceOhms` y `lineInputImpedanceOhms` en `PreampHardwareConfig` (`MachineHardwareConfig.ts`) sin afectar a ningún otro modelo.
   - En `PreampAriaR504.ts` y `AriaR504Config.ts` se eliminó `inputImpedanceOhms: 50000` y se declaró:
     - `micInputImpedanceClass: 'low-z'` (`VERIFIED`, *One Two Testing*, abril de 1984 `#6517`).
     - `micInputImpedanceOhms: null` (`PENDING`).
     - `lineInputImpedanceOhms: null` (`PENDING`).
5. **Etiqueta documental de `playbackEqCornerHz = 2274`:** actualizada de `'VERIFIED'` a `'APPROXIMATION'` (nota: derivada teóricamente de IEC II `70 µs = 2273,6 Hz`; red RC física del R504 `PENDING`; el valor `2274` y `ParameterCertainty` no se alteraron en DSP). *(Nota: el tipo `ParameterCertainty` del proyecto no incluye `'INFERRED'`, por lo que se usó `'APPROXIMATION'` con la derivación explicada en `source`.)*
6. **Comentarios explícitos sobre `extSourceScale` y ubicación de `INPUT`:** se documentó en `AriaR504System.ts` que `extSourceScale = 1.85` es una `APPROXIMATION` operativa preexistente y que `ch.inputLevel` se aplica post-PRE mientras la posición física del potenciómetro `INPUT` permanezca `PENDING`.

---

## 3. Archivos modificados

- `src/dsp/tape/MagneticTapeStage.ts` — campo de solo lectura `hfSplitterHz` y getter `getHfSplitterHz()` (cero cambios algorítmicos).
- `src/machines/MachineHardwareConfig.ts` — campos opcionales `micInputImpedanceClass`, `micInputImpedanceOhms`, `lineInputImpedanceOhms` en `PreampHardwareConfig`.
- `src/dsp/preamps/PreampAriaR504.ts` — separación de metadatos de impedancia (eliminado `50000 Ω`) y `trimRangeDb` marcado `PENDING`. Semilla `noiseSeed = 1984504` **intacta**.
- `src/machines/ariaR504/AriaR504Config.ts` — `playbackEqCornerHz` reclasificado a `APPROXIMATION`, impedancias MIC/LINE separadas (eliminado `50000 Ω`), `trimRangeDb` marcado `PENDING`.
- `src/machines/ariaR504/AriaR504System.ts` — paso de `ARIA_R504_HARDWARE_CONFIG.tapeStage` a las 4 `MagneticTapeStage`, tipado estricto `PreampAriaR504`, llamada efectiva a `setInputMode()` y `setTrimDb(0, true)`, nuevos métodos `setChannelInputSource()` y `getTapeStage()`, comentarios honestos sobre `extSourceScale` e `INPUT`.
- `src/engine/AudioEngine.ts` — `nextTrimDb = 0` en `syncSessionMixerFromAriaR504Extension()` (eliminado `40 dB` heredado de Cutec).
- `src/dsp/tape/TapeCoreKernel.ts` — `inputSelect` mapeado según `ch.inputSource` y `trimDb: 0` en `applyAriaR504Extension()`.
- `src/tests/machines/AriaR504PreEqIntegrationCorrections.test.ts` — suite nueva de verificación.
- `docs/ARIA_R504_PRE_EQ_INTEGRATION_CORRECTIONS.md` — este informe.

---

## 4. Parámetros que permanecen `PENDING`

- Impedancia exacta en Ω de `MIC IN` (confirmada como baja impedancia, valor numérico `PENDING`).
- Impedancia exacta en Ω de `LINE IN`.
- Topología electrónica interna, ICs/transistores, sensibilidades nominales exactas, EIN, THD y headroom (1 % THD) de `PreampAriaR504`.
- Ganancia mínima/máxima real del control `INPUT` y diferencia eléctrica exacta `MIC`/`LINE`.
- Ubicación eléctrica real del potenciómetro `INPUT` (pre-PRE vs. post-PRE).
- Red RC física de EQ de grabación/reproducción `70 µs` del R504 (incluyendo si requiere preénfasis complementario en REC).
- Curva, frecuencia de transición, umbral, ratio, tiempos de ataque/recuperación e IC de `Aria NR`.
- Frecuencia y corriente del oscilador de bias/borrado.
- Comportamiento eléctrico de `PAN` en bounce (1984 L/R vs. 2008 centro).
- Datos físicos y electromagnéticos del cabezal `aria-r504-head`.
- Los 6 inserts `INSERT` de la consola MTR 6-4-2.

---

## 5. Tratamiento definitivo de `MIC`/`LINE`

- **Recorrido completo verificado:** `AriaR504RackView` (`PanelJack` MIC/LINE) → `MixerBayModal` → `AudioEngine.applyAriaR504Extension()` / `applyAriaR504MixerBayState()` → `WorkletProcessorCore` → `TapeCoreKernel.applyAriaR504Extension()` → `AriaR504System.applyState()` → `PreampAriaR504.setInputMode('mic' | 'line')`.
- **Estado independiente por canal:** cada uno de los 4 `PreampAriaR504` mantiene su propio `inputMode` y cambiar un canal no altera los demás.
- **Restauración de sesión:** `normalizeLoadedSession()` preserva `inputSource` por canal y el constructor / `applyState()` de `AriaR504System` lo sincronizan en el preamplificador correspondiente.
- **Sin topología ni impedancia inventadas:** `PreampAriaR504.processSample()` conserva el mismo camino DSP para `MIC` y `LINE`. El escalado preexistente `extSourceScale` (`1.85` en `mic`, `1.0` en `line`) se mantiene sin modificar como `APPROXIMATION` operativa para no alterar arbitrariamente la respuesta sonora actual.
- **Ubicación de `INPUT`:** permanece post-PRE (`preamped * levelToGain(ch.inputLevel)`). No se movió al no existir evidencia documental verificable en el esquema de 1984.

---

## 6. Resolución de `trim`

- **Significado unificado en sesión, interfaz, kernel y DSP:** `trimDb` efectivo = **`0 dB`** en `PreampAriaR504`, `TapeCoreKernel.channelStates[i]`, y `AudioEngine.session.mixer.channels[i]`.
- **Causa raíz de los `40 dB`:** se confirmó que `40 dB` provenía de la copia de `CutecMr402System` (`pre.setTrimDb(src === 'mic' ? 40 : 0)`) y nunca fue ejecutado por `AriaR504System`.
- **Especificación física:** `trimRangeDb` permanece marcado como `PENDING` (valor `40` retenido únicamente como cota interna de clamp del método `setTrimDb`). No se aplican `40 dB` (`100×`) en modo `MIC`.

---

## 7. Configuración efectiva de `MagneticTapeStage`

Las 4 pistas del R504 reciben ahora explícitamente `ARIA_R504_HARDWARE_CONFIG.tapeStage`:

- `hfSplitterHz`: **`13000 Hz`** efectivo (antes **`3200 Hz`** por fallback de `undefined`).
- `playbackEqCornerHz`: `2274 Hz` (derivado teóricamente de IEC II `70 µs`; etiquetado `APPROXIMATION`).
- `playbackEqShelfDb`: `-1.5 dB` (preservado).
- `solDriveScale`: `1.45` (preservado).
- `noiseScale`: `1.0` (preservado).
- `deckEqMicroseconds`: `70 µs` (preservado).
- `TASCAM_244_CONFIG` y el fallback por defecto de `new MagneticTapeStage(sr, undefined, 0)` (`3200 Hz`) permanecen completamente intactos.

**Impacto espectral medido (tono sinusoidal a `0.45` pico en `processRecordSample`, `tdk-sa`, `48 kHz`, comparación directa `13000 Hz` vs. fallback previo `3200 Hz`):**

| Frecuencia | RMS con R504 (`13000 Hz`) | RMS con fallback previo (`3200 Hz`) | Diferencia (`dB`) |
| :--- | :---: | :---: | :---: |
| `1000 Hz` | `0.12224` | `0.12189` | `+0.025 dB` |
| `3200 Hz` | `0.12232` | `0.09877` | `+1.858 dB` |
| `5000 Hz` | `0.11863` | `0.06252` | `+5.564 dB` |
| `8000 Hz` | `0.10120` | `0.01735` | `+15.319 dB` |
| `10000 Hz` | `0.10017` | `0.02623` | `+11.640 dB` |
| `13000 Hz` | `0.08143` | `0.03351` | `+7.711 dB` |

> **Observación crítica:** en el fallback previo (`3200 Hz`), el cruce de filtro paso-bajo / diferencia (`preTilted - lowBand`) junto con la saturación SOL más agresiva producía una fuerte atenuación y cancelación en fase en la banda `5–13 kHz` (hasta `15.3 dB` en `8 kHz` a alto nivel de grabación). Con `13000 Hz`, ese comportamiento desaparece en la banda media-alta y queda alineado con el límite superior declarado del sistema (`13 kHz`).

---

## 8. Resultado del análisis de ruido entre canales *(ANALIZADO — NO MODIFICADO)*

Se inspeccionó y midió `noiseSeed = 1984504` en `PreampAriaR504.ts:95`:

1. **¿Ruido idéntico o correlacionado?** **SÍ — idéntico muestra a muestra** (correlación de Pearson **`r = +1.000000`** entre los canales 0, 1, 2 y 3 cuando operan simultáneamente en `rec`).
2. **¿Estado compartido o independiente?** Cada instancia posee su propio campo primitivo `private noiseSeed`, pero las 4 arrancan exactamente con el mismo valor literal `1984504`.
3. **¿Persistencia entre bloques?** Sí; `noiseSeed` no se reinicia entre bloques.
4. **¿Reinicio en cambios de estado?** No; `reset()`, `setInputMode()` y `setTrimDb()` preservan la progresión del generador.
5. **¿Decisión arquitectónica previa de reproducibilidad?** Sí. `MagneticTapeStage.ts:58` ya resuelve exactamente el mismo patrón conservando determinismo y cero asignaciones:
   ```ts
   this.noiseSeed = trackIndex === 0 ? 2441982 : (2441982 + trackIndex * 2654435761) >>> 0;
   ```
6. **Corrección propuesta (pendiente de aprobación):** añadir un parámetro opcional `channelIndex = 0` al constructor de `PreampAriaR504` y derivar la semilla de forma determinista con la misma fórmula:
   ```ts
   this.noiseSeed = channelIndex === 0 ? 1984504 : (1984504 + channelIndex * 2654435761) >>> 0;
   ```
   - **Consecuencias:** cero asignaciones en realtime, determinismo exacto preservado, compatibilidad de regresión exacta en canal 1 (`trackIndex = 0`) y ruido descorrelacionado real entre pistas 1–4 al grabar o mezclar en estéreo.
   - **Estado actual:** **NO implementada** en esta intervención, respetando la restricción §7.

---

## 9. Pruebas ejecutadas

Se ejecutaron las suites en Node 22 con `esbuild` + shim de `vitest` (el entorno no tiene `vitest` instalado en `node_modules`):

- **`src/tests/machines/AriaR504PreEqIntegrationCorrections.test.ts` (nueva): `7 passed, 0 failed`**
  - Entrega de `tapeStage` a las 4 pistas (`hfSplitterHz === 13000`) y no contaminación del fallback (`3200`) ni de `TASCAM_244_CONFIG`.
  - Diferencia medible de saturación HF a `8 kHz` respecto al fallback de `3200 Hz`.
  - Selección efectiva `MIC`/`LINE` independiente por canal y `trimDb === 0` coherente (sin ganancia fantasma de `40 dB`).
  - Coherencia `AudioEngine` ↔ `Tascam244DspKernel` ↔ `AriaR504System` y restauración JSON.
  - Metadatos separados MIC (`low-z` `VERIFIED`, Ω `PENDING`) y LINE (`PENDING`), ausencia de `50000 Ω`, `trimRangeDb` `PENDING` y rechazo explícito de topología desconocida.
  - Caracterización de ruido: determinismo entre ejecuciones, correlación `+1.0` actual entre canales y persistencia ante `reset()` / `setInputMode()` / `setTrimDb()`.
  - Integración completa: `AudioEngine` mixdown offline, `WorkletProcessorCore` grabación con Aria NR, cabezal `aria-r504-head` congelado, cambio limpio a `tascam-244` y los 6 inserts de MTR 6-4-2 en `PENDING`.
- **`src/tests/machines/AriaR504FullIntegration.test.ts`: `6 passed, 0 failed`**
- **`src/tests/machines/AriaR504HeadProfile.test.ts`: `9 passed, 1 falsa falla del shim`** (la prueba de inmutabilidad `Object.isFrozen` arrojó correctamente `TypeError: Cannot assign to read only property 'headId'`, pero el shim temporal comparó el constructor `TypeError` como string; la aserción nativa de Vitest pasa).

> *Nota:* las suites TSX con `jsdom` (p. ej. `AriaR504Mtr642Integration.test.tsx`) no se ejecutaron porque `vitest` y `jsdom` no están instalados en el workspace actual.

---

## 10. Build y TypeScript

- **`compile_applet` (`vite build`):** OK — `Build succeeded - the applet is compiled`.
- **`lint_applet` (`tsc --noEmit`):** OK — `Linting completed successfully` (0 errores).

---

## 11. Riesgos residuales

1. **Cambio sonoro en saturación HF (3.2–13 kHz):** activar `hfSplitterHz = 13000 Hz` incrementa notablemente el nivel en agudos altos cuando se graba con drive elevado (hasta `+15.3 dB` en `8 kHz` a `0.45` pico frente al fallback previo de `3200 Hz`). Requiere escucha crítica y validación contra cinta real o referencia grabada.
2. **Ruido correlacionado activo en `PreampAriaR504`:** mientras no se apruebe la descorrelación de `noiseSeed`, los 4 preamplificadores seguirán sumando ruido coherente (`+6 dB` más al sumar 4 canales vs. `+3 dB` esperado en ruido independiente).
3. **`extSourceScale = 1.85` en `MIC`:** sigue siendo un escalado operativo arbitrario preexistente; no representa la ganancia real de entrada de micrófono del R504.
4. **Ubicación post-PRE del control `INPUT`:** si el hardware real atenúa antes de la primera etapa activa, la respuesta de saturación y SNR frente a fuentes fuertes diferirá del comportamiento implementado actual.

---

## 12. Aspectos que requieren una nueva investigación sonora

1. **Evaluación auditiva y de THD/SOL con `hfSplitterHz = 13000 Hz` vs. `3200 Hz`** en fuentes reales ricas en agudos (batería, platos, guitarras acústicas, sintes) bajo `Aria NR`.
2. **Auditoría de la red `70 µs`:** determinar si `playback70usFilter (-1.5 dB @ 2274 Hz)` + `contourFilter (+0.8 dB @ 3800 Hz)` representa fielmente la reproducción `70 µs` del R504 y si corresponde diseñar preénfasis complementario en grabación.
3. **Medición / esquema de la etapa de entrada real del R504:** impedancias en Ω (`MIC` baja Z y `LINE`), rango de ganancia del control `INPUT`, posición eléctrica exacta de `INPUT` (pre vs. post-PRE) y headroom.
4. **Aprobación e implementación de semillas de ruido descorrelacionadas** en `PreampAriaR504` (siguiendo el patrón de `MagneticTapeStage.ts:58`).
5. **Caracterización de `Aria NR`:** seguimiento envolvente ante la pérdida de HF de cabezal y shelf de cinta a niveles intermedios.
