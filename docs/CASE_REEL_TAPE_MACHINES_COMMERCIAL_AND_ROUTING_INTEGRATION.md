# C.A.S.E. — CASE Reel Tape Machines
## Integración Comercial, Normalización `EMPTY → BASE` y Routing Mono/Estéreo

**Procesador:** `case-reel-tape` (`fx:case-reel-tape`)  
**Máquinas independientes incluidas:** Studer A827 (2″ / 16T), Studer A80 RC-2-1/2″ (½″ / 2T), AMPEX ATR-102 (1977) (¼″ / 2T)  
**Formulaciones magnéticas incluidas:** `FG456` (ref. Ampex/Quantegy 456), `FG9` (ref. Quantegy GP9), `SM468` (ref. RTM/EMTEC Studio Master 468)

---

## 1. Normalización obligatoria: `C.A.S.E. EMPTY` = `C.A.S.E. BASE`

- La denominación comercial vigente y canónica es **`C.A.S.E. BASE`** (`case-base` / `pkg:case-base`).
- **`C.A.S.E. EMPTY`** es exclusivamente un **alias histórico** de `C.A.S.E. BASE`.
- No se crea ningún producto, tier ni entitlement independiente para `EMPTY`, ni se interpreta como una edición sin contenido.
- Implementación en `/src/catalog/CommercialEntitlements.ts`:
  - `CANONICAL_BASE_TIER_ID = 'case-base'`
  - `CANONICAL_BASE_PACKAGE_ID = 'pkg:case-base'`
  - `isLegacyEmptyTierAlias()` / `isLegacyEmptyPackageAlias()`
  - `normalizeCommercialTierId()` / `normalizeCommercialPackageId()`
  - `normalizePersistedEntitlementRecord()` (migración no destructiva: preserva licencias, contenido adquirido y sesiones existentes).
- `getCatalogPackageById()`, `getPackageResolvedItems()` y `listCatalogItemsByTier()` en `/src/catalog/MasterProductCatalog.ts` resuelven automáticamente cualquier alias histórico `EMPTY` hacia `C.A.S.E. BASE`.
- No existían referencias previas de `EMPTY` comercial en `src/` ni `docs/` (solo `EMPTY_TRACK_SIGNAL_ACTIVITY` y comentarios no comerciales).

---

## 2. Matriz comercial definitiva de `CASE Reel Tape Machines`

Implementada en `REEL_TAPE_COMMERCIAL_MATRIX` y `resolveCaseReelTapeEntitlement()` (`/src/catalog/CommercialEntitlements.ts`), separando explícitamente: disponibilidad comercial, entitlement, compatibilidad técnica de host, disponibilidad de recurso DSP e instanciación de routing.

| Modalidad comercial | Estado de `fx:case-reel-tape` | Notas |
|---|---|---|
| **`C.A.S.E. BASE`** (`case-base` / `pkg:case-base`) | **Incluido** | Las 3 máquinas y 3 formulaciones. `pkg:case-base` pasa de 41 a **42** ítems reales. |
| **`C.A.S.E. FULL FULL`** (`case-full-full` / `pkg:case-full-full`) | **Incluido** | Reutiliza exactamente el mismo ítem `fx:case-reel-tape` (cero duplicación). |
| **Combo comercial de 3 máquinas** (`three-machine-combo`) | **Incluido según paquete** | Regla de elegibilidad genérica. No se inventan SKUs, nombres comerciales, precios ni condiciones de licencia. |
| **Modelos individuales** (`standalone-model`, `pkg:standalone-*`) | **No disponible** | Excluido comercialmente (no incluido, no expansión automática, no add-on vinculado, no dependencia oculta). Compatibilidad técnica compartida intacta. |
| **`C.A.S.E. EMPTY` (histórico)** | **Alias de `C.A.S.E. BASE`** | Se resuelve siempre a `case-base` / `pkg:case-base`. |

---

## 3. Contratos de routing MONO / ESTÉREO por punto de inserción

Implementados en `/src/routing/ReelTapeSignalMode.ts` como **capa externa de routing** —sin alterar el núcleo DSP magnético ni duplicar instancias del pool—:

| Punto de inserción (`ReelTapeInsertionContext`) | Formato por defecto | Selector en UI | Comportamiento |
|---|---|---|---|
| **Canal individual (`channel-insert`)** | `MONO` | **No** (solo indicador `MONO`) | Forzado a `'mono'` en validación y motor; no puede conmutarse a estéreo. |
| **Envío / Bus / Retorno FX (`fx-send`)** | `STEREO` | **`SIGNAL MODE: STEREO / MONO`** | Estéreo por defecto; conmutable explícitamente a `MONO` por slot. |
| **Insert del máster (`master-insert`)** | `STEREO` | **`SIGNAL MODE: STEREO / MONO`** | Estéreo por defecto; conmutable explícitamente a `MONO` solo para esa instancia/slot (no afecta al resto del bus máster). |

### Adaptador de suma mono (`ReelTapeMonoSumAdapter`)

- Zero-allocation: reutiliza un único scratch `StereoSamplePair` y envuelve **la misma instancia DSP** existente en `processorPool` (cero duplicación de instancias).
- Conversión mono explícita previa al procesamiento con compensación de ganancia **−6 dB**:
  ```ts
  const monoIn = 0.5 * (inL + inR);
  const monoOut = this.processMono(monoIn);
  out.left = monoOut;
  out.right = monoOut;
  ```
