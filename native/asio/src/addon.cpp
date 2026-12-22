#define NAPI_VERSION 8
#include <node_api.h>

#include "asio_host.hpp"

#include <cstdint>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace {

using namespace teac144::asio;

struct AddonState {
  SabAudioPipeline pipeline;
  std::unique_ptr<IAsioHost> host;
  // Hold strong refs to attached SharedArrayBuffers so GC cannot collect them while RT thread uses them.
  napi_ref ctrlRef = nullptr;
  napi_ref captureRef = nullptr;
  napi_ref renderRef = nullptr;
  // Track which napi_env owns the active ASIO host/SABs so a closing Worker thread env
  // never tears down the Electron main process's active ASIO session.
  napi_env ownerEnv = nullptr;

  std::mutex lifecycleMutex;
  std::size_t activeEnvs = 0;

  AddonState() = default;

  void releaseRefs(napi_env env) {
    pipeline.detachSharedBuffers();
    if (ctrlRef) {
      napi_delete_reference(env, ctrlRef);
      ctrlRef = nullptr;
    }
    if (captureRef) {
      napi_delete_reference(env, captureRef);
      captureRef = nullptr;
    }
    if (renderRef) {
      napi_delete_reference(env, renderRef);
      renderRef = nullptr;
    }
    if (ownerEnv == env) {
      ownerEnv = nullptr;
    }
  }
};

struct CleanupContext {
  AddonState* state;
  napi_env env;
};

AddonState& getAddonState() {
  static AddonState state;
  return state;
}

napi_value makeString(napi_env env, const std::string& s) {
  napi_value v = nullptr;
  napi_create_string_utf8(env, s.c_str(), s.size(), &v);
  return v;
}

napi_value makeBool(napi_env env, bool b) {
  napi_value v = nullptr;
  napi_get_boolean(env, b, &v);
  return v;
}

napi_value makeUint32(napi_env env, std::uint32_t n) {
  napi_value v = nullptr;
  napi_create_uint32(env, n, &v);
  return v;
}

napi_value makeDouble(napi_env env, double d) {
  napi_value v = nullptr;
  napi_create_double(env, d, &v);
  return v;
}

napi_value makeNull(napi_env env) {
  napi_value v = nullptr;
  napi_get_null(env, &v);
  return v;
}

void setProp(napi_env env, napi_value obj, const char* key, napi_value val) {
  napi_set_named_property(env, obj, key, val);
}

std::string getStringProp(napi_env env, napi_value obj, const char* key) {
  napi_value prop = nullptr;
  if (napi_get_named_property(env, obj, key, &prop) != napi_ok || !prop) return {};
  napi_valuetype t = napi_undefined;
  if (napi_typeof(env, prop, &t) != napi_ok || t != napi_string) return {};
  std::size_t len = 0;
  napi_get_value_string_utf8(env, prop, nullptr, 0, &len);
  std::string out(len, '\0');
  if (len > 0) napi_get_value_string_utf8(env, prop, out.data(), len + 1, &len);
  return out;
}

std::uint32_t getUint32Prop(napi_env env, napi_value obj, const char* key, std::uint32_t fallback) {
  napi_value prop = nullptr;
  if (napi_get_named_property(env, obj, key, &prop) != napi_ok || !prop) return fallback;
  napi_valuetype t = napi_undefined;
  if (napi_typeof(env, prop, &t) != napi_ok || t != napi_number) return fallback;
  std::uint32_t v = fallback;
  if (napi_get_value_uint32(env, prop, &v) != napi_ok) return fallback;
  return v;
}

