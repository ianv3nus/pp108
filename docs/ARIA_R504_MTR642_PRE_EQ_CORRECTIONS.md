# C.A.S.E. — Correcciones selectivas de PRE, ruido, EQ y estado
## ARIA STUDIOTRACK IIII R504 (1984) + MTR 6-4-2 (1984)

> Documento generado tras la implementación y verificación de las correcciones justificadas por `/docs/ARIA_R504_MTR642_PRE_EQ_COMPARATIVE_AUDIT.md`.
> Todas las cifras "antes" provienen de la auditoría comparativa previa; todas las cifras "después" corresponden a mediciones ejecutadas tras los cambios en `Node 22` (`48 kHz`).

---

## 1. Resumen ejecutivo

Se corrigieron exclusivamente los defectos verificados en los preamplificadores del **ARIA STUDIOTRACK IIII R504**, los preamplificadores y el EQ de 3 bandas del mixer externo **MTR 6-4-2**, la separación de acoplamiento `R504 ↔ MTR 6-4-2`, el enlace del control `AUX 1` en CH 3–6, la normalización/persistencia de sesión del MTR 6-4-2 y la fuga de ruido de generadores MTR durante la cola del render offline.

Se mantuvieron estrictamente separadas las identidades históricas de ambas unidades:
- El **ARIA STUDIOTRACK IIII R504** continúa **sin EQ convencional por canal**; la ecualización CrO₂ / Type II de `70 µs` pertenece exclusivamente al sistema de cinta.
- El **ECUALIZADOR de 3 bandas (80 Hz / 2 kHz / 12 kHz)** pertenece exclusivamente al mixer externo **MTR 6-4-2**.
- El cabezal `aria-r504-head`, `Aria NR`, perfiles de cinta, transporte y los 6 puntos `INSERT` del MTR 6-4-2 (`PENDING`) permanecieron intactos.

---

## 2. Separación estricta de identidades y componentes preservados

| Componente / Invariante | Estado |
|---|---|
| `aria-r504-head` | Inmutable y sin modificaciones |
| `Aria NR` | Sistema independiente sin cambios |
| Ecualización de cinta CrO₂ / Type II (`70 µs`) | Sin cambios (no atribuida como EQ de canal) |
| EQ convencional por canal en R504 | **Inexistente** (no creado ni simulado) |
| Impedancia de entrada `50 kΩ` del MTR 6-4-2 | Conservada en `MTR_642_PREAMP_SPEC.inputImpedanceOhms` |
| Pad `LINE` de `-30 dB` exclusivo de CH 1–2 (MTR) | Conservado (`-30.0000 dB` exacto en señal lineal pequeña) |
| 6 puntos `INSERT` del MTR 6-4-2 | Conservados en `PENDING`, deshabilitados y sin ruteo DSP |
| `extSourceScale = 1.85` en R504 autónomo | Conservado; se evita aplicarlo cuando la entrada proviene de `MTR TAPE LINE OUT 1..4` |
| `lineNominalVolts`, `maxInputVolts`, HPF `1.2 Hz`, `harmonicColor`, amplitudes de ruido base | Sin cambios |
| `Q = 0.65` en `EqMtr642` | Conservado como `APPROXIMATION` |
| Otros grabadores / mixers (incluyendo `tascam-244`, `yamaha-mt44`, `yamaha-mm30`) | Sin alteraciones |
| Dependencias nuevas / reestructuración de carpetas | Ninguna |

---

## 3. Defectos corregidos en `PreampAriaR504` y `AriaR504System`

### 3.1 Semillas independientes por canal (`PreampAriaR504.ts`, `TascamPreamp.ts`, `AriaR504System.ts`)
- **Causa raíz:** Los 4 preamplificadores del R504 compartían `noiseSeed = 1984504`, generando secuencias de ruido idénticas (`r = +1.000000`).
- **Corrección:** Se agregó el parámetro opcional `channelIndex = 0` al constructor de `PreampAriaR504` y se propagó desde `AriaR504System` (`0..3`) vía `createChannelPreamp(..., channelIndex)` (exclusivamente para `PreampAriaR504`). La semilla se deriva de forma determinista mediante la fórmula de Knuth ya empleada en `MagneticTapeStage.ts`:
  - `chIdx === 0 ? 1984504 : (1984504 + chIdx * 2654435761) >>> 0`