- Preserva polaridad, evita incrementos inesperados de nivel/clipping al sumar canales correlacionados y mantiene coherencia entre `processStereo` y `processStereoBlock`.
- Cuando el modo efectivo es `stereo` en puntos estéreo, el motor enlaza **directamente la instancia cruda sin envolver** (cero sobrecarga y salida **100 % bit-exacta** respecto al comportamiento previo).

### Persistencia, migración y aislamiento VTM

- `signalMode?: SignalChannelFormat` se almacena en `ProcessorRackSlotConfig` (fuera de `slot.params`).
- Clonado en `cloneUniversalRoutingConfig()`, normalizado en `sanitizeRoutingGraph()` mediante `normalizeReelTapeSlotSignalModes()` (migración no destructiva de sesiones antiguas sin `signalMode`), y actualizado en vivo vía `AudioEngine.updateSlotSignalMode()` / mensaje `'routingSlotSignalMode'` en `WorkletProcessorCore`.
- Al residir fuera de `slot.params`, **no se propaga entre miembros de grupos VTM 1–8** (`ReelTapeGroupManager`).

---

## 4. Interfaz de usuario (identidad visual preservada)

- `/src/app/App.tsx` pasa `routingConfig={snapshot.universalRouting}` y `onUpdateSlotSignalMode` hacia `/src/ui/routing/ProcessorEditModal.tsx`.
- `ProcessorEditModal.tsx` calcula `getReelTapeSignalModeContract(routingConfig, slot.id)` (con fallback seguro si se renderiza de forma aislada) y lo transfiere a `/src/ui/routing/ReelTapeMachinesEditor.tsx` y `/src/ui/routing/AmpexAtr102Panel.tsx`.
- **En canal individual (`!selectable`)**: se muestra una insignia `MONO` de solo lectura (sin selector estéreo).
- **En envío FX o insert del máster (`selectable`)**: se muestra `SIGNAL MODE: STEREO / MONO` con los colores y estética propios de cada máquina (chasis Studer en `ReelTapeMachinesEditor` y placa ámbar/pizarra Ampex en `AmpexAtr102Panel`).
- No se modificaron transporte, medidores VU, calibración `370 nWb/m = 0 VU`, controles de cinta ni identidad visual.

---

## 5. Corrección de clamp en wrapper del catálogo DSP (`SM468`)

Durante la captura de hashes base de regresión se detectó un defecto preexistente en el wrapper `/src/dsp/effects/UniversalProcessorCatalog.ts`:

- Línea **562**: `tapeType` estaba acotado a `0..1` en lugar de `0..2`.
- Línea **583**: `atrTapeType` estaba acotado a `0..1` en lugar de `0..2`.

Esto desviaba silenciosamente `SM468` (`2`) hacia `FG9` / `HO+9` (`1`) al pasar por `UniversalRoutingEngine`. Ambos límites se corrigieron a `0..2` **sin modificar una sola línea** de `ReelTapeMachinesProcessor.ts`, `AmpexAtr102Dsp.ts`, `AmpexAtr102Spec.ts`, `Sm468Spec.ts` ni ningún algoritmo magnético.

---

## 6. Componentes no modificados

- `src/dsp/effects/AmpexAtr102Dsp.ts`, `AmpexAtr102Spec.ts`, `ReelTapeMachinesProcessor.ts`, `Sm468Spec.ts`.
- Curvas magnéticas, THD, respuesta en frecuencia, bias, ruido, wow/flutter, cabezales, transporte y calibración `370 nWb/m = 0 VU` del ATR-102.
- Otros efectos universales, ROMs de Etapa 4, PRE/EQ de Etapa 5, mixers modulares y routing de otros modelos.
- `pkg:extra-fx` mantiene exactamente **55** ítems disponibles.

---

## 7. Verificación y límites honestos

- Verificado mediante script directo con `npx tsx` (`vitest` no está instalado en `package.json`) cubriendo:
  - Auditoría de catálogo (`auditMasterProductCatalogIntegrity()`), matriz comercial completa (`BASE`, `FULL FULL`, `three-machine-combo`, exclusión de todos los `standalone-*`), normalización y migración `EMPTY → BASE`.
  - Contratos mono/estéreo por punto de inserción, suma `0.5 * (L + R)` (−6 dB) y preservación de polaridad, preservación de imagen estéreo, cero duplicación de instancias DSP, persistencia/clonado/migración y aislamiento respecto a grupos VTM.
  - Regresión estéreo **bit-exacta** (`Float64` `sumL/sumR/sumSqL/sumSqR`, `N=2048` @ 48 kHz) en `A827_FG456`, `A827_FG9`, `A80_FG456`, `A80_FG9`, `ATR_456`, `ATR_HO9` y hashes directos `ReelTapeMachinesDsp` de `SM468` (confirmando además que vía `UniversalRoutingEngine` ahora las 9 combinaciones máquina×formulación producen firmas distintas tras el arreglo del clamp).
  - Renderizado SSR (`renderToStaticMarkup`) confirmando insignia `MONO` en canal individual y selector `SIGNAL MODE: STEREO / MONO` en envío FX e insert del máster tanto en Studer como en Ampex.
- Build y tipos verificados conjuntamente con `compile_applet` (`vite build`) y `lint_applet` (`tsc --noEmit`).
- **Pendiente / no ejecutado en este entorno:** prueba visual interactiva en navegador/Preview, ejecución con suite Vitest instalada y validación con audio/hardware físico.
