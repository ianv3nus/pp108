#include "../src/asio_host.hpp"

#include <atomic>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <thread>
#include <vector>

using namespace teac144::asio;

namespace {

bool approx(float a, float b, float eps = 1e-3f) {
  return std::fabs(a - b) <= eps;
}

void testSampleConversions() {
  constexpr std::uint32_t N = 64;
  std::vector<float> src(N), dst(N);
  for (std::uint32_t i = 0; i < N; ++i) {
    src[i] = std::sin(static_cast<float>(i) * 0.25f) * 0.75f;
  }

  // Float32 LSB & MSB
  {
    std::vector<std::uint8_t> raw(N * 4);
    encodeFloat32ToAsioChannel(SampleFormat::Float32LSB, src.data(), raw.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Float32LSB, raw.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 1e-6f));

    encodeFloat32ToAsioChannel(SampleFormat::Float32MSB, src.data(), raw.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Float32MSB, raw.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 1e-6f));
  }
  // Int16 LSB & MSB
  {
    std::vector<std::uint8_t> raw(N * 2);
    encodeFloat32ToAsioChannel(SampleFormat::Int16LSB, src.data(), raw.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Int16LSB, raw.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 2e-4f));

    encodeFloat32ToAsioChannel(SampleFormat::Int16MSB, src.data(), raw.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Int16MSB, raw.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 2e-4f));
  }
  // Int24 LSB & MSB
  {
    std::vector<std::uint8_t> raw(N * 3);
    encodeFloat32ToAsioChannel(SampleFormat::Int24LSB, src.data(), raw.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Int24LSB, raw.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 1e-5f));

    encodeFloat32ToAsioChannel(SampleFormat::Int24MSB, src.data(), raw.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Int24MSB, raw.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 1e-5f));
  }
  // Int32 LSB & Float64 LSB
  {
    std::vector<std::uint8_t> raw32(N * 4);
    encodeFloat32ToAsioChannel(SampleFormat::Int32LSB, src.data(), raw32.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Int32LSB, raw32.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 1e-5f));

    std::vector<std::uint8_t> raw64(N * 8);
    encodeFloat32ToAsioChannel(SampleFormat::Float64LSB, src.data(), raw64.data(), N);
    decodeAsioChannelToFloat32(SampleFormat::Float64LSB, raw64.data(), dst.data(), N);
    for (std::uint32_t i = 0; i < N; ++i) assert(approx(src[i], dst[i], 1e-6f));
  }
  std::printf("PASS: testSampleConversions (Float32/Float64/Int16/Int24/Int32 LSB+MSB)\n");
}

void testBufferNegotiation() {
  // Power-of-two driver (e.g. AudioBox GO style 32..1024, gran=-1)
  auto pow2 = computeSupportedAsioBufferSizes(32, 1024, 128, -1);
  assert(pow2.size() == 6);
  assert(pow2[0] == 32 && pow2[5] == 1024);

  // Driver restricted to 128..512
  auto restricted = computeSupportedAsioBufferSizes(128, 512, 256, -1);
  assert(restricted.size() == 3);
  assert(restricted[0] == 128 && restricted[2] == 512);
  // Requesting 64 must negotiate up to 128 (never assume unsupported 64)
  assert(selectBestSupportedBufferSize(64, restricted, 128, 512, 256, -1) == 128);

  // Fixed-buffer driver (gran=0, pref=256)
  auto fixed = computeSupportedAsioBufferSizes(256, 256, 256, 0);
  assert(fixed.size() == 1 && fixed[0] == 256);
  assert(selectBestSupportedBufferSize(64, fixed, 256, 256, 256, 0) == 256);

  // Linear granularity driver (min=64, max=1024, gran=64)
  auto linear = computeSupportedAsioBufferSizes(64, 1024, 256, 64);
  assert(linear.size() == 5); // 64, 128, 256, 512, 1024 (excludes 32)
  assert(linear[0] == 64 && linear[4] == 1024);
  std::printf("PASS: testBufferNegotiation (pow2/restricted/fixed/linear)\n");
}

