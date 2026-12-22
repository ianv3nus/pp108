#pragma once

#include <algorithm>
#include <cstdint>
#include <cstring>

namespace teac144::asio {

// Official Steinberg ASIO sample type numeric IDs (from common/asio.h).
// Defining a strongly typed mirror keeps conversion utilities testable without bundling SDK headers.
enum class SampleFormat : std::int32_t {
  Int16MSB = 0,
  Int24MSB = 1,
  Int32MSB = 2,
  Float32MSB = 3,
  Float64MSB = 4,
  Int32MSB16 = 8,
  Int32MSB18 = 9,
  Int32MSB20 = 10,
  Int32MSB24 = 11,

  Int16LSB = 16,
  Int24LSB = 17,
  Int32LSB = 18,
  Float32LSB = 19,
  Float64LSB = 20,
  Int32LSB16 = 24,
  Int32LSB18 = 25,
  Int32LSB20 = 26,
  Int32LSB24 = 27,

  Unknown = -1
};

inline float clampSample(float v) noexcept {
  if (v > 1.0f) return 1.0f;
  if (v < -1.0f) return -1.0f;
  return v;
}

inline std::uint16_t bswap16(std::uint16_t v) noexcept {
  return static_cast<std::uint16_t>((v >> 8) | (v << 8));
}

inline std::uint32_t bswap32(std::uint32_t v) noexcept {
  return ((v & 0x000000FFu) << 24) |
         ((v & 0x0000FF00u) << 8) |
         ((v & 0x00FF0000u) >> 8) |
         ((v & 0xFF000000u) >> 24);
}

/**
 * Converts a single ASIO hardware input channel buffer into normalized float32 [-1, 1].
 * Zero allocations, safe for realtime ASIO callbacks.
 */
inline void decodeAsioChannelToFloat32(
    SampleFormat fmt,
    const void* src,
    float* dst,
    std::uint32_t frames) noexcept {
  if (!dst || frames == 0) return;
  if (!src) {
    std::memset(dst, 0, frames * sizeof(float));
    return;
  }

  constexpr float kInv16 = 1.0f / 32768.0f;
  constexpr float kInv18 = 1.0f / 131072.0f;
  constexpr float kInv20 = 1.0f / 524288.0f;
  constexpr float kInv24 = 1.0f / 8388608.0f;
  constexpr double kInv32 = 1.0 / 2147483648.0;

  switch (fmt) {
    case SampleFormat::Int16LSB: {
      const auto* s = static_cast<const std::int16_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(s[i]) * kInv16;
      return;
    }
    case SampleFormat::Int16MSB: {
      const auto* s = static_cast<const std::uint16_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const auto v = static_cast<std::int16_t>(bswap16(s[i]));
        dst[i] = static_cast<float>(v) * kInv16;
      }
      return;
    }
    case SampleFormat::Int24LSB: {
      const auto* b = static_cast<const std::uint8_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        std::int32_t v = static_cast<std::int32_t>(
            (static_cast<std::uint32_t>(b[i * 3 + 0])) |
            (static_cast<std::uint32_t>(b[i * 3 + 1]) << 8) |
            (static_cast<std::uint32_t>(b[i * 3 + 2]) << 16));
        if (v & 0x00800000) v |= static_cast<std::int32_t>(0xFF000000u);
        dst[i] = static_cast<float>(v) * kInv24;
      }
      return;
    }
    case SampleFormat::Int24MSB: {
      const auto* b = static_cast<const std::uint8_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        std::int32_t v = static_cast<std::int32_t>(
            (static_cast<std::uint32_t>(b[i * 3 + 0]) << 16) |
            (static_cast<std::uint32_t>(b[i * 3 + 1]) << 8) |
            (static_cast<std::uint32_t>(b[i * 3 + 2])));
        if (v & 0x00800000) v |= static_cast<std::int32_t>(0xFF000000u);
        dst[i] = static_cast<float>(v) * kInv24;
      }
      return;
    }
    case SampleFormat::Int32LSB: {
      const auto* s = static_cast<const std::int32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        dst[i] = static_cast<float>(static_cast<double>(s[i]) * kInv32);
      }
      return;
    }
    case SampleFormat::Int32MSB: {
      const auto* s = static_cast<const std::uint32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const auto v = static_cast<std::int32_t>(bswap32(s[i]));
        dst[i] = static_cast<float>(static_cast<double>(v) * kInv32);
      }
      return;
    }
    case SampleFormat::Int32LSB16: {
      const auto* s = static_cast<const std::int32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(s[i] & 0xFFFF ? static_cast<std::int16_t>(s[i]) : 0) * kInv16;
      return;
    }
    case SampleFormat::Int32LSB18: {
      const auto* s = static_cast<const std::int32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(s[i]) * kInv18;
      return;
    }
    case SampleFormat::Int32LSB20: {
      const auto* s = static_cast<const std::int32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(s[i]) * kInv20;
      return;
    }
    case SampleFormat::Int32LSB24: {
      const auto* s = static_cast<const std::int32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(s[i]) * kInv24;
      return;
    }
    case SampleFormat::Int32MSB16: {
      const auto* s = static_cast<const std::uint32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(static_cast<std::int16_t>(bswap32(s[i]))) * kInv16;
      return;
    }
    case SampleFormat::Int32MSB18: {
      const auto* s = static_cast<const std::uint32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(static_cast<std::int32_t>(bswap32(s[i]))) * kInv18;
      return;
    }
    case SampleFormat::Int32MSB20: {
      const auto* s = static_cast<const std::uint32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(static_cast<std::int32_t>(bswap32(s[i]))) * kInv20;
      return;
    }
    case SampleFormat::Int32MSB24: {
      const auto* s = static_cast<const std::uint32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(static_cast<std::int32_t>(bswap32(s[i]))) * kInv24;
      return;
    }
    case SampleFormat::Float32LSB: {
      std::memcpy(dst, src, frames * sizeof(float));
      return;
    }
    case SampleFormat::Float32MSB: {
      const auto* s = static_cast<const std::uint32_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const std::uint32_t swapped = bswap32(s[i]);
        std::memcpy(&dst[i], &swapped, sizeof(float));
      }
      return;
    }
    case SampleFormat::Float64LSB: {
      const auto* s = static_cast<const double*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) dst[i] = static_cast<float>(s[i]);
      return;
    }
    case SampleFormat::Float64MSB: {
      const auto* b = static_cast<const std::uint8_t*>(src);
      for (std::uint32_t i = 0; i < frames; ++i) {
        std::uint8_t rev[8];
        for (int k = 0; k < 8; ++k) rev[k] = b[i * 8 + (7 - k)];
        double v = 0.0;
        std::memcpy(&v, rev, sizeof(double));
        dst[i] = static_cast<float>(v);
      }
      return;
    }
    default:
      std::memset(dst, 0, frames * sizeof(float));
      return;
  }
}

