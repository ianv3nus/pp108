import { hasAvailableGeneralAuxSend } from '../machines/Machine';
import {
  resolveSignalArchitecture,
  type PortastudioHardwareConfig,
} from '../machines/MachineHardwareConfig';
import { defaultRomRegistry } from '../machines/rom/RomRegistry';
import {
  compareSemver,
  CORE_UNIVERSAL_MODULE_API_VERSION,
  isValidSemver,
  sanitizeUniversalModuleSessionRecords,
  satisfiesMinVersion,
  UNIVERSAL_MODULE_FORBIDDEN_IDS,
  UNIVERSAL_MODULE_FORBIDDEN_PREFIXES,
  type SessionUniversalModuleInspectionEntry,
  type SessionUniversalModulesInspectionReport,
  type UniversalModuleAvailability,
  type UniversalModuleCompatibilityDecision,
  type UniversalModuleCompatibilityStatus,
  type UniversalModuleDefinition,
  type UniversalModuleHostEvaluationContext,
  type UniversalModuleRegistrationOptions,
  type UniversalModuleSessionRecord,
} from './UniversalModuleTypes';

function assertValidUniversalModuleDefinition(def: UniversalModuleDefinition): void {
  const id = typeof def.moduleId === 'string' ? def.moduleId.trim() : '';
  if (!id) {
    throw new Error('UniversalModuleRegistry: moduleId no puede estar vacío.');
  }
  const lower = id.toLowerCase();
  for (const prefix of UNIVERSAL_MODULE_FORBIDDEN_PREFIXES) {
    if (lower.startsWith(prefix)) {
      throw new Error(
        `UniversalModuleRegistry: el prefijo "${prefix}" está reservado a otra arquitectura y no puede registrarse como módulo universal ("${id}").`
      );
    }
  }
  if (UNIVERSAL_MODULE_FORBIDDEN_IDS.has(lower)) {
    throw new Error(
      `UniversalModuleRegistry: "${id}" pertenece al núcleo compartido o ROM y no puede registrarse como módulo universal.`
    );
  }
  if (!isValidSemver(def.version)) {
    throw new Error(
      `UniversalModuleRegistry: versión semver inválida "${def.version}" para el módulo "${id}".`
    );
  }
  if (!isValidSemver(def.minCoreApiVersion)) {
    throw new Error(
      `UniversalModuleRegistry: minCoreApiVersion inválido "${def.minCoreApiVersion}" para "${id}".`
    );
  }
  if (compareSemver(def.minCoreApiVersion, CORE_UNIVERSAL_MODULE_API_VERSION) > 0) {
    throw new Error(
      `UniversalModuleRegistry: "${id}" requiere API de núcleo ${def.minCoreApiVersion}, superior a la versión soportada ${CORE_UNIVERSAL_MODULE_API_VERSION}.`
    );
  }
  if (!def.name.trim() || !def.shortName.trim()) {
    throw new Error(`UniversalModuleRegistry: "${id}" debe declarar nombre completo y corto.`);
  }
  if (
    def.multiInstance.policy === 'singleton' &&
    def.multiInstance.maxInstances !== 1
  ) {
    throw new Error(
      `UniversalModuleRegistry: un módulo singleton ("${id}") debe tener maxInstances === 1.`
    );
  }
  if (
    def.multiInstance.policy === 'multi' &&
    (!Number.isInteger(def.multiInstance.maxInstances) || def.multiInstance.maxInstances < 2)
  ) {
    throw new Error(
      `UniversalModuleRegistry: un módulo multi-instancia ("${id}") debe declarar maxInstances >= 2.`
    );
  }
  if (!def.requirements.requiresDsp && def.requirements.allocatesAudioBuffers) {
    throw new Error(
      `UniversalModuleRegistry: "${id}" declara no requerir DSP pero pretende asignar buffers de audio.`
    );
  }

  const seenParamKeys = new Set<string>();
  for (const param of def.parameters) {
    if (!param.key.trim()) {
      throw new Error(`UniversalModuleRegistry: parámetro sin clave en "${id}".`);
    }
    if (seenParamKeys.has(param.key)) {
      throw new Error(
        `UniversalModuleRegistry: parámetro duplicado "${param.key}" en "${id}".`
      );
    }
    seenParamKeys.add(param.key);
    if (param.max < param.min) {
      throw new Error(
        `UniversalModuleRegistry: rango inválido [${param.min}, ${param.max}] en parámetro "${param.key}" de "${id}".`
      );
    }
    if (param.automatable && !def.automatable) {
      throw new Error(
        `UniversalModuleRegistry: parámetro "${param.key}" de "${id}" marca automatable=true pero el módulo declara automatable=false.`
      );
    }
  }
}

