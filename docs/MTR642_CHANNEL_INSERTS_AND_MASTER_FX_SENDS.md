# C.A.S.E. — MTR 6-4-2: Insertos por canal (1/2/3), FX SEND A/B, Master Inserts (1/2) y retornos estéreo FX A/B

**Fecha:** 2026-12-19  
**Unidad alcanzada:** exclusivamente **MTR 6-4-2 (1984)** (extensión virtual C.A.S.E.).  
**Aislamiento:** no se modificaron Yamaha MM30, ARIA STUDIOTRACK IIII R504, Yamaha MT44, la matriz de compatibilidad 2×2 de MIXER BAY, los PRE/EQ intercambiables existentes, D5 ni los 6 conectores físicos traseros TRS.

---

## 1. Cadena de señal virtual implementada

> **Nota histórica:** esta arquitectura es una extensión virtual solicitada dentro de C.A.S.E. No representa ni pretende reproducir literalmente el recorrido físico interno ni los 6 puntos de inserción TRS traseros del MTR 6-4-2 original (1984).

Para cada uno de los seis canales (`CH 1`–`CH 6`):

```
INPUT
  → PRE (MTR 6-4-2 original o módulo PRE compatible instalado)
  → [6 INSERTS TRS físicos traseros: PENDING_HARDWARE_VERIFICATION / deshabilitados]
  → INSERT 1 (slotIndex 0, stage: 'pre-eq', mono, independiente por canal)
  → EQ (MTR 6-4-2 original 3-bandas o módulo EQ compatible instalado)
  → Tap de LED rojo PPI (pico post-EQ auténtico)
  → INSERT 2 (slotIndex 1, stage: 'post-eq-1', mono, PRE FADER/PAN)
  → INSERT 3 (slotIndex 2, stage: 'post-eq-2', mono, PRE FADER/PAN)
  → [Insertos libres heredados virtualFxInserts con destino ch-N, si existen]
  → FADER (105 mm) → postFader
  ├── FX SEND A (0..1 continuo, post-fader, estéreo equipotencia) → BUS MASTER FX A
  ├── FX SEND B (0..1 continuo, post-fader, estéreo equipotencia) → BUS MASTER FX B
  ├── AUX 1 (sin cambios)
  ├── AUX 2 (sin cambios)
  └── PAN → GROUP 1/2, GROUP 3/4, STEREO MASTER L/R (señal directa inalterada)
```

En la etapa Master (alineado con la convención C.A.S.E. de `CutecMr402System` y `TapeCoreKernel`):

```
SUMA ESTÉREO DE CANALES (stL, stR)
  + FX RETURN A — ESTÉREO (100% wet, L/R independientes) × (returnMuted ? 0 : returnLevelA)
  + FX RETURN B — ESTÉREO (100% wet, L/R independientes) × (returnMuted ? 0 : returnLevelB)
  → [Insertos libres heredados virtualFxInserts con destino master-stereo, si existen]
  → STEREO MASTER FADER L/R
  → MASTER INSERT 1 (slotIndex 0, estéreo, independiente)
  → MASTER INSERT 2 (slotIndex 1, estéreo, independiente)
  → MASTER OUTPUT L/R (y LED meter estéreo MASTER L/R independiente + MONITOR/PHONES)
```

---

## 2. Ubicación de los tres slots por canal

Cada canal (`CH 1`–`CH 6`) posee una matriz fija e independiente `channelInserts` de 3 slots (`6 × 3 = 18` instancias potenciales, creadas de forma *lazy* solo cuando se carga un procesador distinto de `'bypass'`):

| Slot | `slotIndex` | `stage` | Posición DSP | Formato |
|---|---:|---|---|---|
| INSERT 1 | `0` | `pre-eq` | Entre PRE y EQ | Mono |
| INSERT 2 | `1` | `post-eq-1` | Post EQ (y post tap PPI), PRE FADER/PAN | Mono |
| INSERT 3 | `2` | `post-eq-2` | Post INSERT 2, PRE FADER/PAN | Mono |

