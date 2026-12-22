#pragma once

#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace teac144::asio {

struct RtTimingSnapshot {
  double avgUs = 0.0;
  double p95Us = 0.0;
  double p99Us = 0.0;
  double maxUs = 0.0;
  double jitterUs = 0.0;
  std::uint64_t sampleCount = 0;
};

/**
 * Fixed-capacity, lock-free timing accumulator for the realtime ASIO callback thread.
 * recordUs() performs zero allocations, zero locks, and O(1) stores.
 * computeSnapshot() runs strictly on the non-RT control/telemetry thread.
 */
class RtMetrics {
 public:
  static constexpr std::size_t kWindowSize = 512;
  static constexpr std::size_t kWindowMask = kWindowSize - 1;

  void reset() noexcept {
    writePos_.store(0, std::memory_order_relaxed);
    totalSamples_.store(0, std::memory_order_relaxed);
    maxBits_.store(0, std::memory_order_relaxed);
    for (auto& slot : windowUs_) {
      slot.store(0.0, std::memory_order_relaxed);
    }
  }

  void recordUs(double elapsedUs) noexcept {
    if (!(elapsedUs >= 0.0) || !std::isfinite(elapsedUs)) return;
    const std::size_t idx = writePos_.fetch_add(1, std::memory_order_relaxed) & kWindowMask;
    windowUs_[idx].store(elapsedUs, std::memory_order_relaxed);
    totalSamples_.fetch_add(1, std::memory_order_relaxed);

    // Lock-free atomic max update
    double prev = maxBits_.load(std::memory_order_relaxed);
    while (elapsedUs > prev &&
           !maxBits_.compare_exchange_weak(prev, elapsedUs, std::memory_order_relaxed)) {
      // retry with updated prev
    }
  }

  RtTimingSnapshot computeSnapshot() const noexcept {
    RtTimingSnapshot out;
    const std::uint64_t total = totalSamples_.load(std::memory_order_relaxed);
    out.sampleCount = total;
    out.maxUs = maxBits_.load(std::memory_order_relaxed);
    if (total == 0) return out;

    const std::size_t count = static_cast<std::size_t>(
        total < kWindowSize ? total : kWindowSize);
    std::array<double, kWindowSize> sorted{};
    double sum = 0.0;
    double mean = 0.0;
    double m2 = 0.0;

    const std::size_t start = (writePos_.load(std::memory_order_relaxed) - count) & kWindowMask;
    for (std::size_t i = 0; i < count; ++i) {
      const double v = windowUs_[(start + i) & kWindowMask].load(std::memory_order_relaxed);
      sorted[i] = v;
      sum += v;
      const double delta = v - mean;
      mean += delta / static_cast<double>(i + 1);
      const double delta2 = v - mean;
      m2 += delta * delta2;
    }

    out.avgUs = sum / static_cast<double>(count);
    out.jitterUs = count > 1 ? std::sqrt(m2 / static_cast<double>(count - 1)) : 0.0;

    std::sort(sorted.begin(), sorted.begin() + static_cast<std::ptrdiff_t>(count));
    const std::size_t p95Idx = std::min(count - 1, static_cast<std::size_t>(std::floor(count * 0.95)));
    const std::size_t p99Idx = std::min(count - 1, static_cast<std::size_t>(std::floor(count * 0.99)));
    out.p95Us = sorted[p95Idx];
    out.p99Us = sorted[p99Idx];
    if (out.maxUs < sorted[count - 1]) out.maxUs = sorted[count - 1];
    return out;
  }

 private:
  std::array<std::atomic<double>, kWindowSize> windowUs_{};
  std::atomic<std::size_t> writePos_{0};
  std::atomic<std::uint64_t> totalSamples_{0};
  std::atomic<double> maxBits_{0.0};
};

} // namespace teac144::asio
