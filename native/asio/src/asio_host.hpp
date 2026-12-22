#pragma once

#include "sab_pipeline.hpp"

#include <cstdint>
#include <string>
#include <vector>

namespace teac144::asio {

struct AsioDriverDescriptor {
  std::string id;
  std::string name;
  std::string driverName;
  std::string manufacturerHint;
  std::uint32_t maxInputChannels = 0;
  std::uint32_t maxOutputChannels = 0;
  std::vector<std::uint32_t> supportedSampleRatesHz;
  std::vector<std::uint32_t> supportedBufferFrames;
  bool isDefault = false;
  bool available = false;
  std::string unavailableReason;
};

struct AsioCapabilities {
  std::string driverName;
  std::string deviceName;
  std::string deviceId;
  std::uint32_t sampleRateHz = 48000;
  std::uint32_t bufferFrames = 128;
  bool hasInputLatency = false;
  double reportedInputLatencyMs = 0.0;
  bool hasOutputLatency = false;
  double reportedOutputLatencyMs = 0.0;
  std::uint32_t activeInputChannels = 0;
  std::uint32_t activeOutputChannels = 0;
  std::uint32_t minBufferFrames = 0;
  std::uint32_t maxBufferFrames = 0;
  std::uint32_t preferredBufferFrames = 0;
  std::int32_t bufferGranularity = 0;
};

struct AsioStartRequest {
  std::string deviceId;
  std::uint32_t sampleRateHz = 48000;
  std::uint32_t preferredBufferFrames = 128;
  std::uint32_t requestedInputChannels = 6;
  std::uint32_t requestedOutputChannels = 2;
};

struct AsioStatusSnapshot {
  bool buildPlatformSupported = false;
  bool asioSdkCompiled = false;
  std::string state = "stopped"; // uninitialized|stopped|starting|running|recovering|disconnected|error
  std::string deviceId;
  std::string deviceName;
  std::string driverName;
  std::uint32_t sampleRateHz = 48000;
  std::uint32_t bufferFrames = 128;
  bool hasInputLatency = false;
  double reportedInputLatencyMs = 0.0;
  bool hasOutputLatency = false;
  double reportedOutputLatencyMs = 0.0;
  RtTimingSnapshot callbackTiming;
  double cpuLoadPercent = 0.0;
  std::uint32_t underruns = 0;
  std::uint32_t overruns = 0;
  std::uint32_t xrunRecoveryCount = 0;
  std::uint32_t deviceDisconnectCount = 0;
  std::uint32_t captureQueueFrames = 0;
  std::uint32_t renderQueueFrames = 0;
  std::uint32_t startupPrimedFrames = 0;
  std::uint32_t renderQueueCapFrames = 0;
  std::uint32_t captureStaleDrops = 0;
  std::uint32_t renderOverflowDrops = 0;
  std::uint32_t workerDeadlineMisses = 0;
  std::uint32_t duplexBlocksProcessed = 0;
  std::string lastError;
  std::string errorStage;
  std::string errorCode;
  std::vector<std::string> detectedDialogs;
  std::uint32_t requestedSampleRateHz = 0;
  std::uint32_t requestedBufferFrames = 0;
};

struct AsioOperationResult {
  bool ok = false;
  std::string error;
  std::string errorStage;
  std::string errorCode;
  std::vector<std::string> detectedDialogs;
  AsioStatusSnapshot status;
  bool hasCapabilities = false;
  AsioCapabilities capabilities;
};

/**
 * Helper computing genuinely supported buffer sizes strictly from driver-reported
 * ASIO [minSize, maxSize, preferredSize, granularity] bounds.
 */
inline std::vector<std::uint32_t> computeSupportedAsioBufferSizes(
    std::int64_t minSize,
    std::int64_t maxSize,
    std::int64_t preferredSize,
    std::int64_t granularity) noexcept {
  std::vector<std::uint32_t> result;
  if (minSize <= 0 || maxSize < minSize) return result;

  for (std::uint32_t candidate : kCandidateBufferSizes) {
    const std::int64_t c = static_cast<std::int64_t>(candidate);
    if (c < minSize || c > maxSize) continue;
    if (granularity == -1) {
      // Power-of-two step requirement per Steinberg ASIO specification.
      if (isPowerOfTwo(candidate)) result.push_back(candidate);
    } else if (granularity == 0) {
      // Fixed buffer size equal to preferred/min.
      if (c == preferredSize || c == minSize) result.push_back(candidate);
    } else if (granularity > 0) {
      if ((c - minSize) % granularity == 0) result.push_back(candidate);
    }
  }

  // Always preserve driver's preferred buffer size if it didn't match a standard candidate
  if (result.empty() && preferredSize >= minSize && preferredSize <= maxSize) {
    result.push_back(static_cast<std::uint32_t>(preferredSize));
  }
  return result;
}

inline std::uint32_t selectBestSupportedBufferSize(
    std::uint32_t requested,
    const std::vector<std::uint32_t>& supported,
    std::int64_t minSize,
    std::int64_t maxSize,
    std::int64_t preferredSize,
    std::int64_t granularity) noexcept {
  for (std::uint32_t s : supported) {
    if (s == requested) return s;
  }
  // If driver accepts exact requested size via granularity rule, honor it
  const std::int64_t r = static_cast<std::int64_t>(requested);
  if (minSize > 0 && r >= minSize && r <= maxSize) {
    if (granularity == -1 && isPowerOfTwo(requested)) return requested;
    if (granularity > 0 && (r - minSize) % granularity == 0) return requested;
  }
  // Nearest supported size (preferring >= requested to avoid xruns when exact size unsupported)
  std::uint32_t bestHigher = 0;
  std::uint32_t bestAny = 0;
  std::uint32_t bestDiff = UINT32_MAX;
  for (std::uint32_t s : supported) {
    if (s >= requested && (bestHigher == 0 || s < bestHigher)) bestHigher = s;
    const std::uint32_t diff = s > requested ? (s - requested) : (requested - s);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestAny = s;
    }
  }
  if (bestHigher != 0) return bestHigher;
  if (bestAny != 0) return bestAny;
  if (preferredSize > 0) return static_cast<std::uint32_t>(preferredSize);
  return requested;
}

class IAsioHost {
 public:
  virtual ~IAsioHost() = default;
  virtual bool isBuildPlatformSupported() const noexcept = 0;
  virtual bool isAsioSdkCompiled() const noexcept = 0;
  virtual std::string getUnavailableReason() const = 0;
  virtual std::vector<AsioDriverDescriptor> enumerateDrivers() = 0;
  virtual AsioOperationResult start(const AsioStartRequest& req) = 0;
  virtual AsioOperationResult stop() = 0;
  virtual AsioOperationResult recover() = 0;
  virtual AsioOperationResult openControlPanel() = 0;
  virtual bool refreshLatencies() = 0;
  virtual AsioStatusSnapshot getStatus() const = 0;
  virtual bool getCapabilities(AsioCapabilities& out) const = 0;
  virtual void setDiagnosticLogPath(const std::string& /*filePath*/) {}
  virtual std::vector<std::string> consumeDiagnosticEvents() { return {}; }
  virtual bool isSafeToDestroy() const noexcept { return true; }
  virtual void dispose() = 0;
};

IAsioHost* createPlatformAsioHost(SabAudioPipeline& pipeline);

} // namespace teac144::asio
