import { describe, expect, it } from 'vitest';
import {
  listRegisteredMixers,
  getRegisteredMixer,
} from '../../machines/modular/MixerRegistry';
import {
  resolveConnectionProfile,
  YAMAHA_MT44_MTR_642_CONNECTION_PROFILE,
  YAMAHA_MT44_MM30_CONNECTION_PROFILE,
  ARIA_R504_MTR_642_CONNECTION_PROFILE,
  ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE,
} from '../../machines/modular/MixerConnectionProfiles';
import {
  createDefaultMixerBayState,
  parseMixerBayState,
  selectMixerForRecorder,
  serializeMixerBayState,
} from '../../machines/modular/MixerBaySession';
import {
  computeAdaptiveMixerBayLayout,
  getRegisteredMixerOptionsForRecorder,
  getSelectableMixersForRecorder,
  recorderAllowsStandaloneMode,
} from '../../ui/modular/mixerBayLayout';

describe('MIXER BAY — Slot dinámico y distribución adaptativa', () => {
  it('deriva las opciones del slot dinámicamente desde REGISTERED_MIXERS sin listas fijas', () => {
    const registeredIds = listRegisteredMixers().map((m) => m.mixerId);

    const r504Options = getRegisteredMixerOptionsForRecorder('aria-r504');
    const mt44Options = getRegisteredMixerOptionsForRecorder('yamaha-mt44');
    const pb44Options = getRegisteredMixerOptionsForRecorder('yamaha-pb44');

    expect(r504Options.map((o) => o.descriptor.mixerId)).toEqual(registeredIds);
    expect(mt44Options.map((o) => o.descriptor.mixerId)).toEqual(registeredIds);
    expect(pb44Options.map((o) => o.descriptor.mixerId)).toEqual(registeredIds);

    expect(getSelectableMixersForRecorder('aria-r504').map((o) => o.descriptor.mixerId)).toEqual([
      'yamaha-mm30',
      'mtr-642',
    ]);
    expect(getSelectableMixersForRecorder('yamaha-mt44').map((o) => o.descriptor.mixerId)).toEqual([
      'yamaha-mm30',
      'mtr-642',
    ]);
    // Yamaha PB44 es un patchbay pasivo accesorio: nunca tiene mixers seleccionables
    expect(getSelectableMixersForRecorder('yamaha-pb44')).toEqual([]);
    expect(pb44Options.every((o) => !o.authorized && o.badgeLabel === 'INCOMPATIBLE')).toBe(true);

    // La combinación original MT44 + MM30 conserva etiqueta de sistema acoplado fijo
    const mt44Mm30 = mt44Options.find((o) => o.descriptor.mixerId === 'yamaha-mm30');
    expect(mt44Mm30?.isFixedSystem).toBe(true);
    expect(mt44Mm30?.badgeLabel).toBe('ACOPLADA FIJA');
  });

  it('respeta la regla de modo autónomo por portaestudio', () => {
    expect(recorderAllowsStandaloneMode('aria-r504')).toBe(true);
    expect(recorderAllowsStandaloneMode('yamaha-mt44')).toBe(false);
  });

  it('calcula la distribución adaptativa coherente para las 4 combinaciones y modo autónomo', () => {
    const r504Standalone = computeAdaptiveMixerBayLayout('aria-r504', null);
    expect(r504Standalone.mode).toBe('standalone');
    expect(r504Standalone.recorderPlacement).toBe('full');
    expect(r504Standalone.mixerPlacement).toBe('none');
    expect(r504Standalone.showR504TapeAndLoops).toBe(true);
    expect(r504Standalone.profileId).toBeNull();

    const r504Mtr = computeAdaptiveMixerBayLayout('aria-r504', 'mtr-642');
    expect(r504Mtr.mode).toBe('wide-side-by-side');
    expect(r504Mtr.recorderPlacement).toBe('left');
    expect(r504Mtr.mixerPlacement).toBe('right');
    expect(r504Mtr.showRearPanelReference).toBe(true);
    expect(r504Mtr.showGroupAndAuxPanel).toBe(true);
    expect(r504Mtr.showR504TapeAndLoops).toBe(true);
    expect(r504Mtr.showMt44BypassBanner).toBe(false);
    expect(r504Mtr.showPb44AccessoryNote).toBe(false);
    expect(r504Mtr.profileId).toBe(ARIA_R504_MTR_642_CONNECTION_PROFILE.profileId);
    expect(r504Mtr.pendingNotice).toContain('6 INSERTS: PENDING');

    const r504Mm30 = computeAdaptiveMixerBayLayout('aria-r504', 'yamaha-mm30');
    expect(r504Mm30.mode).toBe('balanced-mm30-pair');
    expect(r504Mm30.recorderPlacement).toBe('right-top');
    expect(r504Mm30.mixerPlacement).toBe('split');
    expect(r504Mm30.showRearPanelReference).toBe(false);
    expect(r504Mm30.showGroupAndAuxPanel).toBe(false);
    expect(r504Mm30.showR504TapeAndLoops).toBe(true);
    expect(r504Mm30.showPb44AccessoryNote).toBe(false);
    expect(r504Mm30.profileId).toBe(ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE.profileId);

    const mt44Mtr = computeAdaptiveMixerBayLayout('yamaha-mt44', 'mtr-642');
    expect(mt44Mtr.mode).toBe('balanced-mtr-pair');
    expect(mt44Mtr.recorderPlacement).toBe('left');
    expect(mt44Mtr.mixerPlacement).toBe('right');
    expect(mt44Mtr.showRearPanelReference).toBe(true);
    expect(mt44Mtr.showGroupAndAuxPanel).toBe(true);
    expect(mt44Mtr.showMt44BypassBanner).toBe(true);
    expect(mt44Mtr.showPb44AccessoryNote).toBe(false);
    expect(mt44Mtr.profileId).toBe(YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.profileId);
    expect(mt44Mtr.pendingNotice).toContain('6 INSERTS: PENDING');
    expect(mt44Mtr.pendingNotice).toContain('mt-lvl-trim: PENDING');

    const mt44Mm30 = computeAdaptiveMixerBayLayout('yamaha-mt44', 'yamaha-mm30');
    expect(mt44Mm30.mode).toBe('rb30-original-pair');
    expect(mt44Mm30.recorderPlacement).toBe('right-bottom');
    expect(mt44Mm30.mixerPlacement).toBe('split');
    expect(mt44Mm30.showRearPanelReference).toBe(false);
    expect(mt44Mm30.showGroupAndAuxPanel).toBe(false);
    expect(mt44Mm30.showPb44AccessoryNote).toBe(true);
    expect(mt44Mm30.profileId).toBe(YAMAHA_MT44_MM30_CONNECTION_PROFILE.profileId);
    expect(mt44Mm30.pendingNotice).toBeNull();
  });

  it('permite intercambio bidireccional completo preservando estados independientes y persistencia', () => {
    let r504Session = createDefaultMixerBayState('aria-r504');
    r504Session.ariaR504State.outputLevel = 0.62;
    r504Session.mtr642State.groupFaders[0] = 0.44;
    r504Session.yamahaMm30State.masterFader = 0.81;
    r504Session.yamahaMm30State.echo.enabled = true;

    const toMm30 = selectMixerForRecorder(r504Session, 'yamaha-mm30', { transportState: 'STOP' });
    expect(toMm30.accepted).toBe(true);
    expect(toMm30.state.activeMixerId).toBe('yamaha-mm30');
    expect(toMm30.state.activeConnectionProfileId).toBe(
      resolveConnectionProfile('aria-r504', 'yamaha-mm30')?.profileId
    );
    expect(toMm30.state.ariaR504State.outputLevel).toBe(0.62);
    expect(toMm30.state.mtr642State.groupFaders[0]).toBe(0.44);
    expect(toMm30.state.yamahaMm30State.masterFader).toBe(0.81);
    expect(toMm30.state.yamahaMm30State.echo.enabled).toBe(true);

    // Round-trip de persistencia JSON sin perder la combinación ni alterar estados
    const restoredR504Mm30 = parseMixerBayState(serializeMixerBayState(toMm30.state));
    expect(restoredR504Mm30.activeRecorderId).toBe('aria-r504');
    expect(restoredR504Mm30.activeMixerId).toBe('yamaha-mm30');
    expect(restoredR504Mm30.activeConnectionProfileId).toBe(
      ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE.profileId
    );
    expect(restoredR504Mm30.resolutionStatus).toBe('ok');

    // Retorno a MTR 6-4-2 y modo autónomo
    const backToMtr = selectMixerForRecorder(restoredR504Mm30, 'mtr-642', {
      transportState: 'STOP',
    });
    expect(backToMtr.accepted).toBe(true);
    expect(backToMtr.state.mtr642State.groupFaders[0]).toBe(0.44);
    expect(backToMtr.state.yamahaMm30State.masterFader).toBe(0.81);

    const toStandalone = selectMixerForRecorder(backToMtr.state, null, { transportState: 'STOP' });
    expect(toStandalone.accepted).toBe(true);
    expect(toStandalone.state.activeMixerId).toBeNull();
    expect(toStandalone.state.activeConnectionProfileId).toBeNull();

    // MT44 <-> MTR 6-4-2 <-> MM30 (sin permitir desconexión autónoma)
    const mt44Session = createDefaultMixerBayState('yamaha-mt44');
    mt44Session.yamahaMm30State.phonesLevel = 0.55;
    mt44Session.mtr642State.aux1MasterLevel = 0.37;

    const mt44Detach = selectMixerForRecorder(mt44Session, null, { transportState: 'STOP' });
    expect(mt44Detach.accepted).toBe(false);
    expect(mt44Detach.code).toBe('FIXED_SYSTEM_LOCKED');

    const mt44ToMtr = selectMixerForRecorder(mt44Session, 'mtr-642', { transportState: 'STOP' });
    expect(mt44ToMtr.accepted).toBe(true);
    expect(mt44ToMtr.state.activeConnectionProfileId).toBe(
      YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.profileId
    );
    expect(mt44ToMtr.state.yamahaMm30State.phonesLevel).toBe(0.55);
    expect(mt44ToMtr.state.mtr642State.aux1MasterLevel).toBe(0.37);

    const restoredMt44Mtr = parseMixerBayState(serializeMixerBayState(mt44ToMtr.state));
    expect(restoredMt44Mtr.activeMixerId).toBe('mtr-642');
    expect(restoredMt44Mtr.mtr642State.channels.every((c) => c.insertStatus === 'PENDING')).toBe(
      true
    );

    const mt44BackToMm30 = selectMixerForRecorder(restoredMt44Mtr, 'yamaha-mm30', {
      transportState: 'STOP',
    });
    expect(mt44BackToMm30.accepted).toBe(true);
    expect(mt44BackToMm30.state.activeConnectionProfileId).toBe(
      YAMAHA_MT44_MM30_CONNECTION_PROFILE.profileId
    );
  });

  it('bloquea el intercambio desde el slot durante PLAY, RECORD, PUNCH y mixdown', () => {
    const r504Session = createDefaultMixerBayState('aria-r504');

    const playBlocked = selectMixerForRecorder(r504Session, 'yamaha-mm30', {
      transportState: 'PLAY',
    });
    expect(playBlocked.accepted).toBe(false);
    expect(playBlocked.code).toBe('BLOCKED_PLAY');

    const recBlocked = selectMixerForRecorder(r504Session, 'yamaha-mm30', {
      transportState: 'RECORD',
    });
    expect(recBlocked.accepted).toBe(false);
    expect(recBlocked.code).toBe('BLOCKED_RECORD');

    const punchBlocked = selectMixerForRecorder(r504Session, 'yamaha-mm30', {
      transportState: 'STOP',
      punchActive: true,
    });
    expect(punchBlocked.accepted).toBe(false);
    expect(punchBlocked.code).toBe('BLOCKED_PUNCH');

    const mixdownBlocked = selectMixerForRecorder(r504Session, 'yamaha-mm30', {
      transportState: 'STOP',
      offlineMixdownActive: true,
    });
    expect(mixdownBlocked.accepted).toBe(false);
    expect(mixdownBlocked.code).toBe('BLOCKED_OFFLINE_MIXDOWN');
  });

  it('preserva las restricciones pendientes: D5, 6 inserts MTR, mt-lvl-trim y rol accesorio de PB44', () => {
    const mtr = getRegisteredMixer('mtr-642');
    const mm30 = getRegisteredMixer('yamaha-mm30');

    expect(mtr.documentedInsertCount).toBe(6);
    expect(mtr.insertCertainty).toBe('PENDING');
    expect(mm30.complementaryAccessoryIds).toContain('yamaha-pb44');

    const mtLvlTrim = YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.links.find(
      (l) => l.id === 'mt-lvl-trim'
    );
    expect(mtLvlTrim?.status).toBe('PENDING');
    expect(mtLvlTrim?.certainty).toBe('PENDING');
    expect(
      YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.pendingNotes.some((n) =>
        n.includes('PENDING_HARDWARE_VERIFICATION')
      )
    ).toBe(true);

    const session = createDefaultMixerBayState('aria-r504');
    expect(session.mtr642State.channels).toHaveLength(6);
    expect(session.mtr642State.channels.every((c) => c.insertStatus === 'PENDING')).toBe(true);
  });

  it('comparte la interfaz física auténtica de MM30 sin sliders genéricos y cablea el slot en MT44 y R504', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const mm30ViewSrc = fs.readFileSync(
      path.join(root, 'src/ui/yamahaMt44/Mm30StandaloneMixerView.tsx'),
      'utf8'
    );
    const mm30AuthenticSrc = fs.readFileSync(
      path.join(root, 'src/ui/yamahaMt44/Mm30AuthenticConsole.tsx'),
      'utf8'
    );
    const yamahaRackSrc = fs.readFileSync(
      path.join(root, 'src/ui/yamahaMt44/YamahaRb30RackView.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.join(root, 'src/app/App.tsx'), 'utf8');

    // Prohibición de sliders genéricos <input type="range"> en la vista MM30 compartida
    expect(mm30ViewSrc).not.toMatch(/type\s*=\s*["']range["']/);
    expect(mm30AuthenticSrc).not.toMatch(/type\s*=\s*["']range["']/);

    // Ambas vistas (MT44 RB30 y MM30 compartida/R504) reutilizan exactamente los mismos paneles físicos
    expect(mm30ViewSrc).toContain('Mm30ChannelsPanel');
    expect(mm30ViewSrc).toContain('Mm30MasterSectionPanel');
    expect(yamahaRackSrc).toContain('Mm30ChannelsPanel');
    expect(yamahaRackSrc).toContain('Mm30MasterSectionPanel');

    // MT44 desmonta MM30 y PB44 cuando MTR 6-4-2 está activo y monta el Mtr642MixerView auténtico en 2 columnas equilibradas
    const modalSrc = fs.readFileSync(
      path.join(root, 'src/ui/modular/MixerBayModal.tsx'),
      'utf8'
    );
    const mtrViewSrc = fs.readFileSync(
      path.join(root, 'src/ui/mtr642/Mtr642MixerView.tsx'),
      'utf8'
    );
    expect(yamahaRackSrc).toContain('isMtr642Active');
    expect(yamahaRackSrc).toContain('Mtr642MixerView');
    expect(yamahaRackSrc).toContain('mt44-active-mtr642-workspace');
    expect(yamahaRackSrc).toContain('YamahaMt44DeckPanel');
    expect(yamahaRackSrc).toContain('Mtr642GroupsAuxPanel');
    expect(yamahaRackSrc).toContain('xl:grid-cols-[1fr_660px]');

    // MixerBayModal reutiliza exactamente los mismos paneles físicos auténticos en las 4 combinaciones
    expect(modalSrc).toContain('Mm30ChannelsPanel');
    expect(modalSrc).toContain('Mm30MasterSectionPanel');
    expect(modalSrc).toContain('YamahaMt44DeckPanel');
    expect(modalSrc).toContain('Mtr642GroupsAuxPanel');
    expect(modalSrc).toContain('onSelectRecorder');
    expect(modalSrc).toContain('balanced-mm30-pair');
    expect(modalSrc).toContain('balanced-mtr-pair');
    expect(modalSrc).toContain('rb30-original-pair');

    // MTR 6-4-2 embebido se distribuye fluidamente sin margen muerto a la derecha ni desborde horizontal
    expect(mtrViewSrc).toContain('min-w-[78px]');
    expect(mtrViewSrc).not.toContain('max-w-[920px]');

    // App.tsx cablea MixerBaySlotSelector en ambos portaestudios (directo en MT44, vía AriaR504InlineWorkspace en R504)
    const ariaInlineSrc = fs.readFileSync(
      path.join(root, 'src/ui/ariaR504/AriaR504InlineWorkspace.tsx'),
      'utf8'
    );
    expect(appSrc).toContain('recorderId="yamaha-mt44"');
    expect(appSrc).toContain('AriaR504InlineWorkspace');
    expect(ariaInlineSrc).toContain('recorderId="aria-r504"');
    expect(appSrc).toContain('handleSelectMixerFromMainWorkspace');
    expect(appSrc).toContain('keepMixerBayOpen: true');
    expect(appSrc).toContain('yamahaDeckProps=');
  });

  it('mantiene coherencia de perfil y estado independiente tras intercambios repetidos bidireccionales', () => {
    // 6 ciclos alternados en ARIA R504: MTR 6-4-2 <-> MM30 <-> MTR 6-4-2
    let r504 = createDefaultMixerBayState('aria-r504');
    r504.ariaR504State.outputLevel = 0.71;
    r504.mtr642State.groupFaders[1] = 0.58;
    r504.yamahaMm30State.masterFader = 0.67;

    for (let i = 0; i < 6; i++) {
      const toMm30 = selectMixerForRecorder(r504, 'yamaha-mm30', { transportState: 'STOP' });
      expect(toMm30.accepted).toBe(true);
      expect(toMm30.state.activeConnectionProfileId).toBe(
        ARIA_R504_YAMAHA_MM30_CONNECTION_PROFILE.profileId
      );
      expect(toMm30.state.mtr642State.groupFaders[1]).toBe(0.58);

      const toMtr = selectMixerForRecorder(toMm30.state, 'mtr-642', { transportState: 'STOP' });
      expect(toMtr.accepted).toBe(true);
      expect(toMtr.state.activeConnectionProfileId).toBe(
        ARIA_R504_MTR_642_CONNECTION_PROFILE.profileId
      );
      expect(toMtr.state.yamahaMm30State.masterFader).toBe(0.67);
      expect(toMtr.state.ariaR504State.outputLevel).toBe(0.71);
      r504 = toMtr.state;
    }

    // 6 ciclos alternados en Yamaha MT44: MM30 <-> MTR 6-4-2 <-> MM30
    let mt44 = createDefaultMixerBayState('yamaha-mt44');
    mt44.yamahaMm30State.phonesLevel = 0.49;
    mt44.mtr642State.aux1MasterLevel = 0.63;

    for (let i = 0; i < 6; i++) {
      const toMtr = selectMixerForRecorder(mt44, 'mtr-642', { transportState: 'STOP' });
      expect(toMtr.accepted).toBe(true);
      expect(toMtr.state.activeConnectionProfileId).toBe(
        YAMAHA_MT44_MTR_642_CONNECTION_PROFILE.profileId
      );
      expect(toMtr.state.yamahaMm30State.phonesLevel).toBe(0.49);

      const toMm30 = selectMixerForRecorder(toMtr.state, 'yamaha-mm30', { transportState: 'STOP' });
      expect(toMm30.accepted).toBe(true);
      expect(toMm30.state.activeConnectionProfileId).toBe(
        YAMAHA_MT44_MM30_CONNECTION_PROFILE.profileId
      );
      expect(toMm30.state.mtr642State.aux1MasterLevel).toBe(0.63);
      mt44 = toMm30.state;
    }
  });
});