export class UniversalModuleRegistry {
  private readonly definitions = new Map<string, UniversalModuleDefinition>();

  public registerModule(
    definition: UniversalModuleDefinition,
    options: UniversalModuleRegistrationOptions = {}
  ): void {
    assertValidUniversalModuleDefinition(definition);
    const id = definition.moduleId.trim();
    if (this.definitions.has(id) && !options.replaceExisting) {
      throw new Error(
        `UniversalModuleRegistry: el módulo universal "${id}" ya está registrado.`
      );
    }
    if (definition.conflictsWith.includes(id)) {
      throw new Error(
        `UniversalModuleRegistry: el módulo "${id}" no puede declararse en conflicto consigo mismo.`
      );
    }
    for (const dep of definition.dependencies) {
      if (dep.moduleId === id) {
        throw new Error(
          `UniversalModuleRegistry: dependencia circular directa en "${id}".`
        );
      }
      if (!isValidSemver(dep.minVersion)) {
        throw new Error(
          `UniversalModuleRegistry: versión semver mínima inválida "${dep.minVersion}" en dependencia "${dep.moduleId}" de "${id}".`
        );
      }
    }

    this.definitions.set(id, {
      ...definition,
      moduleId: id,
      availability: definition.availability ?? 'installed',
    });
  }

  public unregisterModule(
    moduleId: string,
    options?: { readonly force?: boolean }
  ): boolean {
    const id = moduleId.trim();
    if (!this.definitions.has(id)) return false;
    if (!options?.force) {
      const dependents = this.listDependentModules(id);
      if (dependents.length > 0) {
        throw new Error(
          `No se puede desregistrar "${id}" porque otros módulos dependen de él: ${dependents
            .map((d) => d.moduleId)
            .join(', ')}.`
        );
      }
    }
    return this.definitions.delete(id);
  }

  public setModuleAvailability(
    moduleId: string,
    availability: UniversalModuleAvailability
  ): boolean {
    const existing = this.definitions.get(moduleId.trim());
    if (!existing) return false;
    this.definitions.set(existing.moduleId, {
      ...existing,
      availability,
    });
    return true;
  }

  public getDefinition(moduleId: string): UniversalModuleDefinition | undefined {
    return this.definitions.get(moduleId.trim());
  }

  public hasModule(moduleId: string): boolean {
    return this.definitions.has(moduleId.trim());
  }

  public isModuleAvailable(moduleId: string): boolean {
    const def = this.definitions.get(moduleId.trim());
    return Boolean(def && (def.availability ?? 'installed') === 'installed');
  }

