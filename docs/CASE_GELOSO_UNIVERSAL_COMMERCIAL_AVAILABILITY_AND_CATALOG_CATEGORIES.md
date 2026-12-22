# C.A.S.E. — Categorías Definitivas y Disponibilidad Comercial Universal de GELOSO G-257

Documento técnico-comercial que formaliza exclusivamente los dos cambios vigentes sobre la clasificación del catálogo y la disponibilidad de los dos efectos independientes **GELOSO G-257**.

> **Alcance protegido:** Esta actualización **no modifica** motores DSP, parámetros, controles, routing, el adaptador mono/estéreo `ReelTapeMonoSumAdapter`, la normalización `C.A.S.E. EMPTY → C.A.S.E. BASE` ni la matriz comercial de **CASE Reel Tape Machines** (cuyo único cambio es su categoría de navegación).

---

## 1. Categorías definitivas de navegación

Se definieron dos categorías canónicas en el registro de procesadores (`src/dsp/effects/ProcessorRegistry.ts`, `src/dsp/effects/UniversalProcessorDescriptors.ts`), en el catálogo maestro (`src/catalog/MasterProductCatalog.ts`, `CATALOG_NAVIGATION_CATEGORIES`) y en los 8 selectores de efectos de la interfaz (`ClarionRackView`, `CutecMr402ConsoleView`, `UniversalRoutingDialog`, `FostexX15ConsoleView`, `ChannelStrip244`, `MasterCuePanel244`, `UniversalFxDock`, `YamahaRb30RackView`).

### A. `TAPE SATURATION & COLOR` (`tape-saturation-color`)

Contiene:

- **CASE Reel Tape Machines** (`fx:case-reel-tape` / `case-reel-tape`):
  - Studer A827
  - Studer A80 RC-2-1/2"
  - AMPEX ATR-102 (1977)
  - Formulaciones FG456, FG9 y SM468
- **GELOSO G-257 TAPE (1962-1964)** (`fx:geloso-g257-tape` / `geloso-g257-tape`)

**Aclaración arquitectónica:** Compartir esta categoría de navegación **no** fusiona familias comerciales, paquetes, licencias, dependencias ni motores DSP. CASE Reel Tape Machines y GELOSO G-257 TAPE (1962-1964) continúan siendo productos totalmente independientes.

### B. `AMPS & SPEAKERS SIM` (`amps-speakers-sim`)

Contiene:

- **GELOSO G-257 TUBE AMP MOD** (`fx:geloso-g257-tube-amp` / `geloso-g257-tube-amp`)

Permanece como producto individual e independiente, fuera de `TAPE SATURATION & COLOR` y fuera de `Distorsión, Overdrive y Fuzz`.

Ninguno de los tres efectos queda listado bajo `Distorsión, Overdrive y Fuzz` (`saturation`). En el selector de mastering se ajustó la etiqueta correspondiente a `'Saturación, Calidez y Distorsión'`.

---

## 2. Identidad independiente de ambos efectos GELOSO

| Producto (nombre canónico literal) | ID catálogo | ID runtime DSP | Categoría definitiva | Latencia DSP (sin cambios) |
|---|---|---|---|---:|
| **GELOSO G-257 TUBE AMP MOD** | `fx:geloso-g257-tube-amp` | `geloso-g257-tube-amp` | `AMPS & SPEAKERS SIM` (`amps-speakers-sim`) | 33 samples |
| **GELOSO G-257 TAPE (1962-1964)** | `fx:geloso-g257-tape` | `geloso-g257-tape` | `TAPE SATURATION & COLOR` (`tape-saturation-color`) | 177 samples |

- Cero dependencias cruzadas entre ambos efectos.
- Cero empaquetado conjunto forzado (`requiresJointPurchaseOrBundling: false`).
- Cero duplicación de registros en el catálogo o de instancias DSP.
- Cero SKUs o precios ficticios.

---

## 3. Disponibilidad comercial universal (sin excepciones)

Ambos efectos adoptan `commercialDistribution: 'universal-included'` y se resuelven como incluidos mediante `resolveGelosoEffectEntitlement(...)` / `isGelosoEffectEntitledInModality(...)` en `src/catalog/CommercialEntitlements.ts`, así como mediante el helper `withUniversalGeloso(...)` sobre todos los paquetes `active-catalog` en `src/catalog/MasterProductCatalog.ts`:

- Todos los modelos individuales (`pkg:standalone-*`, 9 paquetes) → `+2` ítems (sin incorporar `fx:case-reel-tape`).
- Combos de máquinas (`three-machine-combo`) → incluidos.
- `C.A.S.E. BASE` (`pkg:case-base`, alias histórico `C.A.S.E. EMPTY`) → `44` ítems.
- `C.A.S.E. FULL FULL` (`pkg:case-full-full`) → `156` ítems (ya los contenía; sin duplicados).
- `pkg:extra-fx` → `57` ítems.
- `pkg:extra-tapes` → `33` ítems.
- `pkg:geloso-extra-fx` → `2` ítems (entrada de referencia sin empaquetado forzado).
- `pkg:pre-eq-exchange-pack` → `18` ítems.
- `pkg:universal-modules-pack` → `7` ítems.

---

## 4. Verificaciones y límites

- `auditMasterProductCatalogIntegrity()` valida ahora además:
  - `GELOSO_MISSING_IN_ACTIVE_PACKAGE`
  - `REEL_TAPE_CATEGORY_VIOLATION`
  - `GELOSO_TAPE_CATEGORY_VIOLATION`
  - `GELOSO_AMP_CATEGORY_VIOLATION`
- Verificación automatizada ejecutada con `npx tsx` (Vitest no está instalado en `package.json`), compilación y lint verificados con `compile_applet` y `lint_applet`.
- La validación visual interactiva en navegador/Preview no se ha ejecutado desde este entorno.
