# C.A.S.E. — MIXER BAY: Corrección estructural de selección unificada y composición visual adaptativa

## 1. Resumen

Se completó una auditoría y corrección estructural sobre **MIXER BAY** en ambos portaestudios (**ARIA STUDIOTRACK IIII R504** y **Yamaha MT44**) para eliminar la divergencia entre vistas, el estiramiento horizontal de **MTR 6-4-2**, los vacíos muertos de **MM30**, los banners sustitutos de **MT44** dentro del modal y la falta de sincronización de grabador activo en `MixerBayModal`.

No se modificó ningún motor DSP (`Preamp`, `Eq`, `Bbd`, cabezales, cinta, `Aria NR`, `Dolby B/C`, transporte ni `AudioEngine.ts`), ni se añadieron mixers ficticias.

## 2. Auditoría del estado previo — causas concretas encontradas

1. **Dos implementaciones divergentes de MIXER BAY (R504 vs MT44):**
   - En `src/app/App.tsx:1895-1901`, cambiar a `aria-r504` abría automáticamente `MixerBayModal`, mientras que cambiar a `yamaha-mt44` lo cerraba y mostraba `YamahaRb30RackView`.
   - Dentro de `MixerBayModal.tsx`, `yamaha-mt44` no renderizaba el deck físico real del MT44: tanto `MT44 + MTR 6-4-2` como `MT44 + MM30` mostraban únicamente una franja de texto sustituta (`YAMAHA MT44 · TRANSPORT & 4-TRACK DECK` / `YAMAHA MT44 · SISTEMA ORIGINAL PRODUCER SERIES`).
2. **Desincronización al cambiar de grabador dentro de `MixerBayModal`:**
   - `handleRecorderChange` en `MixerBayModal.tsx` invocaba solo `engine.applyMixerBayChange` sin invocar `engine.selectMachine`, por lo que cambiar entre `aria-r504` y `yamaha-mt44` dentro del modal dejaba la máquina DSP desalineada respecto a la UI.
3. **Estiramiento y proporciones defectuosas en `MTR 6-4-2`:**
   - `src/ui/mtr642/Mtr642MixerView.tsx` en modo `embedded` usaba `w-full` y `flex-1 min-w-0` en las 6 tiras de canal. Dentro de `MT44 + MTR 6-4-2` (tanto en `YamahaRb30RackView.tsx` como en `MixerBayModal.tsx`), la consola se estiraba a `~1000 px`, deformando las proporciones originales de los canales.
4. **Apilamiento con recorte y vacío muerto en `MM30`:**
   - `R504 + MM30` usaba una pila vertical (`stacked-compact`) de `AriaR504RackView` sobre `Mm30StandaloneMixerView`, superando los `720 px` de alto y dejando un amplio espacio vacío debajo de `Mm30MasterSectionPanel`.
   - `MT44 + MM30` dentro de `MixerBayModal` repetía la misma franja de texto y el mismo vacío en la columna derecha.
5. **Origen de los controles genéricos en intervenciones previas:**
   - La versión inicial de `Mm30StandaloneMixerView.tsx` usaba `<input type="range">` en lugar de los paneles físicos auténticos extraídos de `YamahaRb30RackView.tsx` (`Mm30ChannelsPanel` y `Mm30MasterSectionPanel`). Esta causa ya fue erradicada en `Mm30AuthenticConsole.tsx` y `Mm30StandaloneMixerView.tsx` (cero `<input type="range">`).
6. **Validación de sincronización visual ↔ DSP:**
   - Confirmado en `src/engine/AudioEngine.ts:17870-17989` (`applyMixerBayChange`): la ruta DSP ya actualiza `machineExtensions.mixerBay`, `kernel.applyAriaR504MixerBayState` / `kernel.applyYamahaMt44MixerBayState`, sincroniza `mm30` en MT44 y publica mensajes al AudioWorklet. Con `onSelectRecorder` (`keepMixerBayOpen: true`), la máquina DSP y la interfaz permanecen alineadas también al cambiar de grabador dentro del modal.

## 3. Archivos creados y modificados

### Archivos creados
- `src/ui/yamahaMt44/YamahaMt44DeckPanel.tsx`
  - Deck físico auténtico **YAMAHA MT44 (1983)** extraído sin alteraciones visuales desde `YamahaRb30RackView.tsx` (medidores LED de 4 pistas, PLAY/REC, `REC LVL`, Dolby B/C, sensor óptico 4-track foil, ventana de cassette, pitch ±10 %, contador mecánico 3 dígitos, pad en cruz feather-touch, REC MUTE y `TapeTimelinePanel` en modo no compacto).
  - Reutilizado tanto en `YamahaRb30RackView.tsx` como en `MixerBayModal.tsx` (en modo `compact` equilibrado para las vistas duales `MT44 + MTR 6-4-2` y `MT44 + MM30`).
