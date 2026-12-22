import type { EqualizerHardwareConfig } from '../../machines/MachineHardwareConfig';
import { TEAC_144_CONFIG } from '../../machines/teac144/Teac144Config';
import { BaxandallEq144 } from './BaxandallEq144';
import type { ChannelEqualizer } from './ChannelEqualizer';
import { EqNoneBypass } from './EqNoneBypass';

/**
 * Crea el ecualizador físico de canal para la extracción autónoma TEAC 144.
 * Conserva intacto `BaxandallEq144` ('two-band-shelving') y `EqNoneBypass` ('none').
 */
export function createChannelEqualizer(
  sampleRate: number,
  eqConfig: EqualizerHardwareConfig = TEAC_144_CONFIG.equalizer,
  noneBypassInstance?: ChannelEqualizer
): ChannelEqualizer {
  if (eqConfig.topology === 'none') {
    return noneBypassInstance ?? new EqNoneBypass();
  }
  if (eqConfig.topology === 'two-band-shelving') {
    return new BaxandallEq144(sampleRate, eqConfig);
  }
  throw new Error(
    `Topología de ecualizador no soportada en la extracción autónoma TEAC 144: ${String(eqConfig.topology)}`
  );
}