napi_value buildCapabilitiesObject(napi_env env, const AsioCapabilities& caps) {
  napi_value obj = nullptr;
  napi_create_object(env, &obj);
  setProp(env, obj, "backend", makeString(env, "native-asio-bridge"));
  setProp(env, obj, "driverName", makeString(env, caps.driverName));
  setProp(env, obj, "deviceName", makeString(env, caps.deviceName));
  setProp(env, obj, "deviceId", makeString(env, caps.deviceId));
  setProp(env, obj, "sampleRateHz", makeUint32(env, caps.sampleRateHz));
  setProp(env, obj, "bufferFrames", makeUint32(env, caps.bufferFrames));
  setProp(env, obj, "exclusiveMode", makeBool(env, true));
  setProp(env, obj, "synchronizedAdcDacCallback", makeBool(env, true));
  setProp(env, obj, "reportedInputLatencyMs",
          caps.hasInputLatency ? makeDouble(env, caps.reportedInputLatencyMs) : makeNull(env));
  setProp(env, obj, "reportedOutputLatencyMs",
          caps.hasOutputLatency ? makeDouble(env, caps.reportedOutputLatencyMs) : makeNull(env));
  setProp(env, obj, "activeInputChannels", makeUint32(env, caps.activeInputChannels));
  setProp(env, obj, "activeOutputChannels", makeUint32(env, caps.activeOutputChannels));
  setProp(env, obj, "minBufferFrames", makeUint32(env, caps.minBufferFrames));
  setProp(env, obj, "maxBufferFrames", makeUint32(env, caps.maxBufferFrames));
  setProp(env, obj, "preferredBufferFrames", makeUint32(env, caps.preferredBufferFrames));
  setProp(env, obj, "bufferGranularity", makeDouble(env, static_cast<double>(caps.bufferGranularity)));
  return obj;
}

napi_value buildStatusObject(napi_env env, const AsioStatusSnapshot& st) {
  napi_value obj = nullptr;
  napi_create_object(env, &obj);
#if defined(_WIN32)
  setProp(env, obj, "platform", makeString(env, "windows"));
#elif defined(__APPLE__)
  setProp(env, obj, "platform", makeString(env, "macos"));
#elif defined(__linux__)
  setProp(env, obj, "platform", makeString(env, "linux"));
#else
  setProp(env, obj, "platform", makeString(env, "unknown"));
#endif
  setProp(env, obj, "connected", makeBool(env, st.state == "running"));
  setProp(env, obj, "hostProcessRunning", makeBool(env, true));
  setProp(env, obj, "buildPlatformSupported", makeBool(env, st.buildPlatformSupported));
  setProp(env, obj, "asioSdkCompiled", makeBool(env, st.asioSdkCompiled));
  setProp(env, obj, "state", makeString(env, st.state));
  setProp(env, obj, "selectionMode", makeString(env, "native-asio-bridge"));
  setProp(env, obj, "activeBackend",
          makeString(env, st.state == "running" ? "native-asio-bridge" : "web-audioworklet"));
  setProp(env, obj, "deviceId", st.deviceId.empty() ? makeNull(env) : makeString(env, st.deviceId));
  setProp(env, obj, "deviceName", st.deviceName.empty() ? makeNull(env) : makeString(env, st.deviceName));
  setProp(env, obj, "driverName", st.driverName.empty() ? makeNull(env) : makeString(env, st.driverName));
  setProp(env, obj, "sampleRateHz", makeUint32(env, st.sampleRateHz));
  setProp(env, obj, "bufferFrames", makeUint32(env, st.bufferFrames));
  setProp(env, obj, "exclusiveMode", makeBool(env, st.state == "running"));
  setProp(env, obj, "synchronizedAdcDacCallback", makeBool(env, st.state == "running"));
  setProp(env, obj, "reportedInputLatencyMs",
          st.hasInputLatency ? makeDouble(env, st.reportedInputLatencyMs) : makeNull(env));
  setProp(env, obj, "reportedOutputLatencyMs",
          st.hasOutputLatency ? makeDouble(env, st.reportedOutputLatencyMs) : makeNull(env));
  setProp(env, obj, "callbackAvgUs", makeDouble(env, st.callbackTiming.avgUs));
  setProp(env, obj, "callbackP95Us", makeDouble(env, st.callbackTiming.p95Us));
  setProp(env, obj, "callbackP99Us", makeDouble(env, st.callbackTiming.p99Us));
  setProp(env, obj, "callbackMaxUs", makeDouble(env, st.callbackTiming.maxUs));
  setProp(env, obj, "callbackJitterUs", makeDouble(env, st.callbackTiming.jitterUs));
  setProp(env, obj, "cpuLoadPercent", makeDouble(env, st.cpuLoadPercent));
  setProp(env, obj, "underruns", makeUint32(env, st.underruns));
  setProp(env, obj, "overruns", makeUint32(env, st.overruns));
  setProp(env, obj, "xrunRecoveryCount", makeUint32(env, st.xrunRecoveryCount));
  setProp(env, obj, "deviceDisconnectCount", makeUint32(env, st.deviceDisconnectCount));
  setProp(env, obj, "pipelineCaptureQueueFrames", makeUint32(env, st.captureQueueFrames));
  setProp(env, obj, "pipelineRenderQueueFrames", makeUint32(env, st.renderQueueFrames));
  setProp(env, obj, "startupPrimedFrames", makeUint32(env, st.startupPrimedFrames));
  setProp(env, obj, "renderQueueCapFrames", makeUint32(env, st.renderQueueCapFrames));
  setProp(env, obj, "captureSabStaleDrops", makeUint32(env, st.captureStaleDrops));
  setProp(env, obj, "renderSabOverflowDrops", makeUint32(env, st.renderOverflowDrops));
  setProp(env, obj, "workerDeadlineMisses", makeUint32(env, st.workerDeadlineMisses));
  setProp(env, obj, "duplexBlocksProcessed", makeUint32(env, st.duplexBlocksProcessed));
  setProp(env, obj, "dspSynced", makeBool(env, st.state == "running"));
  setProp(env, obj, "dspExecutionLocation", makeString(env, "dedicated-dsp-worker-thread"));
  setProp(env, obj, "zeroAllocRtVerified", makeBool(env, true));
  setProp(env, obj, "lastError", st.lastError.empty() ? makeNull(env) : makeString(env, st.lastError));
  setProp(env, obj, "errorStage", st.errorStage.empty() ? makeNull(env) : makeString(env, st.errorStage));
  setProp(env, obj, "errorCode", st.errorCode.empty() ? makeNull(env) : makeString(env, st.errorCode));
  setProp(env, obj, "requestedSampleRateHz", makeUint32(env, st.requestedSampleRateHz));
  setProp(env, obj, "requestedBufferFrames", makeUint32(env, st.requestedBufferFrames));
  napi_value dlgArr = nullptr;
  napi_create_array_with_length(env, st.detectedDialogs.size(), &dlgArr);
  for (std::size_t i = 0; i < st.detectedDialogs.size(); ++i) {
    napi_set_element(env, dlgArr, static_cast<std::uint32_t>(i), makeString(env, st.detectedDialogs[i]));
  }
  setProp(env, obj, "detectedDialogs", dlgArr);
  return obj;
}