- `src/ui/modular/Mtr642GroupsAuxPanel.tsx`
  - Panel compartido `MTR 6-4-2 · GRUPOS Y AUXILIARES` (`GRP 1–4`, `AUX 1`, `AUX 2 SND`, `MONITOR`, `HP AUX 1` en cuadrícula equilibrada 4×2) reutilizado por `YamahaRb30RackView.tsx`, `MixerBayModal.tsx` (`R504 + MTR 6-4-2` y `MT44 + MTR 6-4-2`).

*(Módulos compartidos de etapas previas que permanecen activos: `src/ui/yamahaMt44/Mm30AuthenticConsole.tsx`, `src/ui/modular/MixerBaySlotSelector.tsx`, `src/ui/modular/mixerBayLayout.ts`).*

### Archivos modificados
- `src/ui/mtr642/Mtr642MixerView.tsx`
  - En modo `embedded`, la consola con laterales de madera ahora preserva su proporción física original (`max-w-[688px] mx-auto w-full` y tiras de canal `min-w-[68px] max-w-[92px]`) evitando estiramientos a `1000+ px` en ambos portaestudios.
- `src/ui/modular/mixerBayLayout.ts`
  - Reglas de composición adaptativa actualizadas a las dimensiones reales de cada equipo:
    - `wide-side-by-side` (`ARIA R504 + MTR 6-4-2`)
    - `balanced-mm30-pair` (`ARIA R504 + Yamaha MM30`)
    - `balanced-mtr-pair` (`Yamaha MT44 + MTR 6-4-2`)
    - `rb30-original-pair` (`Yamaha MT44 + Yamaha MM30`)
    - `standalone` (`ARIA R504` sin mixer)
    - `registered-generic` (futuras mixers registradas en `REGISTERED_MIXERS`)
- `src/ui/yamahaMt44/YamahaRb30RackView.tsx`
  - Reemplaza el deck MT44 inline y los knobs de grupos/aux inline por `<YamahaMt44DeckPanel />` y `<Mtr642GroupsAuxPanel />`.
  - Restaura `useCoalescedRangeDragProps` para la barra universal de Master FX.
  - En modo `MT44 + MTR 6-4-2` (`isMtr642Active`), usa la misma composición equilibrada de 2 columnas (`grid-cols-1 xl:grid-cols-[1fr_660px] 2xl:grid-cols-[1fr_688px]`): deck MT44 + aviso de bypass/ruteo + `GRUPOS & AUX MTR` a la izquierda, y `Mtr642MixerView` proporcional a la derecha (MM30 y PB44 desmontados).
  - En modo `MT44 + MM30`, preserva íntegra la composición original Producer Series RB30 (`Mm30ChannelsPanel` | `Mm30MasterSectionPanel` + `YamahaMt44DeckPanel` + `PB44`).
- `src/ui/modular/MixerBayModal.tsx`
  - Incorpora props opcionales `onSelectRecorder` y `yamahaDeckProps`.
  - Reemplaza los dos banners sustitutos de MT44 por el deck real `<YamahaMt44DeckPanel />` cuando `MT44` está activo.
  - Reorganiza las 4 combinaciones en composiciones equilibradas de 2 columnas utilizando exactamente los mismos componentes físicos originales (`Mm30ChannelsPanel`, `Mm30MasterSectionPanel`, `AriaR504RackView`, `YamahaMt44DeckPanel`, `Mtr642MixerView`, `Mtr642GroupsAuxPanel`).
  - Mantiene `MixerBaySlotSelector` común en todas las vistas (`bay`, solo `mtr642`, solo `mm30` y todas las vistas duales).
- `src/app/App.tsx`
  - Añade la opción `{ keepMixerBayOpen?: boolean }` en `handleSwitchMachine`.
  - Pasa `onSelectRecorder` y `yamahaDeckProps` a `<MixerBayModal />`, manteniendo sincronizado el grabador real en `AudioEngine` al cambiar entre `ARIA R504` y `Yamaha MT44` desde el modal.
  - Mantiene `MixerBaySlotSelector` directo tanto en el workspace principal de `Yamaha MT44` como en el de `ARIA R504`.
- `src/tests/machines/MixerBayDynamicSlotLayout.test.ts`
  - Actualiza expectativas de los modos adaptativos (`balanced-mm30-pair`, `balanced-mtr-pair`, `rb30-original-pair`) y agrega aserciones estructurales que verifican uso compartido de `YamahaMt44DeckPanel`, `Mtr642GroupsAuxPanel`, `Mm30ChannelsPanel`, `Mm30MasterSectionPanel`, límite proporcional de `Mtr642MixerView` (`max-w-[688px]`, `max-w-[92px]`), ausencia de `<input type="range">` en MM30 y sincronización `keepMixerBayOpen` + `yamahaDeckProps` en `App.tsx`.

## 4. Mecanismo común de selección dinámica

