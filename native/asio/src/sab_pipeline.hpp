#pragma once

#include "asio_sample_convert.hpp"
#include "rt_metrics.hpp"
#include "spsc_ring.hpp"

#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string_view>
#include <vector>

#if defined(_WIN32)
  #ifndef WIN32_LEAN_AND_MEAN
    #define WIN32_LEAN_AND_MEAN
  #endif
  #include <windows.h>
#elif defined(__linux__)
  #include <poll.h>
  #include <sys/eventfd.h>
  #include <unistd.h>
#else
  #include <condition_variable>
  #include <mutex>
#endif

namespace teac144::asio {

inline constexpr std::uint32_t kMaxIoChannels = 16;
inline constexpr std::uint32_t kMaxBlockFrames = 2048;
inline constexpr std::uint32_t kCandidateBufferSizes[] = {32, 64, 128, 256, 512, 1024};

struct LoopbackProbeConfig {
  std::uint32_t inputChannelIndex = 0;
  std::uint32_t outputChannelIndex = 0;
  std::uint32_t sampleRateHz = 48000;
  std::uint32_t preSilenceSamples = 0;
  std::uint32_t totalCaptureSamples = 0;
  std::vector<float> probeSignal;
};

struct LoopbackProbeSnapshot {
  std::int32_t state = 0; // 0 idle, 1 armed, 2 running, 3 done, 4 error
  std::uint32_t sampleRateHz = 48000;
  std::uint32_t emitStartSampleIndex = 0;
  std::uint32_t underrunsDuringProbe = 0;
  std::uint32_t overrunsDuringProbe = 0;
  std::uint32_t activeCaptureQueueFrames = 0;
  std::uint32_t activeRenderQueueFrames = 0;
  std::string_view measurementScope = "hardware-driver-rtl";
  std::vector<float> captured;
};

/**
 * OS-level wait/signal primitive designed so signalFromRt() never takes a user-space mutex
 * and never allocates memory on Windows (SetEvent) or Linux (eventfd).
 */
class RtWakeSignal {
 public:
  RtWakeSignal() noexcept {
#if defined(_WIN32)
    event_ = CreateEventW(nullptr, FALSE, FALSE, nullptr);
#elif defined(__linux__)
    efd_ = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
#endif
  }

  ~RtWakeSignal() {
#if defined(_WIN32)
    if (event_) {
      CloseHandle(event_);
      event_ = nullptr;
    }
#elif defined(__linux__)
    if (efd_ >= 0) {
      close(efd_);
      efd_ = -1;
    }
#endif
  }

  RtWakeSignal(const RtWakeSignal&) = delete;
  RtWakeSignal& operator=(const RtWakeSignal&) = delete;

  void signalFromRt() noexcept {
#if defined(_WIN32)
    if (event_) {
      SetEvent(event_);
    }
#elif defined(__linux__)
    if (efd_ >= 0) {
      const std::uint64_t one = 1;
      const ssize_t ignored = write(efd_, &one, sizeof(one));
      (void)ignored;
    }
#else
    cv_.notify_one();
#endif
  }

  /**
   * Blocks the calling non-RT thread until signaled or timeoutMs elapses.
   * Returns true if signaled, false on timeout.
   */
  bool wait(std::uint32_t timeoutMs) noexcept {
#if defined(_WIN32)
    if (!event_) return false;
    return WaitForSingleObject(event_, timeoutMs) == WAIT_OBJECT_0;
#elif defined(__linux__)
    if (efd_ < 0) return false;
    struct pollfd pfd {};
    pfd.fd = efd_;
    pfd.events = POLLIN;
    const int rc = poll(&pfd, 1, static_cast<int>(timeoutMs));
    if (rc > 0 && (pfd.revents & POLLIN)) {
      std::uint64_t val = 0;
      const ssize_t ignored = read(efd_, &val, sizeof(val));
      (void)ignored;
      return true;
    }
    return false;
#else
    std::unique_lock<std::mutex> lock(mu_);
    return cv_.wait_for(lock, std::chrono::milliseconds(timeoutMs)) == std::cv_status::no_timeout;
#endif
  }