void testLockFreeDuplexAndLoopback() {
  constexpr std::uint32_t kInCh = 6;
  constexpr std::uint32_t kOutCh = 2;
  constexpr std::uint32_t kCap = 2048;

  std::vector<std::int32_t> ctrl(kSabCtrlInt32Count, 0);
  std::vector<float> capBuf(kInCh * kCap, 0.0f);
  std::vector<float> renBuf(kOutCh * kCap, 0.0f);

  SabAudioPipeline pipeline;
  assert(pipeline.attachSharedBuffers(
      ctrl.data(), ctrl.size(),
      capBuf.data(), capBuf.size(),
      renBuf.data(), renBuf.size(),
      kInCh, kOutCh, kCap));

  // Verify repeated start/stop cycles and buffer sizes 32, 64, 128, 256, 512, 1024
  for (std::uint32_t bs : kCandidateBufferSizes) {
    pipeline.configureStream(48000, bs);
    pipeline.resetCounters();
    pipeline.primeRenderSilence(bs * 2);
    pipeline.setRunning(true);

    auto* ctrlAtom = reinterpret_cast<std::atomic<std::int32_t>*>(ctrl.data());
    SpscPlanarRingView workerCap, workerRen;
    workerCap.bind(capBuf.data(), kInCh, kCap, &ctrlAtom[kCaptureWriteIdx], &ctrlAtom[kCaptureReadIdx]);
    workerRen.bind(renBuf.data(), kOutCh, kCap, &ctrlAtom[kRenderWriteIdx], &ctrlAtom[kRenderReadIdx]);

    std::atomic<bool> stopWorker{false};
    std::atomic<std::uint32_t> workerBlocks{0};

    // Simulated DSP worker thread: echoes ch0 -> outL/outR with gain 0.5
    std::thread worker([&]() {
      std::vector<std::array<float, kMaxBlockFrames>> wIn(kInCh);
      std::vector<std::array<float, kMaxBlockFrames>> wOut(kOutCh);
      std::array<float*, kInCh> inPtrs{};
      std::array<float*, kOutCh> outPtrs{};
      for (std::uint32_t c = 0; c < kInCh; ++c) inPtrs[c] = wIn[c].data();
      for (std::uint32_t c = 0; c < kOutCh; ++c) outPtrs[c] = wOut[c].data();

      std::uint32_t lastSeq = 0;
      while (!stopWorker.load(std::memory_order_acquire)) {
        pipeline.waitForCaptureBlock(lastSeq, 2);
        lastSeq = pipeline.getCaptureWriteSeq();
        while (workerCap.availableRead() >= bs) {
          workerCap.readPlanar(inPtrs.data(), kInCh, bs);
          for (std::uint32_t i = 0; i < bs; ++i) {
            wOut[0][i] = wIn[0][i] * 0.5f;
            wOut[1][i] = wIn[0][i] * 0.5f;
          }
          workerRen.writePlanar(outPtrs.data(), kOutCh, bs);
          workerBlocks.fetch_add(1, std::memory_order_relaxed);
        }
      }
    });

    std::vector<std::array<float, kMaxBlockFrames>> hwIn(kInCh);
    std::vector<std::array<float, kMaxBlockFrames>> hwOut(kOutCh);
    std::array<const void*, kInCh> hwInPtrs{};
    std::array<void*, kOutCh> hwOutPtrs{};
    std::array<SampleFormat, kInCh> inFmts{};
    std::array<SampleFormat, kOutCh> outFmts{};
    for (std::uint32_t c = 0; c < kInCh; ++c) {
      hwInPtrs[c] = hwIn[c].data();
      inFmts[c] = SampleFormat::Float32LSB;
    }
    for (std::uint32_t c = 0; c < kOutCh; ++c) {
      hwOutPtrs[c] = hwOut[c].data();
      outFmts[c] = SampleFormat::Float32LSB;
    }

    constexpr int kBlocks = 100;
    for (int b = 0; b < kBlocks; ++b) {
      for (std::uint32_t i = 0; i < bs; ++i) {
        hwIn[0][i] = std::sin(static_cast<float>(b * bs + i) * 0.1f) * 0.4f;
      }
      pipeline.processDuplexBlock(
          hwInPtrs.data(), inFmts.data(), kInCh,
          hwOutPtrs.data(), outFmts.data(), kOutCh,
          bs);
      // Small yield simulating real audio interrupt interval
      std::this_thread::sleep_for(std::chrono::microseconds(250));
    }

    stopWorker.store(true, std::memory_order_release);
    pipeline.setRunning(false);
    worker.join();

    const auto snap = pipeline.getCallbackMetrics();
    assert(pipeline.getDuplexBlocks() == kBlocks);
    assert(workerBlocks.load() > 0);
    std::printf(
        "PASS: duplex harness bs=%4u | cb avg=%.1fus p95=%.1fus p99=%.1fus max=%.1fus jitter=%.1fus | underruns=%u overruns=%u workerBlocks=%u\n",
        bs, snap.avgUs, snap.p95Us, snap.p99Us, snap.maxUs, snap.jitterUs,
        pipeline.getUnderruns(), pipeline.getOverruns(), workerBlocks.load());
  }

  // Test RT loopback probe sample-accurate emission + capture (wire cable delay = 12 samples)
  {
    constexpr std::uint32_t bs = 128;
    constexpr std::uint32_t preSil = 64;
    constexpr std::uint32_t sigLen = 128;
    constexpr std::uint32_t totalCap = 512;
    pipeline.configureStream(48000, bs);
    pipeline.resetCounters();
    pipeline.primeRenderSilence(bs * 2);
    pipeline.setRunning(true);

    LoopbackProbeConfig cfg;
    cfg.inputChannelIndex = 0;
    cfg.outputChannelIndex = 0;
    cfg.sampleRateHz = 48000;
    cfg.preSilenceSamples = preSil;
    cfg.totalCaptureSamples = totalCap;
    cfg.probeSignal.resize(sigLen);
    for (std::uint32_t i = 0; i < sigLen; ++i) cfg.probeSignal[i] = (i == 0) ? 0.9f : 0.0f;
    assert(pipeline.armLoopbackProbe(cfg));

    // Simulate physical wire delay of 12 samples
    std::vector<float> delayLine(12, 0.0f);
    std::size_t delayPos = 0;
    std::vector<std::array<float, bs>> hwIn(kInCh);
    std::vector<std::array<float, bs>> hwOut(kOutCh);
    std::array<const void*, kInCh> hwInPtrs{};
    std::array<void*, kOutCh> hwOutPtrs{};
    std::array<SampleFormat, kInCh> inFmts{};
    std::array<SampleFormat, kOutCh> outFmts{};
    for (std::uint32_t c = 0; c < kInCh; ++c) { hwInPtrs[c] = hwIn[c].data(); inFmts[c] = SampleFormat::Float32LSB; }
    for (std::uint32_t c = 0; c < kOutCh; ++c) { hwOutPtrs[c] = hwOut[c].data(); outFmts[c] = SampleFormat::Float32LSB; }

    for (int b = 0; b < 5; ++b) {
      // Feed previous block's delayed output into input (like a loopback cable)
      pipeline.processDuplexBlock(hwInPtrs.data(), inFmts.data(), kInCh, hwOutPtrs.data(), outFmts.data(), kOutCh, bs);
      for (std::uint32_t i = 0; i < bs; ++i) {
        hwIn[0][i] = delayLine[delayPos];
        delayLine[delayPos] = hwOut[0][i];
        delayPos = (delayPos + 1) % delayLine.size();
      }
    }

    const auto probe = pipeline.pollLoopbackProbe();
    assert(probe.state == 3);
    assert(probe.emitStartSampleIndex == preSil);
    assert(probe.captured.size() == totalCap);
    // Impulse emitted at preSil=64 arrives 1 block (128) + 12 samples later in this loop model
    std::uint32_t peakIdx = 0;
    float peakVal = 0.0f;
    for (std::uint32_t i = 0; i < probe.captured.size(); ++i) {
      if (std::fabs(probe.captured[i]) > peakVal) {
        peakVal = std::fabs(probe.captured[i]);
        peakIdx = i;
      }
    }
    assert(peakVal > 0.85f && peakIdx == preSil + bs + 12);
    std::printf("PASS: loopback probe RT state machine (emit=%u peakIdx=%u peak=%.3f)\n",
                probe.emitStartSampleIndex, peakIdx, peakVal);
  }

  // Verify intentional underrun detection when render ring is empty
  {
    constexpr std::uint32_t bs = 128;
    pipeline.configureStream(48000, bs);
    pipeline.resetCounters();
    pipeline.setRunning(true);
    std::array<float, bs> zIn{}, zOut{};
    const void* inPtrs[1] = {zIn.data()};
    void* outPtrs[1] = {zOut.data()};
    SampleFormat fmt = SampleFormat::Float32LSB;
    pipeline.processDuplexBlock(inPtrs, &fmt, 1, outPtrs, &fmt, 1, bs);
    assert(pipeline.getUnderruns() == 1);
    pipeline.setRunning(false);
    std::printf("PASS: underrun detection verified (underruns=%u)\n", pipeline.getUnderruns());
  }

  pipeline.detachSharedBuffers();
}

