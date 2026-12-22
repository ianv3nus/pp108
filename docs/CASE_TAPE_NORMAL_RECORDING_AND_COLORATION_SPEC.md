# C.A.S.E. — Especificación de Coloración Normal y Estabilidad de Cintas
**Fecha:** 2026-12-19
**Alcance:** Normalización del comportamiento físico y sonoro de cintas (sin envejecimiento, estiramiento ni desgaste acumulativo automático)
**Referencia previa:** `docs/CASE_TAPE_PHYSICAL_DEGRADATION_AND_STRETCH_AUDIT.md`

---

## 1. Principio Definitivo

**La cinta imprime en el audio las características sonoras inherentes al modelo de grabador, cabezal, transporte y tipo de cinta durante el proceso normal de grabación. Una vez grabado, ese resultado permanece estable durante todas las reproducciones posteriores.**

Una reproducción reproduce el material grabado: no lo altera físicamente, no reduce agudos, no desmagnetiza, no estira la cinta ni incrementa su *wow & flutter* por historial de uso.

El comportamiento normal propio de cada transporte (velocidad nominal, *pitch* cuando existe y *wow & flutter* característico del modelo) permanece operativo en cada reproducción y grabación.

---

## 2. Clasificación de la Infraestructura Existente

| Componente | Clasificación | Decisión aplicada |
| :--- | :--- | :--- |
| `src/dsp/tape/TapeProfiles.ts` y `src/cassette/CompactCassetteLibrary.ts` | **1. Conservar** | Mantiene sensibilidad, MOL, SOL, contorno HF, bias óptimo, EQ (70/120 µs), `thdDriveCoeff`, ruido base y ruido de modulación propios de cada formulación. |
| `src/dsp/tape/MagneticTapeStage.ts` y `src/dsp/tape/Mt44MagneticTapeProcessor.ts` | **1. Conservar** | Conserva intactas las diferencias por modelo, cabezal, formulación, bias, EQ y velocidad. `coercivityRetention` se fija en valor nominal `1.0` desde el motor en tiempo real y offline. |
| `src/engine/TransportEngine.ts` | **1. Conservar** | Mantiene velocidad nominal, doble velocidad, *pitch*, rampas de *capstan*, acoplamiento de cabezal y `wowFlutterPeakDinPercent` intrínseco de cada equipo. |
| `src/machines/ariaR504/AriaR504System.ts` y los 8 modelos ROM registrados (`teac-144`, `fostex-250`, `tascam-244`, `clarion-5500`, `cutec-mr402`, `fostex-x15`, `yamaha-mt44`, `tascam-246`) | **1. Conservar** | Sin cambios de routing, PRE/EQ, cabezales ni identidad de equipo. No se añadieron defectos acumulativos en Aria R504 ni en otros modelos. |
| `src/cassette/Cassette.ts` (`CassetteState`: `magneticState`, `mechanicalState`, `chemicalState`, `shellState`, `defects`, `history`) | **2. Conservar y adaptar** | Esquema persistente intacto para compatibilidad con sesiones y cintas existentes. Se añaden `NORMAL_COERCIVITY_RETENTION = 1.0` y `getActiveMediumAdditionalWowFlutterPercent() => 0`. `computeCassetteAdditionalWowFlutterPercent()` queda marcado `@deprecated` para metadatos/tests heredados. |
| `src/engine/AudioEngine.ts` (bloques de estrés en `FF`/`RW`/`ZERO_RETURN`/`SEARCH_MEMORY`) | **3. Desactivar / 4. Eliminar** | Eliminadas ambas llamadas automáticas a `applyTransportStress()` y eliminados los acumuladores muertos `lastShuttleMeters`, `prevPos` y `deltaMeters` en los callbacks de telemetría y *ScriptProcessor*. |
| `src/engine/AudioEngine.ts` (wiring de perfil hacia kernel, worklet, bounce e importación) | **2. Conservar y adaptar** | Todas las rutas de ejecución usan `NORMAL_COERCIVITY_RETENTION` (`1.0`) y `getActiveMediumAdditionalWowFlutterPercent()` (`0`). Los valores heredados almacenados en sesiones previas dejan de degradar el audio. |
| `src/engine/AudioEngineOfflineMixdownService.ts` | **2. Conservar y adaptar** | Añadida llamada explícita `offTransport.setMediumWowFlutterPercent(getActiveMediumAdditionalWowFlutterPercent())` y uso de `NORMAL_COERCIVITY_RETENTION` (`1.0`) para paridad total tiempo real / offline. |
| `src/ui/dialogs/TechnicalAuditDialog.tsx` (panel de envejecimiento por almacenamiento) | **3. Desactivar** | Los campos de condición siguen visibles en modo sólo lectura; el simulador de paso del tiempo y su botón quedan deshabilitados con aviso explícito de política de coloración normal. |
| `src/cassette/CassetteAging.ts` (`applyStorageAging`, `applyTransportStress`) | **5. Mantener sin activar** | Marcados `@deprecated`. No son invocados automáticamente en operación normal; se preservan sólo para compatibilidad con contratos de API y pruebas heredadas existentes. |
| `src/engine/RecordingEngine.ts` (`cumulativeWritePasses`, `cumulativeErasePasses`) | **5. Mantener sin activar (sin efecto DSP)** | Contadores informativos inertes; no alimentan ningún cálculo DSP ni alteran audio, velocidad o respuesta HF. |
| `chemicalState.binderIntegrity` | **5. Mantener sin activar (sólo lectura/persistencia)** | No participa del DSP ni se degrada automáticamente; se preserva en el esquema para lectura sin migración destructiva de sesiones existentes. |

---

## 3. Fenómenos Acumulativos Excluidos

