#pragma once

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstring>

namespace teac144::asio {

inline constexpr std::size_t kCacheLineSize = 64;

inline constexpr bool isPowerOfTwo(std::uint32_t v) noexcept {
  return v != 0 && (v & (v - 1)) == 0;
}

/**
 * Shared-memory header laid out at byte offset 0 of the control SharedArrayBuffer.
 * All fields are 32-bit aligned integers directly viewable as Int32Array in JS/Node.
 *
 * Layout (index in Int32Array):
 *   0  magic                 (0x54313434 = "T144")
 *   1  version               (1)
 *   2  capacityFrames        (power of 2)
 *   3  inputChannels         (e.g. 6 max for TEAC 144 / mixer bus)
 *   4  outputChannels        (e.g. 2 stereo out)
 *   5  blockFrames           (active driver bufferFrames)
 *   6  sampleRateHz          (active sample rate)
 *   7  running               (0 = stopped, 1 = running)
 *   8  captureWriteIdx       (frames, written by RT thread, read by DSP worker)
 *   9  captureReadIdx        (frames, written by DSP worker, read by RT thread)
 *   10 renderWriteIdx        (frames, written by DSP worker, read by RT thread)
 *   11 renderReadIdx         (frames, written by RT thread, read by DSP worker)
 *   12 captureWriteSeq       (monotonic block counter incremented by RT thread)
 *   13 renderWriteSeq        (monotonic block counter incremented by DSP worker)
 *   14 underruns             (RT thread could not read full block from render ring)
 *   15 overruns              (RT thread dropped/overwrote oldest capture frames)
 *   16 captureStaleDrops     (DSP worker dropped stale capture blocks)
 *   17 renderOverflowDrops   (DSP worker dropped frames because render ring was full)
 *   18 workerDeadlineMisses  (DSP worker finished block late)
 *   19 duplexBlocksProcessed (monotonic RT callback block count)
 *   20 xrunRecoveryCount     (recoveries performed)
 *   21 deviceDisconnectCount (disconnects observed)
 *   22 resetRequested        (set by ASIO asioMessage kAsioResetRequest/BufferSizeChange)
 *   23 loopbackState         (0 = idle, 1 = armed, 2 = running, 3 = done, 4 = error)
 */
enum SabCtrlIndex : std::size_t {
  kMagic = 0,
  kVersion = 1,
  kCapacityFrames = 2,
  kInputChannels = 3,
  kOutputChannels = 4,
  kBlockFrames = 5,
  kSampleRateHz = 6,
  kRunning = 7,
  kCaptureWriteIdx = 8,
  kCaptureReadIdx = 9,
  kRenderWriteIdx = 10,
  kRenderReadIdx = 11,
  kCaptureWriteSeq = 12,
  kRenderWriteSeq = 13,
  kUnderruns = 14,
  kOverruns = 15,
  kCaptureStaleDrops = 16,
  kRenderOverflowDrops = 17,
  kWorkerDeadlineMisses = 18,
  kDuplexBlocksProcessed = 19,
  kXrunRecoveryCount = 20,
  kDeviceDisconnectCount = 21,
  kResetRequested = 22,
  kLoopbackState = 23,
  kSabCtrlInt32Count = 32
};

inline constexpr std::int32_t kSabMagic = 0x54313434; // "T144"
inline constexpr std::int32_t kSabVersion = 1;

/**
 * Lock-free planar SPSC ring view over pre-allocated SharedArrayBuffer memory.
 * Strictly zero dynamic allocation, zero mutexes, zero syscalls.
 *
 * Planar layout:
 *   channel c, frame f -> base[c * capacityFrames + (f & mask)]
 */
class SpscPlanarRingView {
 public:
  void bind(
      float* data,
      std::uint32_t channels,
      std::uint32_t capacityFrames,
      std::atomic<std::int32_t>* writeIdx,
      std::atomic<std::int32_t>* readIdx) noexcept {
    data_ = data;
    channels_ = channels;
    capacity_ = capacityFrames;
    mask_ = capacityFrames > 0 ? (capacityFrames - 1) : 0;
    writeIdx_ = writeIdx;
    readIdx_ = readIdx;
  }

  bool isBound() const noexcept {
    return data_ != nullptr && channels_ > 0 && isPowerOfTwo(capacity_) &&
           writeIdx_ != nullptr && readIdx_ != nullptr;
  }

  std::uint32_t capacity() const noexcept { return capacity_; }
  std::uint32_t channels() const noexcept { return channels_; }

  std::uint32_t availableRead() const noexcept {
    if (!isBound()) return 0;
    const std::uint32_t w = static_cast<std::uint32_t>(writeIdx_->load(std::memory_order_acquire));
    const std::uint32_t r = static_cast<std::uint32_t>(readIdx_->load(std::memory_order_relaxed));
    return w - r;
  }

  std::uint32_t availableWrite() const noexcept {
    if (!isBound()) return 0;
    const std::uint32_t w = static_cast<std::uint32_t>(writeIdx_->load(std::memory_order_relaxed));
    const std::uint32_t r = static_cast<std::uint32_t>(readIdx_->load(std::memory_order_acquire));
    return capacity_ - (w - r);
  }

