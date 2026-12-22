# C.A.S.E. — ETAPA 8: BIBLIOTECA AMPLIADA DE COMPACT CASSETTE

Estado: **IMPLEMENTADA Y VERIFICADA**  
Ámbito: Exclusivamente soporte **Compact Cassette** (3,81 mm / 1/8″). Sin cintas de carrete abierto, sin cartucho propietario Akai MK20 ½″ y sin efectos de la familia Geloso.

---

## 1. Inventario de perfiles incorporados (20 perfiles)

### Type II — High Bias / CrO₂ / Ferricobalt (70 µs) — 10 perfiles
| ID | Fabricante | Modelo | Generación / Período | DSP base | Estado |
|---|---|---|---|---|---|
| `tdk-sa` | TDK | SA | 1979–1982 · 2ª gen clásica | `tdk-sa` | `APPROXIMATION` |
| `tdk-sa-x` | TDK | SA-X | 1980–1985 · doble capa | `maxell-udxl-ii` (+0,6 dB / +0,04 bias) | `APPROXIMATION` |
| `maxell-udxl-ii` | Maxell | UDXL-II | 1976–1980 · 1ª gen Epitaxial | `maxell-udxl-ii` | `APPROXIMATION` |
| `maxell-xl-ii` | Maxell | XL-II | 1980–1985 · 1ª revisión | `maxell-xlii` | `PENDING` |
| `maxell-xl-iis` | Maxell | XL-IIS | 1982–1986 · alta densidad | `maxell-udxl-ii` (+0,7 dB / +0,05 bias) | `APPROXIMATION` |
| `ampex-grand-master-ii` | Ampex | Grand Master II | 1978–1983 | `ampex-grand-master-ii` | `APPROXIMATION` |
| `scotch-master-ii` | 3M / Scotch | Master II | 1977–1982 | `scotch-master-ii` | `APPROXIMATION` |
| `basf-chrome-super-ii` | BASF | Chrome Super II | 1980–1985 · CrO₂ puro | `tdk-sa` (−0,9 dB / −0,05 bias) | `APPROXIMATION` |
| `fuji-fr-ii` | Fuji | FR-II | 1982–1986 · Beridox | `maxell-udxl-ii` (−0,2 dB / −0,01 bias) | `APPROXIMATION` |
| `denon-hd6` | Denon | HD6 | 1984–1988 | `tdk-sa` | `PENDING` |

### Type I — Normal Bias / Ferric (120 µs) — 5 perfiles
- `tdk-d`, `tdk-ad`, `maxell-ul-ur`, `sony-chf`, `sony-hf-s` (`APPROXIMATION`).

### Type III — Ferrochrome (70 µs) — 2 perfiles
- `sony-fecr`, `basf-ferrochrom` (`PENDING` — compatibilidad no confirmada en los 8 Portastudios).

### Type IV — Metal Particle (70 µs) — 3 perfiles
- `tdk-ma`, `tdk-ma-r`, `maxell-mx` (`APPROXIMATION` — **incompatibles** con bias/borrado fijo Type II de las 8 ROMs).

Excluidos explícitamente: `akai-mk20-oxide` (cartucho propietario ½″), `geloso-g257-tube-amp` y `geloso-g257-tape` (efectos de Etapa 7).

---

## 2. Fuentes documentales consultadas
- *TASCAM 244 Portastudio Owner’s Manual* (1982): Type II 70 µs fijo; referencia TDK SA y Maxell UDXL-II (C-30/C-45/C-60; evitar C-120).
- *TASCAM 246 Portastudio Owner’s Manual* (1985): Type II 70 µs fijo; TDK SA / SA-X y Maxell XL-II (C-60; evitar C-120).
- *TEAC Model 144 Portastudio Owner’s Manual* (1979): formulación genérica CrO₂ / High Bias Type II (70 µs); evitar C-90/C-120.
- *Fostex 250 Documentation & Manual* (1982): gamma-férrica High Bias Type II (70 µs); TDK SA y Maxell XL-II / UDXL-II.
- *Fostex X-15 Owner’s & Service Manual* (1983): IEC Type II CrO₂ (3180/70 µs, sin selector); TDK SA y Maxell XL-II.
- *Yamaha MT44 Owner’s Manual* (1983): CrO₂ / Type II (70 µs) exclusivo; ≤ C-90 (evitar C-120).
- *Electronics & Music Maker* (Ian Gilby, junio 1983, p. 74): CUTEC MR402 calibrado para High Bias CrO₂ (70 µs), cita TDK SA.
- *Clarion XD-5500 / XA-5500*: manual completo con mención explícita de marca/modelo no disponible públicamente en línea (`PENDING`).
- *IEC 60094* y catálogos históricos (1975–1988).

---

