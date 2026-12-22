import { describe, expect, it } from 'vitest';
import { getDefaultParamsForRoute } from '../../dsp/effects/UniversalProcessorCatalog';
import { AudioEngine } from '../../engine/AudioEngine';
import {
  estimateActiveEffectTailSeconds,
  type OfflineMixdownHost,
} from '../../engine/AudioEngineOfflineMixdownService';
import { cloneUniversalRoutingConfig } from '../../routing/UniversalRoutingTypes';

function makeHostWithSingleSlot(
  processorType: string,
  params: Record<string, number>,
  bypassed = false
): OfflineMixdownHost {
  return {
    hardwareConfig: { identity: { machineId: 'tascam-244' } },
    auxReturnGainState: 0,
    auxLoopbackState: false,
    ensureUniversalRouting: () => ({
      processorSlots: [
        {
          id: 'slot-test',
          processorType,
          bypassed,
          params,
        },
      ],
    }),
  } as unknown as OfflineMixdownHost;
}

describe('Offline Effect Tail Parity Remediation', () => {
  it('1. reverse-delay derives tail from windowMs and feedback instead of fixed 540 ms fallback', () => {
    const t80Dry = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-delay', { windowMs: 80, feedback: 0, toneHz: 4200, mix: 0.55 })
    );
    const t360Dry = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-delay', { windowMs: 360, feedback: 0, toneHz: 4200, mix: 0.55 })
    );
    const t850Dry = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-delay', { windowMs: 850, feedback: 0, toneHz: 4200, mix: 0.55 })
    );
    expect(t80Dry).toBeLessThan(t360Dry);
    expect(t360Dry).toBeLessThan(t850Dry);
    expect(t80Dry).toBeCloseTo(0.2, 2);
    expect(t360Dry).toBeCloseTo(0.76, 2);
    expect(t850Dry).toBeCloseTo(1.74, 2);

    const t360Fb35 = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-delay', { windowMs: 360, feedback: 0.35, toneHz: 4200, mix: 0.55 })
    );
    const t850Fb35 = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-delay', { windowMs: 850, feedback: 0.35, toneHz: 4200, mix: 0.55 })
    );
    expect(t360Fb35).toBeGreaterThan(2.5);
    expect(t850Fb35).toBeGreaterThan(5.93);
    expect(t850Fb35).toBeGreaterThan(t360Fb35);
  });

  it('2. reverse-reverb estimates from feed-forward sizeMs/diffusion rather than bogus 2.74 s fallback', () => {
    const rShort = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-reverb', { sizeMs: 120, damping: 0.32, diffusion: 0.2, width: 0.9, mix: 0.55 })
    );
    const rDefault = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-reverb', { sizeMs: 420, damping: 0.32, diffusion: 0.7, width: 0.9, mix: 0.55 })
    );
    const rLong = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('reverse-reverb', { sizeMs: 850, damping: 0.1, diffusion: 0.9, width: 0.9, mix: 0.55 })
    );
    expect(rShort).toBeGreaterThan(0.178);
    expect(rShort).toBeLessThan(0.35);
    expect(rDefault).toBeGreaterThan(0.511);
    expect(rDefault).toBeLessThan(0.8);
    expect(rLong).toBeGreaterThan(0.96);
    expect(rLong).toBeLessThan(1.3);
  });

  it('3. All six omitted active time/pitch FX respond to their real DSP parameters', () => {
    // boss-dm2 uses intensity
    const dm2Low = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-dm2', { timeMs: 210, intensity: 0 })
    );
    const dm2Mid = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-dm2', { timeMs: 210, intensity: 0.45 })
    );
    const dm2High = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-dm2', { timeMs: 320, intensity: 0.88 })
    );
    expect(dm2Low).toBeGreaterThan(0.21);
    expect(dm2Mid).toBeGreaterThan(1.89);
    expect(dm2High).toBeGreaterThan(dm2Mid);

    // ibanez-ad9 uses repeat
    const ad9Low = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('ibanez-ad9', { timeMs: 240, repeat: 0 })
    );
    const ad9Mid = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('ibanez-ad9', { timeMs: 240, repeat: 0.42 })
    );
    expect(ad9Low).toBeGreaterThan(0.24);
    expect(ad9Mid).toBeGreaterThan(2.16);
    expect(ad9Mid).toBeGreaterThan(ad9Low);

    // boss-dd3 uses feedback and hold
    const dd3Mid = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-dd3', { timeMs: 300, feedback: 0.42, hold: 0 })
    );
    const dd3Hold = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-dd3', { timeMs: 300, feedback: 0.42, hold: 1 })
    );
    expect(dd3Mid).toBeGreaterThan(2.7);
    expect(dd3Hold).toBeGreaterThan(dd3Mid);

    // line6-dl4 uses model, timeMs, repeats
    const dl4Dig = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('line6-dl4', { model: 0, timeMs: 340, repeats: 0.48 })
    );
    const dl4Ping = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('line6-dl4', { model: 3, timeMs: 340, repeats: 0.48 })
    );
    const dl4Loop = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('line6-dl4', { model: 6, timeMs: 340, repeats: 0 })
    );
    expect(dl4Dig).toBeGreaterThan(3.4);
    expect(dl4Ping).toBeGreaterThan(2.55);
    expect(dl4Ping).toBeLessThan(dl4Dig);
    expect(dl4Loop).toBeGreaterThan(7.48);

    // yamaha-spx90 uses program, decay, predelayMs, damping
    const spxPlate = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('yamaha-spx90', { program: 2, decay: 0.72, predelayMs: 18, damping: 0.35 })
    );
    const spxRoom = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('yamaha-spx90', { program: 1, decay: 0.72, predelayMs: 18, damping: 0.35 })
    );
    const spxGate = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('yamaha-spx90', { program: 3, decay: 0.72, predelayMs: 18, damping: 0.35 })
    );
    const spxRev = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('yamaha-spx90', { program: 4, decay: 0.72, predelayMs: 18, damping: 0.35 })
    );
    const spxSym = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('yamaha-spx90', { program: 5, decay: 0.72, predelayMs: 18, damping: 0.35 })
    );
    expect(spxPlate).toBeGreaterThan(2.12);
    expect(spxRoom).toBeGreaterThan(1.31);
    expect(spxRoom).toBeLessThan(spxPlate);
    expect(spxGate).toBeGreaterThan(1.2);
    expect(spxRev).toBeGreaterThan(0.71);
    expect(spxRev).toBeLessThan(1.2);
    expect(spxSym).toBe(0);

    // boss-ps3 respects modes 1-3, 4-7, and 8-11
    const ps3D1 = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-ps3', { mode: 1, delayTime: 0.45, feedback: 0.35 })
    );
    const ps3D3 = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-ps3', { mode: 3, delayTime: 0.45, feedback: 0.35 })
    );
    const ps3Inv = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-ps3', { mode: 7, delayTime: 0.45, feedback: 0.35 })
    );
    const ps3Dual = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('boss-ps3', { mode: 10, delayTime: 0.45, feedback: 0.85 })
    );
    expect(ps3D1).toBeGreaterThan(0.52);
    expect(ps3D3).toBeGreaterThan(8.22);
    expect(ps3Inv).toBeGreaterThan(1.13);
    expect(ps3Dual).toBe(0);
  });

  it('4. alesis-midiverb2 canonical ID works while obsolete IDs return 0', () => {
    const mv2Rev = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('alesis-midiverb2', { program: 4, decay: 0.74, damping: 0.32, width: 0.9 })
    );
    const mv2Plate = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('alesis-midiverb2', { program: 2, decay: 0.74, damping: 0.32, width: 0.9 })
    );
    const mv2Bloom = estimateActiveEffectTailSeconds(
      makeHostWithSingleSlot('alesis-midiverb2', { program: 3, decay: 0.74, damping: 0.32, width: 0.9 })
    );
    expect(mv2Rev).toBeGreaterThan(0.72);
    expect(mv2Rev).toBeLessThan(1.2);
    expect(mv2Plate).toBeGreaterThan(2.17);
    expect(mv2Bloom).toBeGreaterThan(1.71);

    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('alesis-midiverb-ii', { decay: 0.8 }))
    ).toBe(0);
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('digitech-whammy-ips', { mode: 0, pedal: 1 }))
    ).toBe(0);
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('digitech-whammy', { mode: 0, pedal: 1 }))
    ).toBe(0);
  });

  it('5. Effects outside scope and non-tail effects retain exact behavior', () => {
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('studio-plate-reverb', { decay: 0.9 }))
    ).toBeCloseTo(1.2 + 0.9 * 2.8, 5);
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('bbd-delay', { timeMs: 240, feedback: 0.42 }))
    ).toBeCloseTo(0.24 * (1 + 0.42 * 5.0), 5);
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('boss-oc2', { directLevel: 0.75, oct1Level: 0.7 }))
    ).toBe(0);
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('proco-rat', { distortion: 0.6 }))
    ).toBe(0);
    expect(
      estimateActiveEffectTailSeconds(makeHostWithSingleSlot('boss-dm2', { timeMs: 320, intensity: 0.8 }, true))
    ).toBe(0);
  });

  it('6. Offline AudioEngine render preserves real tail duration for newly added FX (boss-dm2)', () => {
    const engine = new AudioEngine(undefined, { machineId: 'tascam-244', sampleRate: 48000 });
    try {
      engine.insertNewBlankCassette({
        label: 'Tail Parity C60',
        formulationId: 'tdk-sa',
        lengthCode: 'C-60',
      });
      const toneLen = Math.round(48000 * 1.5);
      const tone = new Float32Array(toneLen);
      for (let i = 0; i < toneLen; i++) {
        tone[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 48000);
      }
      engine.importFloat32ToTrack(0, tone, 48000, 'Tone', {
        replaceFullTrack: true,
        setInputSelectTape: true,
      });

      const ch0 = engine.getSnapshot().session.mixer.channels[0];
      engine.updateChannel(0, { ...ch0, inputSelect: 'tape', fader: 0.75, auxMode: 'off', auxGain: 0 });
      const dry = engine.renderStereoMixdown('Dry', { includeEffectTails: true });
      expect(dry.tailSecondsAdded).toBe(0);

      engine.updateChannel(0, { ...ch0, inputSelect: 'tape', fader: 0.75, auxMode: 'post', auxGain: 0.9 });
      const routing = cloneUniversalRoutingConfig(engine.getSnapshot().session.universalRouting!);
      const slot = routing.processorSlots.find((s) => s.id === 'slot-fx1-reverb')!;
      slot.processorType = 'boss-dm2';
      slot.bypassed = false;
      slot.params = {
        ...getDefaultParamsForRoute('boss-dm2', 'parallel-fx'),
        timeMs: 280,
        intensity: 0.6,
        mix: 1.0,
      };
      const auxConn = routing.connections.find((c) => c.id === 'conn-send-machine-aux-fx1');
      if (auxConn) {
        auxConn.enabled = true;
        auxConn.params.gain = 1.0;
      }
      const fx1Ret = routing.returns.find((r) => r.id === 'return-1');
      if (fx1Ret) {
        fx1Ret.mute = false;
        fx1Ret.volume = 0.9;
      }
      engine.updateUniversalRouting(routing);

      const readiness = engine.analyzeOfflineMixdownReadiness();
      expect(readiness.activeTailSecondsEstimate).toBeGreaterThan(2.5);

      const wet = engine.renderStereoMixdown('DM-2', { includeEffectTails: true });
      expect(wet.tailSecondsAdded).toBeGreaterThan(0.5);
      expect(wet.externalSupport.leftChannel.length).toBeGreaterThan(dry.externalSupport.leftChannel.length);
    } finally {
      engine.dispose();
    }
  });
});