- **Reset y determinismo:** `reset()` intencionalmente **no** rebobina `noiseSeed`, evitando que los 4 canales vuelvan a sincronizarse o repitan la secuencia previa, manteniendo reproducibilidad determinista entre instancias/sesiones nuevas con el mismo `channelIndex`.
- **Rendimiento:** Cero asignaciones adicionales dentro de `processSample()`.

### 3.2 Acoplamiento `R504 + MTR 6-4-2` en `LINE` (`AriaR504System.ts`, `MixerConnectionProfiles.ts`, `TapeCoreKernel.ts`)
- **Causa raíz:** Cuando el R504 estaba emparejado con la MTR 6-4-2, si `state.channels[i].inputSource` tenía `'mic'`, `AriaR504System` aplicaba `extSourceScale = 1.85` (`+5.342 dB`) a una señal proveniente de `MTR TAPE LINE OUT 1..4`.
- **Corrección:**
  - En `AriaR504System.ts` se incorporó el estado interno `pairedLineInputOverride: [boolean, boolean, boolean, boolean]` junto con `setPairedLineInputOverride()`, `clearPairedLineInputOverrides()`, `isPairedLineInputOverrideActive()` y `getEffectiveInputSource()`.
  - `applyState()`, `setChannelInputSource()` y `processSample()` respetan el override efectivo `'line'` **sin mutar** el valor autónomo guardado en `state.channels[i].inputSource`.
  - En `TapeCoreKernel.applyAriaR504MixerBayState()`, cuando el perfil `aria-r504 ↔ mtr-642` está activo, se fija `pairedLineInputOverride` en `true` para los canales alimentados por enlaces `mixer-to-recorder` activos (`ARIA R504 LINE IN 1..4`); al desacoplar se llama `clearPairedLineInputOverrides()`, restaurando las selecciones autónomas `MIC/LINE`.
  - En `processAriaR504WithMtr642Sample()` (`MixerConnectionProfiles.ts`), se garantiza con un bloque `try/finally` (4 booleanos locales, cero asignaciones en heap) que R504 siempre procese con `LINE` durante la llamada emparejada y no deje overrides fugados al salir.

---

## 4. Defectos corregidos en `PreampMtr642` y `Mtr642MixerUnit`

### 4.1 Ruido independiente por canal (`PreampMtr642.ts`, `Mtr642MixerUnit.ts`)
- **Causa raíz:** Los 6 preamplificadores de la MTR 6-4-2 compartían la misma semilla PRNG inicial (`r = +1.000000`), produciendo un exceso coherente de `+6.34 dB` al sumar canales en `stereoOutL`.
- **Corrección:** Se agregó `channelIndex = 0` al constructor de `PreampMtr642`, derivado con `MTR_642_BASE_PRNG_SEED = 0x9e3779b9` y la misma constante de mezcla de Knuth (`(BASE + chIdx * 2654435761) >>> 0`), instanciando índices `0..5` en `Mtr642MixerUnit`. `reset()` no rebobina el PRNG.

### 4.2 Escalado de ruido con pad `LINE -30 dB` en CH 1–2 (`PreampMtr642.ts`)
- **Causa raíz:** El ruido en CH 1–2 en modo `LINE` escalaba con `gainDb` sin descontar el pad de `-30 dB`, produciendo `+10.63 dB` de ruido adicional con `gainDb = 30` (compensación de ganancia unitaria).
- **Corrección:** Se añadió `updateNoiseGainMultiplier()`:
  - `effectiveGainDb = this.linePadActive ? Math.max(0, this.gainDb + MTR_642_PREAMP_SPEC.ch12LinePadDb.value) : this.gainDb`
  - `this.noiseGainMultiplier = 1 + effectiveGainDb * 0.08`
- **Resultado:** En `CH 1–2 LINE` con `gainDb = 30`, la ganancia efectiva es `0 dB` y el piso de ruido coincide exactamente con unity (`+0.00 dB`). En modo `MIC` (`linePadActive = false`), la curva de ruido y la atenuación exacta `-30 dB` permanecen intactas.