- Ninguna instancia se comparte entre canales ni entre slots.
- Al colocar `processorType: 'bypass'`, la instancia se reinicia (`reset()`) y se libera la referencia (`null`).
- Al activar `bypassed: true`, el slot se omite sin alterar la señal (bypass exacto bit a bit) preservando estado interno y colas.

---

## 3. MASTER INSERT 1 / 2 y retornos estéreo FX RETURN A / B

### MASTER INSERT 1 y MASTER INSERT 2 (estéreo, post-fader)
- Dos slots propios de inserción estéreo del Master (`masterInserts: [slot0, slot1]`), estrictamente independientes de los 18 inserts por canal y de los buses de envío/retorno A/B.
- Se instancian de forma *lazy* cuando `processorType !== 'bypass'` usando únicamente el catálogo estéreo compatible (`getStereoMasterCatalog()`).
- Siguen la convención de cadena C.A.S.E. (`CutecMr402System.ts` / `TapeCoreKernel.ts`): procesan la señal estéreo justo después de `STEREO MASTER FADER L/R` (incluyendo la suma de `MASTER BUS + FX RETURN A + FX RETURN B`) y antes de `MASTER OUTPUT`, medidores estéreo y buses de monitoreo/auriculares.
- Orden estrictamente serial no conmutativo: `MASTER INSERT 1 → MASTER INSERT 2`.
- Al activar `bypassed: true` se omite la instancia sin alterar la señal (bypass exacto bit a bit).

### FX SEND A / FX SEND B y FX RETURN A / B — ESTÉREO
- Cada canal dispone de dos knobs continuos independientes (`fxSendA`, `fxSendB`, rango `0..1`, default `0`).
- Los valores `<= 0.001` se fijan exactamente a `0` para omitir trabajo innecesario.
- Los envíos alimentan en paralelo los buses estéreo `masterFxA` (`fx-a`) y `masterFxB` (`fx-b`) del Master sin crear instancias duplicadas por canal y **preservando separación estéreo L/R real** (sin colapso mono).
- Ambos buses configuran su instancia `UniversalDspProcessorInstance` con:
  - `setParallelWetOnly(true)` (garantiza retorno 100 % húmedo sin duplicar la señal seca).
  - `getDefaultParamsForRoute(type, 'parallel-fx')` (ajusta `mix = 1.0` cuando existe).
  - `returnLevel` independiente (`0..1`, default `0.75`).
  - `returnMuted` independiente (`boolean`, default `false`): silencia el retorno estéreo hacia el Master **sin modificar el bypass, los parámetros ni la instancia cargada del procesador FX**, y sin alterar la señal directa.
  - Bypass independiente del procesador (`bypassed: true` o `returnMuted: true` o `returnLevel <= 0.001` omite la suma húmeda y aporta `0.0` al Master).
- **Sin realimentación:** la suma de envíos se acumula estrictamente desde `postFader` de los seis canales antes de añadir los retornos estéreo al Master; los retornos jamás regresan a los canales ni entre buses.

---

## 4. Compatibilidad del catálogo

Se reutiliza exclusivamente el catálogo real existente (`UniversalProcessorCatalog` / `UniversalProcessorDescriptors`):

- **Inserts por canal (mono):** `listMtr642ChannelInsertCatalog()` → delega en `getMonoInsertCatalog()` (46 procesadores seleccionables no-bypass; excluye `stereo-only`).
- **Master FX A / B (estéreo):** `listMtr642MasterFxCatalog()` → delega en `getStereoMasterCatalog()` (56 procesadores seleccionables no-bypass; excluye `mono-only`, e incluye la categoría `time`: `boss-dm2`, `ibanez-ad9`, `boss-dd3`, `line6-dl4`, `boss-rv3`, `ehx-holy-grail`, `yamaha-spx90`, `alesis-midiverb2`).
- Los IDs desconocidos o incompatibles con el formato de la ruta se normalizan de forma segura a `'bypass'`.
- Los insertos libres heredados (`virtualFxInserts`) permanecen preservados en una pestaña dedicada (`LIBRES`) para compatibilidad retroactiva total.

---

## 5. Persistencia, estado DSP e interfaz visual

