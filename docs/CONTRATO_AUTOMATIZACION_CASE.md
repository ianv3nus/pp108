# Contrato Común de Automatización — C.A.S.E. (Etapa 3)

Este documento formaliza el contrato compartido de automatización para los ocho modelos de Portastudio de **C.A.S.E.** (`teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `fostex-x15`, `yamaha-mt44`, `clarion-5500`, `cutec-mr402`), construido de manera incremental sobre el núcleo compartido extraído en la Etapa 2 (`AudioEngineAutomationBridge`).

---

## 1. Hallazgos de Auditoría Inicial y Divergencias Resueltas

Durante la inspección previa del código existente se identificaron las siguientes inconsistencias concretas, todas resueltas sin alterar sonido, calibraciones, routing ni PDC:

1. **Duplicación en la aplicación de parámetros (`AudioEngine` vs. `AudioEngineAutomationBridge`)**: `AudioEngine.setAutomationTargetValue` duplicaba la misma ramificación por prefijos (`ch:*`, `master:*`, `monmix:*`, `return:*`, `bus:*`, `fx:*`, `auxReturn:gain`) que `applyAutomationTargetToSessionSilently` en `src/engine/AudioEngineAutomationBridge.ts`. Se unifica el despacho en `AudioEngineAutomationBridge` diferenciando la ruta silenciosa por lote (`applyAutomationTargetToSessionSilently`) de la ruta viva con notificación/grabación (`dispatchAutomationTargetToEngine`).
2. **Validación asimétrica de buses universales (`bus:*`)**: `isValidAutomationTargetKey`, `describeAutomationTarget`, `parseDynamicDescriptor`, `DynamicRoutingAutomation` y `AudioEngineAutomationBridge` soportaban `bus:<id>:gain|pan|muted|chainBypassed`, pero `listAutomatableTargetsForSession` e `isAutomationTargetSupportedForSession` en `src/session/CaseAutomation.ts` omitían `bus:*`, rechazando su control en `setAutomationTargetValue`. Se alinea el catálogo y la validación de soporte para mantener biyección exacta en las 8 máquinas.
3. **Fuga de estado transitorio en Mixdown Offline y Bounce Magnético**: `AudioEngineOfflineMixdownService.ts` y `AudioEngine.bounceTracks` pasaban `getAutomationState()` directamente al núcleo offline. Si la sesión tenía `globalMode` (o canal/pista) en `'write'` o residuos de `'touchedTargets'`/`'latchedTargets'`, `isLaneReadingForMode` desactivaba la lectura durante el render offline. Se formaliza `resolveAutomationStateForOfflinePlayback` para garantizar paridad determinista.
4. **Limpieza parcial al detener o conmutar transporte**: `stop()` limpiaba `touchedTargets`, `latchedTargets` y `touchReleaseGlides`, pero `pause()`, `rewind()`, `fastForward()`, `zeroReturn()` y el cambio de máquina dejaban `touchedTargets`/`touchReleaseGlides` residuales tras confirmar puntos latched. Se normaliza la limpieza mediante `clearTransientAutomationCaptureState` respetando la retención de segmentos en `LATCH` durante seeks hacia adelante antes de `STOP`.
5. **Inconsistencia de rango en `touchReturnSeconds`**: `sanitizeCaseAutomationState` acotaba `[0.02, 4.0]` s mientras `AudioEngine` acotaba `[0.02, 5.0]` s. Se unifica en `clampTouchReturnSeconds` (`[0.02, 4.0]` s, defecto `0.25` s).
6. **Duplicación de normalización/escalado entre Automatización y MIDI**: `MidiControllerBridge.ts` replicaba fórmulas lineales/logarítmicas y centro bipolar respecto a `CaseAutomation.ts`. Se centralizan en `normalizeAutomationValue` y `denormalizeAutomationValue` dentro de `src/session/AutomationContract.ts`.
7. **Normalización tardía de sesiones cargadas**: `normalizeLoadedSession` en `src/session/Session.ts` preservaba `automation` sin sanitizar hasta llegar a `AudioEngine`. Ahora normaliza retrocompatiblamente toda carga que incluya `automation`.

---

## 2. Esquema Canónico, Versionado y Persistencia (`src/session/AutomationContract.ts`)

- **Versión del contrato**: `AUTOMATION_CONTRACT_VERSION = 1` (`CaseAutomationState.version: 1`).
- **Estructura persistida por sesión (`session.automation`)**:
  - `enabled: boolean`: interruptor maestro de lectura/escritura.
  - `globalMode: 'off' | 'read' | 'write' | 'touch' | 'latch'`.
  - `touchReturnSeconds: number`: tiempo de retorno gradual en modo `TOUCH`, acotado a `[0.02, 4.0]` s (`DEFAULT_TOUCH_RETURN_SECONDS = 0.25`).
  - `channelConfigs?: Record<string, { enabled: boolean; mode: 'inherit' | AutomationMode }>`: configuración por canal (`"1"`, `"2"`, …).
  - `lanes: AutomationLane[]`: pistas ordenadas por `positionMeters >= 0`, con `min`, `max`, `defaultValue`, `unit`, `stepCurve`, `interpolation` (`'linear' | 'logarithmic' | 'step'`), `bypassed` y `mode`.
- **Estado transitorio en tiempo real (no debe contaminar cargas ni renders offline)**:
  - `touchedTargets`: parámetros actualmente sujetos al tacto del usuario o Note `104..110`.
  - `latchedTargets`: parámetros retenidos manualmente en modo `LATCH` hasta el cierre del segmento.
  - `touchReleaseGlides`: rampas de retorno tras soltar en modo `TOUCH` durante transporte rodante.
- **Migraciones retrocompatibles**: `sanitizeCaseAutomationState` reconstruye campos faltantes de sesiones antiguas (sin `version`, sin `touchReturnSeconds`, sin `channelConfigs` o sin `interpolation` explícito en lanes), valida cada target y valor contra el contexto hardware real si está presente, y purga puntos inválidos o negativos. `normalizeLoadedSession` normaliza automáticamente `session.automation` cuando existe en archivos importados/legados.

---

## 3. Identificación, Fidelidad de Hardware, Unidades e Interpolación

### 3.1 Taxonomía de `AutomationTargetKey`

| Prefijo | Alcance | Reglas de compatibilidad hardware |
|---|---|---|
| `ch:<n>:<param>` | Tiras de canal (`1..channelCount`) | Solo parámetros físicamente presentes en el modelo (`teac-144` sin `aux2*` ni `*FreqHz`; `yamaha-mt44` sin `solo`; `fostex-250` con `monmixLevel`/`busAssignGroup`; `fostex-x15` Ch A/B sin `pan`/`mute`/`solo`/`aux`; `cutec-mr402` con `fader` Record Level, `tapeCueGain` Output Level, `pan` y `fxSendA`/`fxSendB`). Respeta módulos intercambiables `preampModelId`/`eqModelId`. |
| `monmix:<1..4>:gain\|pan` | Bus MONMIX de 4 pistas | Exclusivo de `fostex-x15`. |
| `auxReturn:gain` | Retorno AUX hardware clásico | Disponible en `teac-144`, `tascam-244`, `tascam-246`, `fostex-250`. Excluido en modelos sin ese control físico (`fostex-x15`, `yamaha-mt44`, `clarion-5500`, `cutec-mr402`). |
| `return:<id>:<param>` | Retornos de FX paralelos universales | Modelos con arquitectura de retornos FX (todos excepto `fostex-x15`). |
| `bus:<id>:<param>` | Buses universales (`gain`, `pan`, `muted`, `chainBypassed`) | Modelos con `universalRouting.buses` (excluyendo `fostex-x15`, y omitiendo buses `category === 'auxiliary'` en modelos sin envíos AUX hardware como `cutec-mr402`). Validado simétricamente entre catálogo y checker O(1). |
| `fx:<slotId>:<paramKey\|bypass>` | Ranuras de inserto y paralelo activas | Según procesador real cargado distinto de `'bypass'` en `universalRouting.processorSlots`. |
| `master:*` | Sección máster y procesadores de sistema | Según consola: `fader`, `phonesLevel`, `auxIn1Level`/`auxIn2Level` (`fostex-250`), `mm30AuxInLevel`/`echoTime` (`yamaha-mt44`), `echoMode`/`echoDelayMs` (`clarion-5500`), `graphicEqEnabled`/`graphicEqBand:0..6` (`yamaha-mt44`, `clarion-5500`), bypass maestro y buses FX. |

### 3.2 Unidades, Rangos, Resolución e Interpolación

- **Curvas continuas lineales**: faders (`[0..1]`), panoramas (`[-1..1]`), envíos (`[0..1]` o `[0..1.5]`), ganancia EQ/Trim (`dB`).
- **Curvas logarítmicas perceptuales**: frecuencias (`Hz`) y tiempos con relación `max/min >= 4` y `min > 0` (`resolveAutomationInterpolation`). Evaluadas mediante media geométrica $a \cdot (b/a)^t$ tanto en curvas, glides `TOUCH` como en mapeo MIDI (`normalizeAutomationValue` / `denormalizeAutomationValue`).
- **Curvas escalonadas (`step`)**: conmutadores discretos (`mute`, `solo`, `bypass`, `auxMode`, `busAssignGroup`, `busLAssign`, `busRAssign`, `pgmAssign0..3`, `echoMode`). Se redondean al entero válido más cercano sin interpolación intermedia.
- **Compatibilidad de edición**: copiar/pegar segmentos y duplicar pistas valida compatibilidad discreto vs. continuo, etiquetas de estado, unidad física y polaridad (`checkAutomationSegmentCompatibility`), reescalando proporcionalmente cuando el rango numérico difiere entre modelos o parámetros compatibles.

---

## 4. Referencia Temporal y Sincronización Física de Cinta

- **Eje temporal físico**: todo punto se referencia exclusivamente por `positionMeters >= 0` respecto al inicio físico de la cinta en `TransportEngine` / reloj de audio (`getAudioClockPositionMeters`).
- **Desacoplamiento de velocidad y varispeed**: cambiar la velocidad nominal (`1.875`, `3.75`, `7.5 ips`) o el control `pitch`/varispeed modifica los metros por segundo recorridos por el cabezal, manteniendo intacta la alineación espacial de las curvas con el audio magnético.
- **No destructividad**: registrar o editar automatización **jamás** modifica muestras de audio en `SparseTapeMedium`.
- **Ejecución sin asignaciones en audio thread**: `AutomationCurveEvaluator` prealoca `Float32Array`/`Uint8Array` para los 98 slots fijos (`ch:1..12` × 8 parámetros base + `master:fader` + `auxReturn:gain`) y arreglos tipados dinámicos (`DYN_KIND_*`) para parámetros extendidos, MONMIX, retornos, buses, máster y FX, con búsqueda binaria O(log N) sin asignaciones por muestra o bloque. En cada motor (`TapeCoreKernel`, `YamahaMt44System`, `Clarion5500System`, `FostexX15System`, `CutecMr402System`) las variaciones se suavizan en tiempo continuo dentro de los módulos DSP sin zipper noise.

---

## 5. Modos de Automatización, Precedencia y Prioridad de Control

### 5.1 Jerarquía de Modos Efectivos

Para cualquier objetivo $T$ (con canal opcional $C$):
1. Si `enabled === false` $\rightarrow$ deshabilitado (`off`).
2. Si `channelConfigs[C]?.enabled === false` $\rightarrow$ deshabilitado (`off`).
3. Si `lane.bypassed === true` $\rightarrow$ deshabilitado (`off`).
4. Resolución de modo efectivo: **`lane.mode` ($\neq$ `'inherit'`) > `channelConfigs[C].mode` ($\neq$ `'inherit'`) > `globalMode`**.

### 5.2 Máquina de Estados de los 5 Modos

| Modo | Lectura de curva | Escritura al mover control (PLAY/RECORD) | Comportamiento al soltar / detener |
|---|---|---|---|
| **OFF** | No | No | Mantiene valor manual actual en sesión/DSP. |
| **READ** | Sí (curva fija o último punto) | No (movimientos manuales ajustan sesión sin grabar automatización) | Persiste sin crear puntos. |
| **WRITE** | No (el control manual manda durante la pasada; al entrar en WRITE se sincroniza la sesión al valor de curva previo sin salto) | Selectiva: solo graba los targets efectivamente modificados (tolerancia `0.006 m`), sin destruir otros parámetros del canal. | Conserva puntos escritos sin crear tramos de cierre ficticios. |
| **TOUCH** | Sí mientras `touchedTargets[T] !== true` | Solo mientras `touchedTargets[T] === true` (`isCurrentlyTouched` suspende sobrescritura de lectura). | Al soltar en `PLAY`/`RECORD` con curva previa, crea `touchReleaseGlides[T]` desde el valor actual hacia la curva durante `vel * touchReturnSeconds` metros. |
| **LATCH** | Sí hasta el primer movimiento manual en la pasada | Al modificar el parámetro entra en retención (`latchedTargets[T] = true`, suspende lectura de curva) y registra punto de entrada. | Mantiene el último valor en `activeLatchedSegments` hasta `stop()`, `pause()`, `rewind()`, `fastForward()`, `zeroReturn()`, seek retroactivo, desactivación o salida del modo `latch`, momento en que fija el punto final y libera `latchedTargets[T]`. |

### 5.3 Prioridad Manual / Automatización / MIDI y Protección Anti-Feedback

Orden ascendente de prioridad (`AUTOMATION_CONTROL_PRIORITY_ORDER`):
1. Valor base estático en `session.mixer` / `universalRouting` / `machineExtensions`.
2. Evaluación de curva automatizada en modo lector (`READ`, `TOUCH` suelto, `LATCH` sin retención activa).
3. Rampa progresiva de liberación (`touchReleaseGlides` en `TOUCH`).
4. Control activo manual o MIDI cuando el modo captura (`WRITE`, `TOUCH` sostenido o `LATCH`). En `READ`, un cambio manual o MIDI actualiza el parámetro en consola sin escribir curva y queda bajo el control determinista de los eventos existentes en cuanto avance la automatización.

Interoperabilidad MIDI (`MidiControllerBridge`):
- **Resoluciones**: CC 7 bits, pares CC 14 bits (`MSB + ccLsb`), Pitch Bend 14 bits, encoders relativos (`twos-comp`, `binary-offset`, `sign-bit`) y Notas (momentary / toggle / touch fader `104..110`).
- **Pickup takeover**: cuando `takeoverMode === 'pickup'`, el hardware no toma el parámetro hasta cruzar o aproximarse ($\le 0.035$) al valor actual normalizado, y vuelve a armar el pickup si la automatización o el software desvían el valor aplicado en $> 0.05$.
- **Prevención de bucles de feedback**: bloqueo síncrono durante envío (`isDispatchingFeedback`), supresión por firma repetida, ventana de holdoff para faders motorizados (`150 ms`) y suspensión de retorno sobre targets con toque activo (`activeTouchTargets`).

---

## 6. Transporte, Cambio de Máquina y Paridad Realtime / Offline

- **Transporte (`PLAY` / `RECORD` / `PAUSE` / `STOP` / `REW` / `FF` / `ZERO_RETURN` / `seekToMeters`)**:
  - La grabación en `WRITE` / `TOUCH` / `LATCH` requiere estado rodante (`PLAY` o `RECORD`), incluyendo grabación simultánea sobre pistas armadas.
  - `stop()`, `pause()`, `rewind()`, `fastForward()` y `zeroReturn()` consolidan segmentos `LATCH` abiertos en la posición del reloj de audio y limpian estados efímeros de captura (`touchedTargets`, `latchedTargets`, `touchReleaseGlides`).
  - `seekToMeters()` hacia atrás consolida segmentos `LATCH` previos al salto y descarta glides obsoletos (`touchReleaseGlides`); un seek hacia adelante durante `LATCH` conserva la retención hasta su cierre en `stop()` o salida de modo.
- **Cambio de máquina (`PortastudioCase` / `selectMachine`)**:
  - Cada máquina conserva su propio `CaseMachineWorkspace` aislado (mezclador, extensiones, ruteo y `session.automation`).
  - Al restaurar o activar un workspace se consolidan pendientes de la máquina saliente, se limpia todo estado transitorio de toque/latch/glide y se notifica `MidiControllerBridge.notifyMachineChanged()` para limpiar cachés de pickup y touch.
- **Renderizado Offline y Bounce (`AudioEngineOfflineMixdownService`, `AudioEngine.bounceTracks`)**:
  - Todo render offline resuelve `resolveAutomationStateForOfflinePlayback(this.getAutomationState())`.
  - De este modo, las pistas automatizadas se evalúan en modo determinista `READ` (respetando `enabled: false`, canales deshabilitados, `bypassed: true` y modos explícitos `'off'`), inmunes a residuos interactivos de `write`, `touch` o `latch` y manteniendo paridad exacta con el motor en tiempo real.
