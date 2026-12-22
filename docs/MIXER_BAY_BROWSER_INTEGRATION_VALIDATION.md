# C.A.S.E. — Validación de integración en navegador — MIXER BAY R504 + MTR 6-4-2

**Resultado final:** `BROWSER_INTEGRATION_PARTIALLY_VALIDATED`  
**Código de producción modificado:** Ninguno (intervención estrictamente de lectura y ejecución).  
**Documentos relacionados:** `/docs/MIXER_BAY_CONTROLLED_EXCHANGE_VALIDATION.md`

---

## 1. Entorno y navegador disponibles

| Recurso | Disponibilidad en este entorno |
| --- | --- |
| Sistema operativo / runtime | Linux + Node.js v22.24.0 + `esbuild` |
| Navegador interactivo / headless (`chromium`, `chromium-browser`, `google-chrome`, `firefox`) | **No disponible** (`NO_BROWSER_BINARIES`) |
| Automatización de navegador (`playwright`, `puppeteer`, `xvfb-run`) | **No instalada** |
| Runners DOM en Node (`jsdom`, `happy-dom`, `vitest`) | **No instalados** |
| Herramienta de control del Preview de AI Studio desde el agente | **No disponible** (sin acceso programático al DOM del iframe de Preview ni a DevTools) |

> **Nota de honestidad:** la lectura estática del JSX (`MixerBayModal.tsx`, `App.tsx`) **no** se considera evidencia de renderizado React. Los escenarios interactivos de navegador se registran explícitamente como `NOT_EXECUTED` y los contadores nativos de WebAudio del navegador como `NOT_MEASURABLE`.

---

## 2. Validación real de UI / React (Preview)

| Escenario | Estado | Motivo / Evidencia |
| --- | :---: | --- |
| Selección de ARIA R504 en Preview | `NOT_EXECUTED` | No existe navegador ni herramienta DOM disponible para interactuar con el Preview. |
| Apertura y cierre de `MixerBayModal` | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Visualización de R504 autónomo | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Conexión de MTR 6-4-2 desde UI | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Visualización de unidad conectada | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Desconexión desde UI | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Reconexión desde UI | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Restauración de sesión tras recarga del navegador | `NOT_EXECUTED` | Sin navegador ni acceso a `localStorage` real del Preview. |
| Mensajes visuales de incompatibilidad (`PENDIENTE DSP`) y bloqueo durante estados de transporte (`mixer-bay-transport-lock`) | `NOT_EXECUTED` | Sin navegador ni `jsdom`/`vitest`. |
| Sincronización motor↔estado (capa de software Node.js, sin DOM) | `PASS` | Confirmada previamente en `MIXER_BAY_CONTROLLED_EXCHANGE_VALIDATION.md` (`applyMixerBayChange`, `getAriaR504MixerBayState`, `WorkletProcessorCore`). |

### Errores de consola registrados
- Durante el uso del Preview por el usuario se capturaron dos excepciones de extensión del navegador (ajenas al código de la app):
  - `TypeError: Cannot set property fetch of #<Window> which has only a getter` en `chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon/libs/requests.js` y `executors/200.js`.
- Una búsqueda en `src/`, `index.html` y `vite.config.ts` confirmó que la aplicación no redefine ni sobreescribe `window.fetch`.
- **Errores propios de React en el Preview:** `NOT_MEASURABLE` (no hay acceso a la consola en vivo del Preview desde este entorno).

---

## 3. Ciclo de vida real de AudioNodes, AudioWorklet y AudioContext

### Mediciones nativas de navegador

| Métrica | Estado | Detalle |
| --- | :---: | --- |
| `AudioNodes` antes de conectar MTR 6-4-2 | `NOT_MEASURABLE` | Node.js carece de `window.AudioContext`; la especificación WebAudio del navegador tampoco expone un contador global público de `AudioNode`s activos sin instrumentación en DevTools/navegador. |
| `AudioNodes` después de conectar MTR 6-4-2 | `NOT_MEASURABLE` | Misma limitación de entorno y WebAudio. |
| `AudioNodes` después de desconectar MTR 6-4-2 | `NOT_MEASURABLE` | Misma limitación de entorno y WebAudio. |
| `AudioNodes` después de reconectar MTR 6-4-2 | `NOT_MEASURABLE` | Misma limitación de entorno y WebAudio. |
| Evolución de `AudioNodes` tras 10 ciclos | `NOT_MEASURABLE` | Misma limitación de entorno y WebAudio. |
| Instancias activas de `AudioWorklet` en navegador | `NOT_MEASURABLE` | Sin navegador / `window.AudioContext`. |
| Conexiones WebAudio activas y nodos desconectados | `NOT_MEASURABLE` | Sin DevTools ni `AudioContext` real. |
| `AudioContexts` creados y reutilizados en navegador | `NOT_MEASURABLE` | Sin navegador / `window.AudioContext`. |