- **Tipos (`src/machines/mtr642/Mtr642Types.ts`):** `Mtr642ChannelInsertSlotState`, `Mtr642MasterInsertSlotState`, `Mtr642MasterFxBusState` (incluyendo `returnMuted?: boolean`), campos opcionales retrocompatibles `channelInserts`, `fxSendA`, `fxSendB` en `Mtr642ChannelState`, y `masterInserts`, `masterFxA`, `masterFxB` en `Mtr642SessionState`.
- **Normalización y persistencia (`src/machines/modular/MixerBaySession.ts`):** `normalizeMtr642State` normaliza y acota los 18 slots de canal, los 2 slots `masterInserts`, ambos envíos por canal y ambos buses `FX RETURN A/B` (incluyendo `returnMuted`) en recarga JSON y cambios de mixer. Los 6 `insertStatus` físicos se fuerzan siempre a `'PENDING'`.
- **Sincronización real-time / offline (`TapeCoreKernel` / `AudioEngine`):** tanto el render en tiempo real (AudioWorklet y fallback) como el mixdown offline ejecutan la misma instancia `Mtr642MixerUnit` por combinación (`ariaR504Mtr642Mixer`, `yamahaMt44Mtr642Mixer`), manteniendo paridad directa y sin asignaciones en el bucle `processSample`.
- **Interfaz visual (`Mtr642MixerView.tsx`, `Mtr642VirtualFxPanel.tsx`):**
  - En cada canal `CH 1`–`CH 6`: botón `INS 1` (PRE EQ) junto a `GAIN`, botones `INS 2` / `INS 3` bajo EQ, y par de knobs `FX A` (verde) / `FX B` (azul).
  - En columna Master: accesos rápidos compactos `M.INS 1` / `M.INS 2` y `FX A %` / `FX B %` (mostrando `FX A MUT` / `FX B MUT` cuando el retorno está silenciado).
  - Panel `Mtr642VirtualFxPanel` con 3 pestañas: `INSERTOS CH`, `MASTER FX` (dividida en **MASTER INSERTS** `1/2` y **FX RETURN A / B — ESTÉREO** con toggle independiente `RET ON`/`MUTE`) y `LIBRES`, manteniendo el indicador visible `6 TRS traseros: PENDING`.

---

## 6. Estado de validación y pruebas ejecutadas

| Categoría | Estado | Detalle |
|---|---|---|
| `IMPLEMENTED` | **COMPLETADO** | 18 slots de inserción virtual por canal (`6 × 3`), `FX SEND A/B` en `CH 1`–`CH 6`, `MASTER INSERT 1/2` estéreo post-fader, `FX RETURN A/B — ESTÉREO` con mute independiente y separación L/R real, persistencia/normalización, UI integrada y compatibilidad retroactiva. |
| `AUTOMATED_TESTS_PASSED` | **APROBADO** | `tsc --noEmit` sin errores; build Vite exitoso; **42/42 tests aprobados** en 6 suites (`Mtr642ChannelInsertsAndMasterFx`: 8/8, `Mtr642ExpansionAndR504Init`: 8/8, `MixerBayDynamicSlotLayout`: 8/8, `AriaR504Mtr642PreEqCorrections`: 6/6, `Mtr642DspCorrections`: 6/6, `MixerBayCrossCompatibility`: 6/6). |
| `VISUAL_PREVIEW_VALIDATION` | **PENDIENTE** | Este entorno no dispone de navegador/Chromium/Playwright para captura e inspección visual directa de proporciones, contraste y legibilidad en vivo. |
| `REALTIME_AUDIO_VALIDATION` | **PENDIENTE** | No se ejecutó escucha real en AudioWorklet en navegador (audición de colas, respuesta en vivo al girar knobs, latencia/CPU bajo carga real). |
| `PENDING_HARDWARE_VERIFICATION` | **SIN CAMBIOS** | Los 6 conectores físicos traseros TRS del MTR 6-4-2 (`CH 1`–`CH 6`), `mt-lvl-trim` y `D5` permanecen estrictamente en `PENDING` / `PENDING_HARDWARE_VERIFICATION`. |