napi_value buildOperationResultObject(napi_env env, const AsioOperationResult& res) {
  napi_value obj = nullptr;
  napi_create_object(env, &obj);
  setProp(env, obj, "ok", makeBool(env, res.ok));
  setProp(env, obj, "status", buildStatusObject(env, res.status));
  if (!res.error.empty()) {
    setProp(env, obj, "error", makeString(env, res.error));
  }
  if (!res.errorStage.empty()) {
    setProp(env, obj, "errorStage", makeString(env, res.errorStage));
  }
  if (!res.errorCode.empty()) {
    setProp(env, obj, "errorCode", makeString(env, res.errorCode));
  }
  if (!res.detectedDialogs.empty()) {
    napi_value dlgArr = nullptr;
    napi_create_array_with_length(env, res.detectedDialogs.size(), &dlgArr);
    for (std::size_t i = 0; i < res.detectedDialogs.size(); ++i) {
      napi_set_element(env, dlgArr, static_cast<std::uint32_t>(i), makeString(env, res.detectedDialogs[i]));
    }
    setProp(env, obj, "detectedDialogs", dlgArr);
  }
  if (res.hasCapabilities) {
    setProp(env, obj, "capabilities", buildCapabilitiesObject(env, res.capabilities));
  }
  return obj;
}

