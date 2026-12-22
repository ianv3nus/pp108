#include "asio_host.hpp"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <functional>
#include <iomanip>
#include <memory>
#include <mutex>
#include <queue>
#include <set>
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

std::string cwNarrowFromWide(const wchar_t* ws) {
  if (!ws || ws[0] == L'\0') return {};
  const int needed = WideCharToMultiByte(CP_UTF8, 0, ws, -1, nullptr, 0, nullptr, nullptr);
  if (needed <= 1) return {};
  std::string out(static_cast<std::size_t>(needed - 1), '\0');
  WideCharToMultiByte(CP_UTF8, 0, ws, -1, out.data(), needed, nullptr, nullptr);
  return out;
}

std::wstring cwWideFromUtf8(const std::string& s) {
  if (s.empty()) return {};
  const int needed = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
  if (needed <= 1) return {};
  std::wstring out(static_cast<std::size_t>(needed - 1), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, out.data(), needed);
  return out;
}

std::string cwFormatHex(std::uintptr_t val) {
  std::ostringstream oss;
  oss << "0x" << std::hex << std::uppercase << val;
  return oss.str();
}

std::string cwFormatHresult(long hr) {
  std::ostringstream oss;
  oss << "0x" << std::hex << std::uppercase << std::setw(8) << std::setfill('0')
      << static_cast<std::uint32_t>(hr);
  const std::uint32_t u = static_cast<std::uint32_t>(hr);
  switch (u) {
    case 0x00000000u: oss << " (S_OK)"; break;
    case 0x00000001u: oss << " (S_FALSE)"; break;
    case 0x80004005u: oss << " (E_FAIL)"; break;
    case 0x80070057u: oss << " (E_INVALIDARG)"; break;
    case 0x80040154u: oss << " (REGDB_E_CLASSNOTREG)"; break;
    case 0x80040111u: oss << " (CLASS_E_CLASSNOTAVAILABLE)"; break;
    case 0x80010106u: oss << " (RPC_E_CHANGED_MODE)"; break;
    case 0x800401F0u: oss << " (CO_E_NOTINITIALIZED)"; break;
    default: break;
  }
  return oss.str();
}

std::string cwAsioErrorName(long rc) {
  switch (rc) {
    case ASE_OK: return "ASE_OK (0)";
    case ASE_SUCCESS: return "ASE_SUCCESS (0x3F4847A0)";
    case ASE_NotPresent: return "ASE_NotPresent (-1000)";
    case ASE_HWMalfunction: return "ASE_HWMalfunction (-999)";
    case ASE_InvalidParameter: return "ASE_InvalidParameter (-998)";
    case ASE_InvalidMode: return "ASE_InvalidMode (-997)";
    case ASE_SPNotAdvancing: return "ASE_SPNotAdvancing (-996)";
    case ASE_NoClock: return "ASE_NoClock (-995)";
    case ASE_NoMemory: return "ASE_NoMemory (-994)";
    default: {
      std::ostringstream oss;
      oss << "ASIO_ERR(" << rc << ")";
      return oss.str();
    }
  }
}

std::string cwUtcTimestampNow() {
  const auto now = std::chrono::system_clock::now();
  const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(
      now.time_since_epoch()) % 1000;
  const std::time_t tt = std::chrono::system_clock::to_time_t(now);
  std::tm utcTm{};
  gmtime_s(&utcTm, &tt);
  std::ostringstream oss;
  oss << std::put_time(&utcTm, "%Y-%m-%dT%H:%M:%S")
      << '.' << std::setw(3) << std::setfill('0') << ms.count() << 'Z';
  return oss.str();
}

std::string cwSanitizeLogText(const std::string& text) {
  std::string out;
  out.reserve(text.size());
  for (char c : text) {
    if (c == '\r' || c == '\n' || c == '\t') {
      out.push_back(' ');
    } else {
      out.push_back(c);
    }
  }
  return out;
}

class AsioDiagLogger {
 public:
  void setLogFilePath(const std::string& path) {
    std::lock_guard<std::mutex> lock(mu_);
    logFilePath_ = path;
    logFilePathW_ = cwWideFromUtf8(path);
  }

  void log(const char* level, const char* stage, const std::string& message) {
    const std::string line = cwUtcTimestampNow() + " [" + level + "] [native:" + stage + "] " +
                             cwSanitizeLogText(message);
    std::lock_guard<std::mutex> lock(mu_);
    if (pendingEvents_.size() >= kMaxPendingEvents) {
      pendingEvents_.erase(pendingEvents_.begin());
    }
    pendingEvents_.push_back(line);
    if (!logFilePathW_.empty()) {
      FILE* fp = nullptr;
      if (_wfopen_s(&fp, logFilePathW_.c_str(), L"ab") == 0 && fp) {
        std::fwrite(line.data(), 1, line.size(), fp);
        std::fwrite("\n", 1, 1, fp);
        std::fflush(fp);
        std::fclose(fp);
      }
    }
  }

  std::vector<std::string> consumeEvents() {
    std::lock_guard<std::mutex> lock(mu_);
    std::vector<std::string> out;
    out.swap(pendingEvents_);
    return out;
  }

 private:
  static constexpr std::size_t kMaxPendingEvents = 256;
  std::mutex mu_;
  std::string logFilePath_;
  std::wstring logFilePathW_;
  std::vector<std::string> pendingEvents_;
};

struct CwWindowSnapshot {
  std::uintptr_t hwnd = 0;
  std::string className;
  std::string title;
  std::string childTexts;
  bool visible = false;
  bool enabled = true;
  std::uintptr_t ownerHwnd = 0;
};

// Strictly read-only bounded text fetch using SMTO_ABORTIFHUNG so a hung or blocked
// STA driver window can never deadlock the watcher thread or Electron's main thread.
std::string cwReadWindowTextSafe(HWND hwnd, std::size_t maxChars = 512) {
  if (!hwnd || maxChars == 0) return {};
  std::wstring buf(maxChars + 1, L'\0');
  DWORD_PTR chars = 0;
  const LRESULT ok = SendMessageTimeoutW(
      hwnd,
      WM_GETTEXT,
      static_cast<WPARAM>(buf.size()),
      reinterpret_cast<LPARAM>(buf.data()),
      SMTO_ABORTIFHUNG | SMTO_BLOCK,
      150,
      &chars);
  if (!ok || chars == 0) return {};
  buf.back() = L'\0';
  return cwSanitizeLogText(cwNarrowFromWide(buf.c_str()));
}

struct CwChildEnumCtx {
  std::string collected;
  std::size_t visited = 0;
};

BOOL CALLBACK cwEnumChildTextProc(HWND child, LPARAM lp) {
  auto* ctx = reinterpret_cast<CwChildEnumCtx*>(lp);
  if (!ctx || ctx->collected.size() > 600 || ctx->visited >= 32) return FALSE;
  ++ctx->visited;
  wchar_t cls[64] = {};
  GetClassNameW(child, cls, 64);
  if (_wcsicmp(cls, L"Static") != 0 && _wcsicmp(cls, L"Button") != 0) {
    return TRUE;
  }
  const std::string text = cwReadWindowTextSafe(child, 512);
  if (!text.empty()) {
    if (!ctx->collected.empty()) ctx->collected += " | ";
    ctx->collected += text;
  }
  return TRUE;
}

struct CwTopEnumCtx {
  DWORD pid = 0;
  HWND ignoreHwnd = nullptr;
  std::size_t textExtracted = 0;
  std::vector<CwWindowSnapshot>* out = nullptr;
};

BOOL CALLBACK cwEnumTopWindowProc(HWND hwnd, LPARAM lp) {
  auto* ctx = reinterpret_cast<CwTopEnumCtx*>(lp);
  if (!ctx || !ctx->out) return FALSE;
  if (hwnd == ctx->ignoreHwnd) return TRUE;
  DWORD winPid = 0;
  GetWindowThreadProcessId(hwnd, &winPid);
  if (winPid != ctx->pid) return TRUE;

  CwWindowSnapshot snap;
  snap.hwnd = reinterpret_cast<std::uintptr_t>(hwnd);
  wchar_t cls[128] = {};
  GetClassNameW(hwnd, cls, 128);
  snap.className = cwNarrowFromWide(cls);

  snap.visible = IsWindowVisible(hwnd) != FALSE;
  snap.enabled = IsWindowEnabled(hwnd) != FALSE;
  snap.ownerHwnd = reinterpret_cast<std::uintptr_t>(GetWindow(hwnd, GW_OWNER));

  const bool wantsText = (snap.className == "#32770" || snap.visible) && ctx->textExtracted < 24;
  if (wantsText) {
    ++ctx->textExtracted;
    snap.title = cwReadWindowTextSafe(hwnd, 512);
    CwChildEnumCtx childCtx;
    EnumChildWindows(hwnd, cwEnumChildTextProc, reinterpret_cast<LPARAM>(&childCtx));
    snap.childTexts = std::move(childCtx.collected);
  }
  ctx->out->push_back(std::move(snap));
  return TRUE;
}