### 4.3 `CH 3–6 tape-return`
- El paso de `tape-return` por `PreampMtr642` en CH 3–6 se mantuvo sin modificaciones (documentado como `PENDING` de verificación esquemática).

---

## 5. Correcciones en `EqMtr642`

### 5.1 Eliminación del pico espurio al reactivar tras bypass (`EqMtr642.ts`, `Mtr642MixerUnit.ts`, `TapeCoreKernel.ts`)
- **Causa raíz:** Al pasar a neutral (`0, 0, 0`), `EqMtr642` desactivaba `this.active = false` sin limpiar `z1/z2` de los filtros RBJ; al reactivar (p. ej. `0.02 dB`), las líneas de retardo congeladas liberaban un pico de `+3.432356` (`+10.71 dBFS`). Además, `Mtr642MixerUnit.applyState()` siempre llamaba `setBands(..., true)` incluso en cambios en vivo.
- **Corrección:**
  - Si `immediate === true` y las tres bandas son neutrales (`<= 0.01 dB`), se fijan coeficientes a `0 dB`, se limpian los retardos `z1/z2` mediante `resetState()` y se desactiva `this.active = false`.
  - Si `immediate === false` (cambios en vivo / automatización), `this.active` permanece en `true` y los coeficientes interpolan suavemente hacia/desde la cancelación polo-cero de `0 dB` sin congelar `z1/z2` ni generar clics.
  - `EqMtr642.reset()` limpia `z1/z2` y solo desactiva `active` si el EQ ya está en posición neutral.
  - `Mtr642MixerUnit.applyState(next, immediate = false)` propaga `immediate` hacia `this.eqs[i].setBands(...)` (el constructor invoca `this.applyState(this.state, true)`), y `TapeCoreKernel.applyAriaR504MixerBayState()` reenvía `immediate`.

### 5.2 Reclasificación documental
- `MTR_642_EQ_SPEC.gainRangeDb` pasó de `'VERIFIED'` a `'APPROXIMATION'` (rango documentado `~±15–18 dB` en reseñas *HSR* junio 1984 / *OTT* mayo 1985; implementado `±18 dB`).
- Se conservaron `80 Hz / 2 kHz / 12 kHz` (`VERIFIED`) y `approxMidQ = approxShelfQ = 0.65` (`APPROXIMATION`).

---

## 6. UI, metadatos documentales, normalización de sesión y cola offline

### 6.1 Enlace `AUX 1` en CH 3–6 (`Mtr642MixerView.tsx`)
- El knob verde `AUX 1` en CH 3–6 se vinculó 1:1 a `ch.aux1Send` (`value={ch.aux1Send}`, `defaultValue={0}`, `onChange={(aux1Send) => updateCh(i, { aux1Send })}`), conservando `'TAPE CUE / AUX 1'` en el título y manteniendo `ch.tapeCueLevel` intacto en estado y normalización.
- Se añadió nota breve en el botón `ST` (`assignStereoMix`) indicando su carácter de conveniencia UX respecto a la salida simultánea documentada en *OTT* (mayo 1985).

### 6.2 Estado documental de los 6 `INSERT` (`MixerRegistry.ts`, `Mtr642MixerUnit.ts`, `Mtr642RearPanel.tsx`)
- `MixerRegistry.ts`: `documentedInsertCount: 6` con `insertCertainty: 'PENDING'` y mención `~±15–18 dB` en `eqSummary`.
- `Mtr642MixerUnit.ts`: `MTR_642_SPEC.insertsStatus` conserva `value: null` y `certainty: 'PENDING'` (compatibilidad de contrato) con descripción actualizada confirmando los 6 TRS en *HSR* (1984/1986) y dejando tap/normalización en `PENDING`.
- `Mtr642RearPanel.tsx`: textos de CH 1–3 y leyenda actualizados con referencia a *HSR* (1984/1986) sin habilitar conectores activos ni introducir texto `'INSERT JACK'`.