  public listModules(options?: {
    readonly includeUnavailable?: boolean;
    readonly category?: UniversalModuleDefinition['category'];
  }): UniversalModuleDefinition[] {
    const includeUnavailable = options?.includeUnavailable ?? true;
    return Array.from(this.definitions.values())
      .filter((def) => {
        if (!includeUnavailable && (def.availability ?? 'installed') !== 'installed') {
          return false;
        }
        if (options?.category && def.category !== options.category) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }

  public listDependentModules(moduleId: string): UniversalModuleDefinition[] {
    const targetId = moduleId.trim();
    return Array.from(this.definitions.values()).filter((def) =>
      def.dependencies.some((dep) => dep.moduleId === targetId)
    );
  }

  public evaluateCompatibility(
    moduleId: string,
    context: UniversalModuleHostEvaluationContext
  ): UniversalModuleCompatibilityDecision {
    const trimmedId = moduleId.trim();
    const def = this.definitions.get(trimmedId);
    const hw = context.hardwareConfig;
    const rom = context.rom ?? defaultRomRegistry.tryGetRom(context.machineId);

    if (!def) {
      return {
        moduleId: trimmedId,
        hostMachineId: context.machineId,
        status: 'incompatible',
        compatible: false,
        available: false,
        reasons: [
          `El módulo universal "${trimmedId}" no está registrado en esta instalación de C.A.S.E. (referencia de sesión preservada de forma no destructiva).`,
        ],
        warnings: [],
        missingDependencies: [],
        activeConflicts: [],
      };
    }

    const available = (def.availability ?? 'installed') === 'installed';
    const reasons: string[] = [];
    const warnings: string[] = [];
    const missingDependencies: Array<{
      readonly moduleId: string;
      readonly requiredMinVersion: string;
      readonly actualVersion: string | null;
      readonly reason: string;
    }> = [];
    const activeConflicts: string[] = [];

    if (!available) {
      reasons.push(
        `El módulo "${def.name}" (${def.moduleId}) no se encuentra instalado/disponible actualmente.`
      );
    }

    if (compareSemver(def.minCoreApiVersion, CORE_UNIVERSAL_MODULE_API_VERSION) > 0) {
      reasons.push(
        `Requiere núcleo C.A.S.E. >= v${def.minCoreApiVersion} (actual v${CORE_UNIVERSAL_MODULE_API_VERSION}).`
      );
    }

    // Dependencias explícitas entre módulos
    for (const dep of def.dependencies) {
      const depDef = this.definitions.get(dep.moduleId);
      const depAvailable = Boolean(depDef && (depDef.availability ?? 'installed') === 'installed');
      if (!depDef || !depAvailable) {
        missingDependencies.push({
          moduleId: dep.moduleId,
          requiredMinVersion: dep.minVersion,
          actualVersion: depDef?.version ?? null,
          reason: dep.reason,
        });
        reasons.push(
          `Falta la dependencia "${dep.moduleId}" (>= v${dep.minVersion}): ${dep.reason}`
        );
      } else if (!satisfiesMinVersion(depDef.version, dep.minVersion)) {
        missingDependencies.push({
          moduleId: dep.moduleId,
          requiredMinVersion: dep.minVersion,
          actualVersion: depDef.version,
          reason: dep.reason,
        });
        reasons.push(
          `Versión incompatible de "${dep.moduleId}": instalada v${depDef.version}, requerida >= v${dep.minVersion}.`
        );
      } else if (context.activeModuleIds && !context.activeModuleIds.has(dep.moduleId)) {
        reasons.push(
          `Requiere que el módulo dependiente "${depDef.shortName}" (${dep.moduleId}) esté habilitado en la máquina anfitriona.`
        );
      }
    }

    // Detección simétrica de conflictos con módulos ya habilitados
    if (context.activeModuleIds) {
      for (const activeId of context.activeModuleIds) {
        if (activeId === trimmedId) continue;
        const other = this.definitions.get(activeId);
        const selfDeclaresConflict = def.conflictsWith.includes(activeId);
        const otherDeclaresConflict = Boolean(other?.conflictsWith.includes(trimmedId));
        if (selfDeclaresConflict || otherDeclaresConflict) {
          activeConflicts.push(activeId);
          reasons.push(
            `Conflicto técnico con el módulo activo "${other?.shortName ?? activeId}" (${activeId}).`
          );
        }
      }
    }

    // Requisitos reales de hardware de la ROM anfitriona (nunca fingidos)
    const req = def.requirements;
    const channelCount = hw.controls.channelCount;
    const trackCount = hw.controls.trackCount;
    const physicalAuxSends =
      rom?.physicalArchitecture.auxSends ??
      hw.capabilities?.signalArchitecture?.auxSends ??
      hw.controls.auxSendCount ??
      0;
    const auxRoutingAvailable = hasAvailableGeneralAuxSend({
      signalArchitecture: {
        ...resolveSignalArchitecture(hw),
        auxSends: physicalAuxSends,
        ...(rom?.physicalArchitecture.auxRoutingAvailability !== undefined
          ? { auxRoutingAvailability: rom.physicalArchitecture.auxRoutingAvailability }
          : {}),
      },
      insertionPoints:
        rom?.physicalArchitecture.insertionPoints ?? hw.busesAndInserts.insertionPoints,
    });
    const effectiveAuxSends = auxRoutingAvailable ? physicalAuxSends : 0;
    const effectiveMasterOutputs = rom?.physicalArchitecture.masterSection.masterOutputs ?? 2;

    if (typeof req.minChannels === 'number' && channelCount < req.minChannels) {
      reasons.push(
        `${hw.identity.shortName} dispone de ${channelCount} canales de entrada; el módulo requiere al menos ${req.minChannels}.`
      );
    }
    if (typeof req.minTracks === 'number' && trackCount < req.minTracks) {
      reasons.push(
        `${hw.identity.shortName} dispone de ${trackCount} pistas de cinta; el módulo requiere al menos ${req.minTracks}.`
      );
    }
    if (typeof req.minAuxSends === 'number' && effectiveAuxSends < req.minAuxSends) {
      reasons.push(
        physicalAuxSends > 0 && !auxRoutingAvailable
          ? `La arquitectura de ${hw.identity.shortName} declara auxSends = ${physicalAuxSends} como lazo interno cerrado (sin envío AUX general en el grafo de C.A.S.E., requerido >= ${req.minAuxSends}).`
          : `La arquitectura de ${hw.identity.shortName} carece de bus Aux Send/Return (auxSends = ${effectiveAuxSends}, requerido >= ${req.minAuxSends}).`
      );
    }
    if (typeof req.minMasterOutputs === 'number' && effectiveMasterOutputs < req.minMasterOutputs) {
      reasons.push(
        `${hw.identity.shortName} posee ${effectiveMasterOutputs} salida(s) master; se requieren al menos ${req.minMasterOutputs}.`
      );
    }
    if (req.requiresSeekableTransport) {
      const fastRatio = hw.transport?.shuttleMaxSpeedMultiplier?.value ?? 1;
      if (!Number.isFinite(fastRatio) || fastRatio <= 1) {
        reasons.push(
          `El transporte de ${hw.identity.shortName} no admite búsqueda/posicionamiento rápido.`
        );
      }
    }
    if (req.allowedRecordingModes && req.allowedRecordingModes.length > 0) {
      const supportsAny = hw.recording.supportedModes.some((m) =>
        req.allowedRecordingModes!.includes(m)
      );
      if (!supportsAny) {
        reasons.push(
          `${hw.identity.shortName} no soporta ninguno de los modos de grabación requeridos (${req.allowedRecordingModes.join(', ')}).`
        );
      }
    }

    // Requisitos de entorno / ejecución en tiempo real
    if (req.requiresAudioContext && context.audioContextAvailable === false) {
      reasons.push(
        'Requiere un AudioContext activo inicializado; no puede ejecutarse en modo offline o sin motor de audio en tiempo real.'
      );
    }
    if (req.requiresRealtimeBackend && context.audioBackend === 'uninitialized') {
      reasons.push(
        'El motor de audio en tiempo real no está inicializado (backend = uninitialized).'
      );
    }
    if (req.blocksDuringRecording && context.isRecordingActive) {
      reasons.push(
        'Bloqueado por seguridad mientras existe una grabación activa en curso.'
      );
    }
    if (req.requiresWebMidiRuntime && context.webMidiSupported === false) {
      warnings.push(
        'Web MIDI API no detectada en este entorno; el puente permanecerá en espera hasta conectar un adaptador o navegador compatible.'
      );
    }

    let customStatus: UniversalModuleCompatibilityStatus | undefined;
    if (def.evaluateCustomCompatibility) {
      const custom = def.evaluateCustomCompatibility(context);
      customStatus = custom.status;
      if (custom.reasons) reasons.push(...custom.reasons);
      if (custom.warnings) warnings.push(...custom.warnings);
    }

    let status: UniversalModuleCompatibilityStatus;
    if (!available || reasons.length > 0 || customStatus === 'incompatible') {
      status = 'incompatible';
    } else if (warnings.length > 0 || customStatus === 'compatible-with-constraints') {
      status = 'compatible-with-constraints';
    } else {
      status = 'compatible';
    }

    return {
      moduleId: trimmedId,
      hostMachineId: context.machineId,
      status,
      compatible: available && status !== 'incompatible',
      available,
      reasons,
      warnings,
      missingDependencies,
      activeConflicts,
    };
  }

  public inspectSessionModules(
    rawRecords: readonly UniversalModuleSessionRecord[] | undefined,
    context: UniversalModuleHostEvaluationContext
  ): SessionUniversalModulesInspectionReport {
    const records = sanitizeUniversalModuleSessionRecords(rawRecords, (id) =>
      this.getDefinition(id)
    );
    const activeSet = new Set<string>(
      records.filter((r) => r.enabled).map((r) => r.moduleId)
    );
    const evalCtx: UniversalModuleHostEvaluationContext = {
      ...context,
      activeModuleIds: context.activeModuleIds ?? activeSet,
    };

    const entries: SessionUniversalModuleInspectionEntry[] = [];
    let activeCount = 0;
    let warningCount = 0;
    let incompatibleCount = 0;
    let unavailableCount = 0;

    for (const record of records) {
      const def = this.getDefinition(record.moduleId) ?? null;
      const compatibility = this.evaluateCompatibility(record.moduleId, evalCtx);
      const available = Boolean(def && (def.availability ?? 'installed') === 'installed');
      let status: SessionUniversalModuleInspectionEntry['status'];
      if (!available) {
        status = 'unavailable-preserved';
        unavailableCount++;
      } else if (!compatibility.compatible) {
        status = 'incompatible-blocked';
        incompatibleCount++;
      } else if (record.enabled) {
        status = 'active';
        activeCount++;
      } else {
        status = 'inactive';
      }
      if (compatibility.warnings.length > 0) {
        warningCount++;
      }
      entries.push({
        record,
        definition: def,
        available,
        compatibility,
        status,
      });
    }

    return {
      machineId: context.machineId,
      entries,
      activeCount,
      warningCount,
      incompatibleCount,
      unavailableCount,
      hasUnavailableModules: unavailableCount > 0,
      hasIncompatibleModules: incompatibleCount > 0,
    };
  }

  public cloneForTesting(): UniversalModuleRegistry {
    const clone = new UniversalModuleRegistry();
    for (const def of this.definitions.values()) {
      clone.registerModule(def);
    }
    return clone;
  }
}

export function buildHostContextFromHardwareConfig(
  hardwareConfig: PortastudioHardwareConfig,
  overrides: Partial<UniversalModuleHostEvaluationContext> = {}
): UniversalModuleHostEvaluationContext {
  const machineId = overrides.machineId ?? hardwareConfig.identity.machineId;
  return {
    machineId,
    hardwareConfig,
    rom: overrides.rom ?? defaultRomRegistry.tryGetRom(machineId),
    audioContextAvailable: overrides.audioContextAvailable,
    audioBackend: overrides.audioBackend,
    transportState: overrides.transportState,
    isRecordingActive: overrides.isRecordingActive,
    webMidiSupported: overrides.webMidiSupported,
    activeModuleIds: overrides.activeModuleIds,
    requestedCapabilities: overrides.requestedCapabilities,
  };
}
