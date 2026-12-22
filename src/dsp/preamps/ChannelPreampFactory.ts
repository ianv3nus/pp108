import type { PreampHardwareConfig, PreampTopology } from '../../machines/MachineHardwareConfig';
import { TEAC_144_CONFIG } from '../../machines/teac144/Teac144Config';
import { ChannelPreamp, NOMINAL_0VU_INTERNAL } from './ChannelPreamp';
import { Preamp144 } from './Preamp144';

export { NOMINAL_0VU_INTERNAL };
export type { ChannelPreamp };

/**
 * Crea el preamplificador específico según la topología analógica declarada en la configuración.
 * En la extracción autónoma TEAC 144 únicamente se incluye `Preamp144` ('discrete-jfet-class-a').
 */
export function createChannelPreamp(
  sampleRate: number,
  preampConfig: PreampHardwareConfig = TEAC_144_CONFIG.preamp,
  _channelIndex = 0
): ChannelPreamp {
  if (preampConfig.topology === 'discrete-jfet-class-a') {
    return new Preamp144(sampleRate, preampConfig);
  }
  throw new Error(
    `Topología de preamplificador no soportada en la extracción autónoma TEAC 144: ${String(preampConfig.topology)}`
  );
}

/**
 * Tipo auxiliar para comprobar si una topología de preamplificador está disponible.
 */
export function isPreampTopologyAvailable(topology: PreampTopology): boolean {
  return topology === 'discrete-jfet-class-a';
}