 private:
#if defined(_WIN32)
  HANDLE event_ = nullptr;
#elif defined(__linux__)
  int efd_ = -1;
#else
  std::mutex mu_;
  std::condition_variable cv_;
#endif
};

/**
 * Shared realtime audio pipeline binding the hardware ASIO callback thread
 * and the dedicated Node.js DSP Worker thread via lock-free SharedArrayBuffers.
 *
 * Pre-allocates all planar scratch buffers up front. processDuplexBlock() executes
 * with zero dynamic allocations, zero mutexes, zero IPC, and zero JS calls.
 */
class SabAudioPipeline {
 public:
  SabAudioPipeline() noexcept {
    for (std::uint32_t ch = 0; ch < kMaxIoChannels; ++ch) {
      inScratchPtrs_[ch] = inScratch_[ch].data();
      outScratchPtrs_[ch] = outScratch_[ch].data();
    }
  }

  bool attachSharedBuffers(
      std::int32_t* ctrlWords,
      std::size_t ctrlWordCount,
      float* captureData,
      std::size_t captureFloatCount,
      float* renderData,
      std::size_t renderFloatCount,
      std::uint32_t inputChannels,
      std::uint32_t outputChannels,
      std::uint32_t capacityFrames) noexcept {
    if (!ctrlWords || ctrlWordCount < kSabCtrlInt32Count) return false;
    if (!captureData || !renderData) return false;
    if (inputChannels == 0 || inputChannels > kMaxIoChannels) return false;
    if (outputChannels == 0 || outputChannels > kMaxIoChannels) return false;
    if (!isPowerOfTwo(capacityFrames) || capacityFrames < 64) return false;
    if (captureFloatCount < static_cast<std::size_t>(inputChannels) * capacityFrames) return false;
    if (renderFloatCount < static_cast<std::size_t>(outputChannels) * capacityFrames) return false;

    ctrl_ = reinterpret_cast<std::atomic<std::int32_t>*>(ctrlWords);
    inputChannels_ = inputChannels;
    outputChannels_ = outputChannels;
    capacityFrames_ = capacityFrames;

    ctrl_[kMagic].store(kSabMagic, std::memory_order_relaxed);
    ctrl_[kVersion].store(kSabVersion, std::memory_order_relaxed);
    ctrl_[kCapacityFrames].store(static_cast<std::int32_t>(capacityFrames), std::memory_order_relaxed);
    ctrl_[kInputChannels].store(static_cast<std::int32_t>(inputChannels), std::memory_order_relaxed);
    ctrl_[kOutputChannels].store(static_cast<std::int32_t>(outputChannels), std::memory_order_relaxed);

    captureRing_.bind(captureData, inputChannels, capacityFrames,
                      &ctrl_[kCaptureWriteIdx], &ctrl_[kCaptureReadIdx]);
    renderRing_.bind(renderData, outputChannels, capacityFrames,
                     &ctrl_[kRenderWriteIdx], &ctrl_[kRenderReadIdx]);
    captureRing_.reset();
    renderRing_.reset();

    attached_.store(true, std::memory_order_release);
    return true;
  }

  void detachSharedBuffers() noexcept {
    attached_.store(false, std::memory_order_release);
    ctrl_ = nullptr;
    captureRing_.bind(nullptr, 0, 0, nullptr, nullptr);
    renderRing_.bind(nullptr, 0, 0, nullptr, nullptr);
  }

  bool isAttached() const noexcept {
    return attached_.load(std::memory_order_acquire) && ctrl_ != nullptr;
  }

  void configureStream(std::uint32_t sampleRateHz, std::uint32_t blockFrames) noexcept {
    sampleRateHz_.store(sampleRateHz, std::memory_order_relaxed);
    blockFrames_.store(blockFrames, std::memory_order_relaxed);
    metrics_.reset();
    if (isAttached()) {
      ctrl_[kSampleRateHz].store(static_cast<std::int32_t>(sampleRateHz), std::memory_order_relaxed);
      ctrl_[kBlockFrames].store(static_cast<std::int32_t>(blockFrames), std::memory_order_relaxed);
      captureRing_.reset();
      renderRing_.reset();
    }
  }

  void setRunning(bool running) noexcept {
    running_.store(running, std::memory_order_release);
    if (isAttached()) {
      ctrl_[kRunning].store(running ? 1 : 0, std::memory_order_release);
    }
    if (!running) {
      wakeSignal_.signalFromRt();
    }
  }