- **Componente único:** `MixerBaySlotSelector` (`src/ui/modular/MixerBaySlotSelector.tsx`).
- **Fuente abierta:** `getRegisteredMixerOptionsForRecorder(recorderId)` → `listRegisteredMixers()` (`REGISTERED_MIXERS`), sin listas fijas de dos modelos.
- **Ubicaciones sincronizadas:**
  - Workspace principal de **Yamaha MT44** (`YamahaRb30RackView`).
  - Workspace principal de **ARIA R504** (`App.tsx`).
  - Modal **MIXER BAY** (vista `bay`, vistas individuales `mtr642`/`mm30` y las 4 vistas duales).
- **Seguridad preservada:** bloquea cambios durante `PLAY`, `RECORD`, `PUNCH` y mixdown; impide desconectar `Yamaha MT44` (`FIXED_SYSTEM_LOCKED`); mantiene `Yamaha PB44` como accesorio pasivo; conserva `D5` (`PENDING_HARDWARE_VERIFICATION`), los 6 `INSERT TRS` de `MTR 6-4-2` (`PENDING`/deshabilitados) y `mt-lvl-trim` (`PENDING`, ganancia `1.0`).

## 5. Composición adaptativa por combinación

| Combinación | Modo | Columna izquierda | Columna derecha | Estado de implementación |
|---|---|---|---|---|
| **A. R504 + MTR 6-4-2** | `wide-side-by-side` | `AriaR504RackView` + `R504 · CINTA, LOOPS Y PEDAL` + `Mtr642GroupsAuxPanel` | `Mtr642RearPanel compact` + `Mtr642MixerView` (`660–688 px`) | Código integrado; inspección visual en Preview **PENDING** |
| **B. R504 + MM30** | `balanced-mm30-pair` | `Mm30ChannelsPanel` (`512–540 px`, idéntico al de MT44) | `AriaR504RackView` + `Mm30MasterSectionPanel` + `R504 · CINTA, LOOPS Y PEDAL` | Código integrado; inspección visual en Preview **PENDING** |
| **C. MT44 + MTR 6-4-2** | `balanced-mtr-pair` | `YamahaMt44DeckPanel` real + banner bypass/ruteo + `Mtr642GroupsAuxPanel` | `Mtr642MixerView` (`660–688 px`, proporción original, sin MM30 ni PB44) | Código integrado; inspección visual en Preview **PENDING** |
| **D. MT44 + MM30** | `rb30-original-pair` | `Mm30ChannelsPanel` (`540–580 px`, original) | `Mm30MasterSectionPanel` + `YamahaMt44DeckPanel` real + `PB44` (completo en vista principal / nota pasiva en modal) | Código integrado; inspección visual en Preview **PENDING** |

## 6. Validación ejecutada

- `npx vitest run src/tests/machines/MixerBayDynamicSlotLayout.test.ts src/tests/machines/MixerBayCrossCompatibility.test.ts src/tests/machines/YamahaMt44.test.ts src/tests/machines/YamahaMm30AndBbd.test.ts` → **PASS (4 archivos, 34/34 tests)** (incluye 6 ciclos alternados bidireccionales por grabador).
- `compile_applet` (Vite build) → **PASS** (`Build succeeded - the applet is compiled`).
- `lint_applet` (`tsc --noEmit`) → **PASS** (corregido el único error intermedio `rangeDragProps` en `YamahaRb30RackView.tsx`).
- `restart_dev_server` → **PASS**.

## 7. Validaciones OBLIGATORIAS pendientes (no ejecutables en este entorno)

En este entorno **no existe navegador ni Chromium/Playwright ni `jsdom`** (`NO_JSDOM`). Por lo tanto, siguiendo el criterio de cierre estricto:

- **Inspección visual real en el Preview de C.A.S.E. (PENDING para las 4 combinaciones):** verificar visualmente en `1280×720` que:
  1. `MT44` muestra su slot dinámico en la vista principal y en `MixerBayModal`.
  2. Cambiar `MT44` → `MTR 6-4-2` desmonta `MM30` y `PB44` y alinea equilibradamente deck `MT44` + `Mtr642MixerView`.
  3. Cambiar `R504` → `MM30` muestra exactamente el mismo diseño físico `MM30` usado con `MT44`, sin vacíos ni recortes.
  4. Ninguna combinación presenta sliders genéricos (nota: el deslizador nativo `PITCH ±10 %` dentro de `YamahaMt44DeckPanel` corresponde al control original heredado de MT44).
  5. Todos los controles resultan visibles y accesibles sin superposiciones.
  6. Alternar repetidamente entre ambas mixers en ambos grabadores no deja paneles residuales ni altera el layout.
- **AudioWorklet real y banco físico:** siguen **PENDING** (`C5`, `D5`, impedancias `R504 LINE IN Z`, `mt-lvl-trim`, `BBD bench`, 6 `INSERT TRS` de `MTR 6-4-2`).