/**
 * Converts normalized float32 [-1, 1] into a single ASIO hardware output channel buffer.
 * Zero allocations, safe for realtime ASIO callbacks.
 */
inline void encodeFloat32ToAsioChannel(
    SampleFormat fmt,
    const float* src,
    void* dst,
    std::uint32_t frames) noexcept {
  if (!dst || frames == 0) return;
  if (!src) {
    // Zero bytes is valid silence for all supported PCM and IEEE float formats.
    const std::size_t sampleBytes =
        (fmt == SampleFormat::Int16LSB || fmt == SampleFormat::Int16MSB) ? 2 :
        (fmt == SampleFormat::Int24LSB || fmt == SampleFormat::Int24MSB) ? 3 :
        (fmt == SampleFormat::Float64LSB || fmt == SampleFormat::Float64MSB) ? 8 : 4;
    std::memset(dst, 0, frames * sampleBytes);
    return;
  }

  switch (fmt) {
    case SampleFormat::Int16LSB: {
      auto* d = static_cast<std::int16_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const float c = clampSample(src[i]);
        const std::int32_t v = static_cast<std::int32_t>(c * 32767.0f);
        d[i] = static_cast<std::int16_t>(std::clamp(v, -32768, 32767));
      }
      return;
    }
    case SampleFormat::Int16MSB: {
      auto* d = static_cast<std::uint16_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const float c = clampSample(src[i]);
        const std::int16_t v = static_cast<std::int16_t>(std::clamp(static_cast<std::int32_t>(c * 32767.0f), -32768, 32767));
        d[i] = bswap16(static_cast<std::uint16_t>(v));
      }
      return;
    }
    case SampleFormat::Int24LSB: {
      auto* b = static_cast<std::uint8_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const float c = clampSample(src[i]);
        const std::int32_t v = std::clamp(static_cast<std::int32_t>(c * 8388607.0f), -8388608, 8388607);
        b[i * 3 + 0] = static_cast<std::uint8_t>(v & 0xFF);
        b[i * 3 + 1] = static_cast<std::uint8_t>((v >> 8) & 0xFF);
        b[i * 3 + 2] = static_cast<std::uint8_t>((v >> 16) & 0xFF);
      }
      return;
    }
    case SampleFormat::Int24MSB: {
      auto* b = static_cast<std::uint8_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const float c = clampSample(src[i]);
        const std::int32_t v = std::clamp(static_cast<std::int32_t>(c * 8388607.0f), -8388608, 8388607);
        b[i * 3 + 0] = static_cast<std::uint8_t>((v >> 16) & 0xFF);
        b[i * 3 + 1] = static_cast<std::uint8_t>((v >> 8) & 0xFF);
        b[i * 3 + 2] = static_cast<std::uint8_t>(v & 0xFF);
      }
      return;
    }
    case SampleFormat::Int32LSB: {
      auto* d = static_cast<std::int32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const double c = static_cast<double>(clampSample(src[i]));
        const double scaled = c * 2147483647.0;
        d[i] = static_cast<std::int32_t>(std::clamp(scaled, -2147483648.0, 2147483647.0));
      }
      return;
    }
    case SampleFormat::Int32MSB: {
      auto* d = static_cast<std::uint32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const double c = static_cast<double>(clampSample(src[i]));
        const auto v = static_cast<std::int32_t>(std::clamp(c * 2147483647.0, -2147483648.0, 2147483647.0));
        d[i] = bswap32(static_cast<std::uint32_t>(v));
      }
      return;
    }
    case SampleFormat::Int32LSB16: {
      auto* d = static_cast<std::int32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        d[i] = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 32767.0f), -32768, 32767);
      }
      return;
    }
    case SampleFormat::Int32LSB18: {
      auto* d = static_cast<std::int32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        d[i] = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 131071.0f), -131072, 131071);
      }
      return;
    }
    case SampleFormat::Int32LSB20: {
      auto* d = static_cast<std::int32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        d[i] = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 524287.0f), -524288, 524287);
      }
      return;
    }
    case SampleFormat::Int32LSB24: {
      auto* d = static_cast<std::int32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        d[i] = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 8388607.0f), -8388608, 8388607);
      }
      return;
    }
    case SampleFormat::Int32MSB16: {
      auto* d = static_cast<std::uint32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const auto v = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 32767.0f), -32768, 32767);
        d[i] = bswap32(static_cast<std::uint32_t>(v));
      }
      return;
    }
    case SampleFormat::Int32MSB18: {
      auto* d = static_cast<std::uint32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const auto v = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 131071.0f), -131072, 131071);
        d[i] = bswap32(static_cast<std::uint32_t>(v));
      }
      return;
    }
    case SampleFormat::Int32MSB20: {
      auto* d = static_cast<std::uint32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const auto v = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 524287.0f), -524288, 524287);
        d[i] = bswap32(static_cast<std::uint32_t>(v));
      }
      return;
    }
    case SampleFormat::Int32MSB24: {
      auto* d = static_cast<std::uint32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const auto v = std::clamp(static_cast<std::int32_t>(clampSample(src[i]) * 8388607.0f), -8388608, 8388607);
        d[i] = bswap32(static_cast<std::uint32_t>(v));
      }
      return;
    }
    case SampleFormat::Float32LSB: {
      std::memcpy(dst, src, frames * sizeof(float));
      return;
    }
    case SampleFormat::Float32MSB: {
      auto* d = static_cast<std::uint32_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        std::uint32_t bits = 0;
        std::memcpy(&bits, &src[i], sizeof(float));
        d[i] = bswap32(bits);
      }
      return;
    }
    case SampleFormat::Float64LSB: {
      auto* d = static_cast<double*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) d[i] = static_cast<double>(src[i]);
      return;
    }
    case SampleFormat::Float64MSB: {
      auto* b = static_cast<std::uint8_t*>(dst);
      for (std::uint32_t i = 0; i < frames; ++i) {
        const double v = static_cast<double>(src[i]);
        std::uint8_t raw[8];
        std::memcpy(raw, &v, sizeof(double));
        for (int k = 0; k < 8; ++k) b[i * 8 + k] = raw[7 - k];
      }
      return;
    }
    default:
      return;
  }
}

} // namespace teac144::asio
