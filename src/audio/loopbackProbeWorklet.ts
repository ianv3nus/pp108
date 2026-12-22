import {
  LoopbackCaptureProcessorCore,
  type LoopbackCaptureInboundMessage,
  LoopbackGeneratorProcessorCore,
  type LoopbackGeneratorInboundMessage,
  LoopbackProbeProcessorCore,
  type LoopbackProbeInboundMessage,
} from './loopbackProbeCore';

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}
declare function registerProcessor(name: string, processorCtor: typeof AudioWorkletProcessor): void;
declare const sampleRate: number;
declare const currentTime: number;
declare const currentFrame: number;

function resolveCurrentFrame(nowSec: number): number {
  if (typeof currentFrame === 'number' && Number.isFinite(currentFrame)) {
    return currentFrame;
  }
  return Math.round(nowSec * sampleRate);
}

class CaseLoopbackGeneratorWorkletProcessor extends AudioWorkletProcessor {
  private readonly core: LoopbackGeneratorProcessorCore;

  constructor() {
    super();
    this.core = new LoopbackGeneratorProcessorCore(sampleRate, (msg) => {
      this.port.postMessage(msg);
    });
    this.port.onmessage = (ev: MessageEvent<LoopbackGeneratorInboundMessage>) => {
      this.core.handleMessage(ev.data);
    };
  }

  public process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const outBus = outputs[0];
    if (!outBus || outBus.length === 0) {
      return !this.core.isDisposed();
    }
    const blockSize = outBus[0].length;
    const nowSec = typeof currentTime === 'number' && Number.isFinite(currentTime) ? currentTime : 0;
    const frameIdx = resolveCurrentFrame(nowSec);
    return this.core.process(outBus, blockSize, nowSec, frameIdx);
  }
}

class CaseLoopbackCaptureWorkletProcessor extends AudioWorkletProcessor {
  private readonly core: LoopbackCaptureProcessorCore;

  constructor() {
    super();
    this.core = new LoopbackCaptureProcessorCore(sampleRate, (msg, transfer) => {
      if (transfer && transfer.length > 0) {
        this.port.postMessage(msg, transfer);
      } else {
        this.port.postMessage(msg);
      }
    });
    this.port.onmessage = (ev: MessageEvent<LoopbackCaptureInboundMessage>) => {
      this.core.handleMessage(ev.data);
    };
  }

  public process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const outBus = outputs[0] ?? [];
    const blockSize =
      outBus[0]?.length ??
      inputs[0]?.[0]?.length ??
      128;
    const inBus = inputs[0] ?? [];
    const nowSec = typeof currentTime === 'number' && Number.isFinite(currentTime) ? currentTime : 0;
    const frameIdx = resolveCurrentFrame(nowSec);
    return this.core.process(inBus, outBus, blockSize, nowSec, frameIdx);
  }
}

class CaseLoopbackProbeWorkletProcessor extends AudioWorkletProcessor {
  private readonly core: LoopbackProbeProcessorCore;

  constructor() {
    super();
    this.core = new LoopbackProbeProcessorCore(sampleRate, (msg, transfer) => {
      if (transfer && transfer.length > 0) {
        this.port.postMessage(msg, transfer);
      } else {
        this.port.postMessage(msg);
      }
    });
    this.port.onmessage = (ev: MessageEvent<LoopbackProbeInboundMessage>) => {
      this.core.handleMessage(ev.data);
    };
  }

  public process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const outBus = outputs[0];
    if (!outBus || outBus.length === 0) {
      return !this.core.isDisposed();
    }
    const blockSize = outBus[0].length;
    const inBus = inputs[0] ?? [];
    const nowSec = typeof currentTime === 'number' && Number.isFinite(currentTime) ? currentTime : 0;
    return this.core.process(inBus, outBus, blockSize, nowSec);
  }
}

registerProcessor('case-loopback-generator-processor', CaseLoopbackGeneratorWorkletProcessor);
registerProcessor('case-loopback-capture-processor', CaseLoopbackCaptureWorkletProcessor);
registerProcessor('case-loopback-probe-processor', CaseLoopbackProbeWorkletProcessor);