  void resetCounters() noexcept {
    metrics_.reset();
    localUnderruns_.store(0, std::memory_order_relaxed);
    localOverruns_.store(0, std::memory_order_relaxed);
    localDuplexBlocks_.store(0, std::memory_order_relaxed);
    consecutiveUnderruns_.store(0, std::memory_order_relaxed);
    stableBlocksSinceUnderrun_.store(0, std::memory_order_relaxed);
    lastOutSample_.fill(0.0f);
    if (isAttached()) {
      ctrl_[kCaptureWriteSeq].store(0, std::memory_order_relaxed);
      ctrl_[kRenderWriteSeq].store(0, std::memory_order_relaxed);
      ctrl_[kUnderruns].store(0, std::memory_order_relaxed);
      ctrl_[kOverruns].store(0, std::memory_order_relaxed);
      ctrl_[kCaptureStaleDrops].store(0, std::memory_order_relaxed);
      ctrl_[kRenderOverflowDrops].store(0, std::memory_order_relaxed);
      ctrl_[kWorkerDeadlineMisses].store(0, std::memory_order_relaxed);
      ctrl_[kDuplexBlocksProcessed].store(0, std::memory_order_relaxed);
      ctrl_[kResetRequested].store(0, std::memory_order_relaxed);
    }
    latencyRefreshRequested_.store(false, std::memory_order_relaxed);
  }

  /**
   * Non-RT setup: pre-allocates loopback capture vector and arms the RT state machine.
   */
  bool armLoopbackProbe(LoopbackProbeConfig cfg) {
    if (cfg.totalCaptureSamples == 0 || cfg.probeSignal.empty()) return false;
    if (cfg.inputChannelIndex >= kMaxIoChannels || cfg.outputChannelIndex >= kMaxIoChannels) return false;
    // Wait until no probe is actively running
    const std::int32_t curState = probeState_.load(std::memory_order_acquire);
    if (curState == 1 || curState == 2) return false;

    probeInputCh_ = cfg.inputChannelIndex;
    probeOutputCh_ = cfg.outputChannelIndex;
    probeSampleRateHz_ = cfg.sampleRateHz;
    probePreSilence_ = cfg.preSilenceSamples;
    probeTotalCapture_ = cfg.totalCaptureSamples;
    probeSignal_ = std::move(cfg.probeSignal);
    probeCaptured_.assign(probeTotalCapture_, 0.0f);
    probeCursor_.store(0, std::memory_order_relaxed);
    probeEmitStartIdx_.store(0, std::memory_order_relaxed);
    probeUnderruns_.store(0, std::memory_order_relaxed);
    probeOverruns_.store(0, std::memory_order_relaxed);
    probeStartCapQueueFrames_.store(getCaptureQueueFrames(), std::memory_order_relaxed);
    probeStartRenQueueFrames_.store(getRenderQueueFrames(), std::memory_order_relaxed);

    probeState_.store(1, std::memory_order_release);
    if (isAttached()) {
      ctrl_[kLoopbackState].store(1, std::memory_order_release);
    }
    return true;
  }

  LoopbackProbeSnapshot pollLoopbackProbe() {
    LoopbackProbeSnapshot snap;
    const std::int32_t st = probeState_.load(std::memory_order_acquire);
    snap.state = st;
    snap.sampleRateHz = probeSampleRateHz_;
    snap.emitStartSampleIndex = probeEmitStartIdx_.load(std::memory_order_relaxed);
    snap.underrunsDuringProbe = probeUnderruns_.load(std::memory_order_relaxed);
    snap.overrunsDuringProbe = probeOverruns_.load(std::memory_order_relaxed);
    snap.activeCaptureQueueFrames = probeStartCapQueueFrames_.load(std::memory_order_relaxed);
    snap.activeRenderQueueFrames = probeStartRenQueueFrames_.load(std::memory_order_relaxed);
    snap.measurementScope = "hardware-driver-rtl";
    if (st == 3) {
      snap.captured = probeCaptured_;
      probeState_.store(0, std::memory_order_release);
      if (isAttached()) {
        ctrl_[kLoopbackState].store(0, std::memory_order_release);
      }
    }
    return snap;
  }