### Evidencia arquitectónica y de ciclo de vida DSP verificada en Node.js / código fuente

Aunque los contadores nativos del navegador son `NOT_MEASURABLE`, la inspección directa de `src/engine/AudioEngine.ts` (`createWebAudioContext`, `applyMixerBayChange`, líneas 3992–4196 y 17788–17871) y la ejecución de 10 ciclos conectar/desconectar confirman la separación entre motor permanente y mixer:

- **Motor permanente (WebAudio):** `AudioEngine` instancia el `AudioContext` en `createWebAudioContext()` (línea 3992) y un único `AudioWorkletNode(ctx, 'tascam-244-processor', nodeOptions)` (línea 4196).
- **Mixer (`Mtr642MixerUnit`):** `applyMixerBayChange()` (líneas 17788–17871) **no** llama a `createWebAudioContext`, `new AudioWorkletNode`, `createGain`, `createBiquadFilter`, `createChannelSplitter`, `createChannelMerger`, `createAnalyser`, `createBufferSource`, `createMediaStreamSource` ni `createScriptProcessor`. Únicamente:
  1. Valida la política de seguridad y normaliza el estado de sesión.
  2. Actualiza `this.session.machineExtensions.mixerBay`.
  3. Invoca `this.kernel?.applyAriaR504MixerBayState(nextBay, immediate)` y publica `{ type: 'ariaR504MixerBay', mixerBay: nextBay, immediate }` hacia el `AudioWorkletNode` permanente existente.
- **Instancias DSP (10 ciclos verificados en Node.js):** cada desconexión ejecuta `reset()`, `dispose()` y asigna `null` a `this.ariaR504Mtr642Mixer` (9/9 instancias previas con `isDisposed() === true`), manteniendo la misma instancia `AriaR504System` y `ariaR504HeadStages: 8` constante.

> **Conclusión de ciclo de vida:** por diseño no existen `AudioNode`s dedicados al mixer MTR 6-4-2 que puedan acumularse al intercambiarlo, aunque el conteo físico en el navegador (`GC`/memoria del heap) permanece `NOT_MEASURABLE` hasta ejecutarse en un navegador con DevTools.

---

## 4. Aclaración de paridad `PHONES` / `STEREO MIX` / `TAPE CUE` / `STEREO OUTPUT`

No se comparan `PHONES` y `STEREO OUTPUT` como si fueran el mismo bus. Se midieron **por separado** las rutas internas reales de `Mtr642MixerUnit` (`src/machines/mtr642/Mtr642MixerUnit.ts`, líneas 261–376) y la salida completa del sistema (`TapeCoreKernel.ts`, líneas 5727–5781).

### A. Descomposición algebraica aislada en `Mtr642MixerUnit` (sin ruido, CH 3 `tape-return`, fader `0.85`, `tapeCueLevel: 0.75`, `stereoMasterFader: 0.75`, `phonesLevel: 0.75`, `aux1Send: 0`, tono 440 Hz amp `0.35`)

| Configuración CH 3 | `stereoOutL` (`STEREO MIX`) RMS | `phonesOutL` (`PHONES`) RMS | `aux1Out` (`AUX 1` / D5) RMS | `PHONES − STEREO MIX` |
| --- | :---: | :---: | :---: | :---: |
| `assignStereoMix: true`, `tapeCueEnabled: false` (**solo `STEREO MIX`**) | `0.213741` | `0.213741` | `0` | `0.0000 dB` |
| `assignStereoMix: false`, `tapeCueEnabled: true` (**solo `TAPE CUE`**) | `0.000000` | `0.175428` | `0` | n/a (`STEREO MIX` en silencio) |
| `assignStereoMix: true`, `tapeCueEnabled: true` (**ambos activos**) | `0.213741` | `0.386011` | `0` | **`+5.1342 dB`** |

- **Error máximo de superposición** `max |phones(ambos) − (stereoOut(mixOnly) + phones(cueOnly))|`: **`4.470348358154297e-8`** (precisión de coma flotante `float32`).
- **Coseno de fase entre `STEREO MIX` y `TAPE CUE`:** **`0.967363`** (casi en fase, explicando la suma casi lineal `0.213741 + 0.175428 → 0.386011`).
- **`aux1OutRms`:** **`0`** en los tres casos (confirma que **D5 no participa** en esta diferencia).

### B. Reproducción en sistema completo (`AudioEngine` offline vs `WorkletProcessorCore` realtime)

