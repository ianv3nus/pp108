#include "asio_host.hpp"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <condition_variable>
#include <cstring>
#include <functional>
#include <mutex>
#include <queue>
#include <sstream>
#include <thread>
#include <vector>

#if defined(TEAC144_HAS_ASIO_SDK) && defined(TEAC144_HAS_CWASIO)
  #error "TEAC144_HAS_ASIO_SDK and TEAC144_HAS_CWASIO are mutually exclusive."
#endif

#if defined(_WIN32) && defined(TEAC144_HAS_ASIO_SDK)

#ifndef WIN32_LEAN_AND_MEAN
  #define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <objbase.h>
#include <avrt.h>

// Official Steinberg ASIO SDK headers supplied externally via ASIO_SDK_DIR.
// Neither Steinberg SDK source files nor headers are bundled in this repository.
#include "asiosys.h"
#include "asio.h"
#include "iasiodrv.h"

namespace teac144::asio {

namespace {

constexpr std::uint32_t kProbeSampleRates[] = {44100, 48000, 88200, 96000, 176400, 192000};

std::string narrowFromWide(const wchar_t* ws) {
  if (!ws || ws[0] == L'\0') return {};
  const int needed = WideCharToMultiByte(CP_UTF8, 0, ws, -1, nullptr, 0, nullptr, nullptr);
  if (needed <= 1) return {};
  std::string out(static_cast<std::size_t>(needed - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, ws, -1, out.data(), needed, nullptr, nullptr);
  return out;
}

std::wstring wideFromUtf8(const std::string& s) {
  if (s.empty()) return {};
  const int needed = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
  if (needed <= 1) return {};
  std::wstring out(static_cast<std::size_t>(needed - 1), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, out.data(), needed);
  return out;
}

std::string detectManufacturerHint(const std::string& text) {
  std::string lower = text;
  std::transform(lower.begin(), lower.end(), lower.begin(),
                 [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
  if (lower.find("presonus") != std::string::npos || lower.find("audiobox") != std::string::npos) return "PreSonus";
  if (lower.find("focusrite") != std::string::npos || lower.find("scarlett") != std::string::npos) return "Focusrite";
  if (lower.find("rme") != std::string::npos) return "RME";
  if (lower.find("motu") != std::string::npos) return "MOTU";
  if (lower.find("steinberg") != std::string::npos || lower.find("yamaha") != std::string::npos) return "Yamaha/Steinberg";
  if (lower.find("behringer") != std::string::npos || lower.find("umc") != std::string::npos) return "Behringer";
  if (lower.find("universal audio") != std::string::npos || lower.find("apollo") != std::string::npos) return "Universal Audio";
  if (lower.find("asio4all") != std::string::npos) return "ASIO4ALL";
  if (lower.find("flexasio") != std::string::npos) return "FlexASIO";
  return "ASIO";
}

struct RegistryAsioEntry {
  std::string keyName;
  std::string description;
  std::string clsidString;
  CLSID clsid{};
};

std::vector<RegistryAsioEntry> scanAsioRegistry() {
  std::vector<RegistryAsioEntry> entries;
  HKEY rootKey = nullptr;
  const REGSAM access = KEY_READ | KEY_WOW64_64KEY;
  if (RegOpenKeyExW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\ASIO", 0, access, &rootKey) != ERROR_SUCCESS) {
    return entries;
  }

  wchar_t subKeyName[256];
  for (DWORD idx = 0;; ++idx) {
    DWORD subLen = 256;
    const LONG rc = RegEnumKeyExW(rootKey, idx, subKeyName, &subLen, nullptr, nullptr, nullptr, nullptr);
    if (rc != ERROR_SUCCESS) break;

    HKEY driverKey = nullptr;
    if (RegOpenKeyExW(rootKey, subKeyName, 0, access, &driverKey) != ERROR_SUCCESS) continue;

    wchar_t clsidBuf[128] = {};
    DWORD clsidSize = sizeof(clsidBuf);
    DWORD type = 0;
    const LONG clsidRc = RegQueryValueExW(driverKey, L"CLSID", nullptr, &type,
                                          reinterpret_cast<LPBYTE>(clsidBuf), &clsidSize);

    wchar_t descBuf[256] = {};
    DWORD descSize = sizeof(descBuf);
    const LONG descRc = RegQueryValueExW(driverKey, L"Description", nullptr, &type,
                                         reinterpret_cast<LPBYTE>(descBuf), &descSize);
    RegCloseKey(driverKey);

    if (clsidRc != ERROR_SUCCESS) continue;
    CLSID clsid{};
    if (CLSIDFromString(clsidBuf, &clsid) != S_OK) continue;

    RegistryAsioEntry entry;
    entry.keyName = narrowFromWide(subKeyName);
    entry.description = (descRc == ERROR_SUCCESS && descBuf[0] != L'\0')
                            ? narrowFromWide(descBuf)
                            : entry.keyName;
    entry.clsidString = narrowFromWide(clsidBuf);
    entry.clsid = clsid;
    entries.push_back(std::move(entry));
  }

  RegCloseKey(rootKey);
  return entries;
}

class Win32AsioHost;
static Win32AsioHost* g_activeWin32AsioHost = nullptr;

class Win32AsioHost final : public IAsioHost {
 public:
  explicit Win32AsioHost(SabAudioPipeline& pipeline) : pipeline_(pipeline) {
    startStaThread();
  }

  ~Win32AsioHost() override {
    dispose();
    stopStaThread();
  }

  bool isBuildPlatformSupported() const noexcept override { return true; }
  bool isAsioSdkCompiled() const noexcept override { return true; }
  std::string getUnavailableReason() const override { return {}; }

  std::vector<AsioDriverDescriptor> enumerateDrivers() override {
    return runOnSta<std::vector<AsioDriverDescriptor>>([this]() {
      std::vector<AsioDriverDescriptor> out;
      const auto regEntries = scanAsioRegistry();
      for (std::size_t i = 0; i < regEntries.size(); ++i) {
        const auto& e = regEntries[i];
        AsioDriverDescriptor desc;
        desc.id = e.clsidString;
        desc.name = e.description;
        desc.driverName = e.keyName;
        desc.manufacturerHint = detectManufacturerHint(e.description + " " + e.keyName);
        desc.isDefault = (i == 0);

        // If this driver is already open, report cached live capabilities without disturbing it
        if (driver_ && activeDeviceId_ == e.clsidString) {
          desc.available = true;
          desc.maxInputChannels = totalInputChannels_;
          desc.maxOutputChannels = totalOutputChannels_;
          desc.supportedSampleRatesHz = activeSampleRates_;
          desc.supportedBufferFrames = activeSupportedBuffers_;
          out.push_back(std::move(desc));
          continue;
        }

        // Probe briefly on STA thread using a temporary COM instance
        IASIO* probe = nullptr;
        const HRESULT hr = CoCreateInstance(e.clsid, nullptr, CLSCTX_INPROC_SERVER, e.clsid,
                                            reinterpret_cast<void**>(&probe));
        if (FAILED(hr) || !probe) {
          desc.available = false;
          desc.unavailableReason = "No se pudo instanciar el driver COM ASIO.";
          out.push_back(std::move(desc));
          continue;
        }

        if (!probe->init(GetDesktopWindow())) {
          char errBuf[128] = {};
          probe->getErrorMessage(errBuf);
          probe->Release();
          desc.available = false;
          desc.unavailableReason = errBuf[0] != '\0'
              ? std::string(errBuf)
              : "Driver ASIO no inicializó (interfaz desconectada o en uso).";
          out.push_back(std::move(desc));
          continue;
        }

        long inCh = 0, outCh = 0;
        if (probe->getChannels(&inCh, &outCh) == ASE_OK) {
          desc.maxInputChannels = static_cast<std::uint32_t>(std::max(0L, inCh));
          desc.maxOutputChannels = static_cast<std::uint32_t>(std::max(0L, outCh));
        }

        long minSize = 0, maxSize = 0, prefSize = 0, gran = 0;
        if (probe->getBufferSize(&minSize, &maxSize, &prefSize, &gran) == ASE_OK) {
          desc.supportedBufferFrames = computeSupportedAsioBufferSizes(minSize, maxSize, prefSize, gran);
        }

        for (std::uint32_t sr : kProbeSampleRates) {
          if (probe->canSampleRate(static_cast<ASIOSampleRate>(sr)) == ASE_OK) {
            desc.supportedSampleRatesHz.push_back(sr);
          }
        }

        desc.available = (desc.maxInputChannels > 0 || desc.maxOutputChannels > 0) &&
                         !desc.supportedBufferFrames.empty();
        if (!desc.available) {
          desc.unavailableReason = "El driver no reportó canales activos ni tamaños de buffer válidos.";
        }
        probe->Release();
        out.push_back(std::move(desc));
      }
      return out;
    });
  }

  AsioOperationResult start(const AsioStartRequest& req) override {
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      lastStartRequest_ = req;
    }
    return runOnSta<AsioOperationResult>([this, req]() {
      return startOnSta(req);
    });
  }

  AsioOperationResult stop() override {
    return runOnSta<AsioOperationResult>([this]() {
      return stopOnSta();
    });
  }

  AsioOperationResult recover() override {
    AsioStartRequest saved;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      saved = lastStartRequest_;
    }
    return runOnSta<AsioOperationResult>([this, saved]() {
      setState("recovering", "");
      stopAndDisposeDriverOnSta();
      pipeline_.incrementRecoveryCount();
      if (saved.deviceId.empty() && activeDeviceId_.empty()) {
        AsioOperationResult res;
        res.ok = false;
        res.error = "No hay ningún driver ASIO previo para recuperar.";
        setState("error", res.error);
        res.status = buildStatusSnapshot();
        return res;
      }
      AsioStartRequest next = saved;
      if (next.deviceId.empty()) next.deviceId = activeDeviceId_;
      return startOnSta(next);
    });
  }

  AsioOperationResult openControlPanel() override {
    return runOnSta<AsioOperationResult>([this]() {
      AsioOperationResult res;
      if (!driver_) {
        res.ok = false;
        res.error = "No hay ningún driver ASIO activo.";
        res.status = buildStatusSnapshot();
        return res;
      }
      const ASIOError rc = driver_->controlPanel();
      res.ok = (rc == ASE_OK || rc == ASE_SUCCESS);
      if (!res.ok) {
        char errBuf[128] = {};
        driver_->getErrorMessage(errBuf);
        res.error = errBuf[0] != '\0' ? std::string(errBuf) : "No se pudo abrir el panel de control ASIO.";
      }
      res.status = buildStatusSnapshot();
      return res;
    });
  }

  bool refreshLatencies() override {
    return runOnSta<bool>([this]() {
      if (!driver_) return false;
      long inLatSamples = 0, outLatSamples = 0;
      if (driver_->getLatencies(&inLatSamples, &outLatSamples) != ASE_OK) return false;
      std::lock_guard<std::mutex> lock(stateMutex_);
      if (!hasActiveCaps_ || activeSampleRateHz_ == 0) return false;
      activeCaps_.hasInputLatency = true;
      activeCaps_.reportedInputLatencyMs = static_cast<double>(inLatSamples) * 1000.0 / activeSampleRateHz_;
      activeCaps_.hasOutputLatency = true;
      activeCaps_.reportedOutputLatencyMs = static_cast<double>(outLatSamples) * 1000.0 / activeSampleRateHz_;
      return true;
    });
  }

  AsioStatusSnapshot getStatus() const override {
    return buildStatusSnapshot();
  }

  bool getCapabilities(AsioCapabilities& out) const override {
    std::lock_guard<std::mutex> lock(stateMutex_);
    if (!hasActiveCaps_) return false;
    out = activeCaps_;
    return true;
  }

  void dispose() override {
    runOnSta<int>([this]() {
      stopAndDisposeDriverOnSta();
      return 0;
    });
  }

  // Called strictly from ASIO driver's realtime thread. Zero alloc, zero lock, zero IPC.
  void onBufferSwitch(long doubleBufferIndex, ASIOBool /*directProcess*/) noexcept {
    const std::size_t idx = (doubleBufferIndex == 0) ? 0 : 1;
    const std::uint32_t frames = activeBufferFrames_;
    const std::uint32_t inCount = activeInputChannels_;
    const std::uint32_t outCount = activeOutputChannels_;

    const void* inPtrs[kMaxIoChannels] = {};
    void* outPtrs[kMaxIoChannels] = {};

    for (std::uint32_t ch = 0; ch < inCount && ch < kMaxIoChannels; ++ch) {
      inPtrs[ch] = rtInputBuffers_[ch][idx];
    }
    for (std::uint32_t ch = 0; ch < outCount && ch < kMaxIoChannels; ++ch) {
      outPtrs[ch] = rtOutputBuffers_[ch][idx];
    }

    pipeline_.processDuplexBlock(
        inPtrs,
        rtInputFormats_,
        inCount,
        outPtrs,
        rtOutputFormats_,
        outCount,
        frames);

    if (usesOutputReady_ && driver_) {
      driver_->outputReady();
    }
  }

  long onAsioMessage(long selector, long value, void* /*message*/, double* /*opt*/) noexcept {
    switch (selector) {
      case kAsioSelectorSupported:
        switch (value) {
          case kAsioEngineVersion:
          case kAsioResetRequest:
          case kAsioBufferSizeChange:
          case kAsioResyncRequest:
          case kAsioLatenciesChanged:
          case kAsioSupportsTimeInfo:
          case kAsioOverload:
            return 1;
          default:
            return 0;
        }
      case kAsioEngineVersion:
        return 2;
      case kAsioResetRequest:
      case kAsioBufferSizeChange:
      case kAsioResyncRequest:
        pipeline_.notifyResetRequested();
        return 1;
      case kAsioLatenciesChanged:
        // Re-read driver-reported latencies without interrupting or resetting the audio stream.
        pipeline_.notifyLatencyRefreshRequested();
        return 1;
      case kAsioOverload:
        pipeline_.incrementDisconnectCount();
        return 1;
      case kAsioSupportsTimeInfo:
        return 1;
      default:
        return 0;
    }
  }

 private:
  static void sBufferSwitch(long doubleBufferIndex, ASIOBool directProcess) {
    if (g_activeWin32AsioHost) {
      g_activeWin32AsioHost->onBufferSwitch(doubleBufferIndex, directProcess);
    }
  }

  static ASIOTime* sBufferSwitchTimeInfo(ASIOTime* params, long doubleBufferIndex, ASIOBool directProcess) {
    if (g_activeWin32AsioHost) {
      g_activeWin32AsioHost->onBufferSwitch(doubleBufferIndex, directProcess);
    }
    return params;
  }

  static void sSampleRateDidChange(ASIOSampleRate /*sRate*/) {
    if (g_activeWin32AsioHost) {
      g_activeWin32AsioHost->pipeline_.notifyResetRequested();
    }
  }

  static long sAsioMessage(long selector, long value, void* message, double* opt) {
    return g_activeWin32AsioHost
        ? g_activeWin32AsioHost->onAsioMessage(selector, value, message, opt)
        : 0;
  }

  void startStaThread() {
    staRunning_ = true;
    staThread_ = std::thread([this]() {
      CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
      while (true) {
        std::function<void()> task;
        {
          std::unique_lock<std::mutex> lock(staMutex_);
          staCv_.wait(lock, [this]() { return !staRunning_ || !staQueue_.empty(); });
          if (!staRunning_ && staQueue_.empty()) break;
          task = std::move(staQueue_.front());
          staQueue_.pop();
        }
        task();
      }
      CoUninitialize();
    });
  }

  void stopStaThread() {
    {
      std::lock_guard<std::mutex> lock(staMutex_);
      staRunning_ = false;
    }
    staCv_.notify_all();
    if (staThread_.joinable()) staThread_.join();
  }

  template <typename T>
  T runOnSta(std::function<T()> fn) {
    T result{};
    std::mutex doneMu;
    std::condition_variable doneCv;
    bool done = false;
    {
      std::lock_guard<std::mutex> lock(staMutex_);
      staQueue_.push([&]() {
        result = fn();
        {
          std::lock_guard<std::mutex> dlock(doneMu);
          done = true;
        }
        doneCv.notify_one();
      });
    }
    staCv_.notify_one();
    std::unique_lock<std::mutex> dlock(doneMu);
    doneCv.wait(dlock, [&done]() { return done; });
    return result;
  }

  void setState(const std::string& st, const std::string& err) {
    std::lock_guard<std::mutex> lock(stateMutex_);
    state_ = st;
    lastError_ = err;
  }

  AsioOperationResult startOnSta(const AsioStartRequest& req) {
    AsioOperationResult res;
    setState("starting", "");
    stopAndDisposeDriverOnSta();

    const auto regEntries = scanAsioRegistry();
    if (regEntries.empty()) {
      res.ok = false;
      res.error = "No se encontraron drivers ASIO registrados en Windows (HKLM\\SOFTWARE\\ASIO).";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    const RegistryAsioEntry* selected = nullptr;
    if (!req.deviceId.empty()) {
      for (const auto& e : regEntries) {
        if (e.clsidString == req.deviceId || e.keyName == req.deviceId || e.description == req.deviceId) {
          selected = &e;
          break;
        }
      }
    } else {
      selected = &regEntries[0];
    }

    if (!selected) {
      res.ok = false;
      res.error = "El driver ASIO seleccionado no se encuentra registrado en el sistema.";
      setState("disconnected", res.error);
      pipeline_.incrementDisconnectCount();
      res.status = buildStatusSnapshot();
      return res;
    }

    IASIO* drv = nullptr;
    const HRESULT hr = CoCreateInstance(selected->clsid, nullptr, CLSCTX_INPROC_SERVER,
                                        selected->clsid, reinterpret_cast<void**>(&drv));
    if (FAILED(hr) || !drv) {
      res.ok = false;
      res.error = "No se pudo cargar el driver COM ASIO (" + selected->description + ").";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    if (!drv->init(GetDesktopWindow())) {
      char errBuf[128] = {};
      drv->getErrorMessage(errBuf);
      drv->Release();
      res.ok = false;
      res.error = errBuf[0] != '\0' ? std::string(errBuf)
                                    : "Falló IASIO::init() — verificá que la interfaz esté conectada.";
      setState("disconnected", res.error);
      pipeline_.incrementDisconnectCount();
      res.status = buildStatusSnapshot();
      return res;
    }

    long inCh = 0, outCh = 0;
    if (drv->getChannels(&inCh, &outCh) != ASE_OK || (inCh <= 0 && outCh <= 0)) {
      drv->Release();
      res.ok = false;
      res.error = "El driver ASIO no reportó canales de entrada/salida válidos.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    long minSize = 0, maxSize = 0, prefSize = 0, gran = 0;
    if (drv->getBufferSize(&minSize, &maxSize, &prefSize, &gran) != ASE_OK) {
      drv->Release();
      res.ok = false;
      res.error = "Falló IASIO::getBufferSize().";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    const auto supportedBufs = computeSupportedAsioBufferSizes(minSize, maxSize, prefSize, gran);
    const std::uint32_t chosenBuffer = selectBestSupportedBufferSize(
        req.preferredBufferFrames, supportedBufs, minSize, maxSize, prefSize, gran);

    std::uint32_t activeSr = req.sampleRateHz;
    if (drv->canSampleRate(static_cast<ASIOSampleRate>(activeSr)) == ASE_OK) {
      drv->setSampleRate(static_cast<ASIOSampleRate>(activeSr));
    } else {
      ASIOSampleRate currentSr = 0;
      if (drv->getSampleRate(&currentSr) == ASE_OK && currentSr > 0) {
        activeSr = static_cast<std::uint32_t>(currentSr);
      }
    }

    std::vector<std::uint32_t> supportedRates;
    for (std::uint32_t sr : kProbeSampleRates) {
      if (drv->canSampleRate(static_cast<ASIOSampleRate>(sr)) == ASE_OK) {
        supportedRates.push_back(sr);
      }
    }

    const std::uint32_t useIn = std::min({
        static_cast<std::uint32_t>(std::max(0L, inCh)),
        std::max(1u, req.requestedInputChannels),
        kMaxIoChannels});
    const std::uint32_t useOut = std::min({
        static_cast<std::uint32_t>(std::max(0L, outCh)),
        std::max(1u, req.requestedOutputChannels),
        kMaxIoChannels});

    bufferInfos_.clear();
    bufferInfos_.reserve(useIn + useOut);
    for (std::uint32_t ch = 0; ch < useIn; ++ch) {
      ASIOBufferInfo bi{};
      bi.isInput = ASIOTrue;
      bi.channelNum = static_cast<long>(ch);
      bufferInfos_.push_back(bi);
    }
    for (std::uint32_t ch = 0; ch < useOut; ++ch) {
      ASIOBufferInfo bi{};
      bi.isInput = ASIOFalse;
      bi.channelNum = static_cast<long>(ch);
      bufferInfos_.push_back(bi);
    }

    callbacks_.bufferSwitch = &Win32AsioHost::sBufferSwitch;
    callbacks_.sampleRateDidChange = &Win32AsioHost::sSampleRateDidChange;
    callbacks_.asioMessage = &Win32AsioHost::sAsioMessage;
    callbacks_.bufferSwitchTimeInfo = &Win32AsioHost::sBufferSwitchTimeInfo;

    driver_ = drv;
    g_activeWin32AsioHost = this;

    const ASIOError cbErr = drv->createBuffers(
        bufferInfos_.data(),
        static_cast<long>(bufferInfos_.size()),
        static_cast<long>(chosenBuffer),
        &callbacks_);
    if (cbErr != ASE_OK) {
      stopAndDisposeDriverOnSta();
      res.ok = false;
      res.error = "Falló IASIO::createBuffers() para " + std::to_string(chosenBuffer) + " muestras.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    for (std::uint32_t ch = 0; ch < useIn; ++ch) {
      ASIOChannelInfo ci{};
      ci.channel = static_cast<long>(ch);
      ci.isInput = ASIOTrue;
      drv->getChannelInfo(&ci);
      rtInputFormats_[ch] = static_cast<SampleFormat>(ci.type);
      rtInputBuffers_[ch][0] = bufferInfos_[ch].buffers[0];
      rtInputBuffers_[ch][1] = bufferInfos_[ch].buffers[1];
    }
    for (std::uint32_t ch = 0; ch < useOut; ++ch) {
      const std::size_t idx = useIn + ch;
      ASIOChannelInfo ci{};
      ci.channel = static_cast<long>(ch);
      ci.isInput = ASIOFalse;
      drv->getChannelInfo(&ci);
      rtOutputFormats_[ch] = static_cast<SampleFormat>(ci.type);
      rtOutputBuffers_[ch][0] = bufferInfos_[idx].buffers[0];
      rtOutputBuffers_[ch][1] = bufferInfos_[idx].buffers[1];
    }

    usesOutputReady_ = (drv->outputReady() == ASE_OK);

    long inLatSamples = 0, outLatSamples = 0;
    const bool hasLat = (drv->getLatencies(&inLatSamples, &outLatSamples) == ASE_OK);

    activeBufferFrames_ = chosenBuffer;
    activeInputChannels_ = useIn;
    activeOutputChannels_ = useOut;
    totalInputChannels_ = static_cast<std::uint32_t>(std::max(0L, inCh));
    totalOutputChannels_ = static_cast<std::uint32_t>(std::max(0L, outCh));
    activeSampleRates_ = std::move(supportedRates);
    activeSupportedBuffers_ = supportedBufs;

    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      activeDeviceId_ = selected->clsidString;
      activeDeviceName_ = selected->description;
      activeDriverName_ = selected->keyName;
      activeSampleRateHz_ = activeSr;
      hasActiveCaps_ = true;
      activeCaps_.driverName = selected->keyName;
      activeCaps_.deviceName = selected->description;
      activeCaps_.deviceId = selected->clsidString;
      activeCaps_.sampleRateHz = activeSr;
      activeCaps_.bufferFrames = chosenBuffer;
      activeCaps_.hasInputLatency = hasLat;
      activeCaps_.reportedInputLatencyMs = hasLat ? (static_cast<double>(inLatSamples) * 1000.0 / activeSr) : 0.0;
      activeCaps_.hasOutputLatency = hasLat;
      activeCaps_.reportedOutputLatencyMs = hasLat ? (static_cast<double>(outLatSamples) * 1000.0 / activeSr) : 0.0;
      activeCaps_.activeInputChannels = useIn;
      activeCaps_.activeOutputChannels = useOut;
      activeCaps_.minBufferFrames = static_cast<std::uint32_t>(minSize);
      activeCaps_.maxBufferFrames = static_cast<std::uint32_t>(maxSize);
      activeCaps_.preferredBufferFrames = static_cast<std::uint32_t>(prefSize);
      activeCaps_.bufferGranularity = static_cast<std::int32_t>(gran);
    }

    pipeline_.configureStream(activeSr, chosenBuffer);
    pipeline_.resetCounters();
    pipeline_.primeRenderSilence(chosenBuffer * 2);
    pipeline_.setRunning(true);

    const ASIOError startErr = drv->start();
    if (startErr != ASE_OK) {
      pipeline_.setRunning(false);
      stopAndDisposeDriverOnSta();
      res.ok = false;
      res.error = "Falló IASIO::start() — el driver no pudo iniciar el streaming dúplex.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    setState("running", "");
    res.ok = true;
    res.hasCapabilities = true;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      res.capabilities = activeCaps_;
    }
    res.status = buildStatusSnapshot();
    return res;
  }

  AsioOperationResult stopOnSta() {
    AsioOperationResult res;
    stopAndDisposeDriverOnSta();
    setState("stopped", "");
    res.ok = true;
    res.status = buildStatusSnapshot();
    return res;
  }

  void stopAndDisposeDriverOnSta() {
    pipeline_.setRunning(false);
    if (driver_) {
      driver_->stop();
      driver_->disposeBuffers();
      driver_->Release();
      driver_ = nullptr;
    }
    if (g_activeWin32AsioHost == this) {
      g_activeWin32AsioHost = nullptr;
    }
    bufferInfos_.clear();
    activeBufferFrames_ = 0;
    activeInputChannels_ = 0;
    activeOutputChannels_ = 0;
    usesOutputReady_ = false;
    std::lock_guard<std::mutex> lock(stateMutex_);
    hasActiveCaps_ = false;
  }

  AsioStatusSnapshot buildStatusSnapshot() const {
    AsioStatusSnapshot snap;
    snap.buildPlatformSupported = true;
    snap.asioSdkCompiled = true;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      snap.state = state_;
      snap.lastError = lastError_;
      snap.deviceId = activeDeviceId_;
      snap.deviceName = activeDeviceName_;
      snap.driverName = activeDriverName_;
      snap.sampleRateHz = activeSampleRateHz_;
      snap.bufferFrames = hasActiveCaps_ ? activeCaps_.bufferFrames : 128;
      snap.hasInputLatency = hasActiveCaps_ && activeCaps_.hasInputLatency;
      snap.reportedInputLatencyMs = hasActiveCaps_ ? activeCaps_.reportedInputLatencyMs : 0.0;
      snap.hasOutputLatency = hasActiveCaps_ && activeCaps_.hasOutputLatency;
      snap.reportedOutputLatencyMs = hasActiveCaps_ ? activeCaps_.reportedOutputLatencyMs : 0.0;
    }
    snap.callbackTiming = pipeline_.getCallbackMetrics();
    const double budgetUs = snap.sampleRateHz > 0
        ? (static_cast<double>(snap.bufferFrames) * 1e6 / static_cast<double>(snap.sampleRateHz))
        : 2666.7;
    snap.cpuLoadPercent = budgetUs > 0.0 ? (snap.callbackTiming.avgUs / budgetUs) * 100.0 : 0.0;
    snap.underruns = pipeline_.getUnderruns();
    snap.overruns = pipeline_.getOverruns();
    snap.xrunRecoveryCount = pipeline_.getRecoveryCount();
    snap.deviceDisconnectCount = pipeline_.getDisconnectCount();
    snap.captureQueueFrames = pipeline_.getCaptureQueueFrames();
    snap.renderQueueFrames = pipeline_.getRenderQueueFrames();
    snap.startupPrimedFrames = pipeline_.getStartupPrimedFrames();
    snap.renderQueueCapFrames = pipeline_.getRenderQueueCapFrames();
    snap.captureStaleDrops = pipeline_.getCaptureStaleDrops();
    snap.renderOverflowDrops = pipeline_.getRenderOverflowDrops();
    snap.workerDeadlineMisses = pipeline_.getWorkerDeadlineMisses();
    snap.duplexBlocksProcessed = pipeline_.getDuplexBlocks();
    return snap;
  }

  SabAudioPipeline& pipeline_;

  // Dedicated COM STA control thread
  std::thread staThread_;
  std::mutex staMutex_;
  std::condition_variable staCv_;
  std::queue<std::function<void()>> staQueue_;
  bool staRunning_ = false;

  // Driver state (mutated only on STA thread)
  IASIO* driver_ = nullptr;
  ASIOCallbacks callbacks_{};
  std::vector<ASIOBufferInfo> bufferInfos_;
  std::uint32_t totalInputChannels_ = 0;
  std::uint32_t totalOutputChannels_ = 0;
  std::vector<std::uint32_t> activeSampleRates_;
  std::vector<std::uint32_t> activeSupportedBuffers_;
  AsioStartRequest lastStartRequest_{};

  // Realtime callback mirrors (written before drv->start(), read-only in RT thread)
  std::uint32_t activeBufferFrames_ = 0;
  std::uint32_t activeInputChannels_ = 0;
  std::uint32_t activeOutputChannels_ = 0;
  bool usesOutputReady_ = false;
  void* rtInputBuffers_[kMaxIoChannels][2] = {};
  void* rtOutputBuffers_[kMaxIoChannels][2] = {};
  SampleFormat rtInputFormats_[kMaxIoChannels] = {};
  SampleFormat rtOutputFormats_[kMaxIoChannels] = {};

  // Snapshot state guarded for non-RT telemetry readers
  mutable std::mutex stateMutex_;
  std::string state_ = "stopped";
  std::string lastError_;
  std::string activeDeviceId_;
  std::string activeDeviceName_;
  std::string activeDriverName_;
  std::uint32_t activeSampleRateHz_ = 48000;
  bool hasActiveCaps_ = false;
  AsioCapabilities activeCaps_{};
};

} // namespace

IAsioHost* createPlatformAsioHost(SabAudioPipeline& pipeline) {
  return new Win32AsioHost(pipeline);
}

} // namespace teac144::asio

#elif defined(_WIN32) && defined(TEAC144_HAS_CWASIO)

#ifndef WIN32_LEAN_AND_MEAN
  #define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <objbase.h>
#include <avrt.h>

// Clean-room MIT-licensed cwASIO native C API pinned to commit a7f1080f3b38df6cd750ffc042f883a24d17ad5d.
extern "C" {
#include "cwASIO.h"
}

namespace teac144::asio {

namespace {

static_assert(static_cast<std::int32_t>(SampleFormat::Int16MSB) == ASIOSTInt16MSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Int24MSB) == ASIOSTInt24MSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32MSB) == ASIOSTInt32MSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Float32MSB) == ASIOSTFloat32MSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Float64MSB) == ASIOSTFloat64MSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32MSB16) == ASIOSTInt32MSB16);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32MSB18) == ASIOSTInt32MSB18);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32MSB20) == ASIOSTInt32MSB20);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32MSB24) == ASIOSTInt32MSB24);
static_assert(static_cast<std::int32_t>(SampleFormat::Int16LSB) == ASIOSTInt16LSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Int24LSB) == ASIOSTInt24LSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32LSB) == ASIOSTInt32LSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Float32LSB) == ASIOSTFloat32LSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Float64LSB) == ASIOSTFloat64LSB);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32LSB16) == ASIOSTInt32LSB16);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32LSB18) == ASIOSTInt32LSB18);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32LSB20) == ASIOSTInt32LSB20);
static_assert(static_cast<std::int32_t>(SampleFormat::Int32LSB24) == ASIOSTInt32LSB24);

