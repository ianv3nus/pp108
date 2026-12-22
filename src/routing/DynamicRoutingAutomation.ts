import type { AutomationCurveEvaluator } from '../session/CaseAutomation';
import type { UniversalRoutingEngine } from './UniversalRoutingEngine';

/**
 * Despacha un único carril dinámico de automatización universal hacia `UniversalRoutingEngine`
 * sin asignaciones de memoria en la ruta de audio.
 */
export function applyDynamicRoutingLane(
  routingEngine: UniversalRoutingEngine,
  kind: number,
  value: number,
  arg0: number,
  arg1: number,
  str0: string,
  str1: string,
  includeChannelFxSends: boolean
): void {
  if (kind === 1 && includeChannelFxSends) {
    if (arg1 === 23 || arg1 === 24) {
      routingEngine.applyAutomatedChannelFxSend(arg0 + 1, arg1 === 23 ? 1 : 2, value);
    }
  } else if (kind === 3 && str0) {
    routingEngine.applyAutomatedReturnScalar(str0, arg0, value);
  } else if (kind === 4) {
    if (arg0 === 13) {
      routingEngine.applyAutomatedMasterInsertChainBypass(value >= 0.5);
    } else if (arg0 === 14 && str0) {
      routingEngine.applyAutomatedReturnScalar(str0, 4, value);
    }
  } else if (kind === 5 && str0) {
    routingEngine.applyAutomatedBusScalar(str0, arg0, value);
  } else if (kind === 6 && str0) {
    routingEngine.applyAutomatedSlotBypass(str0, value >= 0.5);
  } else if (kind === 7 && str0 && str1) {
    routingEngine.applyAutomatedSlotParam(str0, str1, value);
  }
}

/**
 * Aplica todos los carriles dinámicos activos de automatización universal
 * (envíos FX de canal, retornos, master insert chain, buses, bypass y parámetros de slots)
 * en un único recorrido sin asignaciones de memoria.
 */
export function applyDynamicRoutingAutomation(
  evaluator: AutomationCurveEvaluator,
  routingEngine: UniversalRoutingEngine,
  includeChannelFxSends: boolean
): void {
  const dynCount = evaluator.dynamicLaneCount;
  if (dynCount <= 0) return;
  const dKinds = evaluator.dynamicKinds;
  const dActive = evaluator.dynamicActiveMask;
  const dVals = evaluator.dynamicValues;
  const dArg0 = evaluator.dynamicArg0;
  const dArg1 = evaluator.dynamicArg1;
  const dStr0 = evaluator.dynamicStr0;
  const dStr1 = evaluator.dynamicStr1;

  for (let d = 0; d < dynCount; d++) {
    if (!dActive[d]) continue;
    applyDynamicRoutingLane(
      routingEngine,
      dKinds[d],
      dVals[d],
      dArg0[d],
      dArg1[d],
      dStr0[d],
      dStr1[d],
      includeChannelFxSends
    );
  }
}