std::vector<CwWindowSnapshot> cwCaptureProcessWindows(HWND ignoreHwnd) {
  std::vector<CwWindowSnapshot> out;
  CwTopEnumCtx ctx{GetCurrentProcessId(), ignoreHwnd, 0, &out};
  EnumWindows(cwEnumTopWindowProc, reinterpret_cast<LPARAM>(&ctx));
  return out;
}

std::string cwSummarizeWindow(const CwWindowSnapshot& w) {
  std::ostringstream oss;
  oss << "hwnd=" << cwFormatHex(w.hwnd)
      << " class=\"" << w.className << "\""
      << " visible=" << (w.visible ? "true" : "false")
      << " enabled=" << (w.enabled ? "true" : "false")
      << " owner=" << cwFormatHex(w.ownerHwnd)
      << " title=\"" << w.title << "\"";
  if (!w.childTexts.empty()) {
    oss << " text=\"" << w.childTexts << "\"";
  }
  return oss.str();
}

// Non-RT background watcher that records any driver modal dialog or popup window
// appearing during blocking ASIO control calls (init, createBuffers, start, stop, etc.).
// Never dismisses dialogs and never alters driver settings.
class ScopedCwWindowWatch {
 public:
  ScopedCwWindowWatch(
      AsioDiagLogger& logger,
      HWND ignoreHwnd,
      std::string stage,
      std::string driverLabel,
      std::vector<std::string>* outDetected)
      : logger_(logger),
        ignoreHwnd_(ignoreHwnd),
        stage_(std::move(stage)),
        driverLabel_(std::move(driverLabel)),
        outDetected_(outDetected) {
    const auto initial = cwCaptureProcessWindows(ignoreHwnd_);
    for (const auto& w : initial) {
      baseline_.insert(w.hwnd);
    }
    watcher_ = std::thread([this]() {
      try {
        std::unique_lock<std::mutex> lock(mu_);
        while (!stop_) {
          cv_.wait_for(lock, std::chrono::milliseconds(350), [this]() { return stop_; });
          if (stop_) break;
          lock.unlock();
          scanAndRecord();
          lock.lock();
        }
      } catch (...) {
        // Never allow diagnostic watcher exceptions to terminate the host process.
      }
    });
  }

  ~ScopedCwWindowWatch() {
    stop();
  }

  void stop() {
    {
      std::lock_guard<std::mutex> lock(mu_);
      if (stop_) return;
      stop_ = true;
    }
    cv_.notify_all();
    if (watcher_.joinable()) watcher_.join();
    scanAndRecord();
  }

  ScopedCwWindowWatch(const ScopedCwWindowWatch&) = delete;
  ScopedCwWindowWatch& operator=(const ScopedCwWindowWatch&) = delete;

 private:
  void scanAndRecord() {
    const auto current = cwCaptureProcessWindows(ignoreHwnd_);
    for (const auto& w : current) {
      if (baseline_.find(w.hwnd) != baseline_.end()) continue;
      if (reported_.find(w.hwnd) != reported_.end()) continue;
      reported_.insert(w.hwnd);
      const std::string summary = cwSummarizeWindow(w);
      const bool isModalDialog = (w.className == "#32770");
      logger_.log(
          isModalDialog ? "WARN" : "INFO",
          "dialog-detected",
          "stage=" + stage_ + " driver=\"" + driverLabel_ + "\" " +
              (isModalDialog ? "[WIN32-DIALOG] " : "[WINDOW] ") + summary);
      if (outDetected_ && (isModalDialog || w.visible || !w.title.empty())) {
        outDetected_->push_back("[" + stage_ + "] " + summary);
      }
    }
  }

  AsioDiagLogger& logger_;
  HWND ignoreHwnd_ = nullptr;
  std::string stage_;
  std::string driverLabel_;
  std::vector<std::string>* outDetected_ = nullptr;
  std::set<std::uintptr_t> baseline_;
  std::set<std::uintptr_t> reported_;
  std::mutex mu_;
  std::condition_variable cv_;
  bool stop_ = false;
  std::thread watcher_;
};

LRESULT CALLBACK cwHostWndProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
  return DefWindowProcW(hwnd, msg, wp, lp);
}

struct CwRegistryAsioEntry {
  std::string keyName;
  std::string description;
  std::string clsidString;
};

struct CwEnumCallbackContext {
  std::vector<CwRegistryAsioEntry> entries;
  AsioDiagLogger* logger = nullptr;
  std::size_t rawIndex = 0;
};

bool onCwEnumDriver(void* context, char const* name, char const* id, char const* description) {
  auto* ctx = static_cast<CwEnumCallbackContext*>(context);
  if (!ctx) return false;
  const std::size_t idx = ctx->rawIndex++;
  const std::string rawName = name ? std::string(name) : std::string();
  const std::string rawId = id ? std::string(id) : std::string();
  const std::string rawDesc = description ? std::string(description) : std::string();

  if (rawId.empty()) {
    if (ctx->logger) {
      ctx->logger->log(
          "WARN",
          "enumerate",
          "rawIndex=" + std::to_string(idx) + " skipped=missing-clsid name=\"" + rawName +
              "\" description=\"" + rawDesc + "\"");
    }
    return true;
  }
  cwASIOGUID parsed{};
  if (!cwASIOtoGUID(id, &parsed)) {
    if (ctx->logger) {
      ctx->logger->log(
          "WARN",
          "enumerate",
          "rawIndex=" + std::to_string(idx) + " skipped=invalid-guid name=\"" + rawName +
              "\" id=\"" + rawId + "\" description=\"" + rawDesc + "\"");
    }
    return true;
  }
  CwRegistryAsioEntry entry;
  entry.keyName = !rawName.empty() ? rawName : rawId;
  entry.description = !rawDesc.empty() ? rawDesc : entry.keyName;
  entry.clsidString = rawId;
  if (ctx->logger) {
    const std::string hint = detectCwManufacturerHint(entry.description + " " + entry.keyName);
    ctx->logger->log(
        "INFO",
        "enumerate",
        "rawIndex=" + std::to_string(idx) + " keyName=\"" + entry.keyName +
            "\" description=\"" + entry.description + "\" clsid=" + entry.clsidString +
            " manufacturer=" + hint);
  }
  ctx->entries.push_back(std::move(entry));
  return true;
}