void testWaitProtocol() {
  constexpr std::uint32_t kInCh = 2;
  constexpr std::uint32_t kOutCh = 2;
  constexpr std::uint32_t kCap = 1024;
  constexpr std::uint32_t bs = 128;

  std::vector<std::int32_t> ctrl(kSabCtrlInt32Count, 0);
  std::vector<float> capBuf(kInCh * kCap, 0.0f);
  std::vector<float> renBuf(kOutCh * kCap, 0.0f);

  SabAudioPipeline pipeline;
  assert(pipeline.attachSharedBuffers(
      ctrl.data(), ctrl.size(),
      capBuf.data(), capBuf.size(),
      renBuf.data(), renBuf.size(),
      kInCh, kOutCh, kCap));
  pipeline.configureStream(48000, bs);
  pipeline.resetCounters();
  pipeline.setRunning(true);

  // 1. Idle wait must actually sleep for timeoutMs and return false (no busy-spin).
  {
    const std::uint32_t lastSeq = pipeline.getCaptureWriteSeq();
    const auto t0 = std::chrono::steady_clock::now();
    const bool woken = pipeline.waitForCaptureBlock(lastSeq, 25);
    const double elapsedMs = std::chrono::duration<double, std::milli>(
        std::chrono::steady_clock::now() - t0).count();
    assert(!woken);
    assert(elapsedMs >= 18.0);
    std::printf("PASS: waitProtocol idle sleep (elapsed=%.2fms woken=%d)\n", elapsedMs, woken ? 1 : 0);
  }

  // 2. RT push must wake waiting worker immediately with zero lost wakeups across rapid bursts.
  {
    auto* ctrlAtom = reinterpret_cast<std::atomic<std::int32_t>*>(ctrl.data());
    SpscPlanarRingView workerCap;
    workerCap.bind(capBuf.data(), kInCh, kCap, &ctrlAtom[kCaptureWriteIdx], &ctrlAtom[kCaptureReadIdx]);

    constexpr int kTotalBlocks = 200;
    std::atomic<int> consumed{0};
    std::atomic<int> timeouts{0};
    std::thread worker([&]() {
      std::array<float, bs> tmp0{}, tmp1{};
      float* ptrs[2] = {tmp0.data(), tmp1.data()};
      std::uint32_t lastSeq = pipeline.getCaptureWriteSeq();
      while (consumed.load(std::memory_order_relaxed) < kTotalBlocks) {
        const bool ok = pipeline.waitForCaptureBlock(lastSeq, 50);
        const std::uint32_t seq = pipeline.getCaptureWriteSeq();
        if (!ok && seq == lastSeq && workerCap.availableRead() < bs) {
          timeouts.fetch_add(1, std::memory_order_relaxed);
          continue;
        }
        lastSeq = seq;
        while (workerCap.availableRead() >= bs) {
          workerCap.readPlanar(ptrs, kInCh, bs);
          consumed.fetch_add(1, std::memory_order_relaxed);
        }
      }
    });

    std::array<float, bs> hwIn{}, hwOut{};
    const void* inPtrs[2] = {hwIn.data(), hwIn.data()};
    void* outPtrs[2] = {hwOut.data(), hwOut.data()};
    SampleFormat fmts[2] = {SampleFormat::Float32LSB, SampleFormat::Float32LSB};

    const auto t0 = std::chrono::steady_clock::now();
    for (int b = 0; b < kTotalBlocks; ++b) {
      hwIn[0] = static_cast<float>(b + 1);
      pipeline.processDuplexBlock(inPtrs, fmts, kInCh, outPtrs, fmts, kOutCh, bs);
      std::this_thread::sleep_for(std::chrono::microseconds(200));
    }
    worker.join();
    const double elapsedMs = std::chrono::duration<double, std::milli>(
        std::chrono::steady_clock::now() - t0).count();
    assert(consumed.load() == kTotalBlocks);
    assert(timeouts.load() == 0);
    std::printf(
        "PASS: waitProtocol zero lost wakeups (consumed=%d/%d timeouts=%d elapsed=%.1fms)\n",
        consumed.load(), kTotalBlocks, timeouts.load(), elapsedMs);
  }

  // 3. setRunning(false) must wake a sleeping worker immediately (well before 200ms timeout).
  {
    const std::uint32_t lastSeq = pipeline.getCaptureWriteSeq();
    std::atomic<bool> returned{false};
    double elapsedMs = 0.0;
    std::thread worker([&]() {
      const auto t0 = std::chrono::steady_clock::now();
      (void)pipeline.waitForCaptureBlock(lastSeq, 200);
      elapsedMs = std::chrono::duration<double, std::milli>(
          std::chrono::steady_clock::now() - t0).count();
      returned.store(true, std::memory_order_release);
    });
    std::this_thread::sleep_for(std::chrono::milliseconds(10));
    assert(!returned.load(std::memory_order_acquire));
    pipeline.setRunning(false);
    worker.join();
    assert(elapsedMs < 100.0);
    std::printf("PASS: waitProtocol stop wakeup (elapsed=%.2fms)\n", elapsedMs);
  }

  pipeline.detachSharedBuffers();
}

} // namespace

int main() {
  std::printf("=== TEAC 144 ASIO C++ Software Pipeline Test Harness ===\n");
  std::printf("NOTE: Automated software verification (NOT physical ASIO hardware).\n");
  testSampleConversions();
  testBufferNegotiation();
  testLockFreeDuplexAndLoopback();
  testWaitProtocol();
  std::printf("=== ALL C++ RT PIPELINE TESTS PASSED ===\n");
  return 0;
}