| Caso | `STEREO OUTPUT` offline RMS (pico) | `PHONES` realtime RMS (pico) | Delta `PHONES − STEREO OUTPUT` | Estado |
| --- | :---: | :---: | :---: | :---: |
| R504 autónomo | `0.531629` (`0.752801`) | `0.531629` (`0.752801`) | **`0.0000 dB`** | `PASS` |
| R504 + MTR 6-4-2 (`tapeCueEnabled: false`) | `0.641869` (`0.901656`) | `0.642689` (`0.902808`) | **`+0.0111 dB`** | `PASS` |
| R504 + MTR 6-4-2 (`tapeCueEnabled: true`, default `0.65` + `assignStereoMix: true`) | `0.641869` (`0.901656`) | `1.156751` (`1.630633`) | **`+5.1159 dB`** | `PASS` *(buses distintos)* |

### C. Determinación sobre la diferencia de `+5.12 dB`

- **NO existe duplicación accidental ni defecto en D5 / `AUX 1`.**
- La diferencia proviene exactamente de la **suma de monitorización documentada** en `Mtr642MixerUnit.ts`:
  - Línea 285–289: `TAPE CUE` toma la señal `inputs.tapeReturns[i - 2] * fader105mmToGain(ch.tapeCueLevel)` y la envía con `monitorPan` a `cueL/R`.
  - Línea 307–310: `STEREO MIX` envía la señal procesada por `preamp → eq → fader → pan` a `stL/R`.
  - Línea 363–372: `monSrcL = finalStL + cueL`, y `phonesOutL = monSrcL * phonesGain`.
- En el estado de fábrica (`createDefaultMixerBayState('aria-r504')`), CH 3–6 arrancan con **`assignStereoMix: true`**, **`tapeCueEnabled: true`**, **`tapeCueLevel: 0.65`**, **`aux1Send: 0`**, **`stereoMasterFader: 0.75`** y **`phonesLevel: 0.75`**.
- **Nota operativa (sin modificar código):** al reproducir una pista grabada en `CH 3–6` con ambos interruptores activados por defecto, el bus de monitorización `PHONES` realtime suma ambas rutas (`+5.12 dB` y pico `1.630633` con tono fuerte de `0.35` en cinta), mientras que el mixdown offline renderiza exclusivamente `STEREO OUTPUT` (`0.641869` RMS, pico `0.901656`).

---

## 5. Restricciones confirmadas

- **No** se modificó código de producción, configuración, routing, sesiones ni DSP.
- **D5** permanece intacto en estado **`PENDING_HARDWARE_VERIFICATION`**.
- Los **seis INSERTS TRS de MTR 6-4-2** permanecen en estado **`PENDING`** y deshabilitados.
- **No** se modificaron PRE, EQ, cinta, cabezales, Aria NR, ni D1/D2/D3/D4/D6, ni la implementación de `AUX 1`/`tapeCue`.
- **No** se alteró el routing para igualar artificialmente `PHONES` y `STEREO OUTPUT`.

---

## 6. Limitaciones y pasos para completar la validación en navegador real

1. Ejecutar manualmente en el Preview (con la extensión `chrome-extension://eppiocemhmnlbhjplcgkofciiegomcon` deshabilitada o en modo incógnito) el flujo completo de UI: seleccionar R504 → abrir Mixer Bay → conectar MTR 6-4-2 → verificar mensajes de bloqueo durante `PLAY`/`RECORD` → desconectar → reconectar → recargar y comprobar persistencia.
2. En DevTools (Chrome/Chromium), inspeccionar `chrome://media-internals` o el profiler de memoria/`AudioNode` al ejecutar los 10 ciclos de intercambio para confirmar la estabilidad real en navegador.
3. Realizar la verificación física con hardware real (ARIA R504 y MTR 6-4-2) para validar D5, niveles eléctricos y comportamiento real de los seis INSERTS TRS.

---

## 7. Veredicto final

**`BROWSER_INTEGRATION_PARTIALLY_VALIDATED`**

- **Validado (`PASS`):** aclaración matemática exacta de las rutas `PHONES`, `STEREO MIX`, `TAPE CUE` y `STEREO OUTPUT` (descartando duplicación accidental o efecto de D5), reproducción de los tres casos de paridad (`0.0000 dB`, `+0.0111 dB` y `+5.1159 dB` por suma de monitorización documentada), y verificación estática/estructural de que `applyMixerBayChange()` no instancia `AudioNode`s, `AudioWorkletNode`s ni `AudioContext`s adicionales.
- **Pendiente (`NOT_EXECUTED` / `NOT_MEASURABLE`):** interacción real DOM/React en el Preview y medición nativa de `AudioNode`s/`AudioWorklet`/`AudioContext` en navegador real, por ausencia de navegador/Playwright/`jsdom` en este entorno.
