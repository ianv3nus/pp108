# TEAC 144 — Addon Nativo Windows x64 ASIO

Implementación nativa en C++20 + Node-API v8 para ejecutar el motor DSP existente de **TEAC 144 Autónomo** (`WorkletProcessorCore`) sobre drivers **ASIO** reales en Windows x64 mediante `SharedArrayBuffer` lock-free y un worker DSP dedicado.

## Arquitectura

1. **Hilo Realtime ASIO (C++)** (`src/asio_host_win32.cpp` + `src/sab_pipeline.hpp`):
   - Enumeración de drivers desde `HKLM\SOFTWARE\ASIO` y hosting COM `IASIO` en un hilo STA dedicado (`COINIT_APARTMENTTHREADED`).
   - El callback `bufferSwitch` / `bufferSwitchTimeInfo` ejecuta **exclusivamente** `SabAudioPipeline::processDuplexBlock`:
     - Conversión PCM/Float (`src/asio_sample_convert.hpp`) sin asignaciones dinámicas.
     - Escritura ADC en ring lock-free SPSC (`captureRing`) y lectura DAC desde `renderRing`.
     - Señalización no bloqueante (`SetEvent` en Windows, `eventfd` en Linux).
     - Máquina de estados loopback RT con cero round-trips JS.
     - Métricas lock-free (`avg`, `p95`, `p99`, `max`, `jitter`, `underruns`, `overruns`).
   - **Cero** `malloc`/`new`, **cero** mutexes, **cero** IPC y **cero** llamadas a V8/JS en el callback realtime.
2. **Worker DSP Dedicado** (`desktop/asioDspWorker.ts`):
   - Ejecuta la **única** instancia oficial de `WorkletProcessorCore` (no hay copia simplificada del DSP).
   - Recibe bloques ADC directamente desde el `SharedArrayBuffer` de captura, procesa con el modelo completo (PRE, EQ, Dolby B, cinta, ruido/hiss, cabezales, transporte) y escribe al `SharedArrayBuffer` de salida.
   - Gestiona mensajes de control/estado y sincronización de cinta fuera del callback ASIO.
3. **Electron Main + Preload seguro** (`desktop/asioManager.ts`, `desktop/main.ts`, `desktop/preload.ts`):
   - Mantiene `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
   - Expone `window.__CASE_NATIVE_AUDIO_BRIDGE__` en el renderer compatible con `NativeAudioBridgeContract.ts`.

## Requisitos de licencia y distribución (Steinberg ASIO SDK)

**Este repositorio NO incluye ni redistribuye archivos del Steinberg ASIO SDK.**

Desde octubre de 2025, Steinberg ofrece el **ASIO SDK** bajo un esquema de **licencia dual**:

1. **GNU GPLv3 (Open Source)**:
   - Permite compilar y redistribuir el SDK junto con la aplicación únicamente si la totalidad del proyecto distribuido cumple con los términos de **GPLv3**.
   - El nombre **ASIO** y su logotipo son marcas registradas de Steinberg Media Technologies GmbH y deben respetar sus guías de marca si se utilizan.
2. **Licencia Comercial / Propietaria de Steinberg**:
   - Obligatoria si TEAC 144 se distribuye como software cerrado o no compatible con GPLv3.
   - Requiere firmar el *ASIO SDK License Agreement* con Steinberg Media Technologies GmbH (sin regalías) y respetar las menciones de copyright/marca correspondientes.

Ver información oficial en: [Steinberg Developer Portal](https://www.steinberg.net/developers/).

## Requisitos para compilar en Windows x64

- **Windows 10/11 x64**
- **Visual Studio 2022 Build Tools** (carga de trabajo *Desktop development with C++*, Windows SDK)
- **Python 3.x** y **node-gyp**
- **Steinberg ASIO SDK** descargado externamente en una carpeta local, por ejemplo `C:\SDKs\asiosdk_2.3.x`, con los archivos:
  - `common/asio.h`
  - `common/iasiodrv.h`
  - `host/asiosys.h`

### Compilación

```powershell
$env:ASIO_SDK_DIR="C:\SDKs\asiosdk_2.3.x"
npm run build:asio
```

Salida esperada: `native/asio/build/Release/teac144_asio.node`.

En Linux/macOS (o Windows sin `ASIO_SDK_DIR`), el script compila el núcleo Node-API/SAB con `asioSdkCompiled: false` y sin drivers simulados, devolviendo un diagnóstico explícito de la dependencia faltante.

### Empaquetado futuro (no reconstruido todavía)

Cuando se genere el release Windows definitivo con el SDK licenciado, incluir `native/asio/build/Release/teac144_asio.node` en `extraResources` (`to: asio/teac144_asio.node`) dentro de `electron-builder.yml`. `desktop/asioManager.ts` ya busca el binario tanto en `process.resourcesPath/asio/teac144_asio.node` (empaquetado) como en `native/asio/build/Release/teac144_asio.node` (desarrollo).
