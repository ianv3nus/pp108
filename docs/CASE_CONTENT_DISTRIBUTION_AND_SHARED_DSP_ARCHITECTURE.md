# C.A.S.E. — Arquitectura de Distribución de Contenidos, DSP Compartido y Expansiones Comerciales

> **Estado del documento:** Diseño técnico de arquitectura y auditoría en solo lectura.  
> **Restricción cumplida:** Este documento **no modifica código de producción** (DSP, enrutamiento, UI, ROMs, efectos legacy ni perfiles de cinta) y **no selecciona todavía qué efectos integrarán `EXTRA FX ROM`**, ni define precios, licencias ni condiciones comerciales finales.  
> **Documentos complementarios:**
> - [`docs/CASE_PRODUCT_AND_CONTENT_CATALOG.md`](./CASE_PRODUCT_AND_CONTENT_CATALOG.md) — Catálogo maestro existente y nomenclatura canónica global.
> - [`docs/CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md`](./CASE_FX_CONTENT_CLASSIFICATION_INVENTORY.md) — Inventario completo de efectos para revisión y futura decisión de clasificación.

---

## 1. Resumen ejecutivo y hallazgos de auditoría

El proyecto ya cuenta con piezas sólidas reutilizables para separar identidad técnica, ejecución DSP y agrupación comercial:

- **Registro único de procesadores universales** (`src/dsp/effects/ProcessorRegistry.ts`): `DspProcessorRegistry` centraliza el alta de plugins (`ProcessorPluginDefinition`: `descriptor` + `createInstance`), ocultamiento de efectos legacy (`hiddenTypes`), compatibilidad mono/estéreo (`isCompatibleWithFormat`) y parámetros por defecto según ruta (`getDefaultParamsForRoute`).
- **Fábrica única compartida** (`src/dsp/effects/UniversalProcessorCatalog.ts`): los **57 efectos activos** y **16 efectos legacy ocultos** (**73** en total) se registran a través de una sola clase envolvente `UniversalDspProcessorInstance`, con asignación perezosa de subprocesadores pesados (`case-reel-tape`, `geloso-g257-tape`, `geloso-g257-tube-amp`, `line-transformer`, buffers de `hpf-80hz`, `warm-tilt`, `parametric-bus-eq`, `soft-limiter` lookahead y legacy chorus/delay/spring).
- **Contrato de paquetes instalables de Nivel 3** (`src/dsp/effects/EffectArchitecture.ts`): `InstallableEffectRegistry` (`CASE_EFFECT_ENGINE_API_VERSION = '1.0.0'`) ya provee validación semver, dependencias, conflictos, compatibilidad por formato/ubicación y resolución **no destructiva** de sesiones (`resolveSessionEffectSlots` → `uninstalled-missing` con fallback a `bypass` preservando `params`).
- **Enrutamiento y ciclo de vida bajo demanda** (`src/routing/UniversalRoutingEngine.ts`): `updateSlotParameters()` instancia únicamente cuando `processorType !== 'bypass'`, `!bypassed`, `registry.has(type)` y el slot está activo en el grafo; al poner en bypass libera la referencia en `processorPool` y llama a `dispose?.()`.
- **Catálogo maestro derivado en solo lectura** (`src/catalog/MasterProductCatalog.ts`): ya distingue `domain`, `familyId`, `eligibleTiers`, `availableNow` y `packages` sin tocar DSP ni enrutamiento.
- **Separación demostrada de Geloso Etapa 7** (`src/dsp/effects/GelosoFamilyManifest.ts`): `geloso-g257-tube-amp` y `geloso-g257-tape` son los únicos descriptores con `commercialDistribution: 'case-full'` y `productFamily: 'geloso'`, verificados como externos a las 8 ROMs, Nivel 3, Etapa 5 y Etapa 6.

### Discrepancias verificadas en el estado actual (no corregidas todavía)