std::vector<CwRegistryAsioEntry> scanCwAsioRegistry(AsioDiagLogger* logger, int* outEnumRc = nullptr) {
  CwEnumCallbackContext ctx;
  ctx.logger = logger;
  const int enumRc = cwASIOenumerate(&onCwEnumDriver, &ctx);
  if (outEnumRc) *outEnumRc = enumRc;
  if (logger) {
    logger->log(
        enumRc == 0 ? "INFO" : "WARN",
        "enumerate",
        "cwASIOenumerate rc=" + std::to_string(enumRc) +
            " validEntries=" + std::to_string(ctx.entries.size()) +
            " rawEntries=" + std::to_string(ctx.rawIndex));
  }
  return ctx.entries;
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
    // Lazy STA initialization: do NOT spawn COM threads or create Win32 windows
    // during addon require() / app startup.
  }

  ~Win32CwAsioHost() override {
    dispose();
    stopStaThread();
  }

  bool isSafeToDestroy() const noexcept override {
    if (!staStarted_.load(std::memory_order_acquire)) {
      return true;
    }
    return !staBusy_.load(std::memory_order_acquire) &&
           !staWedged_.load(std::memory_order_acquire);
  }

  bool isBuildPlatformSupported() const noexcept override { return true; }
  bool isAsioSdkCompiled() const noexcept override { return true; }
  std::string getUnavailableReason() const override { return {}; }

  void setDiagnosticLogPath(const std::string& filePath) override {
    diagLogger_.setLogFilePath(filePath);
    diagLogger_.log(
        "INFO",
        "host-init",
        "Win32CwAsioHost diagnostic log attached path=\"" + filePath + "\" hostHwnd=" +
            cwFormatHex(reinterpret_cast<std::uintptr_t>(hostHwnd_.load(std::memory_order_acquire))));
  }

  std::vector<std::string> consumeDiagnosticEvents() override {
    return diagLogger_.consumeEvents();
  }

  std::vector<AsioDriverDescriptor> enumerateDrivers() override {
    std::vector<AsioDriverDescriptor> out;
    std::string failReason;
    std::vector<std::string> dialogs;
    auto timedOutFlag = std::make_shared<std::atomic<bool>>(false);
    const bool ok = runOnStaWithTimeout<std::vector<AsioDriverDescriptor>>(
        "enumerateDrivers",
        "",
        15000,
        [this, timedOutFlag]() { return enumerateDriversOnSta(timedOutFlag.get()); },
        out,
        failReason,
        dialogs,
        timedOutFlag);
    if (!ok) {
      diagLogger_.log("ERROR", "enumerateDrivers", "aborted/timed-out: " + failReason);
      setErrorState("error", failReason, "enumerate", "TIMEOUT_OR_BUSY", dialogs);
    }
    return out;
  }

  AsioOperationResult start(const AsioStartRequest& req) override {
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      lastStartRequest_ = req;
      lastRequestedSampleRateHz_ = req.sampleRateHz;
      lastRequestedBufferFrames_ = req.preferredBufferFrames;
    }
    diagLogger_.log(
        "INFO",
        "start-request",
        "deviceId=\"" + req.deviceId + "\" requestedSampleRateHz=" +
            std::to_string(req.sampleRateHz) +
            " requestedBufferFrames=" + std::to_string(req.preferredBufferFrames) +
            " requestedInCh=" + std::to_string(req.requestedInputChannels) +
            " requestedOutCh=" + std::to_string(req.requestedOutputChannels));

    AsioOperationResult res;
    std::string failReason;
    std::vector<std::string> dialogs;
    auto timedOutFlag = std::make_shared<std::atomic<bool>>(false);
    const bool ok = runOnStaWithTimeout<AsioOperationResult>(
        "start",
        req.deviceId,
        12000,
        [this, req, timedOutFlag]() { return startOnSta(req, timedOutFlag.get()); },
        res,
        failReason,
        dialogs,
        timedOutFlag);
    if (!ok) {
      res.ok = false;
      res.error = failReason;
      res.errorStage = "timeout";
      res.errorCode = "TIMEOUT_OR_BUSY";
      res.detectedDialogs = dialogs;
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
    }
    return res;
  }

  AsioOperationResult stop() override {
    AsioOperationResult res;
    if (!staStarted_.load(std::memory_order_acquire)) {
      res.ok = true;
      res.status = buildStatusSnapshot();
      return res;
    }
    std::string failReason;
    std::vector<std::string> dialogs;
    const std::string activeName = getActiveDeviceNameCopy();
    const bool ok = runOnStaWithTimeout<AsioOperationResult>(
        "stop",
        activeName,
        12000,
        [this]() { return stopOnSta(); },
        res,
        failReason,
        dialogs);
    if (!ok) {
      res.ok = false;
      res.error = failReason;
      res.errorStage = "stop";
      res.errorCode = "TIMEOUT_OR_BUSY";
      res.detectedDialogs = dialogs;
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
    }
    return res;
  }

  AsioOperationResult recover() override {
    AsioStartRequest saved;
    {
      std::lock_guard<std::mutex> lock(stateMutex_);
      saved = lastStartRequest_;
    }
    AsioOperationResult res;
    std::string failReason;
    std::vector<std::string> dialogs;
    const bool ok = runOnStaWithTimeout<AsioOperationResult>(
        "recover",
        saved.deviceId,
        12000,
        [this, saved]() {
          diagLogger_.log("INFO", "recover", "recovering deviceId=\"" + saved.deviceId + "\"");
          setState("recovering", "");
          stopAndDisposeDriverOnSta();
          pipeline_.incrementRecoveryCount();
          if (saved.deviceId.empty() && activeDeviceId_.empty()) {
            AsioOperationResult r;
            r.ok = false;
            r.errorStage = "recover";
            r.errorCode = "NO_PREVIOUS_DEVICE";
            r.error = "No hay ningún driver ASIO previo para recuperar.";
            setErrorState("error", r.error, r.errorStage, r.errorCode, {});
            r.status = buildStatusSnapshot();
            return r;
          }
          AsioStartRequest next = saved;
          if (next.deviceId.empty()) next.deviceId = activeDeviceId_;
          return startOnSta(next);
        },
        res,
        failReason,
        dialogs);
    if (!ok) {
      res.ok = false;
      res.error = failReason;
      res.errorStage = "recover";
      res.errorCode = "TIMEOUT_OR_BUSY";
      res.detectedDialogs = dialogs;
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
    }
    return res;
  }

  AsioOperationResult openControlPanel() override {
    AsioOperationResult res;
    if (!staStarted_.load(std::memory_order_acquire) ||
        !hasDriverInstance_.load(std::memory_order_acquire)) {
      res.ok = false;
      res.errorStage = "controlPanel";
      res.errorCode = "NO_ACTIVE_DRIVER";
      res.error = "No hay ningún driver ASIO activo.";
      res.status = buildStatusSnapshot();
      return res;
    }
    std::string failReason;
    std::vector<std::string> dialogs;
    const std::string activeName = getActiveDeviceNameCopy();
    const bool ok = runOnStaWithTimeout<AsioOperationResult>(
        "controlPanel",
        activeName,
        30000,
        [this]() {
          AsioOperationResult r;
          if (!driver_ || !driver_->lpVtbl || !driver_->lpVtbl->controlPanel) {
            r.ok = false;
            r.errorStage = "controlPanel";
            r.errorCode = "NO_ACTIVE_DRIVER";
            r.error = "No hay ningún driver ASIO activo.";
            r.status = buildStatusSnapshot();
            return r;
          }
          ScopedCwWindowWatch watch(diagLogger_, getSysHwnd(), "controlPanel", activeDeviceName_, &r.detectedDialogs);
          const auto t0 = std::chrono::steady_clock::now();
          const cwASIOError rc = driver_->lpVtbl->controlPanel(driver_);
          const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(
              std::chrono::steady_clock::now() - t0).count();
          watch.stop();
          r.ok = (rc == ASE_OK || rc == ASE_SUCCESS);
          diagLogger_.log(
              r.ok ? "INFO" : "WARN",
              "controlPanel",
              "rc=" + cwAsioErrorName(rc) + " elapsedMs=" + std::to_string(ms));
          if (!r.ok) {
            const std::string errMsg = readCwErrorMessage(driver_);
            r.errorStage = "controlPanel";
            r.errorCode = cwAsioErrorName(rc);
            r.error = !errMsg.empty() ? errMsg : "No se pudo abrir el panel de control ASIO.";
          }
          r.status = buildStatusSnapshot();
          return r;
        },
        res,
        failReason,
        dialogs);
    if (!ok) {
      res.ok = false;
      res.error = failReason;
      res.errorStage = "controlPanel";
      res.errorCode = "TIMEOUT_OR_BUSY";
      res.detectedDialogs = dialogs;
      res.status = buildStatusSnapshot();
    }
    return res;
  }

  bool refreshLatencies() override {
    if (!staStarted_.load(std::memory_order_acquire)) {
      return false;
    }
    bool out = false;
    std::string failReason;
    std::vector<std::string> dialogs;
    const std::string activeName = getActiveDeviceNameCopy();
    const bool ok = runOnStaWithTimeout<bool>(
        "refreshLatencies",
        activeName,
        3000,
        [this]() {
          if (!driver_ || !driver_->lpVtbl || !driver_->lpVtbl->getLatencies) return false;
          long inLatSamples = 0, outLatSamples = 0;
          const cwASIOError rc = driver_->lpVtbl->getLatencies(driver_, &inLatSamples, &outLatSamples);
          if (rc != ASE_OK) return false;
          std::lock_guard<std::mutex> lock(stateMutex_);
          if (!hasActiveCaps_ || activeSampleRateHz_ == 0) return false;
          activeCaps_.hasInputLatency = true;
          activeCaps_.reportedInputLatencyMs = static_cast<double>(inLatSamples) * 1000.0 / activeSampleRateHz_;
          activeCaps_.hasOutputLatency = true;
          activeCaps_.reportedOutputLatencyMs = static_cast<double>(outLatSamples) * 1000.0 / activeSampleRateHz_;
          return true;
        },
        out,
        failReason,
        dialogs);
    return ok && out;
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
    if (!staStarted_.load(std::memory_order_acquire)) {
      return;
    }
    int dummy = 0;
    std::string failReason;
    std::vector<std::string> dialogs;
    const std::string activeName = getActiveDeviceNameCopy();
    const bool ok = runOnStaWithTimeout<int>(
        "dispose",
        activeName,
        5000,
        [this]() {
          stopAndDisposeDriverOnSta();
          return 0;
        },
        dummy,
        failReason,
        dialogs);
    if (!ok) {
      diagLogger_.log("ERROR", "dispose", "timed-out/busy during dispose: " + failReason);
    }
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

  HWND getSysHwnd() const noexcept {
    HWND h = hostHwnd_.load(std::memory_order_acquire);
    return h ? h : GetDesktopWindow();
  }

  void startStaThread() {
    staWakeEvent_ = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    staRunning_ = true;
    auto readyState = std::make_shared<std::atomic<bool>>(false);
    auto readyMu = std::make_shared<std::mutex>();
    auto readyCv = std::make_shared<std::condition_variable>();

    staThread_ = std::thread([this, readyState, readyMu, readyCv]() {
      const HRESULT comHr = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
      diagLogger_.log(
          SUCCEEDED(comHr) || comHr == RPC_E_CHANGED_MODE ? "INFO" : "ERROR",
          "sta-thread",
          "CoInitializeEx(COINIT_APARTMENTTHREADED) hr=" + cwFormatHresult(comHr));

      HINSTANCE hInst = GetModuleHandleW(nullptr);
      WNDCLASSEXW wc{};
      wc.cbSize = sizeof(wc);
      wc.lpfnWndProc = cwHostWndProc;
      wc.hInstance = hInst;
      wc.lpszClassName = L"TEAC144_ASIO_HOST_WND_CLASS";
      const ATOM clsAtom = RegisterClassExW(&wc);
      HWND hwnd = nullptr;
      if (clsAtom != 0 || GetLastError() == ERROR_CLASS_ALREADY_EXISTS) {
        hwnd = CreateWindowExW(
            0,
            L"TEAC144_ASIO_HOST_WND_CLASS",
            L"TEAC 144 ASIO Host",
            WS_OVERLAPPED,
            0, 0, 0, 0,
            nullptr,
            nullptr,
            hInst,
            nullptr);
      }
      hostHwnd_.store(hwnd, std::memory_order_release);
      diagLogger_.log(
          hwnd ? "INFO" : "WARN",
          "sta-thread",
          "hostHwnd=" + cwFormatHex(reinterpret_cast<std::uintptr_t>(hwnd)) +
              (hwnd ? " (hidden owned STA window)" : " (fallback GetDesktopWindow)"));

      {
        std::lock_guard<std::mutex> lock(*readyMu);
        readyState->store(true, std::memory_order_release);
      }
      readyCv->notify_one();

      while (true) {
        // Pump Win32 messages required by COM STA apartments & driver windows.
        // Zero host mutexes are held during DispatchMessageW, and cwHostWndProc only
        // forwards to DefWindowProcW (never re-entering host state or staQueue_).
        // Cap messages per iteration so WM_TIMER/WM_PAINT floods cannot starve control tasks.
        constexpr int kMaxMessagesPerPump = 64;
        MSG msg{};
        int pumped = 0;
        while (pumped < kMaxMessagesPerPump && PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
          ++pumped;
          if (msg.message == WM_QUIT) {
            continue;
          }
          TranslateMessage(&msg);
          DispatchMessageW(&msg);
        }

        std::function<void()> task;
        {
          std::unique_lock<std::mutex> lock(staMutex_);
          if (!staQueue_.empty()) {
            task = std::move(staQueue_.front());
            staQueue_.pop();
          } else if (!staRunning_) {
            break;
          }
        }

        if (task) {
          task();
          continue;
        }

        if (staWakeEvent_) {
          MsgWaitForMultipleObjectsEx(1, &staWakeEvent_, 250, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
        } else {
          std::this_thread::sleep_for(std::chrono::milliseconds(10));
        }
      }

      if (hwnd) {
        DestroyWindow(hwnd);
        hostHwnd_.store(nullptr, std::memory_order_release);
      }
      if (clsAtom != 0) {
        UnregisterClassW(L"TEAC144_ASIO_HOST_WND_CLASS", hInst);
      }
      if (SUCCEEDED(comHr)) {
        CoUninitialize();
      }
      {
        std::lock_guard<std::mutex> lock(staExitMu_);
        staExited_ = true;
      }
      staExitCv_.notify_all();
    });

    std::unique_lock<std::mutex> rlock(*readyMu);
    readyCv->wait_for(rlock, std::chrono::milliseconds(2000), [&readyState]() {
      return readyState->load(std::memory_order_acquire);
    });
  }

  bool ensureStaThreadStarted() {
    if (staStarted_.load(std::memory_order_acquire)) {
      return !staShuttingDown_.load(std::memory_order_acquire) &&
             !staWedged_.load(std::memory_order_acquire);
    }
    std::lock_guard<std::mutex> lock(staLifecycleMu_);
    if (staShuttingDown_.load(std::memory_order_acquire) ||
        staWedged_.load(std::memory_order_acquire)) {
      return false;
    }
    if (!staStarted_.load(std::memory_order_acquire)) {
      startStaThread();
      staStarted_.store(true, std::memory_order_release);
    }
    return true;
  }

  void stopStaThread() {
    staShuttingDown_.store(true, std::memory_order_release);
    std::lock_guard<std::mutex> lifeLock(staLifecycleMu_);
    if (!staStarted_.load(std::memory_order_acquire)) {
      return;
    }
    {
      std::lock_guard<std::mutex> lock(staMutex_);
      staRunning_ = false;
    }
    if (staWakeEvent_) {
      SetEvent(staWakeEvent_);
    }
    bool exited = true;
    if (staThread_.joinable()) {
      std::unique_lock<std::mutex> lock(staExitMu_);
      exited = staExitCv_.wait_for(
          lock, std::chrono::milliseconds(4000), [this]() { return staExited_; });
      lock.unlock();
      if (exited) {
        staThread_.join();
      } else {
        staWedged_.store(true, std::memory_order_release);
        diagLogger_.log(
            "ERROR",
            "sta-thread",
            "STA thread wedged inside ASIO driver during shutdown; detaching without closing wake handle to avoid UAF.");
        staThread_.detach();
      }
    }
    if (exited && staWakeEvent_) {
      CloseHandle(staWakeEvent_);
      staWakeEvent_ = nullptr;
    }
  }

  template <typename T>
  struct StaTaskState {
    std::mutex mu;
    std::condition_variable cv;
    bool done = false;
    bool threw = false;
    std::string exceptionText;
    T result{};
  };

  template <typename T>
  bool runOnStaWithTimeout(
      const char* stage,
      const std::string& driverLabel,
      std::uint32_t timeoutMs,
      std::function<T()> fn,
      T& outResult,
      std::string& outFailReason,
      std::vector<std::string>& outDialogs,
      const std::shared_ptr<std::atomic<bool>>& timedOutFlag = nullptr) {
    if (staWedged_.load(std::memory_order_acquire) ||
        staShuttingDown_.load(std::memory_order_acquire) ||
        !ensureStaThreadStarted()) {
      outFailReason = "El hilo ASIO está cerrándose o bloqueado en una llamada previa del driver.";
      diagLogger_.log("ERROR", stage, outFailReason);
      return false;
    }

    // Atomic compare-exchange eliminates TOCTOU race between concurrent callers.
    bool expectedBusy = false;
    if (!staBusy_.compare_exchange_strong(expectedBusy, true, std::memory_order_acq_rel)) {
      std::string busyStage;
      std::string busyDriver;
      {
        std::lock_guard<std::mutex> lock(staBusyMu_);
        busyStage = staActiveStage_;
        busyDriver = staActiveDriver_;
      }
      const auto wins = cwCaptureProcessWindows(hostHwnd_.load(std::memory_order_acquire));
      for (const auto& w : wins) {
        if (w.className == "#32770") {
          outDialogs.push_back("[busy:" + busyStage + "] " + cwSummarizeWindow(w));
        }
      }
      outFailReason = "El hilo ASIO está bloqueado en '" + busyStage +
                      (busyDriver.empty() ? "" : " (" + busyDriver + ")") +
                      "'. Revisá el log de diagnóstico o cerrá cualquier aviso del driver.";
      diagLogger_.log("ERROR", stage, outFailReason);
      return false;
    }

    auto state = std::make_shared<StaTaskState<T>>();
    const auto effectiveTimedOut =
        timedOutFlag ? timedOutFlag : std::make_shared<std::atomic<bool>>(false);
    {
      std::lock_guard<std::mutex> lock(staBusyMu_);
      staActiveStage_ = stage;
      staActiveDriver_ = driverLabel;
    }

    {
      std::lock_guard<std::mutex> lock(staMutex_);
      if (!staRunning_) {
        {
          std::lock_guard<std::mutex> bLock(staBusyMu_);
          staActiveStage_.clear();
          staActiveDriver_.clear();
        }
        staBusy_.store(false, std::memory_order_release);
        outFailReason = "El hilo ASIO no está disponible.";
        diagLogger_.log("ERROR", stage, outFailReason);
        return false;
      }
      staQueue_.push([this, state, effectiveTimedOut, stage, fn = std::move(fn)]() mutable {
        {
          struct BusyResetGuard {
            Win32CwAsioHost* host;
            ~BusyResetGuard() noexcept {
              {
                std::lock_guard<std::mutex> bLock(host->staBusyMu_);
                host->staActiveStage_.clear();
                host->staActiveDriver_.clear();
              }
              host->staBusy_.store(false, std::memory_order_release);
            }
          } resetGuard{this};
          (void)resetGuard;
          try {
            state->result = fn();
          } catch (const std::exception& ex) {
            state->threw = true;
            state->exceptionText = ex.what();
            diagLogger_.log("ERROR", stage, std::string("C++ exception: ") + ex.what());
          } catch (...) {
            state->threw = true;
            state->exceptionText = "Excepción C++ desconocida";
            diagLogger_.log("ERROR", stage, "Unknown C++ exception");
          }
          if (effectiveTimedOut->load(std::memory_order_acquire)) {
            diagLogger_.log(
                "WARN",
                "timeout-late-finish",
                "stage=" + std::string(stage) + " finally returned after caller timed out");
          }
        }
        {
          std::lock_guard<std::mutex> dlock(state->mu);
          state->done = true;
        }
        state->cv.notify_one();
      });
    }
    if (staWakeEvent_) {
      SetEvent(staWakeEvent_);
    }

    std::unique_lock<std::mutex> dlock(state->mu);
    const bool finished = state->cv.wait_for(
        dlock,
        std::chrono::milliseconds(timeoutMs),
        [&state]() { return state->done; });

    if (!finished) {
      effectiveTimedOut->store(true, std::memory_order_release);
      const auto wins = cwCaptureProcessWindows(hostHwnd_.load(std::memory_order_acquire));
      for (const auto& w : wins) {
        if (w.className == "#32770" || w.visible) {
          const std::string s = cwSummarizeWindow(w);
          diagLogger_.log("ERROR", "timeout-window", "stage=" + std::string(stage) + " " + s);
          if (w.className == "#32770") {
            outDialogs.push_back("[timeout:" + std::string(stage) + "] " + s);
          }
        }
      }
      outFailReason = "Tiempo de espera agotado (" + std::to_string(timeoutMs) +
                      " ms) en etapa '" + std::string(stage) +
                      "'. Posible ventana modal oculta o bloqueo del driver ASIO.";
      diagLogger_.log("ERROR", "timeout", outFailReason);
      return false;
    }

    if (state->threw) {
      outFailReason = "Excepción en etapa '" + std::string(stage) + "': " + state->exceptionText;
      return false;
    }

    outResult = std::move(state->result);
    return true;
  }

  std::string getActiveDeviceNameCopy() const {
    std::lock_guard<std::mutex> lock(stateMutex_);
    return activeDeviceName_;
  }

  void setState(const std::string& st, const std::string& err) {
    std::lock_guard<std::mutex> lock(stateMutex_);
    state_ = st;
    lastError_ = err;
    if (err.empty()) {
      errorStage_.clear();
      errorCode_.clear();
      lastDetectedDialogs_.clear();
    }
  }

  void setErrorState(
      const std::string& st,
      const std::string& err,
      const std::string& stage,
      const std::string& code,
      const std::vector<std::string>& dialogs) {
    std::lock_guard<std::mutex> lock(stateMutex_);
    state_ = st;
    lastError_ = err;
    errorStage_ = stage;
    errorCode_ = code;
    lastDetectedDialogs_ = dialogs;
  }

  std::vector<AsioDriverDescriptor> enumerateDriversOnSta(
      const std::atomic<bool>* cancelIfTimedOut = nullptr) {
    std::vector<AsioDriverDescriptor> out;
    int enumRc = 0;
    const auto regEntries = scanCwAsioRegistry(&diagLogger_, &enumRc);
    if (regEntries.empty()) {
      diagLogger_.log("WARN", "enumerate", "No ASIO drivers registered in HKLM\\SOFTWARE\\ASIO");
      return out;
    }

    for (std::size_t i = 0; i < regEntries.size(); ++i) {
      if (cancelIfTimedOut && cancelIfTimedOut->load(std::memory_order_acquire)) {
        diagLogger_.log(
            "WARN",
            "enumerate",
            "Stopping driver probe loop after caller timeout at index=" + std::to_string(i));
        break;
      }
      const auto& e = regEntries[i];
      AsioDriverDescriptor desc;
      desc.id = e.clsidString;
      desc.name = e.description;
      desc.driverName = e.keyName;
      desc.manufacturerHint = detectCwManufacturerHint(e.description + " " + e.keyName);
      desc.isDefault = (i == 0);

      diagLogger_.log(
          "INFO",
          "probe",
          "begin index=" + std::to_string(i) + " name=\"" + e.description +
              "\" keyName=\"" + e.keyName + "\" clsid=" + e.clsidString +
              " manufacturer=" + desc.manufacturerHint);

      // If this driver is already open, report cached live capabilities without disturbing it
      if (driver_ && activeDeviceId_ == e.clsidString) {
        desc.available = true;
        desc.maxInputChannels = totalInputChannels_;
        desc.maxOutputChannels = totalOutputChannels_;
        desc.supportedSampleRatesHz = activeSampleRates_;
        desc.supportedBufferFrames = activeSupportedBuffers_;
        diagLogger_.log(
            "INFO",
            "probe",
            "already-active reusing cached caps in=" + std::to_string(desc.maxInputChannels) +
                " out=" + std::to_string(desc.maxOutputChannels));
        out.push_back(std::move(desc));
        continue;
      }

      std::vector<std::string> probeDialogs;
      ScopedCwWindowWatch watch(diagLogger_, getSysHwnd(), "probe", e.description, &probeDialogs);

      cwASIODriver* probe = nullptr;
      const auto tLoad = std::chrono::steady_clock::now();
      const long loadRc = cwASIOload(e.clsidString.c_str(), &probe);
      const auto loadMs = std::chrono::duration_cast<std::chrono::milliseconds>(
          std::chrono::steady_clock::now() - tLoad).count();
      diagLogger_.log(
          (loadRc == 0 && probe && probe->lpVtbl) ? "INFO" : "ERROR",
          "probe-load",
          "driver=\"" + e.description + "\" clsid=" + e.clsidString +
              " cwASIOload=" + cwFormatHresult(loadRc) +
              " hasVtbl=" + ((probe && probe->lpVtbl) ? "true" : "false") +
              " elapsedMs=" + std::to_string(loadMs));
      if (loadRc != 0 || !probe || !probe->lpVtbl) {
        if (probe) cwASIOunload(probe);
        watch.stop();
        desc.available = false;
        desc.unavailableReason = "No se pudo instanciar el driver ASIO vía cwASIO (" +
                                 cwFormatHresult(loadRc) + ").";
        out.push_back(std::move(desc));
        continue;
      }

      if (probe->lpVtbl->future && !e.keyName.empty()) {
        const cwASIOError futRc = probe->lpVtbl->future(
            probe,
            kcwASIOsetInstanceName,
            const_cast<char*>(e.keyName.c_str()));
        diagLogger_.log(
            (futRc == ASE_OK || futRc == ASE_SUCCESS) ? "INFO" : "WARN",
            "probe-future",
            "kcwASIOsetInstanceName rc=" + cwAsioErrorName(futRc));
      }

      if (cancelIfTimedOut && cancelIfTimedOut->load(std::memory_order_acquire)) {
        diagLogger_.log("WARN", "probe-aborted-after-timeout", "skipping init() for driver=\"" + e.description + "\"");
        cwASIOunload(probe);
        watch.stop();
        break;
      }

      HWND sysHwnd = getSysHwnd();
      const auto tInit = std::chrono::steady_clock::now();
      const cwASIOBool initOk = probe->lpVtbl->init ? probe->lpVtbl->init(probe, sysHwnd) : ASIOFalse;
      const auto initMs = std::chrono::duration_cast<std::chrono::milliseconds>(
          std::chrono::steady_clock::now() - tInit).count();
      if (!initOk) {
        const std::string errMsg = readCwErrorMessage(probe);
        diagLogger_.log(
            "ERROR",
            "probe-init",
            "driver=\"" + e.description + "\" sysHwnd=" +
                cwFormatHex(reinterpret_cast<std::uintptr_t>(sysHwnd)) +
                " result=FALSE elapsedMs=" + std::to_string(initMs) +
                " driverError=\"" + cwSanitizeLogText(errMsg) + "\"");
        cwASIOunload(probe);
        watch.stop();
        desc.available = false;
        desc.unavailableReason = !errMsg.empty()
            ? errMsg
            : "Driver ASIO no inicializó (interfaz desconectada o en uso).";
        out.push_back(std::move(desc));
        continue;
      }
      diagLogger_.log(
          "INFO",
          "probe-init",
          "driver=\"" + e.description + "\" sysHwnd=" +
              cwFormatHex(reinterpret_cast<std::uintptr_t>(sysHwnd)) +
              " result=TRUE elapsedMs=" + std::to_string(initMs));

      long inCh = 0, outCh = 0;
      if (probe->lpVtbl->getChannels) {
        const cwASIOError chRc = probe->lpVtbl->getChannels(probe, &inCh, &outCh);
        diagLogger_.log(
            chRc == ASE_OK ? "INFO" : "WARN",
            "probe-channels",
            "rc=" + cwAsioErrorName(chRc) + " inCh=" + std::to_string(inCh) +
                " outCh=" + std::to_string(outCh));
        if (chRc == ASE_OK) {
          desc.maxInputChannels = static_cast<std::uint32_t>(std::max(0L, inCh));
          desc.maxOutputChannels = static_cast<std::uint32_t>(std::max(0L, outCh));
        }
      }

      long minSize = 0, maxSize = 0, prefSize = 0, gran = 0;
      if (probe->lpVtbl->getBufferSize) {
        const cwASIOError bsRc = probe->lpVtbl->getBufferSize(probe, &minSize, &maxSize, &prefSize, &gran);
        diagLogger_.log(
            bsRc == ASE_OK ? "INFO" : "WARN",
            "probe-buffersize",
            "rc=" + cwAsioErrorName(bsRc) + " min=" + std::to_string(minSize) +
                " max=" + std::to_string(maxSize) + " pref=" + std::to_string(prefSize) +
                " gran=" + std::to_string(gran));
        if (bsRc == ASE_OK) {
          desc.supportedBufferFrames = computeSupportedAsioBufferSizes(minSize, maxSize, prefSize, gran);
        }
      }

      if (probe->lpVtbl->getSampleRate) {
        cwASIOSampleRate curSr = 0;
        const cwASIOError srRc = probe->lpVtbl->getSampleRate(probe, &curSr);
        diagLogger_.log(
            srRc == ASE_OK ? "INFO" : "WARN",
            "probe-samplerate",
            "getSampleRate rc=" + cwAsioErrorName(srRc) +
                " currentHz=" + std::to_string(static_cast<long long>(curSr)));
      }

      if (probe->lpVtbl->canSampleRate) {
        std::ostringstream srList;
        for (std::uint32_t sr : kCwProbeSampleRates) {
          if (probe->lpVtbl->canSampleRate(probe, static_cast<cwASIOSampleRate>(sr)) == ASE_OK) {
            desc.supportedSampleRatesHz.push_back(sr);
            if (srList.tellp() > 0) srList << ",";
            srList << sr;
          }
        }
        diagLogger_.log("INFO", "probe-samplerate", "supportedHz=[" + srList.str() + "]");
      }

      desc.available = (desc.maxInputChannels > 0 || desc.maxOutputChannels > 0) &&
                       !desc.supportedBufferFrames.empty();
      if (!desc.available) {
        desc.unavailableReason = "El driver no reportó canales activos ni tamaños de buffer válidos.";
      }
      cwASIOunload(probe);
      watch.stop();
      diagLogger_.log(
          desc.available ? "INFO" : "WARN",
          "probe-done",
          "driver=\"" + e.description + "\" available=" + (desc.available ? "true" : "false") +
              " dialogs=" + std::to_string(probeDialogs.size()));
      out.push_back(std::move(desc));
    }
    return out;
  }

  AsioOperationResult startOnSta(
      const AsioStartRequest& req,
      const std::atomic<bool>* cancelIfTimedOut = nullptr) {
    AsioOperationResult res;
    setState("starting", "");
    stopAndDisposeDriverOnSta();

    int enumRc = 0;
    const auto regEntries = scanCwAsioRegistry(&diagLogger_, &enumRc);
    if (regEntries.empty()) {
      res.ok = false;
      res.errorStage = "enumerate";
      res.errorCode = "NO_DRIVERS_RC_" + std::to_string(enumRc);
      res.error = "No se encontraron drivers ASIO registrados en Windows (HKLM\\SOFTWARE\\ASIO).";
      diagLogger_.log("ERROR", "enumerate", res.error);
      setErrorState("error", res.error, res.errorStage, res.errorCode, {});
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
      res.errorStage = "select";
      res.errorCode = "DRIVER_NOT_FOUND";
      res.error = "El driver ASIO seleccionado no se encuentra registrado en el sistema.";
      diagLogger_.log("ERROR", "select", res.error + " requestedDeviceId=\"" + req.deviceId + "\"");
      setErrorState("disconnected", res.error, res.errorStage, res.errorCode, {});
      pipeline_.incrementDisconnectCount();
      res.status = buildStatusSnapshot();
      return res;
    }

    diagLogger_.log(
        "INFO",
        "select",
        "matched keyName=\"" + selected->keyName + "\" description=\"" + selected->description +
            "\" clsid=" + selected->clsidString +
            " manufacturer=" + detectCwManufacturerHint(selected->description + " " + selected->keyName));

    ScopedCwWindowWatch watch(diagLogger_, getSysHwnd(), "start", selected->description, &res.detectedDialogs);

    cwASIODriver* drv = nullptr;
    const auto tLoad = std::chrono::steady_clock::now();
    const long loadRc = cwASIOload(selected->clsidString.c_str(), &drv);
    const auto loadMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - tLoad).count();
    diagLogger_.log(
        (loadRc == 0 && drv && drv->lpVtbl) ? "INFO" : "ERROR",
        "load",
        "driver=\"" + selected->description + "\" clsid=" + selected->clsidString +
            " cwASIOload=" + cwFormatHresult(loadRc) +
            " hasVtbl=" + ((drv && drv->lpVtbl) ? "true" : "false") +
            " elapsedMs=" + std::to_string(loadMs));
    if (loadRc != 0 || !drv || !drv->lpVtbl) {
      if (drv) cwASIOunload(drv);
      watch.stop();
      res.ok = false;
      res.errorStage = "load";
      res.errorCode = cwFormatHresult(loadRc);
      res.error = "No se pudo cargar el driver ASIO vía cwASIO (" + selected->description +
                  ", " + res.errorCode + ").";
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }

    // Optional multi-instance hint; traditional Windows ASIO drivers may return ASE_InvalidParameter/ASE_NotPresent.
    if (drv->lpVtbl->future && !selected->keyName.empty()) {
      const cwASIOError futRc = drv->lpVtbl->future(
          drv,
          kcwASIOsetInstanceName,
          const_cast<char*>(selected->keyName.c_str()));
      diagLogger_.log(
          (futRc == ASE_OK || futRc == ASE_SUCCESS) ? "INFO" : "WARN",
          "future",
          "kcwASIOsetInstanceName rc=" + cwAsioErrorName(futRc));
    }

    HWND sysHwnd = getSysHwnd();
    diagLogger_.log(
        "INFO",
        "init",
        "calling init(sysHwnd=" + cwFormatHex(reinterpret_cast<std::uintptr_t>(sysHwnd)) +
            ") driver=\"" + selected->description + "\"");
    const auto tInit = std::chrono::steady_clock::now();
    const cwASIOBool initOk = drv->lpVtbl->init ? drv->lpVtbl->init(drv, sysHwnd) : ASIOFalse;
    const auto initMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - tInit).count();
    if (!initOk) {
      const std::string errMsg = readCwErrorMessage(drv);
      diagLogger_.log(
          "ERROR",
          "init",
          "result=FALSE elapsedMs=" + std::to_string(initMs) +
              " driverError=\"" + cwSanitizeLogText(errMsg) + "\"");
      cwASIOunload(drv);
      watch.stop();
      res.ok = false;
      res.errorStage = "init";
      res.errorCode = "INIT_FALSE";
      res.error = !errMsg.empty()
          ? errMsg
          : "Falló init() vía cwASIO — verificá que la interfaz esté conectada y libre.";
      setErrorState("disconnected", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      pipeline_.incrementDisconnectCount();
      res.status = buildStatusSnapshot();
      return res;
    }
    diagLogger_.log("INFO", "init", "result=TRUE elapsedMs=" + std::to_string(initMs));

    long inCh = 0, outCh = 0;
    const cwASIOError chRc = drv->lpVtbl->getChannels
        ? drv->lpVtbl->getChannels(drv, &inCh, &outCh)
        : ASE_NotPresent;
    diagLogger_.log(
        (chRc == ASE_OK && (inCh > 0 || outCh > 0)) ? "INFO" : "ERROR",
        "getChannels",
        "rc=" + cwAsioErrorName(chRc) + " inCh=" + std::to_string(inCh) +
            " outCh=" + std::to_string(outCh) +
            " requestedIn=" + std::to_string(req.requestedInputChannels) +
            " requestedOut=" + std::to_string(req.requestedOutputChannels));
    if (chRc != ASE_OK || (inCh <= 0 && outCh <= 0)) {
      const std::string errMsg = readCwErrorMessage(drv);
      cwASIOunload(drv);
      watch.stop();
      res.ok = false;
      res.errorStage = "getChannels";
      res.errorCode = cwAsioErrorName(chRc);
      res.error = !errMsg.empty()
          ? errMsg
          : "El driver ASIO no reportó canales de entrada/salida válidos (" + res.errorCode + ").";
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }

    long minSize = 0, maxSize = 0, prefSize = 0, gran = 0;
    const cwASIOError bsRc = drv->lpVtbl->getBufferSize
        ? drv->lpVtbl->getBufferSize(drv, &minSize, &maxSize, &prefSize, &gran)
        : ASE_NotPresent;
    diagLogger_.log(
        bsRc == ASE_OK ? "INFO" : "ERROR",
        "getBufferSize",
        "rc=" + cwAsioErrorName(bsRc) + " min=" + std::to_string(minSize) +
            " max=" + std::to_string(maxSize) + " pref=" + std::to_string(prefSize) +
            " gran=" + std::to_string(gran) +
            " requestedBufferFrames=" + std::to_string(req.preferredBufferFrames));
    if (bsRc != ASE_OK) {
      const std::string errMsg = readCwErrorMessage(drv);
      cwASIOunload(drv);
      watch.stop();
      res.ok = false;
      res.errorStage = "getBufferSize";
      res.errorCode = cwAsioErrorName(bsRc);
      res.error = !errMsg.empty()
          ? errMsg
          : "Falló getBufferSize() vía cwASIO (" + res.errorCode + ").";
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }

    const auto supportedBufs = computeSupportedAsioBufferSizes(minSize, maxSize, prefSize, gran);
    const std::uint32_t chosenBuffer = selectBestSupportedBufferSize(
        req.preferredBufferFrames, supportedBufs, minSize, maxSize, prefSize, gran);
    diagLogger_.log(
        "INFO",
        "bufferSize-selected",
        "requested=" + std::to_string(req.preferredBufferFrames) +
            " chosen=" + std::to_string(chosenBuffer) +
            " supportedCount=" + std::to_string(supportedBufs.size()));

    std::uint32_t activeSr = req.sampleRateHz;
    if (drv->lpVtbl->getSampleRate) {
      cwASIOSampleRate beforeSr = 0;
      const cwASIOError beforeSrRc = drv->lpVtbl->getSampleRate(drv, &beforeSr);
      diagLogger_.log(
          beforeSrRc == ASE_OK ? "INFO" : "WARN",
          "getSampleRate-before",
          "rc=" + cwAsioErrorName(beforeSrRc) +
              " currentHz=" + std::to_string(static_cast<long long>(beforeSr)));
    }

    if (drv->lpVtbl->canSampleRate) {
      const cwASIOError canRc = drv->lpVtbl->canSampleRate(drv, static_cast<cwASIOSampleRate>(activeSr));
      diagLogger_.log(
          canRc == ASE_OK ? "INFO" : "WARN",
          "canSampleRate",
          "requestedHz=" + std::to_string(activeSr) + " rc=" + cwAsioErrorName(canRc));
      if (canRc == ASE_OK && drv->lpVtbl->setSampleRate) {
        const cwASIOError setRc = drv->lpVtbl->setSampleRate(drv, static_cast<cwASIOSampleRate>(activeSr));
        diagLogger_.log(
            setRc == ASE_OK ? "INFO" : "WARN",
            "setSampleRate",
            "requestedHz=" + std::to_string(activeSr) + " rc=" + cwAsioErrorName(setRc));
      }
    }

    if (drv->lpVtbl->getSampleRate) {
      cwASIOSampleRate afterSr = 0;
      const cwASIOError afterSrRc = drv->lpVtbl->getSampleRate(drv, &afterSr);
      diagLogger_.log(
          afterSrRc == ASE_OK ? "INFO" : "WARN",
          "getSampleRate-after",
          "rc=" + cwAsioErrorName(afterSrRc) +
              " actualHz=" + std::to_string(static_cast<long long>(afterSr)));
      if (afterSrRc == ASE_OK && afterSr > 0) {
        activeSr = static_cast<std::uint32_t>(afterSr);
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
      watch.stop();
      res.ok = false;
      res.errorStage = "gate";
      res.errorCode = "GATE_BUSY";
      res.error = "Ya existe otra instancia activa del backend cwASIO en este proceso.";
      diagLogger_.log("ERROR", "gate", res.error);
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }

    driver_ = drv;
    hasDriverInstance_.store(true, std::memory_order_release);

    if (!drv->lpVtbl->createBuffers) {
      stopAndDisposeDriverOnSta();
      watch.stop();
      res.ok = false;
      res.errorStage = "createBuffers";
      res.errorCode = "NOT_IMPLEMENTED";
      res.error = "El driver ASIO no expone createBuffers().";
      diagLogger_.log("ERROR", "createBuffers", res.error);
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }

    if (cancelIfTimedOut && cancelIfTimedOut->load(std::memory_order_acquire)) {
      diagLogger_.log("WARN", "start-aborted-after-timeout", "aborting before createBuffers()");
      stopAndDisposeDriverOnSta();
      watch.stop();
      res.ok = false;
      res.errorStage = "timeout";
      res.errorCode = "ABORTED_AFTER_TIMEOUT";
      res.error = "Inicialización ASIO abortada porque el tiempo de espera ya había vencido.";
      res.status = buildStatusSnapshot();
      return res;
    }

    diagLogger_.log(
        "INFO",
        "createBuffers",
        "calling createBuffers numChannels=" + std::to_string(bufferInfos_.size()) +
            " (in=" + std::to_string(useIn) + " out=" + std::to_string(useOut) +
            ") bufferSize=" + std::to_string(chosenBuffer));
    const auto tCb = std::chrono::steady_clock::now();
    const cwASIOError cbErr = drv->lpVtbl->createBuffers(
        drv,
        bufferInfos_.data(),
        static_cast<long>(bufferInfos_.size()),
        static_cast<long>(chosenBuffer),
        &callbacks_);
    const auto cbMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - tCb).count();
    if (cbErr != ASE_OK) {
      const std::string errMsg = readCwErrorMessage(drv);
      diagLogger_.log(
          "ERROR",
          "createBuffers",
          "rc=" + cwAsioErrorName(cbErr) + " elapsedMs=" + std::to_string(cbMs) +
              " driverError=\"" + cwSanitizeLogText(errMsg) + "\"");
      stopAndDisposeDriverOnSta();
      watch.stop();
      res.ok = false;
      res.errorStage = "createBuffers";
      res.errorCode = cwAsioErrorName(cbErr);
      res.error = !errMsg.empty()
          ? errMsg
          : "Falló createBuffers() vía cwASIO para " + std::to_string(chosenBuffer) +
                " muestras (" + res.errorCode + ").";
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }
    diagLogger_.log("INFO", "createBuffers", "rc=ASE_OK (0) elapsedMs=" + std::to_string(cbMs));

    for (std::uint32_t ch = 0; ch < useIn; ++ch) {
      cwASIOChannelInfo ci{};
      ci.channel = static_cast<long>(ch);
      ci.isInput = ASIOTrue;
      cwASIOError ciRc = ASE_NotPresent;
      if (drv->lpVtbl->getChannelInfo) {
        ciRc = drv->lpVtbl->getChannelInfo(drv, &ci);
      }
      rtInputFormats_[ch] = static_cast<SampleFormat>(ci.type);
      rtInputBuffers_[ch][0] = bufferInfos_[ch].buffers[0];
      rtInputBuffers_[ch][1] = bufferInfos_[ch].buffers[1];
      ci.name[31] = '\0';
      diagLogger_.log(
          ciRc == ASE_OK ? "INFO" : "WARN",
          "channelInfo-in",
          "ch=" + std::to_string(ch) + " rc=" + cwAsioErrorName(ciRc) +
              " sampleType=" + std::to_string(ci.type) + " name=\"" + std::string(ci.name) + "\"");
    }
    for (std::uint32_t ch = 0; ch < useOut; ++ch) {
      const std::size_t idx = useIn + ch;
      cwASIOChannelInfo ci{};
      ci.channel = static_cast<long>(ch);
      ci.isInput = ASIOFalse;
      cwASIOError ciRc = ASE_NotPresent;
      if (drv->lpVtbl->getChannelInfo) {
        ciRc = drv->lpVtbl->getChannelInfo(drv, &ci);
      }
      rtOutputFormats_[ch] = static_cast<SampleFormat>(ci.type);
      rtOutputBuffers_[ch][0] = bufferInfos_[idx].buffers[0];
      rtOutputBuffers_[ch][1] = bufferInfos_[idx].buffers[1];
      ci.name[31] = '\0';
      diagLogger_.log(
          ciRc == ASE_OK ? "INFO" : "WARN",
          "channelInfo-out",
          "ch=" + std::to_string(ch) + " rc=" + cwAsioErrorName(ciRc) +
              " sampleType=" + std::to_string(ci.type) + " name=\"" + std::string(ci.name) + "\"");
    }

    const cwASIOError orRc = drv->lpVtbl->outputReady ? drv->lpVtbl->outputReady(drv) : ASE_NotPresent;
    const bool usesOutputReady = (orRc == ASE_OK);
    diagLogger_.log("INFO", "outputReady", "rc=" + cwAsioErrorName(orRc) + " enabled=" + (usesOutputReady ? "true" : "false"));
    rtUsesOutputReady_.store(usesOutputReady, std::memory_order_release);
    rtDriver_.store(drv, std::memory_order_release);

    long inLatSamples = 0, outLatSamples = 0;
    const cwASIOError latRc = drv->lpVtbl->getLatencies
        ? drv->lpVtbl->getLatencies(drv, &inLatSamples, &outLatSamples)
        : ASE_NotPresent;
    const bool hasLat = (latRc == ASE_OK);
    diagLogger_.log(
        hasLat ? "INFO" : "WARN",
        "getLatencies",
        "rc=" + cwAsioErrorName(latRc) + " inSamples=" + std::to_string(inLatSamples) +
            " outSamples=" + std::to_string(outLatSamples));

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

    if (cancelIfTimedOut && cancelIfTimedOut->load(std::memory_order_acquire)) {
      diagLogger_.log("WARN", "start-aborted-after-timeout", "aborting before drv->start()");
      stopAndDisposeDriverOnSta();
      watch.stop();
      res.ok = false;
      res.errorStage = "timeout";
      res.errorCode = "ABORTED_AFTER_TIMEOUT";
      res.error = "Inicialización ASIO abortada antes de start() porque el tiempo de espera ya había vencido.";
      res.status = buildStatusSnapshot();
      return res;
    }

    pipeline_.configureStream(activeSr, chosenBuffer);
    pipeline_.resetCounters();
    pipeline_.primeRenderSilence(chosenBuffer * 2);
    pipeline_.setRunning(true);
    // Publish RT mirror fields via release semantics strictly before drv->start().
    rtBufferSwitchEnabled_.store(true, std::memory_order_release);

    const auto tStart = std::chrono::steady_clock::now();
    const cwASIOError startErr = drv->lpVtbl->start
        ? drv->lpVtbl->start(drv)
        : ASE_NotPresent;
    const auto startMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - tStart).count();
    if (startErr != ASE_OK) {
      const std::string errMsg = readCwErrorMessage(drv);
      diagLogger_.log(
          "ERROR",
          "start",
          "rc=" + cwAsioErrorName(startErr) + " elapsedMs=" + std::to_string(startMs) +
              " driverError=\"" + cwSanitizeLogText(errMsg) + "\"");
      pipeline_.setRunning(false);
      stopAndDisposeDriverOnSta();
      watch.stop();
      res.ok = false;
      res.errorStage = "start";
      res.errorCode = cwAsioErrorName(startErr);
      res.error = !errMsg.empty()
          ? errMsg
          : "Falló start() vía cwASIO (" + res.errorCode + ") — el driver no pudo iniciar el streaming dúplex.";
      setErrorState("error", res.error, res.errorStage, res.errorCode, res.detectedDialogs);
      res.status = buildStatusSnapshot();
      return res;
    }

    if (cancelIfTimedOut && cancelIfTimedOut->load(std::memory_order_acquire)) {
      diagLogger_.log(
          "WARN",
          "start-stopped-after-timeout",
          "drv->start() succeeded after caller timed out; stopping & disposing driver cleanly");
      stopAndDisposeDriverOnSta();
      watch.stop();
      res.ok = false;
      res.errorStage = "timeout";
      res.errorCode = "ABORTED_AFTER_TIMEOUT";
      res.error = "start() retornó después del timeout y se detuvo de forma segura.";
      res.status = buildStatusSnapshot();
      return res;
    }

    watch.stop();
    diagLogger_.log(
        "INFO",
        "start",
        "rc=ASE_OK (0) elapsedMs=" + std::to_string(startMs) +
            " activeSampleRateHz=" + std::to_string(activeSr) +
            " activeBufferFrames=" + std::to_string(chosenBuffer) +
            " dialogs=" + std::to_string(res.detectedDialogs.size()));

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
      std::vector<std::string> stopDialogs;
      ScopedCwWindowWatch watch(diagLogger_, getSysHwnd(), "stop", activeDeviceName_, &stopDialogs);
      if (driver_->lpVtbl && driver_->lpVtbl->stop) {
        const auto tStop = std::chrono::steady_clock::now();
        const cwASIOError stopRc = driver_->lpVtbl->stop(driver_);
        const auto stopMs = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - tStop).count();
        diagLogger_.log(
            stopRc == ASE_OK ? "INFO" : "WARN",
            "stop",
            "rc=" + cwAsioErrorName(stopRc) + " elapsedMs=" + std::to_string(stopMs));
      }
      if (driver_->lpVtbl && driver_->lpVtbl->disposeBuffers) {
        const auto tDisp = std::chrono::steady_clock::now();
        const cwASIOError dispRc = driver_->lpVtbl->disposeBuffers(driver_);
        const auto dispMs = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - tDisp).count();
        diagLogger_.log(
            dispRc == ASE_OK ? "INFO" : "WARN",
            "disposeBuffers",
            "rc=" + cwAsioErrorName(dispRc) + " elapsedMs=" + std::to_string(dispMs));
      }
      cwASIOunload(driver_);
      watch.stop();
      diagLogger_.log("INFO", "unload", "cwASIOunload completed dialogs=" + std::to_string(stopDialogs.size()));
      driver_ = nullptr;
      hasDriverInstance_.store(false, std::memory_order_release);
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
      snap.errorStage = errorStage_;
      snap.errorCode = errorCode_;
      snap.detectedDialogs = lastDetectedDialogs_;
      snap.requestedSampleRateHz = lastRequestedSampleRateHz_;
      snap.requestedBufferFrames = lastRequestedBufferFrames_;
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
  AsioDiagLogger diagLogger_;

  // Dedicated COM STA control thread with Win32 message pump & owned hidden host window (lazy start)
  std::mutex staLifecycleMu_;
  std::atomic<bool> staStarted_{false};
  std::thread staThread_;
  std::mutex staMutex_;
  std::queue<std::function<void()>> staQueue_;
  HANDLE staWakeEvent_ = nullptr;
  std::atomic<HWND> hostHwnd_{nullptr};
  bool staRunning_ = false;
  std::mutex staExitMu_;
  std::condition_variable staExitCv_;
  bool staExited_ = false;
  std::atomic<bool> staBusy_{false};
  std::atomic<bool> staShuttingDown_{false};
  std::atomic<bool> staWedged_{false};
  std::mutex staBusyMu_;
  std::string staActiveStage_;
  std::string staActiveDriver_;

  // Driver state (mutated only on STA thread; cwASIOload/cwASIOunload strictly on staThread_)
  cwASIODriver* driver_ = nullptr;
  std::atomic<bool> hasDriverInstance_{false};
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
  std::string errorStage_;
  std::string errorCode_;
  std::vector<std::string> lastDetectedDialogs_;
  std::uint32_t lastRequestedSampleRateHz_ = 0;
  std::uint32_t lastRequestedBufferFrames_ = 0;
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