constexpr std::uint32_t kCwProbeSampleRates[] = {44100, 48000, 88200, 96000, 176400, 192000};

std::string detectCwManufacturerHint(const std::string& text) {
  std::string lower = text;
  std::transform(lower.begin(), lower.end(), lower.begin(),
                 [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
  if (lower.find("presonus") != std::string::npos || lower.find("audiobox") != std::string::npos) return "PreSonus";
  if (lower.find("focusrite") != std::string::npos || lower.find("scarlett") != std::string::npos) return "Focusrite";
  if (lower.find("rme") != std::string::npos) return "RME";
  if (lower.find("motu") != std::string::npos) return "MOTU";
  if (lower.find("steinberg") != std::string::npos || lower.find("yamaha") != std::string::npos) return "Yamaha/Steinberg";
  if (lower.find("behringer") != std::string::npos || lower.find("umc") != std::string::npos) return "Behringer";
  if (lower.find("universal audio") != std::string::npos || lower.find("apollo") != std::string::npos) return "Universal Audio";
  if (lower.find("asio4all") != std::string::npos) return "ASIO4ALL";
  if (lower.find("flexasio") != std::string::npos) return "FlexASIO";
  return "ASIO";
}

struct CwRegistryAsioEntry {
  std::string keyName;
  std::string description;
  std::string clsidString;
};

bool onCwEnumDriver(void* context, char const* name, char const* id, char const* description) {
  auto* entries = static_cast<std::vector<CwRegistryAsioEntry>*>(context);
  if (!entries || !id || id[0] == '\0') {
    return true;
  }
  cwASIOGUID parsed{};
  if (!cwASIOtoGUID(id, &parsed)) {
    return true;
  }
  CwRegistryAsioEntry entry;
  entry.keyName = (name && name[0] != '\0') ? std::string(name) : std::string(id);
  entry.description = (description && description[0] != '\0')
                          ? std::string(description)
                          : entry.keyName;
  entry.clsidString = std::string(id);
  entries->push_back(std::move(entry));
  return true;
}

std::vector<CwRegistryAsioEntry> scanCwAsioRegistry() {
  std::vector<CwRegistryAsioEntry> entries;
  (void)cwASIOenumerate(&onCwEnumDriver, &entries);
  return entries;
}

std::string readCwErrorMessage(cwASIODriver* drv) {
  if (!drv || !drv->lpVtbl || !drv->lpVtbl->getErrorMessage) return {};
  char errBuf[128] = {};
  drv->lpVtbl->getErrorMessage(drv, errBuf);
  errBuf[123] = '\0';
  return std::string(errBuf);
}

class Win32CwAsioHost;

// Process-lifetime trivially destructible callback gate.
// Eliminates TOCTOU / use-after-free between cwASIO C callbacks (which have no userData)
// and Win32CwAsioHost teardown without mutexes, allocations, or blocking in RT threads.
struct CwCallbackGate {
  static constexpr std::uint64_t kAcceptingBit = std::uint64_t{1} << 63;
  static constexpr std::uint64_t kCountMask = kAcceptingBit - 1;

  std::atomic<std::uint64_t> state{0};         // bit 63: accepting; bits 0..62: active callbacks
  std::atomic<Win32CwAsioHost*> host{nullptr}; // alive while (state & kAcceptingBit) != 0 or caller holds ticket

  // Called strictly on the STA control thread (never in audio callbacks).
  void drain() noexcept {
    std::uint32_t spins = 0;
    while ((state.load(std::memory_order_acquire) & kCountMask) != 0) {
      if (++spins < 64) {
        YieldProcessor();
      } else {
        std::this_thread::sleep_for(std::chrono::microseconds(100));
      }
    }
  }

  // Called strictly on the STA control thread before createBuffers().
  bool publish(Win32CwAsioHost* h) noexcept {
    Win32CwAsioHost* expected = nullptr;
    if (!host.compare_exchange_strong(expected, h, std::memory_order_acq_rel)) {
      return false;
    }
    // Ensure any late rejected callback ticket has released before reopening the gate.
    drain();
    state.fetch_or(kAcceptingBit, std::memory_order_acq_rel);
    return true;
  }

  // Called strictly on the STA control thread before stop()/disposeBuffers()/cwASIOunload().
  void revokeAndDrain(Win32CwAsioHost* h) noexcept {
    if (host.load(std::memory_order_acquire) != h) {
      return;
    }
    // 1. Atomically reject all future callback entries.
    state.fetch_and(~kAcceptingBit, std::memory_order_acq_rel);
    // 2. Wait for every in-flight callback that acquired h to complete and release its ticket.
    drain();
    // 3. Zero callbacks hold h and no new callback can acquire h.
    Win32CwAsioHost* expected = h;
    host.compare_exchange_strong(expected, nullptr, std::memory_order_acq_rel);
  }
};

// Wait-free RAII ticket for cwASIO callbacks: zero mutex, zero alloc, zero blocking.
class ScopedCwHostGuard {
 public:
  explicit ScopedCwHostGuard(CwCallbackGate& gate) noexcept : gate_(gate) {
    const std::uint64_t prev = gate_.state.fetch_add(1, std::memory_order_acq_rel);
    if ((prev & CwCallbackGate::kAcceptingBit) == 0) {
      gate_.state.fetch_sub(1, std::memory_order_release);
      return;
    }
    Win32CwAsioHost* candidate = gate_.host.load(std::memory_order_acquire);
    if (!candidate) {
      gate_.state.fetch_sub(1, std::memory_order_release);
      return;
    }
    host_ = candidate;
  }

  ~ScopedCwHostGuard() noexcept {
    if (host_) {
      gate_.state.fetch_sub(1, std::memory_order_release);
    }
  }

  ScopedCwHostGuard(const ScopedCwHostGuard&) = delete;
  ScopedCwHostGuard& operator=(const ScopedCwHostGuard&) = delete;

  Win32CwAsioHost* get() const noexcept { return host_; }

 private:
  CwCallbackGate& gate_;
  Win32CwAsioHost* host_ = nullptr;
};

static CwCallbackGate g_cwCallbackGate{};

class Win32CwAsioHost final : public IAsioHost {
 public:
  explicit Win32CwAsioHost(SabAudioPipeline& pipeline) : pipeline_(pipeline) {
    startStaThread();
  }

  ~Win32CwAsioHost() override {
    dispose();
    stopStaThread();
  }

  bool isBuildPlatformSupported() const noexcept override { return true; }
  bool isAsioSdkCompiled() const noexcept override { return true; }
  std::string getUnavailableReason() const override { return {}; }

  std::vector<AsioDriverDescriptor> enumerateDrivers() override {
    return runOnSta<std::vector<AsioDriverDescriptor>>([this]() {
      std::vector<AsioDriverDescriptor> out;
      const auto regEntries = scanCwAsioRegistry();
      for (std::size_t i = 0; i < regEntries.size(); ++i) {
        const auto& e = regEntries[i];
        AsioDriverDescriptor desc;
        desc.id = e.clsidString;
        desc.name = e.description;
        desc.driverName = e.keyName;
        desc.manufacturerHint = detectCwManufacturerHint(e.description + " " + e.keyName);
        desc.isDefault = (i == 0);

        // If this driver is already open, report cached live capabilities without disturbing it
        if (driver_ && activeDeviceId_ == e.clsidString) {
          desc.available = true;
          desc.maxInputChannels = totalInputChannels_;
          desc.maxOutputChannels = totalOutputChannels_;
          desc.supportedSampleRatesHz = activeSampleRates_;
          desc.supportedBufferFrames = activeSupportedBuffers_;
          out.push_back(std::move(desc));
          continue;
        }

        // Probe briefly on STA thread using a temporary cwASIO instance
        cwASIODriver* probe = nullptr;
        const long loadRc = cwASIOload(e.clsidString.c_str(), &probe);
        if (loadRc != 0 || !probe || !probe->lpVtbl) {
          if (probe) cwASIOunload(probe);
          desc.available = false;
          desc.unavailableReason = "No se pudo instanciar el driver ASIO vía cwASIO.";
          out.push_back(std::move(desc));
          continue;
        }

        // Optional multi-instance hint; traditional Windows ASIO drivers may reject it.
        if (probe->lpVtbl->future && !e.keyName.empty()) {
          (void)probe->lpVtbl->future(
              probe,
              kcwASIOsetInstanceName,
              const_cast<char*>(e.keyName.c_str()));
        }

        if (!probe->lpVtbl->init || !probe->lpVtbl->init(probe, GetDesktopWindow())) {
          const std::string errMsg = readCwErrorMessage(probe);
          cwASIOunload(probe);
          desc.available = false;
          desc.unavailableReason = !errMsg.empty()
              ? errMsg
              : "Driver ASIO no inicializó (interfaz desconectada o en uso).";
          out.push_back(std::move(desc));
          continue;
        }

        long inCh = 0, outCh = 0;
        if (probe->lpVtbl->getChannels && probe->lpVtbl->getChannels(probe, &inCh, &outCh) == ASE_OK) {
          desc.maxInputChannels = static_cast<std::uint32_t>(std::max(0L, inCh));
          desc.maxOutputChannels = static_cast<std::uint32_t>(std::max(0L, outCh));
        }

        long minSize = 0, maxSize = 0, prefSize = 0, gran = 0;
        if (probe->lpVtbl->getBufferSize &&
            probe->lpVtbl->getBufferSize(probe, &minSize, &maxSize, &prefSize, &gran) == ASE_OK) {
          desc.supportedBufferFrames = computeSupportedAsioBufferSizes(minSize, maxSize, prefSize, gran);
        }

        if (probe->lpVtbl->canSampleRate) {
          for (std::uint32_t sr : kCwProbeSampleRates) {
            if (probe->lpVtbl->canSampleRate(probe, static_cast<cwASIOSampleRate>(sr)) == ASE_OK) {
              desc.supportedSampleRatesHz.push_back(sr);
            }
          }
        }

        desc.available = (desc.maxInputChannels > 0 || desc.maxOutputChannels > 0) &&
                         !desc.supportedBufferFrames.empty();
        if (!desc.available) {
          desc.unavailableReason = "El driver no reportó canales activos ni tamaños de buffer válidos.";
        }
        cwASIOunload(probe);
        out.push_back(std::move(desc));
      }
      return out;
    });
  }

  AsioOperationResult start(const AsioStartRequest& req) override {
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      lastStartRequest_ = req;
    }
    return runOnSta<AsioOperationResult>([this, req]() {
      return startOnSta(req);
    });
  }

  AsioOperationResult stop() override {
    return runOnSta<AsioOperationResult>([this]() {
      return stopOnSta();
    });
  }

  AsioOperationResult recover() override {
    AsioStartRequest saved;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      saved = lastStartRequest_;
    }
    return runOnSta<AsioOperationResult>([this, saved]() {
      setState("recovering", "");
      stopAndDisposeDriverOnSta();
      pipeline_.incrementRecoveryCount();
      if (saved.deviceId.empty() && activeDeviceId_.empty()) {
        AsioOperationResult res;
        res.ok = false;
        res.error = "No hay ningún driver ASIO previo para recuperar.";
        setState("error", res.error);
        res.status = buildStatusSnapshot();
        return res;
      }
      AsioStartRequest next = saved;
      if (next.deviceId.empty()) next.deviceId = activeDeviceId_;
      return startOnSta(next);
    });
  }

  AsioOperationResult openControlPanel() override {
    return runOnSta<AsioOperationResult>([this]() {
      AsioOperationResult res;
      if (!driver_ || !driver_->lpVtbl || !driver_->lpVtbl->controlPanel) {
        res.ok = false;
        res.error = "No hay ningún driver ASIO activo.";
        res.status = buildStatusSnapshot();
        return res;
      }
      const cwASIOError rc = driver_->lpVtbl->controlPanel(driver_);
      res.ok = (rc == ASE_OK || rc == ASE_SUCCESS);
      if (!res.ok) {
        const std::string errMsg = readCwErrorMessage(driver_);
        res.error = !errMsg.empty() ? errMsg : "No se pudo abrir el panel de control ASIO.";
      }
      res.status = buildStatusSnapshot();
      return res;
    });
  }

  bool refreshLatencies() override {
    return runOnSta<bool>([this]() {
      if (!driver_ || !driver_->lpVtbl || !driver_->lpVtbl->getLatencies) return false;
      long inLatSamples = 0, outLatSamples = 0;
      if (driver_->lpVtbl->getLatencies(driver_, &inLatSamples, &outLatSamples) != ASE_OK) return false;
      std::lock_guard<std::mutex> lock(stateMutex_);
      if (!hasActiveCaps_ || activeSampleRateHz_ == 0) return false;
      activeCaps_.hasInputLatency = true;
      activeCaps_.reportedInputLatencyMs = static_cast<double>(inLatSamples) * 1000.0 / activeSampleRateHz_;
      activeCaps_.hasOutputLatency = true;
      activeCaps_.reportedOutputLatencyMs = static_cast<double>(outLatSamples) * 1000.0 / activeSampleRateHz_;
      return true;
    });
  }

  AsioStatusSnapshot getStatus() const override {
    return buildStatusSnapshot();
  }

  bool getCapabilities(AsioCapabilities& out) const override {
    std::lock_guard<std::mutex> lock(stateMutex_);
    if (!hasActiveCaps_) return false;
    out = activeCaps_;
    return true;
  }

  void dispose() override {
    runOnSta<int>([this]() {
      stopAndDisposeDriverOnSta();
      return 0;
    });
  }

  // Called strictly from ASIO driver's realtime thread. Zero alloc, zero lock, zero IPC, zero V8.
  void onBufferSwitch(long doubleBufferIndex, cwASIOBool /*directProcess*/) noexcept {
    if (!rtBufferSwitchEnabled_.load(std::memory_order_acquire)) {
      return;
    }

    const std::size_t idx = (doubleBufferIndex == 0) ? 0 : 1;
    const std::uint32_t frames = activeBufferFrames_;
    const std::uint32_t inCount = activeInputChannels_;
    const std::uint32_t outCount = activeOutputChannels_;

    const void* inPtrs[kMaxIoChannels] = {};
    void* outPtrs[kMaxIoChannels] = {};

    for (std::uint32_t ch = 0; ch < inCount && ch < kMaxIoChannels; ++ch) {
      inPtrs[ch] = rtInputBuffers_[ch][idx];
    }
    for (std::uint32_t ch = 0; ch < outCount && ch < kMaxIoChannels; ++ch) {
      outPtrs[ch] = rtOutputBuffers_[ch][idx];
    }

    pipeline_.processDuplexBlock(
        inPtrs,
        rtInputFormats_,
        inCount,
        outPtrs,
        rtOutputFormats_,
        outCount,
        frames);

    if (rtUsesOutputReady_.load(std::memory_order_acquire)) {
      cwASIODriver* rtDrv = rtDriver_.load(std::memory_order_acquire);
      if (rtDrv && rtDrv->lpVtbl && rtDrv->lpVtbl->outputReady) {
        rtDrv->lpVtbl->outputReady(rtDrv);
      }
    }
  }

  long onAsioMessage(long selector, long value, void* /*message*/, double* /*opt*/) noexcept {
    switch (selector) {
      case kAsioSelectorSupported:
        switch (value) {
          case kAsioEngineVersion:
          case kAsioResetRequest:
          case kAsioBufferSizeChange:
          case kAsioResyncRequest:
          case kAsioLatenciesChanged:
          case kAsioSupportsTimeInfo:
          case kAsioOverload:
            return 1;
          default:
            return 0;
        }
      case kAsioEngineVersion:
        return 2;
      case kAsioResetRequest:
      case kAsioBufferSizeChange:
      case kAsioResyncRequest:
        pipeline_.notifyResetRequested();
        return 1;
      case kAsioLatenciesChanged:
        // Re-read driver-reported latencies without interrupting or resetting the audio stream.
        pipeline_.notifyLatencyRefreshRequested();
        return 1;
      case kAsioOverload:
        pipeline_.incrementDisconnectCount();
        return 1;
      case kAsioSupportsTimeInfo:
        return 1;
      default:
        return 0;
    }
  }

 private:
  static void sBufferSwitch(long doubleBufferIndex, cwASIOBool directProcess) noexcept {
    ScopedCwHostGuard guard(g_cwCallbackGate);
    if (auto* host = guard.get()) {
      host->onBufferSwitch(doubleBufferIndex, directProcess);
    }
  }

  static cwASIOTime* sBufferSwitchTimeInfo(cwASIOTime* params, long doubleBufferIndex, cwASIOBool directProcess) noexcept {
    ScopedCwHostGuard guard(g_cwCallbackGate);
    if (auto* host = guard.get()) {
      host->onBufferSwitch(doubleBufferIndex, directProcess);
    }
    return params;
  }

  static void sSampleRateDidChange(cwASIOSampleRate /*sRate*/) noexcept {
    ScopedCwHostGuard guard(g_cwCallbackGate);
    if (auto* host = guard.get()) {
      host->pipeline_.notifyResetRequested();
    }
  }

  static long sAsioMessage(long selector, long value, void* message, double* opt) noexcept {
    ScopedCwHostGuard guard(g_cwCallbackGate);
    if (auto* host = guard.get()) {
      return host->onAsioMessage(selector, value, message, opt);
    }
    return 0;
  }

  void startStaThread() {
    staRunning_ = true;
    staThread_ = std::thread([this]() {
      CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
      while (true) {
        std::function<void()> task;
        {
          std::unique_lock<std::mutex> lock(staMutex_);
          staCv_.wait(lock, [this]() { return !staRunning_ || !staQueue_.empty(); });
          if (!staRunning_ && staQueue_.empty()) break;
          task = std::move(staQueue_.front());
          staQueue_.pop();
        }
        task();
      }
      CoUninitialize();
    });
  }

  void stopStaThread() {
    {
      std::lock_guard<std::mutex> lock(staMutex_);
      staRunning_ = false;
    }
    staCv_.notify_all();
    if (staThread_.joinable()) staThread_.join();
  }

  template <typename T>
  T runOnSta(std::function<T()> fn) {
    T result{};
    std::mutex doneMu;
    std::condition_variable doneCv;
    bool done = false;
    {
      std::lock_guard<std::mutex> lock(staMutex_);
      staQueue_.push([&]() {
        result = fn();
        {
          std::lock_guard<std::mutex> dlock(doneMu);
          done = true;
        }
        doneCv.notify_one();
      });
    }
    staCv_.notify_one();
    std::unique_lock<std::mutex> dlock(doneMu);
    doneCv.wait(dlock, [&done]() { return done; });
    return result;
  }

  void setState(const std::string& st, const std::string& err) {
    std::lock_guard<std::mutex> lock(stateMutex_);
    state_ = st;
    lastError_ = err;
  }

  AsioOperationResult startOnSta(const AsioStartRequest& req) {
    AsioOperationResult res;
    setState("starting", "");
    stopAndDisposeDriverOnSta();

    const auto regEntries = scanCwAsioRegistry();
    if (regEntries.empty()) {
      res.ok = false;
      res.error = "No se encontraron drivers ASIO registrados en Windows (HKLM\\SOFTWARE\\ASIO).";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    const CwRegistryAsioEntry* selected = nullptr;
    if (!req.deviceId.empty()) {
      for (const auto& e : regEntries) {
        if (e.clsidString == req.deviceId || e.keyName == req.deviceId || e.description == req.deviceId) {
          selected = &e;
          break;
        }
      }
    } else {
      selected = &regEntries[0];
    }

    if (!selected) {
      res.ok = false;
      res.error = "El driver ASIO seleccionado no se encuentra registrado en el sistema.";
      setState("disconnected", res.error);
      pipeline_.incrementDisconnectCount();
      res.status = buildStatusSnapshot();
      return res;
    }

    cwASIODriver* drv = nullptr;
    const long loadRc = cwASIOload(selected->clsidString.c_str(), &drv);
    if (loadRc != 0 || !drv || !drv->lpVtbl) {
      if (drv) cwASIOunload(drv);
      res.ok = false;
      res.error = "No se pudo cargar el driver ASIO vía cwASIO (" + selected->description + ").";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    // Optional multi-instance hint; traditional Windows ASIO drivers may return ASE_InvalidParameter/ASE_NotPresent.
    if (drv->lpVtbl->future && !selected->keyName.empty()) {
      (void)drv->lpVtbl->future(
          drv,
          kcwASIOsetInstanceName,
          const_cast<char*>(selected->keyName.c_str()));
    }

    if (!drv->lpVtbl->init || !drv->lpVtbl->init(drv, GetDesktopWindow())) {
      const std::string errMsg = readCwErrorMessage(drv);
      cwASIOunload(drv);
      res.ok = false;
      res.error = !errMsg.empty()
          ? errMsg
          : "Falló init() vía cwASIO — verificá que la interfaz esté conectada.";
      setState("disconnected", res.error);
      pipeline_.incrementDisconnectCount();
      res.status = buildStatusSnapshot();
      return res;
    }

    long inCh = 0, outCh = 0;
    if (!drv->lpVtbl->getChannels ||
        drv->lpVtbl->getChannels(drv, &inCh, &outCh) != ASE_OK ||
        (inCh <= 0 && outCh <= 0)) {
      cwASIOunload(drv);
      res.ok = false;
      res.error = "El driver ASIO no reportó canales de entrada/salida válidos.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    long minSize = 0, maxSize = 0, prefSize = 0, gran = 0;
    if (!drv->lpVtbl->getBufferSize ||
        drv->lpVtbl->getBufferSize(drv, &minSize, &maxSize, &prefSize, &gran) != ASE_OK) {
      cwASIOunload(drv);
      res.ok = false;
      res.error = "Falló getBufferSize() vía cwASIO.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    const auto supportedBufs = computeSupportedAsioBufferSizes(minSize, maxSize, prefSize, gran);
    const std::uint32_t chosenBuffer = selectBestSupportedBufferSize(
        req.preferredBufferFrames, supportedBufs, minSize, maxSize, prefSize, gran);

    std::uint32_t activeSr = req.sampleRateHz;
    if (drv->lpVtbl->canSampleRate &&
        drv->lpVtbl->canSampleRate(drv, static_cast<cwASIOSampleRate>(activeSr)) == ASE_OK) {
      if (drv->lpVtbl->setSampleRate) {
        drv->lpVtbl->setSampleRate(drv, static_cast<cwASIOSampleRate>(activeSr));
      }
    } else if (drv->lpVtbl->getSampleRate) {
      cwASIOSampleRate currentSr = 0;
      if (drv->lpVtbl->getSampleRate(drv, &currentSr) == ASE_OK && currentSr > 0) {
        activeSr = static_cast<std::uint32_t>(currentSr);
      }
    }

    std::vector<std::uint32_t> supportedRates;
    if (drv->lpVtbl->canSampleRate) {
      for (std::uint32_t sr : kCwProbeSampleRates) {
        if (drv->lpVtbl->canSampleRate(drv, static_cast<cwASIOSampleRate>(sr)) == ASE_OK) {
          supportedRates.push_back(sr);
        }
      }
    }

    const std::uint32_t useIn = std::min({
        static_cast<std::uint32_t>(std::max(0L, inCh)),
        std::max(1u, req.requestedInputChannels),
        kMaxIoChannels});
    const std::uint32_t useOut = std::min({
        static_cast<std::uint32_t>(std::max(0L, outCh)),
        std::max(1u, req.requestedOutputChannels),
        kMaxIoChannels});

    bufferInfos_.clear();
    bufferInfos_.reserve(useIn + useOut);
    for (std::uint32_t ch = 0; ch < useIn; ++ch) {
      cwASIOBufferInfo bi{};
      bi.isInput = ASIOTrue;
      bi.channelNum = static_cast<long>(ch);
      bufferInfos_.push_back(bi);
    }
    for (std::uint32_t ch = 0; ch < useOut; ++ch) {
      cwASIOBufferInfo bi{};
      bi.isInput = ASIOFalse;
      bi.channelNum = static_cast<long>(ch);
      bufferInfos_.push_back(bi);
    }

    callbacks_.bufferSwitch = &Win32CwAsioHost::sBufferSwitch;
    callbacks_.sampleRateDidChange = &Win32CwAsioHost::sSampleRateDidChange;
    callbacks_.asioMessage = &Win32CwAsioHost::sAsioMessage;
    callbacks_.bufferSwitchTimeInfo = &Win32CwAsioHost::sBufferSwitchTimeInfo;

    rtBufferSwitchEnabled_.store(false, std::memory_order_release);
    rtUsesOutputReady_.store(false, std::memory_order_release);
    rtDriver_.store(nullptr, std::memory_order_release);

    if (!g_cwCallbackGate.publish(this)) {
      cwASIOunload(drv);
      res.ok = false;
      res.error = "Ya existe otra instancia activa del backend cwASIO en este proceso.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    driver_ = drv;

    if (!drv->lpVtbl->createBuffers) {
      stopAndDisposeDriverOnSta();
      res.ok = false;
      res.error = "El driver ASIO no expone createBuffers().";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    const cwASIOError cbErr = drv->lpVtbl->createBuffers(
        drv,
        bufferInfos_.data(),
        static_cast<long>(bufferInfos_.size()),
        static_cast<long>(chosenBuffer),
        &callbacks_);
    if (cbErr != ASE_OK) {
      stopAndDisposeDriverOnSta();
      res.ok = false;
      res.error = "Falló createBuffers() vía cwASIO para " + std::to_string(chosenBuffer) + " muestras.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    for (std::uint32_t ch = 0; ch < useIn; ++ch) {
      cwASIOChannelInfo ci{};
      ci.channel = static_cast<long>(ch);
      ci.isInput = ASIOTrue;
      if (drv->lpVtbl->getChannelInfo) {
        drv->lpVtbl->getChannelInfo(drv, &ci);
      }
      rtInputFormats_[ch] = static_cast<SampleFormat>(ci.type);
      rtInputBuffers_[ch][0] = bufferInfos_[ch].buffers[0];
      rtInputBuffers_[ch][1] = bufferInfos_[ch].buffers[1];
    }
    for (std::uint32_t ch = 0; ch < useOut; ++ch) {
      const std::size_t idx = useIn + ch;
      cwASIOChannelInfo ci{};
      ci.channel = static_cast<long>(ch);
      ci.isInput = ASIOFalse;
      if (drv->lpVtbl->getChannelInfo) {
        drv->lpVtbl->getChannelInfo(drv, &ci);
      }
      rtOutputFormats_[ch] = static_cast<SampleFormat>(ci.type);
      rtOutputBuffers_[ch][0] = bufferInfos_[idx].buffers[0];
      rtOutputBuffers_[ch][1] = bufferInfos_[idx].buffers[1];
    }

    const bool usesOutputReady =
        (drv->lpVtbl->outputReady && drv->lpVtbl->outputReady(drv) == ASE_OK);
    rtUsesOutputReady_.store(usesOutputReady, std::memory_order_release);
    rtDriver_.store(drv, std::memory_order_release);

    long inLatSamples = 0, outLatSamples = 0;
    const bool hasLat = (drv->lpVtbl->getLatencies &&
                         drv->lpVtbl->getLatencies(drv, &inLatSamples, &outLatSamples) == ASE_OK);

    activeBufferFrames_ = chosenBuffer;
    activeInputChannels_ = useIn;
    activeOutputChannels_ = useOut;
    totalInputChannels_ = static_cast<std::uint32_t>(std::max(0L, inCh));
    totalOutputChannels_ = static_cast<std::uint32_t>(std::max(0L, outCh));
    activeSampleRates_ = std::move(supportedRates);
    activeSupportedBuffers_ = supportedBufs;

    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      activeDeviceId_ = selected->clsidString;
      activeDeviceName_ = selected->description;
      activeDriverName_ = selected->keyName;
      activeSampleRateHz_ = activeSr;
      hasActiveCaps_ = true;
      activeCaps_.driverName = selected->keyName;
      activeCaps_.deviceName = selected->description;
      activeCaps_.deviceId = selected->clsidString;
      activeCaps_.sampleRateHz = activeSr;
      activeCaps_.bufferFrames = chosenBuffer;
      activeCaps_.hasInputLatency = hasLat;
      activeCaps_.reportedInputLatencyMs = hasLat ? (static_cast<double>(inLatSamples) * 1000.0 / activeSr) : 0.0;
      activeCaps_.hasOutputLatency = hasLat;
      activeCaps_.reportedOutputLatencyMs = hasLat ? (static_cast<double>(outLatSamples) * 1000.0 / activeSr) : 0.0;
      activeCaps_.activeInputChannels = useIn;
      activeCaps_.activeOutputChannels = useOut;
      activeCaps_.minBufferFrames = static_cast<std::uint32_t>(minSize);
      activeCaps_.maxBufferFrames = static_cast<std::uint32_t>(maxSize);
      activeCaps_.preferredBufferFrames = static_cast<std::uint32_t>(prefSize);
      activeCaps_.bufferGranularity = static_cast<std::int32_t>(gran);
    }

    pipeline_.configureStream(activeSr, chosenBuffer);
    pipeline_.resetCounters();
    pipeline_.primeRenderSilence(chosenBuffer * 2);
    pipeline_.setRunning(true);
    // Publish RT mirror fields via release semantics strictly before drv->start().
    rtBufferSwitchEnabled_.store(true, std::memory_order_release);

    const cwASIOError startErr = drv->lpVtbl->start
        ? drv->lpVtbl->start(drv)
        : ASE_NotPresent;
    if (startErr != ASE_OK) {
      pipeline_.setRunning(false);
      stopAndDisposeDriverOnSta();
      res.ok = false;
      res.error = "Falló start() vía cwASIO — el driver no pudo iniciar el streaming dúplex.";
      setState("error", res.error);
      res.status = buildStatusSnapshot();
      return res;
    }

    setState("running", "");
    res.ok = true;
    res.hasCapabilities = true;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      res.capabilities = activeCaps_;
    }
    res.status = buildStatusSnapshot();
    return res;
  }

  AsioOperationResult stopOnSta() {
    AsioOperationResult res;
    stopAndDisposeDriverOnSta();
    setState("stopped", "");
    res.ok = true;
    res.status = buildStatusSnapshot();
    return res;
  }

  void stopAndDisposeDriverOnSta() {
    // 1. Stop new audio processing and close callback gate BEFORE stop()/disposeBuffers()/unload.
    //    This guarantees zero callbacks are in flight inside `this` (including outputReady() and
    //    DMA buffer accesses) and avoids deadlock if a driver calls back synchronously during stop().
    rtBufferSwitchEnabled_.store(false, std::memory_order_release);
    pipeline_.setRunning(false);
    g_cwCallbackGate.revokeAndDrain(this);
    rtUsesOutputReady_.store(false, std::memory_order_release);
    rtDriver_.store(nullptr, std::memory_order_release);

    if (driver_) {
      if (driver_->lpVtbl && driver_->lpVtbl->stop) {
        driver_->lpVtbl->stop(driver_);
      }
      if (driver_->lpVtbl && driver_->lpVtbl->disposeBuffers) {
        driver_->lpVtbl->disposeBuffers(driver_);
      }
      cwASIOunload(driver_);
      driver_ = nullptr;
    }
    bufferInfos_.clear();
    activeBufferFrames_ = 0;
    activeInputChannels_ = 0;
    activeOutputChannels_ = 0;
    std::lock_guard<std::mutex> lock(stateMutex_);
    hasActiveCaps_ = false;
  }

  AsioStatusSnapshot buildStatusSnapshot() const {
    AsioStatusSnapshot snap;
    snap.buildPlatformSupported = true;
    snap.asioSdkCompiled = true;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      snap.state = state_;
      snap.lastError = lastError_;
      snap.deviceId = activeDeviceId_;
      snap.deviceName = activeDeviceName_;
      snap.driverName = activeDriverName_;
      snap.sampleRateHz = activeSampleRateHz_;
      snap.bufferFrames = hasActiveCaps_ ? activeCaps_.bufferFrames : 128;
      snap.hasInputLatency = hasActiveCaps_ && activeCaps_.hasInputLatency;
      snap.reportedInputLatencyMs = hasActiveCaps_ ? activeCaps_.reportedInputLatencyMs : 0.0;
      snap.hasOutputLatency = hasActiveCaps_ && activeCaps_.hasOutputLatency;
      snap.reportedOutputLatencyMs = hasActiveCaps_ ? activeCaps_.reportedOutputLatencyMs : 0.0;
    }
    snap.callbackTiming = pipeline_.getCallbackMetrics();
    const double budgetUs = snap.sampleRateHz > 0
        ? (static_cast<double>(snap.bufferFrames) * 1e6 / static_cast<double>(snap.sampleRateHz))
        : 2666.7;
    snap.cpuLoadPercent = budgetUs > 0.0 ? (snap.callbackTiming.avgUs / budgetUs) * 100.0 : 0.0;
    snap.underruns = pipeline_.getUnderruns();
    snap.overruns = pipeline_.getOverruns();
    snap.xrunRecoveryCount = pipeline_.getRecoveryCount();
    snap.deviceDisconnectCount = pipeline_.getDisconnectCount();
    snap.captureQueueFrames = pipeline_.getCaptureQueueFrames();
    snap.renderQueueFrames = pipeline_.getRenderQueueFrames();
    snap.startupPrimedFrames = pipeline_.getStartupPrimedFrames();
    snap.renderQueueCapFrames = pipeline_.getRenderQueueCapFrames();
    snap.captureStaleDrops = pipeline_.getCaptureStaleDrops();
    snap.renderOverflowDrops = pipeline_.getRenderOverflowDrops();
    snap.workerDeadlineMisses = pipeline_.getWorkerDeadlineMisses();
    snap.duplexBlocksProcessed = pipeline_.getDuplexBlocks();
    return snap;
  }

  SabAudioPipeline& pipeline_;

  // Dedicated COM STA control thread
  std::thread staThread_;
  std::mutex staMutex_;
  std::condition_variable staCv_;
  std::queue<std::function<void()>> staQueue_;
  bool staRunning_ = false;

  // Driver state (mutated only on STA thread; cwASIOload/cwASIOunload strictly on staThread_)
  cwASIODriver* driver_ = nullptr;
  cwASIOCallbacks callbacks_{};
  std::vector<cwASIOBufferInfo> bufferInfos_;
  std::uint32_t totalInputChannels_ = 0;
  std::uint32_t totalOutputChannels_ = 0;
  std::vector<std::uint32_t> activeSampleRates_;
  std::vector<std::uint32_t> activeSupportedBuffers_;
  AsioStartRequest lastStartRequest_{};

  // Realtime callback mirrors (written before rtBufferSwitchEnabled_=true, read-only in RT thread)
  std::uint32_t activeBufferFrames_ = 0;
  std::uint32_t activeInputChannels_ = 0;
  std::uint32_t activeOutputChannels_ = 0;
  std::atomic<bool> rtBufferSwitchEnabled_{false};
  std::atomic<bool> rtUsesOutputReady_{false};
  std::atomic<cwASIODriver*> rtDriver_{nullptr};
  void* rtInputBuffers_[kMaxIoChannels][2] = {};
  void* rtOutputBuffers_[kMaxIoChannels][2] = {};
  SampleFormat rtInputFormats_[kMaxIoChannels] = {};
  SampleFormat rtOutputFormats_[kMaxIoChannels] = {};

  // Snapshot state guarded for non-RT telemetry readers
  mutable std::mutex stateMutex_;
  std::string state_ = "stopped";
  std::string lastError_;
  std::string activeDeviceId_;
  std::string activeDeviceName_;
  std::string activeDriverName_;
  std::uint32_t activeSampleRateHz_ = 48000;
  bool hasActiveCaps_ = false;
  AsioCapabilities activeCaps_{};
};

} // namespace

IAsioHost* createPlatformAsioHost(SabAudioPipeline& pipeline) {
  return new Win32CwAsioHost(pipeline);
}

} // namespace teac144::asio

#else

namespace teac144::asio {

namespace {

/**
 * Honest non-Windows / missing-ASIO-SDK host implementation.
 * Reports zero fake drivers and states the exact missing build prerequisite.
 */
class UnavailableAsioHost final : public IAsioHost {
 public:
  explicit UnavailableAsioHost(SabAudioPipeline& pipeline) : pipeline_(pipeline) {}

  bool isBuildPlatformSupported() const noexcept override {
#if defined(_WIN32)
    return true;
#else
    return false;
#endif
  }

  bool isAsioSdkCompiled() const noexcept override { return false; }

  std::string getUnavailableReason() const override {
#if defined(_WIN32)
    return "Addon compilado sin Steinberg ASIO SDK. Definí ASIO_SDK_DIR apuntando al SDK oficial antes de ejecutar npm run build:asio.";
#else
    return "El backend nativo ASIO solo está disponible en Windows x64 con Steinberg ASIO SDK (ASIO_SDK_DIR).";
#endif
  }

  std::vector<AsioDriverDescriptor> enumerateDrivers() override {
    return {};
  }

  AsioOperationResult start(const AsioStartRequest& /*req*/) override {
    AsioOperationResult res;
    res.ok = false;
    res.error = getUnavailableReason();
    res.status = getStatus();
    return res;
  }

  AsioOperationResult stop() override {
    pipeline_.setRunning(false);
    AsioOperationResult res;
    res.ok = true;
    res.status = getStatus();
    return res;
  }

  AsioOperationResult recover() override {
    AsioOperationResult res;
    res.ok = false;
    res.error = getUnavailableReason();
    res.status = getStatus();
    return res;
  }

  AsioOperationResult openControlPanel() override {
    AsioOperationResult res;
    res.ok = false;
    res.error = getUnavailableReason();
    res.status = getStatus();
    return res;
  }

  bool refreshLatencies() override {
    return false;
  }

  AsioStatusSnapshot getStatus() const override {
    AsioStatusSnapshot snap;
    snap.buildPlatformSupported = isBuildPlatformSupported();
    snap.asioSdkCompiled = false;
    snap.state = "uninitialized";
    snap.lastError = getUnavailableReason();
    snap.callbackTiming = pipeline_.getCallbackMetrics();
    snap.underruns = pipeline_.getUnderruns();
    snap.overruns = pipeline_.getOverruns();
    snap.captureQueueFrames = pipeline_.getCaptureQueueFrames();
    snap.renderQueueFrames = pipeline_.getRenderQueueFrames();
    snap.startupPrimedFrames = pipeline_.getStartupPrimedFrames();
    snap.renderQueueCapFrames = pipeline_.getRenderQueueCapFrames();
    snap.duplexBlocksProcessed = pipeline_.getDuplexBlocks();
    return snap;
  }

  bool getCapabilities(AsioCapabilities& /*out*/) const override { return false; }

  void dispose() override {
    pipeline_.setRunning(false);
  }

 private:
  SabAudioPipeline& pipeline_;
};

} // namespace

IAsioHost* createPlatformAsioHost(SabAudioPipeline& pipeline) {
  return new UnavailableAsioHost(pipeline);
}

} // namespace teac144::asio

#endif
