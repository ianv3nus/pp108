import { clearDemoStemsCache } from '../audio/demoStems';
import type { TrackSignalActivityTuple } from '../cassette/TapeActivity';

export interface PrintedDemoCacheEntry {
  tracks: [Float32Array, Float32Array, Float32Array, Float32Array];
  activity?: TrackSignalActivityTuple;
}

const MAX_PRINTED_DEMO_CACHE_ENTRIES = 2;

const PRINTED_DEMO_CACHE = new Map<string, PrintedDemoCacheEntry>();

let activeAudioEngineCount = 0;

export function incrementActiveAudioEngineCount(): number {
  activeAudioEngineCount += 1;
  return activeAudioEngineCount;
}

export function decrementActiveAudioEngineCount(): number {
  activeAudioEngineCount = Math.max(0, activeAudioEngineCount - 1);
  return activeAudioEngineCount;
}

export function getActiveAudioEngineCount(): number {
  return activeAudioEngineCount;
}

export function getPrintedDemoCacheEntry(cacheKey: string): PrintedDemoCacheEntry | undefined {
  const existing = PRINTED_DEMO_CACHE.get(cacheKey);
  if (!existing) return undefined;
  PRINTED_DEMO_CACHE.delete(cacheKey);
  PRINTED_DEMO_CACHE.set(cacheKey, existing);
  return existing;
}

export function setPrintedDemoCacheEntry(
  cacheKey: string,
  entry: PrintedDemoCacheEntry
): void {
  if (PRINTED_DEMO_CACHE.has(cacheKey)) {
    PRINTED_DEMO_CACHE.delete(cacheKey);
  }
  while (PRINTED_DEMO_CACHE.size >= MAX_PRINTED_DEMO_CACHE_ENTRIES) {
    const oldestKey = PRINTED_DEMO_CACHE.keys().next().value;
    if (oldestKey === undefined) break;
    PRINTED_DEMO_CACHE.delete(oldestKey);
  }
  PRINTED_DEMO_CACHE.set(cacheKey, entry);
}

export function getDemoCacheStats(): {
  printedEntries: number;
  maxPrintedEntries: number;
  activeEngineCount: number;
} {
  return {
    printedEntries: PRINTED_DEMO_CACHE.size,
    maxPrintedEntries: MAX_PRINTED_DEMO_CACHE_ENTRIES,
    activeEngineCount: activeAudioEngineCount,
  };
}

export function clearPrintedDemoCache(): void {
  PRINTED_DEMO_CACHE.clear();
  clearDemoStemsCache();
}