En operación normal de C.A.S.E. están excluidos:

- Envejecimiento de cinta por tiempo o por número de reproducciones.
- Estiramiento longitudinal progresivo o alteración de `totalLengthMeters` / `durationMinutes`.
- Desgaste magnético acumulativo o pérdida progresiva de coercividad/remancencia por uso.
- Desmagnetización automática de cinta o de cabezales.
- Pérdida progresiva de agudos por reproducción.
- Deterioro mecánico acumulativo por `FF`, `RW`, `ZERO_RETURN` o `SEARCH_MEMORY`.
- Incremento progresivo de *wow & flutter* debido a fricción, anomalías o ciclos de uso.
- Deterioro automático de `binderIntegrity` por historial de uso.
- Generación automática de defectos `TapeDefect[]` por anomalías de tensión.

---

## 4. Tratamiento de Puntos Concretos Auditados

- **`coercivityRetention`:** La respuesta magnética inherente (sensibilidad, MOL, SOL, compresión, contorno HF, ruido y bias) proviene íntegramente de `TAPE_PROFILES`. `magneticState.coercivityRetention` representa retención por desgaste/envejecimiento; en tiempo real, `AudioWorklet`, *bounce*, importación y mixdown offline se envía `NORMAL_COERCIVITY_RETENTION = 1.0`. El campo persiste en `CassetteState` para lectura compatible de cintas heredadas.
- **`binderIntegrity`:** Sin efecto DSP; preservado únicamente para compatibilidad de lectura/persistencia en sesiones anteriores.
- **`TapeDefect[]` y `AriaR504System`:** No se añadió propagación automática ni generación de defectos acumulativos en `AriaR504System` ni en ningún otro modelo.
- **Wow/flutter tras *shuttle*:** Eliminadas las llamadas a `applyTransportStress()` y las actualizaciones de `mediumWowFlutterPercent` durante `FF`/`RW`/`ZERO_RETURN`/`SEARCH_MEMORY`. El *wow & flutter* intrínseco de cada modelo en `TransportEngine` permanece activo.
- **Mixdown offline:** `AudioEngineOfflineMixdownService.ts` ahora invoca explícitamente `offTransport.setMediumWowFlutterPercent(getActiveMediumAdditionalWowFlutterPercent())` y pasa `NORMAL_COERCIVITY_RETENTION` a `offKernel.setCassetteProfile()` y `offKernel.setSecondaryCassetteProfile()`.

---

## 5. Persistencia y Compatibilidad

- No se realizaron migraciones destructivas ni se eliminaron propiedades de `CassetteState`.
- Las cintas y sesiones existentes cargan con todos sus metadatos históricos intactos (`coercivityRetention`, `binderIntegrity`, `frictionCoefficient`, `cumulativeShuttleMeters`, `cumulativeWritePasses`, `cumulativeErasePasses`, `tensionAnomalies`, `defects`, `history`).
- Ninguno de esos valores históricos de desgaste modifica el procesamiento DSP, la velocidad ni el *wow & flutter* en tiempo real ni en mixdown offline.

---

## 6. Rendimiento y Latencia

- No se añadieron etapas DSP, asignaciones dinámicas en `AudioWorklet` ni escrituras de persistencia en el callback crítico.
- Se eliminó trabajo innecesario por tick de telemetría y por bloque de *fallback* (`prevPos`, `deltaMeters`, `lastShuttleMeters` y las evaluaciones de `applyTransportStress()`).
- No se introduce latencia adicional.

---

## 7. Verificaciones Ejecutadas y Limitaciones

### Comprobaciones estáticas y de compilación
- `grep` en `src/engine/`, `src/dsp/` y `src/machines/`: **0** referencias residuales a `magneticState.coercivityRetention`, `computeCassetteAdditionalWowFlutterPercent` o `applyTransportStress`.
- `compile_applet` (`npm run build`): **OK**.
- `lint_applet` (`tsc --noEmit`): **OK**.

### Verificaciones dinámicas (`npx tsx -e` en Node)
- Diferencia de coloración entre formulaciones `tdk-sa` vs `sony-chf`: `formDiff = 66.9596` (conservada).
- Reproducciones sucesivas bit-idénticas: `MagneticTapeStage` `pbDiff = 0`, `Mt44MagneticTapeChannel` `mtPbDiff = 0`.
- *Wow & flutter* intrínseco operativo en `TransportEngine` (`tascam-244`): variación de velocidad `0.000114 m/s`.
- Mixdown offline (`renderStereoMixdown`, `96000` muestras) cinta limpia vs cinta con desgaste heredado severo (`coercivityRetention=0.25`, `binderIntegrity=0.3`, `frictionCoefficient=2.0`, `tensionAnomalies=10`, `cumulativeShuttleMeters=50000`, `cumulativeWritePasses=999`, `cumulativeErasePasses=999`, `storageYears=40`): `offlineWearMaxDiff = 0` (bit-idéntico).
- Paridad tiempo real (`Tascam244DspKernel`) vs offline (`renderStereoMixdown`): `rtVsOfflineMaxDiff = 0` (bit-idéntico).
- Round-trip portátil de cinta heredada: preservación exacta de `coercivityRetention=0.65`, `binderIntegrity=0.55` y `frictionCoefficient=1.45`.
- Modelos en `MachineRegistry`: 8 equipos verificados (`teac-144`, `fostex-250`, `tascam-244`, `clarion-5500`, `cutec-mr402`, `fostex-x15`, `yamaha-mt44`, `tascam-246`).

### Limitaciones del entorno
- `vitest` no está instalado en el contenedor; no se ejecutaron las suites de `src/tests/` bajo Vitest.
- No se realizó validación auditiva humana ni captura en `AudioWorklet` de navegador real/hardware físico.