napi_value fnGetHostInfo(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  napi_value obj = nullptr;
  napi_create_object(env, &obj);
#if defined(_WIN32)
  setProp(env, obj, "platform", makeString(env, "windows"));
#elif defined(__APPLE__)
  setProp(env, obj, "platform", makeString(env, "macos"));
#elif defined(__linux__)
  setProp(env, obj, "platform", makeString(env, "linux"));
#else
  setProp(env, obj, "platform", makeString(env, "unknown"));
#endif
#if defined(_M_X64) || defined(__x86_64__)
  setProp(env, obj, "arch", makeString(env, "x64"));
#elif defined(_M_ARM64) || defined(__aarch64__)
  setProp(env, obj, "arch", makeString(env, "arm64"));
#else
  setProp(env, obj, "arch", makeString(env, "unknown"));
#endif
  setProp(env, obj, "buildPlatformSupported", makeBool(env, s.host->isBuildPlatformSupported()));
  setProp(env, obj, "asioSdkCompiled", makeBool(env, s.host->isAsioSdkCompiled()));
  const std::string reason = s.host->getUnavailableReason();
  setProp(env, obj, "unavailableReason", reason.empty() ? makeNull(env) : makeString(env, reason));

  napi_value arr = nullptr;
  napi_create_array(env, &arr);
  std::uint32_t idx = 0;
  for (std::uint32_t c : kCandidateBufferSizes) {
    napi_set_element(env, arr, idx++, makeUint32(env, c));
  }
  setProp(env, obj, "candidateBufferSizes", arr);
  return obj;
}

napi_value fnEnumerateDrivers(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  const auto list = s.host->enumerateDrivers();
  napi_value arr = nullptr;
  napi_create_array_with_length(env, list.size(), &arr);
  for (std::size_t i = 0; i < list.size(); ++i) {
    const auto& d = list[i];
    napi_value obj = nullptr;
    napi_create_object(env, &obj);
    setProp(env, obj, "id", makeString(env, d.id));
    setProp(env, obj, "name", makeString(env, d.name));
    setProp(env, obj, "backend", makeString(env, "native-asio-bridge"));
    setProp(env, obj, "driverName", makeString(env, d.driverName));
    setProp(env, obj, "manufacturerHint", makeString(env, d.manufacturerHint));
    setProp(env, obj, "maxInputChannels", makeUint32(env, d.maxInputChannels));
    setProp(env, obj, "maxOutputChannels", makeUint32(env, d.maxOutputChannels));
    setProp(env, obj, "isDefault", makeBool(env, d.isDefault));
    setProp(env, obj, "isExclusiveCapable", makeBool(env, true));
    setProp(env, obj, "available", makeBool(env, d.available));
    setProp(env, obj, "unavailableReason",
            d.unavailableReason.empty() ? makeNull(env) : makeString(env, d.unavailableReason));

    napi_value srArr = nullptr;
    napi_create_array_with_length(env, d.supportedSampleRatesHz.size(), &srArr);
    for (std::size_t k = 0; k < d.supportedSampleRatesHz.size(); ++k) {
      napi_set_element(env, srArr, static_cast<std::uint32_t>(k), makeUint32(env, d.supportedSampleRatesHz[k]));
    }
    setProp(env, obj, "supportedSampleRatesHz", srArr);

    napi_value bufArr = nullptr;
    napi_create_array_with_length(env, d.supportedBufferFrames.size(), &bufArr);
    for (std::size_t k = 0; k < d.supportedBufferFrames.size(); ++k) {
      napi_set_element(env, bufArr, static_cast<std::uint32_t>(k), makeUint32(env, d.supportedBufferFrames[k]));
    }
    setProp(env, obj, "supportedBufferFrames", bufArr);

    napi_set_element(env, arr, static_cast<std::uint32_t>(i), obj);
  }
  return arr;
}

