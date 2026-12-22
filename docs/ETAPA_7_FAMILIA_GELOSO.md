# C.A.S.E. — ETAPA 7: FAMILIA GELOSO
## Organización arquitectónica, segmentación comercial y preparación para futuras expansiones

Este documento registra el resultado técnico de la **ETAPA 7** del plan maestro de segmentación arquitectónica de C.A.S.E. (*Classic Analog Studio Emulator*).

---

## 1. Estado del plan maestro

1. Auditoría integral de C.A.S.E. — COMPLETADA.
2. Núcleo compartido — COMPLETADA.
3. Contrato de automatización — COMPLETADA.
4. ROMs (8 máquinas iniciales) — COMPLETADA.
5. Componentes intercambiables (PRE / EQ) — COMPLETADA.
6. Módulos universales — COMPLETADA.
7. **Familia Geloso — COMPLETADA (este documento).**
8. Biblioteca ampliada de cintas y cassettes — PENDIENTE.
9. Validación integral — PENDIENTE.

Las etapas 1 a 6 permanecen intactas.

---

## 2. Inventario oficial exacto (solo los dos efectos existentes)

En esta etapa no se crean nuevos productos ni efectos Geloso. Existen exclusivamente:

| ID técnico (`type`) | Nombre oficial definitivo | Familia | Distribución comercial | Latencia nominal (`48 kHz` / `4× OS`) | Controles conservados |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `geloso-g257-tube-amp` | **`GELOSO G-257 TUBE AMP MOD`** | `geloso` | `case-full` | `33` muestras | `circuit` (G-257 Original / Champ Mod), `gain`, `tone`, `master`, `outputSystem` (Original 5", Jensen P8R 4 Ω, Celestion Blue 8 Ω, G12M Greenback 8 Ω, LINE), `outputLevelDb`, `mix` |
| `geloso-g257-tape` | **`GELOSO G-257 TAPE (1962-1964)`** | `geloso` | `case-full` | `177` muestras | `recordLevelDb`, `playbackLevelDb`, `noise`, `wowFlutter`, `mix` |

### Corrección puntual de denominación literal detectada

- En `src/dsp/effects/UniversalProcessorDescriptors.ts` el campo `name` de `geloso-g257-tape` utilizaba guion semirraya Unicode (`–`, U+2013: `GELOSO G-257 TAPE (1962–1964)`).
- Se normalizó al nombre oficial literal con guion estándar ASCII (`-`, U+002D): **`GELOSO G-257 TAPE (1962-1964)`**.
- El encabezado de comentario de `src/dsp/effects/GelosoG257TapeProcessor.ts` también se alineó a `GELOSO G-257 TAPE (1962-1964)`.
- No se modificó el sonido, los parámetros, los controles ni la física DSP de ninguno de los dos efectos.

---

## 3. Pertenencia comercial vs. arquitectura técnica de ejecución

### Separación explícita (`EffectCommercialDistribution`)

En `src/dsp/effects/ProcessorRegistry.ts` se incorporó el tipo opcional `EffectCommercialDistribution`:

```ts
export type EffectCommercialDistribution =
  | 'case-full'
  | 'rom-bundle'
  | 'installable-addon';
```

y los metadatos opcionales `commercialDistribution` y `productFamily` en `UniversalProcessorDescriptor` (retrocompatibles y sin alterar el resto de descriptores).

En `src/dsp/effects/GelosoFamilyManifest.ts` se definió el manifiesto oficial congelado `GELOSO_FAMILY_MANIFEST` para ambos efectos con:

- `productFamily: 'geloso'`
- `commercialDistribution: 'case-full'` (pertenecen a C.A.S.E. completo)
- `includedInIndividualRoms: false`
- `dependsOnRomSelection: false`
- `requiresLevel3InstallablePackage: false`
- `isPreOrEqComponent: false`
- `isUniversalModuleStage6: false`
- `multiInstanceSupported: true`
- `independentFromPeerEffects: true`
- `executionPolicy: 'lazy-on-demand'`

### Relación con la arquitectura de efectos de 3 niveles

1. **Nivel 1 (efectos comunes incluidos en cada ROM):** ninguna de las 8 ROMs (`teac-144`, `tascam-244`, `tascam-246`, `fostex-250`, `fostex-x15`, `yamaha-mt44`, `clarion-5500`, `cutec-mr402`) incluye `geloso-g257-tube-amp` ni `geloso-g257-tape` en `commonEffects.baselineEffectTypes`, `preamp`, `equalizer` ni `heads`.
2. **Nivel 2 (múltiples instancias independientes):** ambos efectos admiten múltiples instancias simultáneas con parámetros y semillas/estados independientes en `UniversalRoutingEngine` (inserts mono de canal, envíos/retornos y bus Master estéreo).
3. **Nivel 3 (efectos adicionales instalables opcionales):** ninguno de los dos efectos está registrado en `defaultInstallableEffectRegistry`; no fueron degradados ni convertidos en complementos instalables opcionales.

La disponibilidad comercial en C.A.S.E. completo **no** implica carga ni ejecución permanente en memoria ni en CPU.

---

## 4. Independencia y ciclo de vida de recursos

- **Independencia mutua:** `GelosoG257TubeAmpProcessor.ts` y `GelosoG257TapeProcessor.ts` no se importan entre sí, no comparten estado mutable ni dependen del registro del otro efecto.
- **Carga bajo demanda:** `UniversalDspProcessorInstance` mantiene `gelosoG257 = null` y `gelosoTubeAmp = null` hasta que un slot activo y no en bypass solicita exactamente ese `processorType`.
- **Liberación determinista:**
  - Al cambiar el `processorType` de una instancia hacia otro procesador, se libera (`null`) el subprocesador Geloso anterior.
  - Al alternar `bypass` sin cambiar de tipo, se preserva la instancia para evitar chasquidos y reasignaciones durante automatización de bypass en vivo.
  - Se agregó el hook opcional `dispose?(): void` en `DspProcessorInstance`, implementado en `UniversalDspProcessorInstance` e invocado por `UniversalRoutingEngine` inmediatamente antes de eliminar o reemplazar entradas de `processorPool`.
- **Sin `AudioContext` adicionales:** ambos procesadores operan exclusivamente sobre el motor de audio compartido (`AudioEngine` / `WorkletProcessorCore` / render offline).
- **Auditoría de inactividad:** `GELOSO G-257 TAPE (1962-1964)` conserva `canIdleGate()` (despierto con ruido activo, apto para idle-gate con `noise = 0`), y `GELOSO G-257 TUBE AMP MOD` mantiene su clasificación existente en `PASSIVE_ZERO_MEM_TYPES`.

---

## 5. Preparación para la futura línea `TAPE / WIRES / AMP` (NO implementada)

En esta etapa **no** se ha desarrollado la línea `TAPE / WIRES / AMP` ni se han creado catálogos ficticios, grabadores de alambre ni nuevos procesadores.

Las decisiones tomadas evitan acoplamientos rígidos para una evolución futura:

1. **Separación entre propiedad comercial y motor técnico:** la incorporación de `EffectCommercialDistribution` (`'case-full' | 'rom-bundle' | 'installable-addon'`) permite que futuros productos se asignen a C.A.S.E. completo, a una ROM específica o a un paquete instalable sin modificar `AudioEngine`, `UniversalRoutingEngine`, `CaseAutomation` ni `RomCatalog`.
2. **Identidad por familia sin suponer arquitectura uniforme:** el uso de `productFamily` opcional no asume que todo producto futuro de la línea `TAPE / WIRES / AMP` deba ser un efecto de inserción ni compartir arquitectura interna con `geloso-g257-tube-amp` o `geloso-g257-tape`.
3. **Núcleo compartido intacto:** las futuras familias podrán reutilizar selectivamente el contrato de automatización, la persistencia portátil, el oversampling/PDC y el motor de enrutamiento existentes sin duplicar motores ni registros.

---

## 6. Clasificación de evidencia

- **Inventario exacto (2 efectos Geloso), nombres oficiales literales, separación de las 8 ROMs, independencia entre efectos, carga selectiva/liberación determinista, persistencia, recuperación ante indisponibilidad, automatización, `WorkletProcessorCore` y mixdown offline:** `VERIFICADO` mediante pruebas automatizadas (`src/tests/machines/Stage7GelosoFamilyArchitecture.test.ts` + suites DSP y Etapas 4–6).
- **Parámetros físicos / calibración histórica de hardware real (OT 257/2, parlante original ~5", barridos B-H de cinta 1962-1964):** permanecen documentados con sus etiquetas previas `APROXIMACIÓN` / `PENDIENTE` dentro de cada procesador DSP sin modificaciones.
- **Línea futura `TAPE / WIRES / AMP`:** `PENDIENTE` (fuera de alcance en Etapa 7).
- **Nuevos grabadores/efectos Geloso (p. ej. Geloso Wire, app independiente Geloso Tape):** `NO APLICABLE` (prohibidos en Etapa 7).
