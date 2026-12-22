/**
 * Exact TypeScript mirror of native/asio/src/spsc_ring.hpp SabCtrlIndex layout.
 * All values are 32-bit signed integer indices into the control Int32Array view
 * over the shared control SharedArrayBuffer.
 */
export const SAB_CTRL = {
  MAGIC: 0,
  VERSION: 1,
  CAPACITY_FRAMES: 2,
  INPUT_CHANNELS: 3,
  OUTPUT_CHANNELS: 4,
  BLOCK_FRAMES: 5,
  SAMPLE_RATE_HZ: 6,
  RUNNING: 7,
  CAPTURE_WRITE_IDX: 8,
  CAPTURE_READ_IDX: 9,
  RENDER_WRITE_IDX: 10,
  RENDER_READ_IDX: 11,
  CAPTURE_WRITE_SEQ: 12,
  RENDER_WRITE_SEQ: 13,
  UNDERRUNS: 14,
  OVERRUNS: 15,
  CAPTURE_STALE_DROPS: 16,
  RENDER_OVERFLOW_DROPS: 17,
  WORKER_DEADLINE_MISSES: 18,
  DUPLEX_BLOCKS_PROCESSED: 19,
  XRUN_RECOVERY_COUNT: 20,
  DEVICE_DISCONNECT_COUNT: 21,
  RESET_REQUESTED: 22,
  LOOPBACK_STATE: 23,
  INT32_COUNT: 32,
} as const;

export const SAB_MAGIC = 0x54313434; // "T144"
export const SAB_VERSION = 1;
export const ASIO_MAX_INPUT_CHANNELS = 6;
export const ASIO_STEREO_OUTPUT_CHANNELS = 2;
export const ASIO_RING_CAPACITY_FRAMES = 4096; // Power of two; supports blocks up to 1024 with headroom
export const ASIO_MAX_BLOCK_FRAMES = 2048;

export const ASIO_CANDIDATE_BUFFER_SIZES = [32, 64, 128, 256, 512, 1024] as const;

export interface AsioWorkerStats {
  dspAvgUs: number;
  dspP95Us: number;
  dspP99Us: number;
  dspMaxUs: number;
  dspWindowMaxUs: number;
  dspBudgetUs: number;
  dspCpuLoadPercent: number;
  dspJitterUs: number;
  sabCaptureWaitAvgUs: number;
  sabCaptureWaitP99Us: number;
  sabCaptureWaitMaxUs: number;
  processedBlocks: number;
  captureSabStaleDrops: number;
  renderSabOverflowDrops: number;
  workerDeadlineMisses: number;
  nativeWaitAvailable: boolean;
  nativeWaitError: string | null;
}

export interface AsioWorkerInitData {
  ctrlSab: SharedArrayBuffer;
  captureSab: SharedArrayBuffer;
  renderSab: SharedArrayBuffer;
  inputChannels: number;
  outputChannels: number;
  capacityFrames: number;
  deviceSampleRate: number;
  projectSampleRate: 44100 | 48000;
  blockFrames: number;
  addonPath: string | null;
  requireNativeWait?: boolean;
}

export type AsioWorkerCommand =
  | { type: 'dspMessage'; message: unknown }
  | { type: 'configure'; sampleRateHz: number; blockFrames: number }
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'resetStats' }
  | { type: 'shutdown' };

export type AsioWorkerEvent =
  | { type: 'ready'; nativeWaitAvailable: boolean; nativeWaitError: string | null }
  | { type: 'stopAck' }
  | { type: 'coreReset'; sampleRateHz: number; blockFrames: number }
  | { type: 'outbound'; message: unknown }
  | { type: 'stats'; stats: AsioWorkerStats }
  | { type: 'error'; message: string };