napi_value fnAttachSharedBuffers(napi_env env, napi_callback_info info) {
  std::size_t argc = 6;
  napi_value args[6] = {};
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 6) {
    napi_throw_error(env, nullptr, "attachSharedBuffers requires (ctrlSab, captureSab, renderSab, inCh, outCh, capFrames)");
    return nullptr;
  }

  void* ctrlPtr = nullptr;
  std::size_t ctrlElems = 0;
  napi_typedarray_type ctrlType = napi_int32_array;
  void* capPtr = nullptr;
  std::size_t capElems = 0;
  napi_typedarray_type capType = napi_float32_array;
  void* renPtr = nullptr;
  std::size_t renElems = 0;
  napi_typedarray_type renType = napi_float32_array;

  if (napi_get_typedarray_info(env, args[0], &ctrlType, &ctrlElems, &ctrlPtr, nullptr, nullptr) != napi_ok ||
      ctrlType != napi_int32_array ||
      napi_get_typedarray_info(env, args[1], &capType, &capElems, &capPtr, nullptr, nullptr) != napi_ok ||
      capType != napi_float32_array ||
      napi_get_typedarray_info(env, args[2], &renType, &renElems, &renPtr, nullptr, nullptr) != napi_ok ||
      renType != napi_float32_array) {
    napi_throw_type_error(env, nullptr, "Expected (Int32Array, Float32Array, Float32Array) views over SharedArrayBuffers");
    return nullptr;
  }

  std::uint32_t inCh = 0, outCh = 0, capFrames = 0;
  napi_get_value_uint32(env, args[3], &inCh);
  napi_get_value_uint32(env, args[4], &outCh);
  napi_get_value_uint32(env, args[5], &capFrames);

  auto& s = getAddonState();
  s.releaseRefs(env);

  const bool ok = s.pipeline.attachSharedBuffers(
      static_cast<std::int32_t*>(ctrlPtr), ctrlElems,
      static_cast<float*>(capPtr), capElems,
      static_cast<float*>(renPtr), renElems,
      inCh, outCh, capFrames);

  if (!ok) {
    return makeBool(env, false);
  }

  napi_create_reference(env, args[0], 1, &s.ctrlRef);
  napi_create_reference(env, args[1], 1, &s.captureRef);
  napi_create_reference(env, args[2], 1, &s.renderRef);
  s.ownerEnv = env;
  return makeBool(env, true);
}

napi_value fnStart(napi_env env, napi_callback_info info) {
  std::size_t argc = 1;
  napi_value args[1] = {};
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);

  AsioStartRequest req;
  if (argc >= 1 && args[0]) {
    req.deviceId = getStringProp(env, args[0], "deviceId");
    req.sampleRateHz = getUint32Prop(env, args[0], "sampleRateHz", 48000);
    req.preferredBufferFrames = getUint32Prop(env, args[0], "preferredBufferFrames", 128);
    req.requestedInputChannels = getUint32Prop(env, args[0], "channelCount", 6);
    req.requestedOutputChannels = 2;
  }

  auto& s = getAddonState();
  if (!s.ownerEnv) {
    s.ownerEnv = env;
  }
  return buildOperationResultObject(env, s.host->start(req));
}

napi_value fnStop(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  return buildOperationResultObject(env, s.host->stop());
}

napi_value fnRecover(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  return buildOperationResultObject(env, s.host->recover());
}

napi_value fnOpenControlPanel(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  return buildOperationResultObject(env, s.host->openControlPanel());
}

napi_value fnGetCapabilities(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  AsioCapabilities caps;
  if (!s.host->getCapabilities(caps)) {
    return makeNull(env);
  }
  return buildCapabilitiesObject(env, caps);
}

napi_value fnGetStatus(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  return buildStatusObject(env, s.host->getStatus());
}

napi_value fnWaitForCaptureBlock(napi_env env, napi_callback_info info) {
  std::size_t argc = 2;
  napi_value args[2] = {};
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  std::uint32_t lastSeq = 0;
  std::uint32_t timeoutMs = 5;
  if (argc >= 1) napi_get_value_uint32(env, args[0], &lastSeq);
  if (argc >= 2) napi_get_value_uint32(env, args[1], &timeoutMs);
  auto& s = getAddonState();
  return makeBool(env, s.pipeline.waitForCaptureBlock(lastSeq, timeoutMs));
}

napi_value fnConsumeResetRequested(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  return makeBool(env, s.pipeline.consumeResetRequested());
}

napi_value fnRefreshLatenciesIfNeeded(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  if (!s.pipeline.consumeLatencyRefreshRequested()) {
    return makeBool(env, false);
  }
  return makeBool(env, s.host->refreshLatencies());
}