  /**
   * Called strictly by the non-RT dedicated DSP worker thread.
   * Checks BOTH monotonic sequence advancement AND buffered capture frames before sleeping
   * to prevent lost wakeups across OS event resets or rapid producer bursts.
   */
  bool waitForCaptureBlock(std::uint32_t lastSeenSeq, std::uint32_t timeoutMs) noexcept {
    if (!running_.load(std::memory_order_acquire)) return false;
    if (isAttached()) {
      const auto curSeq = static_cast<std::uint32_t>(ctrl_[kCaptureWriteSeq].load(std::memory_order_acquire));
      if (curSeq != lastSeenSeq) return true;
      const std::uint32_t bf = blockFrames_.load(std::memory_order_relaxed);
      if (bf > 0 && captureRing_.availableRead() >= bf) return true;
    }
    workerWaiting_.store(true, std::memory_order_seq_cst);
    // Re-check after advertising waiting state (seq_cst pairs with RT callback load).
    if (!running_.load(std::memory_order_acquire)) {
      workerWaiting_.store(false, std::memory_order_relaxed);
      return false;
    }
    if (isAttached()) {
      const auto curSeq = static_cast<std::uint32_t>(ctrl_[kCaptureWriteSeq].load(std::memory_order_seq_cst));
      const std::uint32_t bf = blockFrames_.load(std::memory_order_relaxed);
      if (curSeq != lastSeenSeq || (bf > 0 && captureRing_.availableRead() >= bf)) {
        workerWaiting_.store(false, std::memory_order_relaxed);
        return true;
      }
    }
    const bool signaled = wakeSignal_.wait(timeoutMs);
    workerWaiting_.store(false, std::memory_order_relaxed);
    if (!signaled && isAttached()) {
      const std::uint32_t bf = blockFrames_.load(std::memory_order_relaxed);
      if (bf > 0 && captureRing_.availableRead() >= bf) return true;
    }
    return signaled;
  }

  std::uint32_t getCaptureWriteSeq() const noexcept {
    if (!isAttached()) return 0;
    return static_cast<std::uint32_t>(ctrl_[kCaptureWriteSeq].load(std::memory_order_acquire));
  }

  /**
   * Pre-fills the render ring with zero-latency startup silence so the first
   * ASIO callback does not register a spurious cold-start underrun.
   */
  void primeRenderSilence(std::uint32_t frames) noexcept {
    if (!isAttached() || frames == 0) return;
    std::uint32_t remaining = std::min(frames, capacityFrames_ / 2);
    std::uint32_t primed = 0;
    for (std::uint32_t ch = 0; ch < outputChannels_; ++ch) {
      std::memset(outScratch_[ch].data(), 0, kMaxBlockFrames * sizeof(float));
    }
    while (remaining > 0) {
      const std::uint32_t chunk = std::min(remaining, kMaxBlockFrames);
      const std::uint32_t written = renderRing_.writePlanar(outScratchPtrs_.data(), outputChannels_, chunk);
      if (written == 0) break;
      primed += written;
      remaining -= written;
    }
    startupPrimedFrames_.store(primed, std::memory_order_relaxed);
  }

  void notifyResetRequested() noexcept {
    if (isAttached()) {
      ctrl_[kResetRequested].store(1, std::memory_order_release);
    }
  }

  bool consumeResetRequested() noexcept {
    if (!isAttached()) return false;
    return ctrl_[kResetRequested].exchange(0, std::memory_order_acq_rel) != 0;
  }

  void notifyLatencyRefreshRequested() noexcept {
    latencyRefreshRequested_.store(true, std::memory_order_release);
  }

  bool consumeLatencyRefreshRequested() noexcept {
    return latencyRefreshRequested_.exchange(false, std::memory_order_acq_rel);
  }

  std::uint32_t getStartupPrimedFrames() const noexcept {
    return startupPrimedFrames_.load(std::memory_order_relaxed);
  }

  std::uint32_t getRenderQueueCapFrames() const noexcept {
    return isAttached() ? capacityFrames_ : 0;
  }

  std::uint32_t getConsecutiveUnderruns() const noexcept {
    return consecutiveUnderruns_.load(std::memory_order_relaxed);
  }

