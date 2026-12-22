param(
  [string]$RepoRoot = (Get-Location).Path
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = (Resolve-Path $RepoRoot).Path
Set-Location $RepoRoot

$ReportPath = Join-Path $RepoRoot 'TEAC144_ASIO_REPORTE_WINDOWS.txt'
$Lines = New-Object System.Collections.Generic.List[string]

function Log-Line {
  param([string]$Text = '', [string]$Color = 'Gray')
  Write-Host $Text -ForegroundColor $Color
  $Lines.Add($Text) | Out-Null
}

function Save-Report {
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($ReportPath, $Lines, $utf8NoBom)
}

function Refresh-SessionPath {
  $machinePath = [System.Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [System.Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = "$machinePath;$userPath"
}

function Has-Command {
  param([string]$Name)
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

function Test-AsioSdkDir {
  param([string]$Candidate)
  if ([string]::IsNullOrWhiteSpace($Candidate)) { return $false }
  if (-not (Test-Path -Path $Candidate -PathType Container)) { return $false }
  $h1 = Join-Path $Candidate 'common\asio.h'
  $h2 = Join-Path $Candidate 'common\iasiodrv.h'
  $h3 = Join-Path $Candidate 'host\asiosys.h'
  return (Test-Path $h1) -and (Test-Path $h2) -and (Test-Path $h3)
}

function Find-AsioSdk {
  if (Test-AsioSdkDir $env:ASIO_SDK_DIR) {
    return (Resolve-Path $env:ASIO_SDK_DIR).Path
  }

  $staticBases = @(
    $RepoRoot,
    (Join-Path $RepoRoot 'native\asio'),
    'C:\SDKs',
    'C:\',
    'C:\dev',
    'C:\Program Files\Steinberg',
    (Join-Path $env:USERPROFILE 'Downloads'),
    (Join-Path $env:USERPROFILE 'Desktop'),
    (Join-Path $env:USERPROFILE 'Documents')
  )

  foreach ($base in $staticBases) {
    if (-not (Test-Path $base)) { continue }
    if (Test-AsioSdkDir $base) {
      return (Resolve-Path $base).Path
    }
    $dirs = Get-ChildItem -Path $base -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -match 'asio' }
    foreach ($dir in $dirs) {
      if (Test-AsioSdkDir $dir.FullName) {
        return $dir.FullName
      }
      # Revisar un subnivel extra (comun al descomprimir ZIPs de Steinberg)
      $subDirs = Get-ChildItem -Path $dir.FullName -Directory -ErrorAction SilentlyContinue
      foreach ($sub in $subDirs) {
        if (Test-AsioSdkDir $sub.FullName) {
          return $sub.FullName
        }
      }
    }
  }
  return $null
}

function Find-VsBuildToolsCpp {
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  if (-not (Test-Path $vswhere)) { return $null }
  $found = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
  if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($found)) {
    return $found.Trim()
  }
  return $null
}

function Install-WithWinget {
  param(
    [string]$Label,
    [string]$WingetId,
    [string]$ExtraArgs = ''
  )
  if (-not (Has-Command 'winget')) {
    Log-Line "  [AVISO] winget no esta disponible en este equipo para instalar $Label automaticamente." 'Yellow'
    return $false
  }
  Log-Line "  Instalando $Label automaticamente con winget..." 'Cyan'
  $argList = "install --id $WingetId -e --accept-source-agreements --accept-package-agreements $ExtraArgs"
  $proc = Start-Process -FilePath 'winget' -ArgumentList $argList -Wait -PassThru -NoNewWindow
  Refresh-SessionPath
  return ($proc.ExitCode -eq 0)
}

try {
  Log-Line '============================================================' 'Cyan'
  Log-Line ' TEAC 144 AUTONOMO - PREPARACION AUTOMATICA ASIO WINDOWS x64' 'Cyan'
  Log-Line '============================================================' 'Cyan'
  Log-Line "Fecha: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
  Log-Line "Carpeta del proyecto: $RepoRoot"
  Log-Line ''

  # 1. Sistema operativo y arquitectura
  Log-Line '[1/7] Comprobando Windows y arquitectura x64...' 'White'
  $isWin = $env:OS -eq 'Windows_NT'
  $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  $isX64 = [Environment]::Is64BitOperatingSystem -and ($arch -eq 'AMD64')
  if (-not $isWin -or -not $isX64) {
    Log-Line "  [ERROR] Este asistente requiere Windows x64 (detectado: OS=$env:OS, ARCH=$arch)." 'Red'
    Save-Report
    exit 1
  }
  Log-Line "  [OK] Windows x64 detectado ($arch)." 'Green'

  # 2. Node.js
  Log-Line ''
  Log-Line '[2/7] Comprobando Node.js...' 'White'
  $nodeOk = $false
  if (Has-Command 'node') {
    $nodeVer = (& node -v).Trim()
    $nodeMajor = [int](($nodeVer.TrimStart('v').Split('.'))[0])
    $nodeArch = (& node -p "process.arch").Trim()
    if ($nodeMajor -ge 20 -and $nodeArch -eq 'x64') {
      $nodeOk = $true
      Log-Line "  [OK] Node.js $nodeVer ($nodeArch)." 'Green'
    } else {
      Log-Line "  [AVISO] Node.js actual es $nodeVer ($nodeArch); se recomienda Node.js 22 LTS x64." 'Yellow'
    }
  }
  if (-not $nodeOk) {
    if (Install-WithWinget -Label 'Node.js LTS x64' -WingetId 'OpenJS.NodeJS.LTS' -ExtraArgs '--architecture x64') {
      if (Has-Command 'node') {
        $nodeVer = (& node -v).Trim()
        Log-Line "  [OK] Node.js instalado: $nodeVer." 'Green'
        $nodeOk = $true
      }
    }
    if (-not $nodeOk) {
      Log-Line '  [ERROR] No se pudo instalar Node.js x64 automaticamente. Instala Node.js 22 LTS x64 desde https://nodejs.org y volve a ejecutar este archivo.' 'Red'
      Save-Report
      exit 1
    }
  }

  # 3. Python 3 (requerido por node-gyp)
  Log-Line ''
  Log-Line '[3/7] Comprobando Python 3 (para compilar el modulo nativo)...' 'White'
  $pyCmd = $null
  if (Has-Command 'python') {
    $pyOut = & python --version 2>&1
    if ($LASTEXITCODE -eq 0 -and "$pyOut" -match 'Python 3\.') { $pyCmd = 'python' }
  }
  if (-not $pyCmd -and (Has-Command 'py')) {
    $pyOut = & py -3 --version 2>&1
    if ($LASTEXITCODE -eq 0 -and "$pyOut" -match 'Python 3\.') { $pyCmd = 'py -3' }
  }
  if (-not $pyCmd) {
    if (Install-WithWinget -Label 'Python 3.12' -WingetId 'Python.Python.3.12') {
      if (Has-Command 'python') { $pyCmd = 'python' }
      elseif (Has-Command 'py') { $pyCmd = 'py -3' }
    }
  }
  if (-not $pyCmd) {
    Log-Line '  [ERROR] No se encontro Python 3 ni se pudo instalar automaticamente. Instala Python 3 desde Microsoft Store o https://python.org y volve a ejecutar este archivo.' 'Red'
    Save-Report
    exit 1
  }
  Log-Line "  [OK] Python 3 disponible ($pyCmd)." 'Green'

  # 4. Visual Studio Build Tools (C++ x64)
  Log-Line ''
  Log-Line '[4/7] Comprobando Visual Studio Build Tools (C++ x64)...' 'White'
  $vsPath = Find-VsBuildToolsCpp
  if (-not $vsPath) {
    Log-Line '  Visual Studio C++ Build Tools no detectado. Se intentara instalar (Windows puede pedir permiso de administrador).' 'Yellow'
    $override = '--override "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
    [void](Install-WithWinget -Label 'Visual Studio 2022 Build Tools (C++)' -WingetId 'Microsoft.VisualStudio.2022.BuildTools' -ExtraArgs $override)
    $vsPath = Find-VsBuildToolsCpp
  }
  if (-not $vsPath) {
    Log-Line '  [ERROR] No se detectaron las herramientas de compilacion C++ x64 de Visual Studio.' 'Red'
    Log-Line '  Accion necesaria: autoriza la instalacion de "Herramientas de compilacion de Visual Studio 2022" con la carga "Desarrollo para el escritorio con C++" y volve a ejecutar este archivo.' 'Yellow'
    Save-Report
    exit 1
  }
  Log-Line "  [OK] Visual Studio C++ x64 encontrado en: $vsPath" 'Green'

  # 5. Dependencias del proyecto y verificacion de Electron 45.8.2
  Log-Line ''
  Log-Line '[5/7] Comprobando dependencias del proyecto y Electron...' 'White'
  $electronPkgPath = Join-Path $RepoRoot 'node_modules\electron\package.json'
  if (-not (Test-Path $electronPkgPath)) {
    if ((Has-Command 'bun') -and (Test-Path (Join-Path $RepoRoot 'bun.lock'))) {
      Log-Line '  Instalando dependencias con bun install --frozen-lockfile...' 'Cyan'
      & bun install --frozen-lockfile
    } elseif (Test-Path (Join-Path $RepoRoot 'package-lock.json')) {
      Log-Line '  Instalando dependencias con npm ci...' 'Cyan'
      & npm ci
    } else {
      Log-Line '  Instalando dependencias con npm install...' 'Cyan'
      & npm install
    }
    if ($LASTEXITCODE -ne 0) {
      Log-Line '  [ERROR] No se pudieron instalar las dependencias del proyecto. Revisa tu conexion a Internet y volve a intentar.' 'Red'
      Save-Report
      exit 1
    }
  }

  $electronVersion = (Get-Content $electronPkgPath -Raw | ConvertFrom-Json).version
  $electronBin = Join-Path $RepoRoot 'node_modules\.bin\electron.cmd'
  $nodeGypJs = Join-Path $RepoRoot 'node_modules\node-gyp\bin\node-gyp.js'
  Log-Line "  [OK] Electron instalado: $electronVersion (esperado: 45.8.2)." 'Green'
  if (-not (Test-Path $nodeGypJs)) {
    Log-Line '  [ERROR] Falta node-gyp dentro de node_modules. Ejecuta el archivo nuevamente tras reinstalar dependencias.' 'Red'
    Save-Report
    exit 1
  }
  Log-Line '  [OK] node-gyp local disponible.' 'Green'

  # 6. Steinberg ASIO SDK (NO se descarga automaticamente por licencia oficial)
  Log-Line ''
  Log-Line '[6/7] Buscando Steinberg ASIO SDK instalado en este equipo...' 'White'
  $sdkDir = Find-AsioSdk
  if (-not $sdkDir) {
    Log-Line '  [FALTA REQUISITO CON LICENCIA] No se encontro el Steinberg ASIO SDK en este equipo.' 'Yellow'
    Log-Line ''
    Log-Line '  Por motivos de licencia, este asistente NO descarga ni redistribuye el SDK de Steinberg.' 'Yellow'
    Log-Line '  Unica accion manual requerida:' 'White'
    Log-Line '    1. Abri https://www.steinberg.net/developers/ en tu navegador.' 'White'
    Log-Line '    2. Acepta la licencia oficial de Steinberg y descarga el ASIO SDK (archivo ZIP).' 'White'
    Log-Line '    3. Descomprimilo en C:\SDKs\asiosdk (o dejalo descomprimido en Descargas).' 'White'
    Log-Line '    4. Volve a hacer doble clic en PREPARAR_TEAC144_ASIO_WINDOWS.bat.' 'White'
    Log-Line ''
    Log-Line '  El resto (compilacion, copia para Electron, prueba de funciones y deteccion de AudioBox GO) se hara solo.' 'Green'
    Log-Line '  Estado actual: ASIO NO ACTIVO (la app usara Web Audio / AudioWorklet hasta completar este paso).' 'Yellow'
    Save-Report
    exit 2
  }
  Log-Line "  [OK] Steinberg ASIO SDK localizado en: $sdkDir" 'Green'

  # Compilar addon nativo Windows x64 + copia a resources/asio + build web/desktop
  Log-Line ''
  Log-Line '[7/7] Compilando addon ASIO Windows x64 y verificando dentro de Electron...' 'White'
  $env:ASIO_SDK_DIR = $sdkDir
  $env:ASIO_REQUIRE_SDK = '1'
  $env:ASIO_TARGET_ELECTRON = '1'

  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $buildOut = & npm run build:asio 2>&1
    $buildExit = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
  foreach ($line in $buildOut) { Log-Line "  $line" }
  if ($buildExit -ne 0) {
    Log-Line '  [ERROR] Fallo la compilacion de teac144_asio.node. Revisa el informe TEAC144_ASIO_REPORTE_WINDOWS.txt.' 'Red'
    Save-Report
    exit 1
  }

  $builtNode = Join-Path $RepoRoot 'native\asio\build\Release\teac144_asio.node'
  $destDir = Join-Path $RepoRoot 'resources\asio'
  $destNode = Join-Path $destDir 'teac144_asio.node'
  if (-not (Test-Path $builtNode)) {
    Log-Line "  [ERROR] No se genero el archivo esperado: $builtNode" 'Red'
    Save-Report
    exit 1
  }
  New-Item -ItemType Directory -Path $destDir -Force | Out-Null
  Copy-Item -Path $builtNode -Destination $destNode -Force

  $hashSrc = (Get-FileHash -Path $builtNode -Algorithm SHA256).Hash.ToLowerInvariant()
  $hashDst = (Get-FileHash -Path $destNode -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hashSrc -ne $hashDst) {
    Log-Line '  [ERROR] La copia del addon a resources\asio\teac144_asio.node no coincide con el binario compilado.' 'Red'
    Save-Report
    exit 1
  }
  Log-Line "  [OK] Addon compilado y copiado a resources\asio\teac144_asio.node (SHA-256: $hashSrc)." 'Green'

  Log-Line '  Compilando aplicacion web y worker DSP (sin reconstruir instaladores .exe)...' 'Cyan'
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $appOut = & npm run build:app 2>&1
    $appExit = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
  foreach ($line in $appOut) { Log-Line "  $line" }
  if ($appExit -ne 0) {
    Log-Line '  [ERROR] Fallo npm run build:app.' 'Red'
    Save-Report
    exit 1
  }
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $checkOut = & npm run check:desktop 2>&1
    $checkExit = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
  }
  foreach ($line in $checkOut) { Log-Line "  $line" }
  if ($checkExit -ne 0) {
    Log-Line '  [ERROR] Fallo npm run check:desktop.' 'Red'
    Save-Report
    exit 1
  }

  Log-Line '  Verificando carga del addon, las 15 funciones y drivers ASIO dentro de Electron...' 'Cyan'
  $verifyScript = Join-Path $RepoRoot 'native\asio\scripts\verify-asio-runtime.mjs'
  $env:ELECTRON_RUN_AS_NODE = '1'
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    if (Test-Path $electronBin) {
      $verifyOut = & $electronBin $verifyScript --probe-stream 2>&1
    } else {
      $verifyOut = & node $verifyScript --probe-stream 2>&1
    }
    $verifyExit = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevEap
    Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  }

  foreach ($line in $verifyOut) {
    Log-Line "  $line"
  }

  Log-Line ''
  if ($verifyExit -eq 0) {
    Log-Line '[COMPLETADO] Preparacion y verificacion ASIO finalizadas. Podes revisar TEAC144_ASIO_REPORTE_WINDOWS.txt.' 'Green'
    Save-Report
    exit 0
  } else {
    Log-Line '[ATENCION] La verificacion reporto un problema pendiente. Revisa TEAC144_ASIO_REPORTE_WINDOWS.txt.' 'Yellow'
    Save-Report
    exit 1
  }
} catch {
  Log-Line ''
  Log-Line "[ERROR] $($_.Exception.Message)" 'Red'
  Log-Line 'Si necesitas ayuda, envia el archivo TEAC144_ASIO_REPORTE_WINDOWS.txt.' 'Yellow'
  Save-Report
  exit 1
}