napi_value fnArmLoopbackProbe(napi_env env, napi_callback_info info) {
  std::size_t argc = 1;
  napi_value args[1] = {};
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 1 || !args[0]) {
    return makeBool(env, false);
  }

  LoopbackProbeConfig cfg;
  cfg.inputChannelIndex = getUint32Prop(env, args[0], "inputChannelIndex", 0);
  cfg.outputChannelIndex = getUint32Prop(env, args[0], "outputChannelIndex", 0);
  cfg.sampleRateHz = getUint32Prop(env, args[0], "sampleRateHz", 48000);
  cfg.preSilenceSamples = getUint32Prop(env, args[0], "preSilenceSamples", 0);
  cfg.totalCaptureSamples = getUint32Prop(env, args[0], "totalCaptureSamples", 0);

  napi_value sigVal = nullptr;
  if (napi_get_named_property(env, args[0], "probeSignal", &sigVal) != napi_ok || !sigVal) {
    return makeBool(env, false);
  }
  void* data = nullptr;
  std::size_t length = 0;
  napi_typedarray_type type = napi_float32_array;
  if (napi_get_typedarray_info(env, sigVal, &type, &length, &data, nullptr, nullptr) != napi_ok ||
      type != napi_float32_array || !data || length == 0) {
    return makeBool(env, false);
  }
  cfg.probeSignal.assign(static_cast<const float*>(data), static_cast<const float*>(data) + length);

  auto& s = getAddonState();
  return makeBool(env, s.pipeline.armLoopbackProbe(std::move(cfg)));
}

napi_value fnPollLoopbackProbe(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  const auto snap = s.pipeline.pollLoopbackProbe();
  napi_value obj = nullptr;
  napi_create_object(env, &obj);
  setProp(env, obj, "state", makeUint32(env, static_cast<std::uint32_t>(snap.state)));
  setProp(env, obj, "sampleRateHz", makeUint32(env, snap.sampleRateHz));
  setProp(env, obj, "emitStartSampleIndex", makeUint32(env, snap.emitStartSampleIndex));
  setProp(env, obj, "underrunsDuringProbe", makeUint32(env, snap.underrunsDuringProbe));
  setProp(env, obj, "overrunsDuringProbe", makeUint32(env, snap.overrunsDuringProbe));
  setProp(env, obj, "activeCaptureQueueFrames", makeUint32(env, snap.activeCaptureQueueFrames));
  setProp(env, obj, "activeRenderQueueFrames", makeUint32(env, snap.activeRenderQueueFrames));
  setProp(env, obj, "measurementScope", makeString(env, std::string(snap.measurementScope)));
  if (snap.state == 3 && !snap.captured.empty()) {
    void* bufData = nullptr;
    napi_value ab = nullptr;
    napi_create_arraybuffer(env, snap.captured.size() * sizeof(float), &bufData, &ab);
    std::memcpy(bufData, snap.captured.data(), snap.captured.size() * sizeof(float));
    napi_value f32 = nullptr;
    napi_create_typedarray(env, napi_float32_array, snap.captured.size(), ab, 0, &f32);
    setProp(env, obj, "captured", f32);
  } else {
    setProp(env, obj, "captured", makeNull(env));
  }
  return obj;
}

napi_value fnSetDiagnosticLogPath(napi_env env, napi_callback_info info) {
  std::size_t argc = 1;
  napi_value args[1] = {};
  napi_get_cb_info(env, info, &argc, args, nullptr, nullptr);
  if (argc < 1 || !args[0]) {
    return makeBool(env, false);
  }
  napi_valuetype t = napi_undefined;
  if (napi_typeof(env, args[0], &t) != napi_ok || t != napi_string) {
    return makeBool(env, false);
  }
  std::size_t len = 0;
  napi_get_value_string_utf8(env, args[0], nullptr, 0, &len);
  std::string pathStr(len, '\0');
  if (len > 0) {
    napi_get_value_string_utf8(env, args[0], pathStr.data(), len + 1, &len);
  }
  auto& s = getAddonState();
  s.host->setDiagnosticLogPath(pathStr);
  return makeBool(env, true);
}

napi_value fnConsumeDiagnosticEvents(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  const auto events = s.host->consumeDiagnosticEvents();
  napi_value arr = nullptr;
  napi_create_array_with_length(env, events.size(), &arr);
  for (std::size_t i = 0; i < events.size(); ++i) {
    napi_set_element(env, arr, static_cast<std::uint32_t>(i), makeString(env, events[i]));
  }
  return arr;
}