  void incrementRecoveryCount() noexcept {
    if (isAttached()) {
      ctrl_[kXrunRecoveryCount].fetch_add(1, std::memory_order_relaxed);
    }
  }

  void incrementDisconnectCount() noexcept {
    if (isAttached()) {
      ctrl_[kDeviceDisconnectCount].fetch_add(1, std::memory_order_relaxed);
    }
  }

  std::uint32_t getCaptureQueueFrames() const noexcept {
    return isAttached() ? captureRing_.availableRead() : 0;
  }

  std::uint32_t getRenderQueueFrames() const noexcept {
    return isAttached() ? renderRing_.availableRead() : 0;
  }

  RtTimingSnapshot getCallbackMetrics() const noexcept {
    return metrics_.computeSnapshot();
  }

  std::uint32_t getUnderruns() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kUnderruns].load(std::memory_order_relaxed))
        : localUnderruns_.load(std::memory_order_relaxed);
  }

  std::uint32_t getOverruns() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kOverruns].load(std::memory_order_relaxed))
        : localOverruns_.load(std::memory_order_relaxed);
  }

  std::uint32_t getDuplexBlocks() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kDuplexBlocksProcessed].load(std::memory_order_relaxed))
        : localDuplexBlocks_.load(std::memory_order_relaxed);
  }

  std::uint32_t getCaptureStaleDrops() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kCaptureStaleDrops].load(std::memory_order_relaxed))
        : 0;
  }

  std::uint32_t getRenderOverflowDrops() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kRenderOverflowDrops].load(std::memory_order_relaxed))
        : 0;
  }

  std::uint32_t getWorkerDeadlineMisses() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kWorkerDeadlineMisses].load(std::memory_order_relaxed))
        : 0;
  }

  std::uint32_t getRecoveryCount() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kXrunRecoveryCount].load(std::memory_order_relaxed))
        : 0;
  }

  std::uint32_t getDisconnectCount() const noexcept {
    return isAttached()
        ? static_cast<std::uint32_t>(ctrl_[kDeviceDisconnectCount].load(std::memory_order_relaxed))
        : 0;
  }

  /**
   * REALTIME ENTRY POINT — called directly from ASIO bufferSwitch/bufferSwitchTimeInfo.
   * Zero dynamic allocations, zero mutexes, zero IPC, zero V8/JS calls.
   */
  void processDuplexBlock(
      const void* const* hwInputs,
      const SampleFormat* hwInputFormats,
      std::uint32_t hwInputCount,
      void* const* hwOutputs,
      const SampleFormat* hwOutputFormats,
      std::uint32_t hwOutputCount,
      std::uint32_t frames) noexcept {
    const auto t0 = std::chrono::steady_clock::now();

    if (frames == 0 || frames > kMaxBlockFrames) {
      // Fail safe: output silence if driver unexpectedly sends out-of-range block size.
      for (std::uint32_t ch = 0; ch < hwOutputCount; ++ch) {
        if (hwOutputs && hwOutputs[ch]) {
          encodeFloat32ToAsioChannel(
              hwOutputFormats ? hwOutputFormats[ch] : SampleFormat::Float32LSB,
              nullptr, hwOutputs[ch], frames);
        }
      }
      return;
    }

    const bool sabReady = isAttached();
    const std::uint32_t decCount = sabReady
        ? std::min({hwInputCount, inputChannels_, kMaxIoChannels})
        : std::min(hwInputCount, kMaxIoChannels);
    const std::uint32_t encCount = std::min(hwOutputCount, kMaxIoChannels);

    // 1. Decode hardware ADC input channels into pre-allocated planar float32 scratch (1:1 channel index mapping).
    for (std::uint32_t ch = 0; ch < decCount; ++ch) {
      decodeAsioChannelToFloat32(
          hwInputFormats ? hwInputFormats[ch] : SampleFormat::Float32LSB,
          hwInputs ? hwInputs[ch] : nullptr,
          inScratch_[ch].data(),
          frames);
    }
    for (std::uint32_t ch = decCount; ch < inputChannels_; ++ch) {
      std::memset(inScratch_[ch].data(), 0, frames * sizeof(float));
    }

    // 2. Push complete aligned ADC block into lock-free capture ring (all-or-nothing) & pop DSP output.
    bool blockUnderrun = false;
    bool blockOverrun = false;

    if (sabReady) {
      const bool pushed = captureRing_.writePlanarBlock(inScratchPtrs_.data(), inputChannels_, frames);
      if (!pushed) {
        blockOverrun = true;
        ctrl_[kOverruns].fetch_add(1, std::memory_order_relaxed);
      }

      const std::uint32_t read = renderRing_.readPlanar(outScratchPtrs_.data(), encCount, frames);
      if (read < frames) {
        blockUnderrun = true;
        ctrl_[kUnderruns].fetch_add(1, std::memory_order_relaxed);
        // Deterministic click-free recovery ramp (max 16 samples) from previous valid sample to silence.
        constexpr std::uint32_t kFadeLen = 16;
        const std::uint32_t fadeStart = read;
        const std::uint32_t availFade = std::min(kFadeLen, frames - fadeStart);
        if (availFade > 0) {
          for (std::uint32_t ch = 0; ch < encCount; ++ch) {
            const float startVal = (fadeStart > 0)
                ? outScratch_[ch][fadeStart - 1]
                : lastOutSample_[ch];
            if (startVal != 0.0f) {
              const float inv = 1.0f / static_cast<float>(availFade);
              for (std::uint32_t i = 0; i < availFade; ++i) {
                outScratch_[ch][fadeStart + i] = startVal * (1.0f - static_cast<float>(i + 1) * inv);
              }
            }
          }
        }
        const std::uint32_t prevConsec = consecutiveUnderruns_.fetch_add(1, std::memory_order_relaxed) + 1;
        stableBlocksSinceUnderrun_.store(0, std::memory_order_relaxed);
        if (prevConsec == 3) {
          // Record a single deterministic recovery event when entering sustained underrun.
          ctrl_[kXrunRecoveryCount].fetch_add(1, std::memory_order_relaxed);
        }
      } else {
        const std::uint32_t stable = stableBlocksSinceUnderrun_.fetch_add(1, std::memory_order_relaxed) + 1;
        if (stable >= 4) {
          consecutiveUnderruns_.store(0, std::memory_order_relaxed);
        }
      }

      for (std::uint32_t ch = 0; ch < encCount; ++ch) {
        lastOutSample_[ch] = outScratch_[ch][frames - 1];
      }

      ctrl_[kCaptureWriteSeq].fetch_add(1, std::memory_order_seq_cst);
      ctrl_[kDuplexBlocksProcessed].fetch_add(1, std::memory_order_relaxed);
      if (workerWaiting_.load(std::memory_order_seq_cst)) {
        wakeSignal_.signalFromRt();
      }
    } else {
      for (std::uint32_t ch = 0; ch < encCount; ++ch) {
        std::memset(outScratch_[ch].data(), 0, frames * sizeof(float));
        lastOutSample_[ch] = 0.0f;
      }
      blockUnderrun = true;
      localUnderruns_.fetch_add(1, std::memory_order_relaxed);
      localDuplexBlocks_.fetch_add(1, std::memory_order_relaxed);
    }

    if (blockOverrun) {
      localOverruns_.fetch_add(1, std::memory_order_relaxed);
    }

    // 3. Optional zero-allocation RT loopback probe (sample-accurate emission + capture).
    std::int32_t pState = probeState_.load(std::memory_order_acquire);
    if (pState == 1) {
      probeEmitStartIdx_.store(probePreSilence_, std::memory_order_relaxed);
      pState = 2;
      probeState_.store(2, std::memory_order_release);
      if (sabReady) ctrl_[kLoopbackState].store(2, std::memory_order_release);
    }
    if (pState == 2) {
      if (blockUnderrun) probeUnderruns_.fetch_add(1, std::memory_order_relaxed);
      if (blockOverrun) probeOverruns_.fetch_add(1, std::memory_order_relaxed);

      std::uint32_t cursor = probeCursor_.load(std::memory_order_relaxed);
      const std::uint32_t sigLen = static_cast<std::uint32_t>(probeSignal_.size());
      const float* capSrc = (probeInputCh_ < decCount) ? inScratch_[probeInputCh_].data() : nullptr;
      float* emitDst = (probeOutputCh_ < encCount) ? outScratch_[probeOutputCh_].data() : nullptr;

      for (std::uint32_t i = 0; i < frames && cursor < probeTotalCapture_; ++i, ++cursor) {
        // Capture raw hardware input sample
        probeCaptured_[cursor] = capSrc ? capSrc[i] : 0.0f;
        // Replace target hardware output channel with exact probe waveform
        if (emitDst) {
          if (cursor >= probePreSilence_ && (cursor - probePreSilence_) < sigLen) {
            emitDst[i] = probeSignal_[cursor - probePreSilence_];
          } else {
            emitDst[i] = 0.0f;
          }
        }
      }
      probeCursor_.store(cursor, std::memory_order_relaxed);
      if (cursor >= probeTotalCapture_) {
        probeState_.store(3, std::memory_order_release);
        if (sabReady) ctrl_[kLoopbackState].store(3, std::memory_order_release);
      }
    }

    // 4. Encode planar float32 output buffers into hardware DAC format.
    for (std::uint32_t ch = 0; ch < encCount; ++ch) {
      if (hwOutputs && hwOutputs[ch]) {
        encodeFloat32ToAsioChannel(
            hwOutputFormats ? hwOutputFormats[ch] : SampleFormat::Float32LSB,
            outScratch_[ch].data(),
            hwOutputs[ch],
            frames);
      }
    }

    // 5. Record lock-free callback duration metric (microseconds).
    const auto t1 = std::chrono::steady_clock::now();
    const double elapsedUs =
        std::chrono::duration<double, std::micro>(t1 - t0).count();
    metrics_.recordUs(elapsedUs);
  }

 private:
  std::atomic<bool> attached_{false};
  std::atomic<bool> running_{false};
  std::atomic<std::uint32_t> sampleRateHz_{48000};
  std::atomic<std::uint32_t> blockFrames_{128};

  std::atomic<std::int32_t>* ctrl_ = nullptr;
  std::uint32_t inputChannels_ = 0;
  std::uint32_t outputChannels_ = 0;
  std::uint32_t capacityFrames_ = 0;

  SpscPlanarRingView captureRing_{};
  SpscPlanarRingView renderRing_{};
  RtWakeSignal wakeSignal_{};
  std::atomic<bool> workerWaiting_{false};
  RtMetrics metrics_{};

  std::atomic<std::uint32_t> localUnderruns_{0};
  std::atomic<std::uint32_t> localOverruns_{0};
  std::atomic<std::uint32_t> localDuplexBlocks_{0};
  std::atomic<std::uint32_t> consecutiveUnderruns_{0};
  std::atomic<std::uint32_t> stableBlocksSinceUnderrun_{0};
  std::atomic<std::uint32_t> startupPrimedFrames_{0};
  std::atomic<bool> latencyRefreshRequested_{false};
  std::array<float, kMaxIoChannels> lastOutSample_{};

  // Pre-allocated RT scratch planes (zero heap allocations during callback)
  std::array<std::array<float, kMaxBlockFrames>, kMaxIoChannels> inScratch_{};
  std::array<std::array<float, kMaxBlockFrames>, kMaxIoChannels> outScratch_{};
  std::array<const float*, kMaxIoChannels> inScratchPtrs_{};
  std::array<float*, kMaxIoChannels> outScratchPtrs_{};

  // Pre-allocated loopback probe state machine
  std::atomic<std::int32_t> probeState_{0}; // 0 idle, 1 armed, 2 running, 3 done, 4 error
  std::uint32_t probeInputCh_ = 0;
  std::uint32_t probeOutputCh_ = 0;
  std::uint32_t probeSampleRateHz_ = 48000;
  std::uint32_t probePreSilence_ = 0;
  std::uint32_t probeTotalCapture_ = 0;
  std::vector<float> probeSignal_;
  std::vector<float> probeCaptured_;
  std::atomic<std::uint32_t> probeCursor_{0};
  std::atomic<std::uint32_t> probeEmitStartIdx_{0};
  std::atomic<std::uint32_t> probeUnderruns_{0};
  std::atomic<std::uint32_t> probeOverruns_{0};
  std::atomic<std::uint32_t> probeStartCapQueueFrames_{0};
  std::atomic<std::uint32_t> probeStartRenQueueFrames_{0};
};

} // namespace teac144::asio