| # | Discrepancia | Evidencia exacta en el repositorio | Impacto arquitectónico |
|---|---|---|---|
| **D1** | **Definición de `C.A.S.E. BASE`** | La definición establecida de producto indica que `C.A.S.E. BASE` **ya incluye**: (a) intercambio de componentes técnicamente compatibles (Etapa 5), (b) `EXTRA FX`, y (c) `EXTRA TAPES`. En cambio, `src/catalog/MasterProductCatalog.ts` (`pkg:case-base`, líneas 1239–1250) modela actualmente un recorte provisional más estrecho (`TASCAM 244 (1982)`, `BASE_COMMON_CORE_FX` de 8 ítems, cinta base y legacy). | No debe tratarse `pkg:case-base` actual como verdad comercial definitiva; debe reconciliarse cuando se apruebe la implementación. |
| **D2** | **Baseline de efectos de ROMs: 10 vs 8 ítems** | `src/machines/rom/RomCatalog.ts` declara `BASE_COMMON_EFFECTS_FULL_ROUTING` (**10** efectos: incluye `boss-dm2` y `boss-rv3`) para las **6 ROMs con `auxSends >= 1`** (`teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `yamaha-mt44`, `clarion-5500`) y `BASE_COMMON_EFFECTS_NO_AUX` (**8** efectos) para las **2 ROMs con `auxSends = 0`** (`fostex-x15`, `cutec-mr402`). `MasterProductCatalog.ts` (`BASE_COMMON_CORE_FX`, líneas 70–79) fija solo 8 ítems. | Al diseñar paquetes y derechos de uso, la disponibilidad base de `boss-dm2` y `boss-rv3` no coincide entre `RomCatalog.ts` y `MasterProductCatalog.ts`. |
| **D3** | **Metadatos de distribución vacíos en 55 de 57 FX activos** | En `UNIVERSAL_PROCESSOR_CATALOG`, solo `geloso-g257-tape` y `geloso-g257-tube-amp` definen `commercialDistribution: 'case-full'` y `productFamily: 'geloso'`. Los otros **55** efectos activos tienen ambos campos en `undefined`. | Impide derivar automáticamente la pertenencia a ROM / `EXTRA FX` / `BASE` desde el registro DSP sin una tabla de manifiestos de distribución separada. |
| **D4** | **Limitación 1-a-1 de `InstallableEffectPackage`** | `InstallableEffectRegistry.validatePackageForInstall()` (`EffectArchitecture.ts`) vincula cada paquete a **un solo** `effectType` + `plugin` incrustado y **rechaza** cualquier `effectType` ya registrado (`colisiona con un procesador ya registrado`). | No permite habilitar un bundle multi-efecto (`EXTRA FX ROM`) sobre efectos canónicos compartidos ya registrados sin duplicar plugins ni provocar colisiones. |
| **D5** | **Campos de contrato incompletos en `UniversalProcessorDescriptor`** | El descriptor actual solo expone `type`, `name`, `category`, `description`, `stereoCapable`, `defaultLatencySamples`, `params` (y opcionales `commercialDistribution`, `productFamily`, `requiresLevel3`, etc. en `ProcessorRegistry.ts`). No exige `version` semver, `allowedLocations`, `maxInstances`, `dependencies` ni `uiIdentityId` para los efectos built-in. | Esos campos existen únicamente en `InstallableEffectPackage` (Nivel 3) y deben proyectarse en un contrato de catálogo/manifiesto sin alterar los descriptores DSP existentes. |
| **D6** | **Limpieza parcial en `UniversalDspProcessorInstance.dispose()`** | `dispose()` (`UniversalProcessorCatalog.ts:1214–1218`) anula `gelosoG257` y `gelosoTubeAmp` y pone `latencySamples = 0`, pero no anula explícitamente `reelTape`, `lineTransformer` ni los buffers de delay/reverb. La liberación real depende de que `UniversalRoutingEngine` elimine la instancia de `processorPool` y `slotByInstance` para GC. | Aceptable con instancia desechable por slot, pero si en el futuro se reutilizan instancias en pool debe completarse el vaciado explícito de referencias/buffers en `dispose()`. |
| **D7** | **Auto-registro por efecto secundario de import** | `UniversalProcessorCatalog.ts:2196` ejecuta `ensureBuiltinUniversalProcessorsRegistered()` al importarse. Si un módulo importa solo `UniversalProcessorDescriptors.ts` sin importar `UniversalProcessorCatalog.ts`, `universalProcessorRegistry` aparece vacío (`REG_ALL: 0`, comprobado en auditoría). | Cualquier resolutor de manifiestos o tests desacoplados deben invocar explícitamente `ensureBuiltinUniversalProcessorsRegistered()` o recibir el registro inicializado. |

---

## 2. Principio rector: separación estricta en 3 capas

Para que `standalone`, bundles de 3 modelos, `C.A.S.E. BASE`, `C.A.S.E. FULL FULL`, `EXTRA FX`, `EXTRA TAPES`, `GELOSO EXTRA FX` y futuras familias compartan contenidos **sin duplicar DSP ni mezclar responsabilidades**, la arquitectura debe separar tres capas independientes:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ CAPA 3 — PRODUCTOS COMERCIALES Y ENTITLEMENTS (Qué posee/adquiere)      │
│   ProductBundle / CommercialPackage / EntitlementGrant                  │
│   - C.A.S.E. BASE, C.A.S.E. FULL FULL, Standalone, Bundle de 3 modelos, │
│     EXTRA FX ROM, EXTRA TAPES, GELOSO EXTRA FX, futuras familias        │
│   - Referencia SOLO contentIds y/o packIds (nunca código DSP)           │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ habilita / referencia por ID canónico
┌───────────────────────────────▼─────────────────────────────────────────┐
│ CAPA 2 — DISTRIBUCIÓN Y HABILITACIÓN (ROMs / ADDONs / Packs lógicos)    │
│   ContentPackManifest (multi-ítem, sin clonar plugins)                  │
│   - kind: 'rom-native' | 'rom-baseline' | 'shared-addon' |              │
│           'level3-installable' | 'legacy-compat' | 'future-reserved'    │
│   - Versionado, dependencias entre packs, compatibilidad de motor       │
│   - Reconciliación y deduplicación por canonicalId                      │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ apunta 1..N a implementaciones únicas
┌───────────────────────────────▼─────────────────────────────────────────┐
│ CAPA 1 — CATÁLOGO TÉCNICO Y REGISTRO DSP (Qué existe y cómo suena)      │
│   - DspProcessorRegistry (57 activos + 16 legacy = 73 universales)      │
│   - Efectos nativos embebidos en hardware de máquina (3 unidades)       │
│   - TapeProfiles / CassetteLibrary / Componentes PRE-EQ Etapa 5         │
│   - Módulos universales Etapa 6 / ROMs Etapa 4                          │
│   - Regla invariante: 1 implementación DSP por canonicalId              │
└─────────────────────────────────────────────────────────────────────────┘
```

### Reglas de dependencia entre capas

1. **Capa 1 no conoce Capa 3.** Un algoritmo DSP ni un descriptor de sonido debe contener lógica de precios, licencias, tiers comerciales ni nombres de bundles.
2. **Capa 2 no duplica Capa 1.** Un `ContentPackManifest` (por ejemplo `pack:extra-fx-rom` o `pack:rom-tascam-246`) declara *qué* `canonicalId`s habilita o incluye; no vuelve a instanciar ni clonar clases DSP ni registros paralelos.
3. **Capa 3 compone por unión de conjuntos.** Un usuario con `standalone` + `EXTRA FX`, o con un bundle de 3 modelos + `EXTRA FX`, obtiene la unión deduplicada de sus `canonicalId`s habilitados, conservando siempre una única entrada técnica en el registro y en los menús.
4. **La compatibilidad técnica es ortogonal a la habilitación.** Poseer un efecto (Capa 3) y que esté incluido en un pack (Capa 2) no implica que pueda insertarse en un punto incompatible de una máquina (por ejemplo, `aux-send` en `fostex-x15` o `cutec-mr402`, que tienen `auxSends = 0`).

---

## 3. Contrato de identidad técnica canónica

Cada contenido técnico del ecosistema (efecto universal, efecto nativo, efecto legacy, cinta, módulo universal, PRE/EQ, ROM) debe resolverse mediante un **registro de identidad canónica** inmutable que envuelve (sin alterar) su implementación actual.

### Estructura propuesta (`CanonicalContentDescriptor`)

| Campo | Tipo | Propósito y ejemplo |
|---|---|---|
| `canonicalId` | `string` (estable, único global) | Clave inmutable entre versiones y packs. Ej.: `fx:boss-dm2`, `fx-native:yamaha-mm30-bbd-echo`, `fx-legacy:bbd-delay`, `tape:tdk-sa`. |
| `runtimeTypeId` | `string` | ID real en ejecución (sin renombrar). Ej.: `boss-dm2`, `geloso-g257-tape`, `bbd-delay`, o clase nativa `YamahaMm30BbdEcho`. |
| `contentKind` | `'universal-fx' \| 'native-hardware-fx' \| 'legacy-fx' \| 'tape-profile' \| 'open-reel-fx' \| 'preamp' \| 'eq' \| 'rom-machine' \| 'modular-unit' \| 'universal-module'` | Dominio técnico inequívoco. |
| `displayName` | `string` | Nombre visible canónico actual (respetando `MARCA + MODELO (AÑO)` cuando aplica). |
| `implementationRef` | `{ modulePath: string; symbol: string; isInlineKernel?: boolean }` | Referencia exacta al archivo y clase/kernel DSP único (permite detectar duplicaciones reales). |
| `version` | `string` (semver) | Versión del contrato de parámetros/comportamiento (`1.0.0`). |
| `engineApiVersion` | `string` (semver) | Compatibilidad mínima con el motor (`CASE_EFFECT_ENGINE_API_VERSION = '1.0.0'`). |
| `visibility` | `'active' \| 'legacy-hidden' \| 'internal-native'` | Controla si aparece en selectores nuevos o solo para abrir sesiones históricas / dentro del panel de su máquina. |
| `compatibility` | `{ channelFormats: ('mono' \| 'stereo')[]; allowedLocations: InsertionPointLocation[]; requiresAuxBus: boolean; hostMachineIds?: string[]; maxInstances?: number }` | Restricciones técnicas reales. Los efectos nativos fijan `hostMachineIds` (ej. `['yamaha-mt44']`). |
| `dependencies` | `readonly string[]` | IDs canónicos requeridos (p. ej. `module:*` o `rom:*` para nativos). |
| `uiIdentityRef` | `string \| null` | Referencia a la identidad visual específica del efecto (knob/fader/switch/layout propio) independiente del pack comercial. |
| `dspProfile` | `{ defaultLatencySamples: number; canIdleGateStrategy: 'always' \| 'noise-floor' \| 'param-gated'; tailClass: 'zero-mem' \| 'short' \| 'long-5s'; supportsOversamplingCeiling: boolean; deterministicSlotSeed: boolean }` | Metadatos de ciclo de vida y PDC para `UniversalRoutingEngine`. |
| `replacesOrSupersededBy` | `readonly string[]` / `string \| null` | Vínculo informativo opcional (ej. legacy vs sucesor moderno) **sin** fusionar automáticamente IDs ni romper sesiones guardadas. |

### Regla de inmutabilidad para sesiones

- Los IDs persistidos en sesiones (`slot.processorType`, `TapeFormulationId`, `machineId`, `romId`) **no cambian** cuando un efecto entra o sale de un pack comercial.
- El `canonicalId` se deriva de manera determinista (`fx:${runtimeTypeId}` para universales, `fx-legacy:${runtimeTypeId}` para legacy ocultos, `fx-native:${slug}` para hardware embebido).
- Un mismo `fx:boss-dm2` puede estar referenciado simultáneamente por `rom:tascam-246` (baseline), `pack:extra-fx-rom` (si el usuario decide incluirlo allí) y `pkg:case-full-full`, **siempre apuntando al mismo `runtimeTypeId: 'boss-dm2'` y a la misma clase `BossDm2DelayDsp`**.

---

## 4. Diseño de ROMs y ADDONs multi-efecto (`EXTRA FX ROM` sin colisiones)

### Por qué no alcanza solo `InstallableEffectPackage` (Nivel 3)

Actualmente `EffectArchitecture.ts` implementa:
- **Nivel 1 (`rom-common-effects`)**: lista de strings `baselineEffectTypes` dentro de cada `MachineRomDefinition`.
- **Nivel 2 (catálogo universal interno)**: `UNIVERSAL_PROCESSOR_CATALOG` + `LEGACY_HIDDEN_DESCRIPTORS` registrados en `universalProcessorRegistry`.
- **Nivel 3 (`installable-addon`)**: `InstallableEffectPackage` **1-a-1**, donde cada paquete transporta su propio `plugin: ProcessorPluginDefinition` y falla si el `effectType` ya existe en `targetRegistry`.

### Arquitectura objetivo: añadir `ContentPackManifest` sobre los registros existentes

Se mantiene intacto `DspProcessorRegistry` y se mantiene intacto `InstallableEffectRegistry` (para verdaderos plugins externos futuros que aporten DSP nuevo que no viene en el binario base). Por encima se introduce una capa ligera de **manifiestos declarativos de habilitación (`ContentPackManifest`)**:

```ts
export type ContentPackKind =
  | 'rom-baseline'        // Lista de efectos base de una ROM específica
  | 'shared-rom-addon'    // ROM/ADDON lógico multi-efecto (p. ej. futuro EXTRA FX ROM)
  | 'family-addon'        // Familia temática/comercial (p. ej. GELOSO EXTRA FX, EXTRA TAPES)
  | 'level3-external'     // Referencia a 1..N paquetes externos InstallableEffectPackage
  | 'legacy-compat';      // Contenidos ocultos preservados para compatibilidad de sesiones

export interface ContentPackManifest {
  readonly packId: string;                     // Ej.: 'pack:extra-fx-rom' (pendiente de contenido)
  readonly kind: ContentPackKind;
  readonly version: string;                    // Semver
  readonly minEngineApiVersion: string;        // '1.0.0'
  readonly contentIds: readonly string[];      // Referencias a canonicalId (NO clones DSP)
  readonly requiredPackIds: readonly string[]; // Dependencias entre packs si existieran
  readonly conflictsWithPackIds: readonly string[];
  readonly status: 'active' | 'draft-selection-pending' | 'reserved-future';
  readonly notes?: string;
}
```

### Dos modalidades soportadas sin conflicto

| Escenario | Mecanismo | ¿Toca `DspProcessorRegistry`? |
|---|---|---|
| **Efecto ya compilado en el binario compartido** (todos los 57 activos y 16 legacy actuales, incluido `EXTRA FX ROM`, `GELOSO EXTRA FX` y futuras curadurías sobre el catálogo existente) | Se habilita/deshabilita mediante `EntitlementResolver` evaluando los `ContentPackManifest` activos. | **No.** El registro técnico sigue teniendo 1 sola entrada por `runtimeTypeId`. No hay colisión de plugins ni duplicación. |
| **Plugin externo instalable de Nivel 3** (futuro tercero o descarga modular cuyo código DSP no esté compilado previamente) | Se valida e instala con el `InstallableEffectRegistry.install()` existente y además puede agruparse en un `ContentPackManifest` con `kind: 'level3-external'`. | **Sí**, mediante el alta controlada 1-a-1 ya implementada, con verificación de versión y colisión. |

---

## 5. Algoritmo de reconciliación y anti-duplicación

Dado un conjunto de productos/entitlements activos para el usuario (`activePackages`), el resolutor calcula el estado efectivo en **8 pasos deterministas** (sin mutar DSP, sesiones ni ROMs):

1. **Recolectar grants activos:** expandir `activePackages` → `includedPackIds` (respetando `includesPackageIds` recursivamente, con detección de ciclos) y `includedContentIds` directos.
2. **Validar dependencias y versión:** comprobar `minEngineApiVersion` contra `CASE_EFFECT_ENGINE_API_VERSION` y verificar que todo `requiredPackIds` esté presente o marcado como dependencia opcional no bloqueante. Reportar faltantes sin lanzar excepciones fatales en carga de sesión.
3. **Deduplicar por `canonicalId`:** construir un `Map<string, ResolvedContentEntry>` donde cada `canonicalId` aparece **una sola vez**, acumulando `grantedByPackIds: string[]` y `sourceOrigins` (p. ej. `['rom:tascam-246', 'pack:extra-fx-rom']`).
4. **Resolver visibilidad (`active` vs `legacy-hidden` vs `internal-native`):**
   - `legacy-hidden`: habilitado únicamente para **reproducir/abrir sesiones existentes** y migraciones; nunca duplicado como efecto nuevo en menús de inserción.
   - `internal-native`: disponible solo dentro de su máquina anfitriona (`hostMachineIds`); nunca aparece mezclado en el rack universal salvo decisión explícita futura.
   - `active`: elegible para selectores de rack según compatibilidad técnica.
5. **Detectar colisiones de `runtimeTypeId` o `implementationRef`:**
   - Si dos `canonicalId` distintos apuntan al mismo `runtimeTypeId` → **error de integridad** de catálogo.
   - Si dos `canonicalId` distintos comparten la misma clase/kernel DSP (`implementationRef`) → **advertencia explícita** (solo permitido cuando sea un caso deliberado documentado, como `mono-chorus`/`stereo-chorus` o `mono-tremolo`/`tremolo-vibrato`).
6. **Filtrar compatibilidad por destino y máquina activa:** cruzar cada entrada habilitada con `validateEffectConnectionForRom()` (`src/routing/RomEffectCompatibility.ts`), verificando `channelFormat` (`mono`/`stereo`), `availableInSignalPath`, `auxSends`/`auxReturns` y `allowedLocations`.
7. **Reconciliar sesiones cargadas (modo no destructivo):** para cada slot de `session.universalRouting`:
   - Si `registry.has(type)` y está **habilitado** → `active`.
   - Si `registry.has(type)` pero **no habilitado** por los packs actuales → estado propuesto `entitlement-locked` (análogamente a `uninstalled-missing`): se ejecuta en `bypass` **preservando íntegramente `processorType` y `params`** para no destruir el proyecto si se abre en otra licencia/edición o se activa el pack después.
   - Si `!registry.has(type)` → `uninstalled-missing` (ya soportado por `InstallableEffectRegistry.resolveSessionEffectSlots()`), preservando `params` y haciendo fallback seguro a `bypass`.
8. **Emitir snapshot de solo lectura:** entregar al UI y al validador de enrutamiento un `ResolvedContentAvailability` inmutable con: (a) ítems visibles y compatibles en la ranura actual, (b) ítems habilitados pero incompatibles con la ranura (con motivo exacto), (c) ítems bloqueados por edición/pack (para avisos en sesiones), y (d) diagnósticos de integridad.

---

## 6. Disponibilidad universal vs. compatibilidad técnica

Es crucial no confundir **"tengo acceso al efecto"** con **"se puede conectar en esta ranura"**:

| Dimensión | Qué responde | Dónde vive hoy |
|---|---|---|
| **Existencia técnica** | ¿Existe el algoritmo DSP en el motor? | `DspProcessorRegistry` (`ProcessorRegistry.ts`), `YamahaMm30BbdEcho`, `ClarionXa5500*`. |
| **Habilitación comercial / de edición** | ¿Está incluido en la edición o packs del usuario? | Nueva Capa 2/3 (`ContentPackManifest` + `EntitlementResolver`, proyectando `MasterProductCatalog.ts`). |
| **Compatibilidad física de la máquina** | ¿Tiene la ROM `auxSends`, `auxReturns`, jack físico o punto de inserción activo en ruta? | `RomCatalog.ts` + `RomEffectCompatibility.ts` (`validateEffectConnectionForRom`). |
| **Compatibilidad de formato** | ¿El efecto acepta `mono` / `stereo` según la ranura destino? | `descriptor.stereoCapable` y `registry.isCompatibleWithFormat()`. |
| **Ubicación permitida** | ¿Puede ir en `insert`, `aux-send`, `fx-return`, `master-bus`? | Hoy solo en Nivel 3 (`compatibilityRequirements.allowedLocations`); proyectable en Capa 1. |
| **Política de efectos nativos** | ¿El eco/ritmo interno del equipo forma parte de ese hardware o del rack universal? | Nativos: instanciados dentro de `Mm30MixerUnit` y `ClarionXa5500MixerUnit`, no en el rack universal. |

Ejemplo concreto verificado:
- `fostex-x15` y `cutec-mr402` tienen `auxSends = 0` y `auxReturns = 0`. Aunque un usuario posea `C.A.S.E. FULL FULL` o `EXTRA FX`, un envío `aux-send` seguirá rechazado por `validateEffectConnectionForRom()` en esas dos ROMs (mientras que un inserto compatible sí se permite).
- `mono-chorus` y `mono-tremolo` (legacy) son `mono-only`, mientras los 57 efectos activos declaran `stereoCapable: true` (compatibles con mono y estéreo).

---

## 7. DSP compartido vs. instancias activas y ciclo de vida en tiempo real

Compartir **implementación DSP** nunca significa compartir **estado de audio mutable** entre canales o máquinas:

- **Compartido (1 sola copia en memoria de código):**
  - Definición `ProcessorPluginDefinition` en `DspProcessorRegistry`.
  - Descriptores y metadatos en `UNIVERSAL_PROCESSOR_CATALOG` / `LEGACY_HIDDEN_DESCRIPTORS`.
  - Clases DSP (`BossDm2DelayDsp`, `GelosoG257TapeDsp`, `ReelTapeMachinesDsp`, etc.).
  - Manifiestos de packs y catálogo maestro.
- **Aislado por slot/instancia activa:**
  - `UniversalRoutingEngine.processorPool` (`Map<slotId, DspProcessorInstance>`) mantiene una instancia independiente por slot activo, con sus propios buffers de delay, filtros, envolventes y semilla determinista (`setDeterministicSlotKey(slotKey)`).
  - La instancia **espejo de monitor** (`monMasterProcessorPool`) mantiene su propia instancia separada si `monMasterMirrorEnabled` está activo.

### Ciclo de vida verificado en el motor actual

| Fase | Comportamiento verificado en código |
|---|---|
| **Al inicio / carga de catálogo** | **0 instancias DSP pesadas creadas.** Solo se registran descriptores y fábricas (`ensureBuiltinUniversalProcessorsRegistered`). |
| **Slot en `bypass` o no conectado** | `updateSlotParameters()` no instancia nada; si había instancia previa, llama a `dispose?.()` y la borra de `processorPool` y `slotByInstance`. |
| **Slot activado** | Se instancia bajo demanda (`ensurePoolInstanceForSlot`), se asigna semilla determinista y se configuran únicamente los subprocesadores del `type` elegido (los demás permanecen `null`). |
| **Preservación de cola (`idleGrace`)** | `UniversalRoutingEngine.ts:1478–1497` mantiene despierta la cadena durante `5.0 s` para los **29** tipos en `PASSIVE_TAIL_TYPES` (delays, reverbs, modulaciones con delay, pitch) y `0.25 s` para el resto pasivo. `case-reel-tape`, `geloso-g257-tape` y `zvex-fuzz-factory` (con `stab < 0.78`) devuelven `canIdleGate() === false` mientras emiten piso de ruido o auto-oscilación. |
| **Oversampling y PDC** | `setOversamplingCeiling()` propaga el techo de oversampling a `line-transformer`, `case-reel-tape`, `geloso-g257-tape` y `geloso-g257-tube-amp`, recalculando `latencySamples` y disparando `rebuildChainMappingsAndPdc()` si cambia la latencia. |
| **Liberación al desactivar/cambiar efecto** | Se llama `dispose?.()` y se elimina la referencia en `processorPool`. *Nota de deuda técnica (ver D6):* `dispose()` hoy solo anula `gelosoG257` y `gelosoTubeAmp`; conviene ampliarlo antes de introducir reutilización en pool. |

---

## 8. Relación con ediciones, modelos standalone y bundles

La arquitectura de 3 capas soporta de forma uniforme todos los productos previstos **sin definir todavía precios, licencias ni la selección final de `EXTRA FX ROM`**:

| Producto / Edición | Composición conceptual (Capa 3 → Capa 2) | Regla clave respetada |
|---|---|---|
| **`C.A.S.E. BASE`** | Según definición establecida de producto: incluye **intercambio de componentes técnicamente compatibles** (Etapa 5), **`EXTRA FX`** y **`EXTRA TAPES`**. No debe asumirse que futuras expansiones nuevas queden automáticamente incluidas en `BASE`. | Preservar la definición establecida; **pendiente reconciliar** `pkg:case-base` en `MasterProductCatalog.ts` (Discrepancia D1). |
| **`C.A.S.E. FULL FULL`** | Unión de todos los packs activos del ecosistema completo (ROMs, expansión modular, componentes Etapa 5, `EXTRA FX`, `EXTRA TAPES`, `GELOSO EXTRA FX`, módulos universales Etapa 6). | Un solo `canonicalId` por efecto aunque pertenezca a varios packs incluidos. |
| **Modelo individual standalone** | 1 ROM (`rom:<machineId>`) + sus efectos nativos embebidos (si el hardware real los tenía) + su lista `commonEffects.baselineEffectTypes` (10 u 8 según `auxSends`) + cintas nativas (Nivel A). | **Sin intercambio automático de componentes PRE/EQ de otras máquinas**, salvo que el usuario posea además los modelos compatibles o el entitlement correspondiente. |
| **Bundle comercial (p. ej. 3 modelos)** | Unión de 3 ROMs + sus efectos nativos + la unión deduplicada de sus `baselineEffectTypes`. | El intercambio de componentes PRE/EQ puede habilitarse únicamente **entre los modelos incluidos** en la licencia (respetando compatibilidad técnica Etapa 5 y excluyendo siempre cabezales). |
| **Standalone / Bundle + `EXTRA FX` ROM** | Base del modelo/bundle + `pack:extra-fx-rom` (contenido aún **por definir**). | La unión deduplica cualquier efecto que ya estuviera en el baseline de la ROM (p. ej., `boss-dm2` o `boss-rv3` si fueran elegidos). |
| **`GELOSO EXTRA FX`** | `pack:geloso-extra-fx` → `fx:geloso-g257-tape`, `fx:geloso-g257-tube-amp`. | Independiente de las 8 ROMs, de Nivel 3 y de Etapa 5/6 (garantizado por `GelosoFamilyManifest.ts`). |
| **`EXTRA TAPES`** | Perfiles Compact Cassette ampliados (Etapa 8) y definiciones de cintas adicionales (`case-reel-tape` queda vinculado a decisión de clasificación entre cintas y FX). | Misma arquitectura de manifiestos de Capa 2, sin alterar `TapeCoreKernel` ni `CassetteLibrary`. |

---

## 9. Extensibilidad a `EXTRA TAPES` y futuras familias

El mismo contrato (`CanonicalContentDescriptor` + `ContentPackManifest` + `EntitlementResolver`) se extiende sin cambios estructurales a otros dominios:

- **`EXTRA TAPES`**: cada perfil de `CassetteLibrary` / `TapeProfiles` se referencia por `tape:<id>` y `cassette:<id>`. La misma lógica de resolución distingue cinta nativa incluida en ROM (Nivel A) frente a biblioteca ampliada (`pack:extra-tapes`), manteniendo el cartucho propietario `akai-mk20-oxide` fuera de Compact Cassette.
- **`TAPE DELAYS & ECHOES`**: colección transversal (puede referenciar `canonicalId`s ya existentes en `EXTRA FX` más futuras emulaciones de eco de cinta) **sin clonar** los delays existentes en el registro DSP.
- **Línea independiente futura Geloso (`TAPE` / `WIRES` / `AMP`)**: puede comercializarse como packs nuevos (`standalone` o `addon`) reutilizando `fx:geloso-g257-tape` y `fx:geloso-g257-tube-amp` como referencias canónicas o incorporando nuevos `canonicalId`s.
- **Nuevos procesadores externos instalables**: siguen entrando por `InstallableEffectRegistry` (Nivel 3) y se exponen en Capa 2 mediante `kind: 'level3-external'`, reutilizando la validación de `apiVersion`, dependencias, conflictos y fallback no destructivo.

---

## 10. Riesgos, limitaciones y decisiones pendientes

### Decisiones abiertas (requieren aprobación del usuario antes de implementar)

1. **Curaduría de `EXTRA FX ROM`:** qué subconjunto exacto de los 57 efectos activos (y qué relación con los 10/8 efectos baseline de `RomCatalog.ts` y `case-reel-tape`) integrará `pack:extra-fx-rom`.
2. **Reconciliación oficial de `C.A.S.E. BASE`:** actualizar `pkg:case-base` en `MasterProductCatalog.ts` para que refleje la definición real establecida (intercambio compatible + `EXTRA FX` + `EXTRA TAPES`) y precisar qué ROMs/modelos incluye `BASE`.
3. **Resolución de `boss-dm2` y `boss-rv3` en baseline (Discrepancia D2):** confirmar si el baseline oficial de ROMs con AUX sigue siendo **10** (como en `RomCatalog.ts`) o **8** (como en `BASE_COMMON_CORE_FX` de `MasterProductCatalog.ts`).
4. **Ubicación comercial definitiva de `case-reel-tape` (resuelta):** incluido en **`C.A.S.E. BASE`** (`pkg:case-base`, donde `C.A.S.E. EMPTY` es solo alias histórico), **`C.A.S.E. FULL FULL`** (`pkg:case-full-full`) y combos comerciales de tres máquinas (`three-machine-combo`); **excluido** de todos los paquetes `standalone-model`. Se mantiene una única entrada `fx:case-reel-tape` compartida sin duplicación (`pkg:extra-fx` conserva **55** ítems disponibles). Ver [`docs/CASE_REEL_TAPE_MACHINES_COMMERCIAL_AND_ROUTING_INTEGRATION.md`](./CASE_REEL_TAPE_MACHINES_COMMERCIAL_AND_ROUTING_INTEGRATION.md).
5. **Política de sesiones con efectos bloqueados por edición (`entitlement-locked`):** definir el comportamiento de UI (aviso no bloqueante, bypass preservando parámetros, y si se permite escuchar en demo o solo bypass silencioso/directo).
6. **Extensión de `pkg:bundle-*` de 3 modelos:** confirmar regla de intercambio PRE/EQ entre modelos poseídos (habilitar solo los pares de modelos que el usuario tenga activos).
7. **Deuda técnica menor en `dispose()` (Discrepancia D6):** decidir si se amplía la limpieza explícita de referencias internas de `UniversalDspProcessorInstance.dispose()` en la misma etapa de implementación.

### Riesgos identificados y mitigación

- **Duplicación silenciosa en catálogos:** mitigada mediante chequeo automático de unicidad de `canonicalId` y `runtimeTypeId`, más auditoría de `implementationRef`.
- **Pérdida de parámetros en sesiones antiguas o entre ediciones:** mitigada manteniendo el comportamiento no destructivo de `resolveSessionEffectSlots()` (`bypass` + `params` intactos) y preservando los 16 IDs legacy ocultos.
- **Confusión entre `legacy-hidden` y efectos activos en UI:** mitigada manteniendo la separación explícita por `visibility` en Capa 1 y evitando que los legacy aparezcan como nuevas inserciones.
- **Cargas innecesarias de memoria/CPU al crecer el catálogo:** mitigada porque el catálogo/manifiesto es solo metadata y `UniversalRoutingEngine` instancia DSP de forma estrictamente perezosa.
- **Importación parcial del registro (Discrepancia D7):** mitigada invocando explícitamente `ensureBuiltinUniversalProcessorsRegistered()` desde cualquier resolutor o test de arquitectura.

---

## 11. Plan de validación y pruebas (no ejecutado en esta etapa de diseño)

> **Nota de honestidad:** Los siguientes checks son el **plan de pruebas propuesto** para cuando se implemente la arquitectura. **No se ejecutaron pruebas de navegador, AudioWorklet, hardware ni Vitest** durante esta auditoría de solo lectura (además, `vitest` no está instalado en `package.json`).

1. **Unicidad de IDs canónicos:** verificar 0 colisiones de `canonicalId` y `runtimeTypeId` entre los 57 activos, 16 legacy y 3 nativos.
2. **Integridad de referencias de packs:** todo `contentId` listado en cualquier `ContentPackManifest` debe resolver a una entrada existente en Capa 1 (salvo `status: 'reserved-future'`).
3. **Deduplicación en unión de paquetes:** simular `standalone + EXTRA FX`, `bundle de 3 modelos + EXTRA FX` y `C.A.S.E. FULL FULL` verificando 0 entradas duplicadas en el catálogo resuelto y `grantedByPackIds` correcto.
4. **Invariancia DSP:** comparar que `DspProcessorRegistry` conserva exactamente 1 factory por `runtimeTypeId` independientemente de cuántos packs lo referencien.
5. **Compatibilidad física por ROM:** validar con `validateEffectConnectionForRom()` las 8 ROMs (`fostex-x15` y `cutec-mr402` deben rechazar `aux-send`/`fx-return` incluso con `EXTRA FX` activo; `tascam-246` debe admitir `aux-send 1` y `2`).
6. **Aislamiento multi-instancia:** instanciar 2 slots del mismo efecto (p. ej. `boss-dm2`, `geloso-g257-tape`, `case-reel-tape`) con distintos parámetros y comprobar estado/buffers/semilla independientes.
7. **Carga perezosa y liberación:** confirmar 0 subprocesadores pesados asignados en `bypass` (`isSubprocessorAllocated === false`), asignación al activar y liberación al pasar a `bypass`.
8. **Preservación de cola (`idleGrace`):** comprobar que los 29 tipos en `PASSIVE_TAIL_TYPES` mantienen la ventana de `5.0 s` antes de idle-gating y que `case-reel-tape` / `geloso-g257-tape` respetan `isNoiseFloorSilent()`.
9. **Reconciliación no destructiva de sesiones:** cargar una sesión con un efecto `uninstalled-missing` y otro `entitlement-locked`, verificando fallback a `bypass` y preservación exacta de `processorType` y `params` al guardar/reabrir.
10. **Compatibilidad legacy (16 efectos ocultos):** abrir una sesión con IDs legacy (`bbd-delay`, `spring-reverb`, `mono-chorus`, `tube-overdrive`, etc.), verificar que procesan correctamente pero siguen ocultos en menús de inserción nuevos.
11. **Separación Geloso Etapa 7:** verificar que `verifyGelosoSeparationFromRoms()` y `verifyGelosoIndependenceFromLevel3AndStage6()` siguen devolviendo `ok: true`.
12. **Pruebas de integración en runtime real (requieren entorno navegador/AudioWorklet):** verificar PDC tras cambio de oversampling, automatización de bypass y consumo de CPU/memoria en sesiones con múltiples modelos y efectos activos.