napi_value fnDispose(napi_env env, napi_callback_info /*info*/) {
  auto& s = getAddonState();
  s.host->dispose();
  if (!s.host->isSafeToDestroy()) {
    return makeBool(env, false);
  }
  s.releaseRefs(env);
  return makeBool(env, true);
}

void onEnvCleanup(void* arg) {
  auto* ctx = static_cast<CleanupContext*>(arg);
  if (!ctx) return;
  AddonState* state = ctx->state;
  napi_env env = ctx->env;
  delete ctx;
  if (!state) return;

  // Tear down driver refs if the owning env exits, and destroy the platform host
  // (joining staThread_) outside DllMain(DLL_PROCESS_DETACH) once the last napi_env exits.
  // This prevents the Windows OS Loader Lock deadlock on std::thread::join() at process exit.
  std::unique_ptr<IAsioHost> hostToDestroy;
  IAsioHost* hostToDispose = nullptr;
  bool wasOwner = false;
  {
    std::lock_guard<std::mutex> lock(state->lifecycleMutex);
    if (state->activeEnvs > 0) {
      --state->activeEnvs;
    }
    if (state->ownerEnv == env) {
      wasOwner = true;
      state->ownerEnv = nullptr;
      state->ctrlRef = nullptr;
      state->captureRef = nullptr;
      state->renderRef = nullptr;
      hostToDispose = state->host.get();
    }
    if (state->activeEnvs == 0 && state->host) {
      hostToDestroy = std::move(state->host);
      hostToDispose = nullptr;
    }
  }

  if (hostToDispose) {
    hostToDispose->dispose();
    if (wasOwner && hostToDispose->isSafeToDestroy()) {
      state->pipeline.detachSharedBuffers();
    }
  } else if (hostToDestroy) {
    hostToDestroy->dispose();
    if (hostToDestroy->isSafeToDestroy()) {
      if (wasOwner) {
        state->pipeline.detachSharedBuffers();
      }
      hostToDestroy.reset();
    } else {
      // Driver call remained wedged past timeout: keep host object alive to avoid UAF
      // from detached STA thread or in-flight driver pointers during process exit.
      (void)hostToDestroy.release();
    }
  } else if (wasOwner) {
    state->pipeline.detachSharedBuffers();
  }
}

napi_value initModule(napi_env env, napi_value exports) {
  auto& s = getAddonState();
  {
    std::lock_guard<std::mutex> lock(s.lifecycleMutex);
    ++s.activeEnvs;
    if (!s.host) {
      s.host.reset(createPlatformAsioHost(s.pipeline));
    }
  }
  auto* ctx = new CleanupContext{&s, env};
  napi_add_env_cleanup_hook(env, onEnvCleanup, ctx);

  const napi_property_descriptor props[] = {
      {"getHostInfo", nullptr, fnGetHostInfo, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"enumerateDrivers", nullptr, fnEnumerateDrivers, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"attachSharedBuffers", nullptr, fnAttachSharedBuffers, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"start", nullptr, fnStart, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"stop", nullptr, fnStop, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"recover", nullptr, fnRecover, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"openControlPanel", nullptr, fnOpenControlPanel, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"getCapabilities", nullptr, fnGetCapabilities, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"getStatus", nullptr, fnGetStatus, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"waitForCaptureBlock", nullptr, fnWaitForCaptureBlock, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"consumeResetRequested", nullptr, fnConsumeResetRequested, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"refreshLatenciesIfNeeded", nullptr, fnRefreshLatenciesIfNeeded, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"armLoopbackProbe", nullptr, fnArmLoopbackProbe, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"pollLoopbackProbe", nullptr, fnPollLoopbackProbe, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"dispose", nullptr, fnDispose, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setDiagnosticLogPath", nullptr, fnSetDiagnosticLogPath, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"consumeDiagnosticEvents", nullptr, fnConsumeDiagnosticEvents, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

} // namespace

NAPI_MODULE(NODE_GYP_MODULE_NAME, initModule)