## 3. Selección predeterminada por ROM (Nivel A)
| ROM | Tipo de evidencia | Principal | Alternativas justificadas | Longitud |
|---|---|---|---|---|
| `teac-144` | `manual-generic-formulation` | `tdk-sa` | `maxell-udxl-ii`, `ampex-grand-master-ii`, `scotch-master-ii` | C-46/C-60 (evitar C-90/C-120) |
| `tascam-244` | `manual-model` | `tdk-sa` | `maxell-udxl-ii`, `tdk-sa-x`, `scotch-master-ii` | C-30/C-45/C-60 (evitar C-120) |
| `tascam-246` | `manual-model` | `tdk-sa` | `maxell-xl-ii`, `tdk-sa-x`, `maxell-udxl-ii` | C-60 (evitar C-120) |
| `fostex-250` | `manual-model` | `tdk-sa` | `maxell-udxl-ii`, `maxell-xl-ii`, `basf-chrome-super-ii` | C-60/C-90 (evitar C-120) |
| `fostex-x15` | `manual-model` | `tdk-sa` | `maxell-udxl-ii`, `maxell-xl-ii` | C-60/C-90 (evitar C-120) |
| `yamaha-mt44` | `manual-generic-formulation` | `tdk-sa` | `maxell-udxl-ii`, `maxell-xl-ii`, `fuji-fr-ii` | C-60/C-90 (evitar C-120) |
| `clarion-5500` | `pending-manual-evidence` | `tdk-sa` | `maxell-udxl-ii` | C-60/C-90 (evitar C-120; pendiente) |
| `cutec-mr402` | `period-documentation` | `tdk-sa` | `maxell-udxl-ii`, `ampex-grand-master-ii`, `scotch-master-ii` | C-60/C-90 (evitar C-120) |

---

## 4. Arquitectura y extensibilidad
- Archivo central: `src/cassette/CompactCassetteLibrary.ts`.
- Clase `CompactCassetteLibraryRegistry` + singleton `defaultCompactCassetteLibrary`.
- Identificadores abiertos (`string`), fabricantes abiertos y categorías abiertas (`'type-i' | 'type-ii' | 'type-iii' | 'type-iv' | (string & {})`).
- Control de duplicados y soporte de actualización versionada (`allowVersionUpgrade` cuando `profileVersion` es estrictamente mayor).
- Las categorías futuras nuevas no se auto-habilitan en ninguna ROM (`PENDING_VERIFICATION`, `isSelectable: false`).
- Separación total entre identidad del perfil, selección predeterminada de ROM y matriz de compatibilidad.

---

## 5. Matriz de compatibilidad (resumen sobre las 8 ROMs)
- **Type II documentados estándar** (`tdk-sa`, `maxell-udxl-ii`, `ampex-grand-master-ii`, `scotch-master-ii`, `fuji-fr-ii`, `tdk-sa-x`): `COMPATIBLE` en 7 ROMs; `COMPATIBLE_WITH_LIMITATIONS` en `clarion-5500` (manual pendiente).
- **Type II con sensibilidad/bias desplazados** (`basf-chrome-super-ii`, `maxell-xl-iis`): `COMPATIBLE_WITH_LIMITATIONS` (observaciones explícitas de bias/sensibilidad para NR).
- **Type II sin caracterización de banco** (`maxell-xl-ii`, `denon-hd6`): `PENDING_VERIFICATION`.
- **Type I (120 µs)** (`tdk-d`, `tdk-ad`, `maxell-ul-ur`, `sony-chf`, `sony-hf-s`): `COMPATIBLE_WITH_LIMITATIONS` (desajuste 120→70 µs, sobre-polarización, mayor hiss e interacción NR).
- **Type III Ferrochrome** (`sony-fecr`, `basf-ferrochrom`): `PENDING_VERIFICATION` (`isSelectable: false`).
- **Type IV Metal** (`tdk-ma`, `tdk-ma-r`, `maxell-mx`): `NOT_COMPATIBLE` (`isSelectable: false` — sub-polarización severa y borrado incompleto en bias fijo Type II).

---

## 6. Modelado sonoro, persistencia y rendimiento
- **DSP:** se reutiliza íntegramente `MagneticTapeStage` / `TapeCoreKernel` / `WorkletProcessorCore` sin duplicar motores ni crear `AudioContext` adicionales. Los modelos comerciales adicionales aplican `calibrationTrimDb` y `recordedBiasTrim` reales sobre su perfil base en `TAPE_PROFILES`, preservando paridad exacta realtime/offline.
- **Persistencia:** `CassetteState` incorpora `cassetteProfileId?` y `missingCassetteProfileSnapshot?`. Las sesiones anteriores sin `cassetteProfileId` se resuelven por `formulationId` (retrocompatibles). Los perfiles ausentes conservan ID original, parámetros y audio sin sustitución destructiva.
- **Rendimiento:** metadatos congelados, evaluación cacheada en `Map`, UI `CompactCassetteLibraryModal` cargada de forma perezosa (`React.lazy`).

---

## 7. Interfaz y separación de etapas
- Botón compacto `BIBL.` en `CassetteBay244` (solo si se pasa `onOpenCassetteLibrary`) abre `CompactCassetteLibraryModal` diferenciando **Nivel A** (predeterminados de la ROM activa) y **Nivel B** (biblioteca global con filtros por fabricante, formulación, estado de compatibilidad, nivel y búsqueda, más matriz de 8 ROMs y aviso de perfil ausente).
- `ProjectManagerDialog` filtra `akai-mk20-oxide` del selector Compact Cassette.
- Los cabezales de las 8 ROMs permanecen estrictamente fijos e inmutables.
- Las etapas 1 a 7 (`SELECTABLE_TAPE_FORMULATIONS` de longitud 7, valores base de `TAPE_PROFILES`, ROMs, componentes Etapa 5, módulos Etapa 6 y familia Geloso Etapa 7) permanecen intactas.

---

## 8. Limitaciones y pendientes
- Mediciones físicas de laboratorio para `maxell-xl-ii`, `denon-hd6`, `sony-fecr` y `basf-ferrochrom` (`PENDING`).
- Curvas magnéticas de histéresis individuales por submodelo (actualmente modeladas con `calibrationTrimDb` + `biasTrim` sobre perfil base DSP: `APPROXIMATION`).
- Verificación de manual completo de `clarion-5500` sobre marcas/modelos específicos (`PENDING`).
- Etapa 9 (Validación integral) pendiente.