### 6.3 Validación y normalización de sesión MTR 6-4-2 (`MachineSessionExtensions.ts`)
- Se implementó `normalizeMtr642SessionState(raw)` invocada por `normalizeMixerBaySessionState()`:
  - Clamping estricto: `gainDb [0, 42]`, `eqLowDb/Mid/High [-18, 18]`, `aux1Send/aux2Send/tapeCueLevel/fader [0, 1]`, `monitorPan/pan [-1, 1]`, masters y `groupFaders [0, 1]`, `aux2Return`.
  - Validación de enumeraciones (`CH 1–2`: `'mic' | 'line'`; `CH 3–6`: `'mic' | 'tape-return'`; `aux1PrePost`: `'pre' | 'post'`), booleanos y `insertStatus: 'PENDING'` obligatorio en los 6 canales.

### 6.4 Ruido de generadores MTR durante la cola offline (`TapeCoreKernel.ts`)
- **Causa raíz:** `AudioEngineOfflineMixdownService.muteOfflineTailSources()` activaba `offKernel.setOfflineTapeReadMuted(true)` y ponía `outputLevel = 0` en el R504, pero `TapeCoreKernel.processAriaR504Block()` ignoraba `this.offlineTapeReadMuted` y enviaba `includeNoise = true` fijo a `processAriaR504WithMtr642Sample()`.
- **Corrección:** Se reemplazó `true` por `const includeMtrNoise = !this.offlineTapeReadMuted;`. Durante la cola offline únicamente se apagan los generadores de ruido del MTR; el ruido en tiempo real, el programa offline principal, el umbral `silenceThresh = 0.000125` y cualquier cola audible de reverberación/delay permanecen intactos.

---

## 7. Mediciones comparativas Antes vs. Después (`48 kHz`)

| Métrica | Antes (auditoría) | Después (verificado) |
|---|---|---|
| `PreampAriaR504` correlación entre 4 canales | `r = +1.000000` | `max|r| = 0.00498` (`N = 65536`) |
| `PreampAriaR504` RMS ruido por canal | `1.0424e-5` (`-99.64 dBFS`) | `1.0398e-5` (`-99.66 dBFS`) |
| `PreampMtr642` correlación entre 6 canales | `r = +1.000000` | `max|r| = 0.00674` (`N = 65536`) |
| `PreampMtr642` ruido `g = 0` (unity) | `1.8438e-5` (`-94.69 dBFS`) | `1.8450e-5` (`-94.68 dBFS`) |
| `PreampMtr642` ruido `g = 30 dB` (`CH 1–2 LINE`) | `6.2689e-5` (`-84.06 dBFS`, `+10.63 dB`) | `1.8450e-5` (`-94.68 dBFS`, `+0.00 dB`) |
| `PreampMtr642` ruido `g = 30 dB` (`MIC`) | — | `6.2730e-5` (`+10.63 dB`, preservado) |
| `PreampMtr642` ruido `g = 42 dB` (`MIC`) | `8.0390e-5` (`+12.79 dB`) | `8.0442e-5` (`+12.79 dB`, preservado) |
| `PreampMtr642` pad `LINE` (`0.001` lineal) | `-30.00 dB` | `-30.0000 dB` |
| Suma 6 canales `Mtr642.stereoOutL` | `1.4089e-4` (`-77.02 dBFS`, `+6.34 dB` exceso) | `3.1895e-5` (`-89.93 dBFS`, `-0.02 dB` vs teórico `3.1956e-5`) |
| `EqMtr642` pico al reactivar (`+18 → 0 → +0.02`) | `+3.432356` (`+10.71 dBFS`) | `0.0000e+0` (bypass `= 0`) |
| Acoplado `R504 + MTR` (`r504.inputSource = 'mic'` vs `'line'`) | `0.18499` vs `0.10001` (`+5.342 dB`) | `0.05011` vs `0.05011` (`0.0000 dB`, `stored=mic`, `leaked=false`) |
| Cola offline `lineL` (`offlineTapeReadMuted = true`) | `1.4104e-4` (`-77.01 dBFS`; `×2.5`: `-69.05 dBFS`) | `0.0000e+0` (`normal_lineL = 7.9627e-5 / -81.98 dBFS`) |

---

## 8. Verificación de tests