  /**
   * Push `frames` from planar `srcChannels[ch][0..frames-1]`.
   * Returns number of frames actually written (<= frames). Never blocks.
   */
  std::uint32_t writePlanar(
      const float* const* srcChannels,
      std::uint32_t srcChannelCount,
      std::uint32_t frames) noexcept {
    if (!isBound() || frames == 0) return 0;
    const std::uint32_t w = static_cast<std::uint32_t>(writeIdx_->load(std::memory_order_relaxed));
    const std::uint32_t r = static_cast<std::uint32_t>(readIdx_->load(std::memory_order_acquire));
    const std::uint32_t freeFrames = capacity_ - (w - r);
    const std::uint32_t toWrite = frames < freeFrames ? frames : freeFrames;
    if (toWrite == 0) return 0;

    const std::uint32_t start = w & mask_;
    const std::uint32_t firstPart = (capacity_ - start) < toWrite ? (capacity_ - start) : toWrite;
    const std::uint32_t secondPart = toWrite - firstPart;

    for (std::uint32_t ch = 0; ch < channels_; ++ch) {
      float* dstPlane = data_ + static_cast<std::size_t>(ch) * capacity_;
      const float* src = (srcChannels && ch < srcChannelCount) ? srcChannels[ch] : nullptr;
      if (src) {
        std::memcpy(dstPlane + start, src, firstPart * sizeof(float));
        if (secondPart > 0) {
          std::memcpy(dstPlane, src + firstPart, secondPart * sizeof(float));
        }
      } else {
        std::memset(dstPlane + start, 0, firstPart * sizeof(float));
        if (secondPart > 0) {
          std::memset(dstPlane, 0, secondPart * sizeof(float));
        }
      }
    }

    writeIdx_->store(static_cast<std::int32_t>(w + toWrite), std::memory_order_release);
    return toWrite;
  }

  /**
   * All-or-nothing block write: writes either all `frames` across every channel
   * or 0 frames (never leaves a partial/misaligned block in the ring).
   */
  bool writePlanarBlock(
      const float* const* srcChannels,
      std::uint32_t srcChannelCount,
      std::uint32_t frames) noexcept {
    if (!isBound() || frames == 0 || frames > capacity_) return false;
    const std::uint32_t w = static_cast<std::uint32_t>(writeIdx_->load(std::memory_order_relaxed));
    const std::uint32_t r = static_cast<std::uint32_t>(readIdx_->load(std::memory_order_acquire));
    const std::uint32_t freeFrames = capacity_ - (w - r);
    if (freeFrames < frames) return false;

    const std::uint32_t start = w & mask_;
    const std::uint32_t firstPart = (capacity_ - start) < frames ? (capacity_ - start) : frames;
    const std::uint32_t secondPart = frames - firstPart;

    for (std::uint32_t ch = 0; ch < channels_; ++ch) {
      float* dstPlane = data_ + static_cast<std::size_t>(ch) * capacity_;
      const float* src = (srcChannels && ch < srcChannelCount) ? srcChannels[ch] : nullptr;
      if (src) {
        std::memcpy(dstPlane + start, src, firstPart * sizeof(float));
        if (secondPart > 0) {
          std::memcpy(dstPlane, src + firstPart, secondPart * sizeof(float));
        }
      } else {
        std::memset(dstPlane + start, 0, firstPart * sizeof(float));
        if (secondPart > 0) {
          std::memset(dstPlane, 0, secondPart * sizeof(float));
        }
      }
    }

    writeIdx_->store(static_cast<std::int32_t>(w + frames), std::memory_order_release);
    return true;
  }

  /**
   * Pop `frames` into planar `dstChannels[ch][0..frames-1]`.
   * Zero-fills any channels beyond `channels_` or any shortfall on underrun.
   * Returns number of real frames read. Never blocks.
   */
  std::uint32_t readPlanar(
      float* const* dstChannels,
      std::uint32_t dstChannelCount,
      std::uint32_t frames) noexcept {
    if (!isBound() || frames == 0) return 0;
    const std::uint32_t w = static_cast<std::uint32_t>(writeIdx_->load(std::memory_order_acquire));
    const std::uint32_t r = static_cast<std::uint32_t>(readIdx_->load(std::memory_order_relaxed));
    const std::uint32_t avail = w - r;
    const std::uint32_t toRead = frames < avail ? frames : avail;

    if (toRead > 0) {
      const std::uint32_t start = r & mask_;
      const std::uint32_t firstPart = (capacity_ - start) < toRead ? (capacity_ - start) : toRead;
      const std::uint32_t secondPart = toRead - firstPart;

      for (std::uint32_t ch = 0; ch < dstChannelCount; ++ch) {
        float* dst = dstChannels ? dstChannels[ch] : nullptr;
        if (!dst) continue;
        if (ch < channels_) {
          const float* srcPlane = data_ + static_cast<std::size_t>(ch) * capacity_;
          std::memcpy(dst, srcPlane + start, firstPart * sizeof(float));
          if (secondPart > 0) {
            std::memcpy(dst + firstPart, srcPlane, secondPart * sizeof(float));
          }
        } else {
          std::memset(dst, 0, toRead * sizeof(float));
        }
      }

      readIdx_->store(static_cast<std::int32_t>(r + toRead), std::memory_order_release);
    }

    if (toRead < frames && dstChannels) {
      const std::uint32_t rem = frames - toRead;
      for (std::uint32_t ch = 0; ch < dstChannelCount; ++ch) {
        if (dstChannels[ch]) {
          std::memset(dstChannels[ch] + toRead, 0, rem * sizeof(float));
        }
      }
    }

    return toRead;
  }

  /**
   * Drop all currently buffered frames (safe only from consumer thread or when stopped).
   */
  void reset() noexcept {
    if (!isBound()) return;
    writeIdx_->store(0, std::memory_order_relaxed);
    readIdx_->store(0, std::memory_order_release);
  }

 private:
  float* data_ = nullptr;
  std::uint32_t channels_ = 0;
  std::uint32_t capacity_ = 0;
  std::uint32_t mask_ = 0;
  std::atomic<std::int32_t>* writeIdx_ = nullptr;
  std::atomic<std::int32_t>* readIdx_ = nullptr;
};

} // namespace teac144::asio