Suites ejecutadas mediante `esbuild` + shim temporal de Vitest en `Node 22` (artefactos temporales eliminados tras la ejecución):
- `src/tests/machines/AriaR504PreEqIntegrationCorrections.test.ts` (aserción de correlación actualizada de `+1.0` a independiente `< 0.15` sobre `N = 2048` post-AriaNR/cinta)
- `src/tests/machines/AriaR504Mtr642PreEqCorrections.test.ts` *(nueva suite)*
- `src/tests/machines/AriaR504FullIntegration.test.ts`
- `src/tests/machines/AriaR504HeadProfile.test.ts`
- `src/tests/machines/AriaR504Mtr642Integration.test.tsx`

Resultado: **`43 passed, 0 failed (43 total)`**.

---

## 9. Archivos modificados y creados

- `src/dsp/preamps/PreampAriaR504.ts`
- `src/dsp/preamps/TascamPreamp.ts`
- `src/dsp/preamps/PreampMtr642.ts`
- `src/dsp/equalizers/EqMtr642.ts`
- `src/machines/ariaR504/AriaR504System.ts`
- `src/machines/mtr642/Mtr642MixerUnit.ts`
- `src/machines/modular/MixerConnectionProfiles.ts`
- `src/machines/modular/MixerRegistry.ts`
- `src/dsp/tape/TapeCoreKernel.ts`
- `src/session/MachineSessionExtensions.ts`
- `src/ui/mtr642/Mtr642MixerView.tsx`
- `src/ui/mtr642/Mtr642RearPanel.tsx`
- `src/tests/machines/AriaR504PreEqIntegrationCorrections.test.ts`
- `src/tests/machines/AriaR504Mtr642PreEqCorrections.test.ts` *(nuevo)*
- `docs/ARIA_R504_MTR642_PRE_EQ_CORRECTIONS.md` *(nuevo)*

---

## 10. Elementos que continúan `PENDING` o `APPROXIMATION`

- **ARIA R504:** impedancia exacta de entrada `LINE` en Ω, topología interna MIC/LINE, rango físico real del control `INPUT`, ubicación física exacta del control `INPUT` (pre vs post-preamp) y nivel de ruido medido en banco.
- **MTR 6-4-2:** topología electrónica exacta de `PreampMtr642`, equivalencia esquemática de `CH 3–6 tape-return` pasando por el preamp, factor `Q` exacto y rango definitivo del EQ (`~±15–18 dB`), punto exacto de inserción y normalización de los 6 `INSERT` TRS (`PENDING` y deshabilitados).

---

## 11. Limitaciones de entorno de prueba

- `vitest` y `jsdom` no están instalados en `node_modules`; la verificación se realizó compilando las suites con `esbuild` y ejecutándolas sobre `Node 22` con un shim temporal de Vitest (eliminado inmediatamente tras correr).
- La interacción de eventos DOM/browser en vivo (`onChange` de knob en navegador) no fue ejercitada con `jsdom`, aunque el enlace SSR de `Mtr642MixerView` y la ruta DSP/persistencia quedaron verificados.

---

## 12. Riesgos y regresiones evaluados

- **Bajo riesgo en `PreampAriaR504` / `PreampMtr642`:** los constructores mantienen valores por defecto `channelIndex = 0` e `immediate = false`, preservando compatibilidad binaria y funcional.
- **Riesgo nulo en otras máquinas:** `createChannelPreamp` solo reenvía `channelIndex` a `PreampAriaR504`; `offlineTapeReadMuted` solo se aplica en `processAriaR504Block()`; la suite `tascam-244` renderiza sin contaminación.

---

## 13. Validación de compilación y lint

Verificación final ejecutada en paralelo con `compile_applet` y `lint_applet` tras el cierre de este informe (ver mensaje final de estado).

---

## 14. Confirmación explícita de arquitectura histórica

1. **ARIA STUDIOTRACK IIII R504 (1984)** sigue sin tener ecualizador convencional por canal; su ecualización de `70 µs` corresponde exclusivamente al sistema de cinta CrO₂ / Type II.
2. El **ecualizador de 3 bandas (80 Hz / 2 kHz / 12 kHz)** pertenece exclusivamente al mixer externo **MTR 6-4-2 (1984)**.
3. Los 6 puntos `INSERT` del MTR 6-4-2 siguen estrictamente en `PENDING` y deshabilitados, sin ruteo DSP nuevo.
4. `aria-r504-head` y `Aria NR` permanecen inalterados e independientes.
