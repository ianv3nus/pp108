import { defaultUniversalModuleRegistry } from './BuiltinUniversalModules';
import { UniversalModuleRegistry } from './UniversalModuleRegistry';
import {
  createUniversalModuleSessionRecord,
  sanitizeUniversalModuleParameters,
  sanitizeUniversalModuleSessionRecords,
  type UniversalModuleCompatibilityDecision,
  type UniversalModuleHostEvaluationContext,
  type UniversalModuleRuntimeHandle,
  type UniversalModuleRuntimeInstance,
  type UniversalModuleSessionRecord,
} from './UniversalModuleTypes';

interface ManagedRuntimeEntry {
  readonly instanceId: string;
  readonly moduleId: string;
  readonly handle: UniversalModuleRuntimeHandle;
  params: Record<string, number>;
  bypassed: boolean;
}

export interface UniversalModuleHostMutationResult {
  readonly ok: boolean;
  readonly instance?: UniversalModuleRuntimeInstance;
  readonly decision?: UniversalModuleCompatibilityDecision;
  readonly error?: string;
}

export interface UniversalModuleRuntimeStats {
  readonly machineId: UniversalModuleHostEvaluationContext['machineId'];
  readonly totalSessionRecords: number;
  readonly activeCount: number;
  readonly loadedRuntimeCount: number;
  readonly unavailablePreservedCount: number;
  readonly totalAllocatedBufferBytes: number;
  readonly lazyCreationCount: number;
  readonly totalDisposedCount: number;
}

export class UniversalModuleHost {
  private readonly registry: UniversalModuleRegistry;
  private hostContext: UniversalModuleHostEvaluationContext;
  private records: UniversalModuleSessionRecord[] = [];
  private readonly runtimes = new Map<string, ManagedRuntimeEntry>();
  private lazyCreationCount = 0;
  private totalDisposedCount = 0;
  private disposed = false;

  constructor(
    initialContext: UniversalModuleHostEvaluationContext,
    registry: UniversalModuleRegistry = defaultUniversalModuleRegistry
  ) {
    this.registry = registry;
    this.hostContext = initialContext;
  }

  public getRegistry(): UniversalModuleRegistry {
    return this.registry;
  }

  public getHostContext(): UniversalModuleHostEvaluationContext {
    return this.hostContext;
  }

  public updateHostContext(context: UniversalModuleHostEvaluationContext): void {
    this.hostContext = context;
    this.reconcileRuntimesWithContext();
  }

  private getActiveModuleIdSet(excludeInstanceId?: string): Set<string> {
    const active = new Set<string>();
    for (const rec of this.records) {
      if (rec.instanceId === excludeInstanceId) continue;
      if (rec.enabled && this.registry.isModuleAvailable(rec.moduleId)) {
        active.add(rec.moduleId);
      }
    }
    return active;
  }

  private buildEvaluationContext(excludeInstanceId?: string): UniversalModuleHostEvaluationContext {
    return {
      ...this.hostContext,
      activeModuleIds: this.getActiveModuleIdSet(excludeInstanceId),
    };
  }

  private disposeRuntimeEntry(instanceId: string): boolean {
    const entry = this.runtimes.get(instanceId);
    if (!entry) return false;
    this.runtimes.delete(instanceId);
    try {
      entry.handle.dispose();
    } finally {
      this.totalDisposedCount += 1;
    }
    return true;
  }

  private ensureRuntimeForRecord(
    rec: UniversalModuleSessionRecord,
    decision: UniversalModuleCompatibilityDecision
  ): void {
    const def = this.registry.getDefinition(rec.moduleId);
    const shouldBeLoaded =
      !this.disposed && rec.enabled && Boolean(def) && decision.available && decision.compatible;

    const existing = this.runtimes.get(rec.instanceId);
    if (!shouldBeLoaded) {
      if (existing) {
        this.disposeRuntimeEntry(rec.instanceId);
      }
      return;
    }

    if (existing) {
      existing.params = { ...rec.params };
      existing.bypassed = Boolean(rec.bypassed);
      existing.handle.updateParams?.(existing.params);
      existing.handle.setBypassed?.(existing.bypassed);
      return;
    }

    if (!def) return;
    const handle: UniversalModuleRuntimeHandle = def.createRuntime
      ? def.createRuntime({
          instanceId: rec.instanceId,
          moduleId: rec.moduleId,
          machineId: this.hostContext.machineId,
          hardwareConfig: this.hostContext.hardwareConfig,
          params: { ...rec.params },
        })
      : {
          allocatedBufferBytes: 0,
          dispose: () => {},
        };

    this.lazyCreationCount += 1;
    handle.setBypassed?.(Boolean(rec.bypassed));
    this.runtimes.set(rec.instanceId, {
      instanceId: rec.instanceId,
      moduleId: rec.moduleId,
      handle,
      params: { ...rec.params },
      bypassed: Boolean(rec.bypassed),
    });
  }

  private reconcileRuntimesWithContext(): void {
    const evalCtx = this.buildEvaluationContext();
    for (const rec of this.records) {
      const ctxWithoutSelf: UniversalModuleHostEvaluationContext = {
        ...evalCtx,
        activeModuleIds: this.getActiveModuleIdSet(rec.instanceId),
      };
      const decision = this.registry.evaluateCompatibility(rec.moduleId, ctxWithoutSelf);
      this.ensureRuntimeForRecord(rec, decision);
    }
    // Dispose any orphaned runtime entries no longer present in records
    for (const instanceId of Array.from(this.runtimes.keys())) {
      if (!this.records.some((r) => r.instanceId === instanceId)) {
        this.disposeRuntimeEntry(instanceId);
      }
    }
  }

  public syncFromSessionRecords(
    rawRecords: readonly UniversalModuleSessionRecord[] | undefined,
    context: UniversalModuleHostEvaluationContext = this.hostContext
  ): UniversalModuleSessionRecord[] {
    this.hostContext = context;
    this.releaseAllRuntimeResources();
    this.records = sanitizeUniversalModuleSessionRecords(rawRecords, (id) =>
      this.registry.getDefinition(id)
    );
    this.reconcileRuntimesWithContext();
    return this.exportSessionRecords();
  }

  public exportSessionRecords(): UniversalModuleSessionRecord[] {
    return this.records.map((r, idx) => ({
      ...r,
      order: idx,
      params: { ...r.params },
    }));
  }

  public getSessionRecords(): readonly UniversalModuleSessionRecord[] {
    return this.records;
  }

  public getInstance(instanceId: string): UniversalModuleRuntimeInstance | undefined {
    const rec = this.records.find((r) => r.instanceId === instanceId);
    if (!rec) return undefined;
    return this.toRuntimeInstance(rec);
  }

  public listInstances(): UniversalModuleRuntimeInstance[] {
    return this.records.map((rec) => this.toRuntimeInstance(rec));
  }

  private toRuntimeInstance(rec: UniversalModuleSessionRecord): UniversalModuleRuntimeInstance {
    const evalCtx = this.buildEvaluationContext(rec.instanceId);
    const compatibility = this.registry.evaluateCompatibility(rec.moduleId, evalCtx);
    const runtime = this.runtimes.get(rec.instanceId);
    const status: UniversalModuleRuntimeInstance['status'] = !compatibility.available
      ? 'unavailable-preserved'
      : !compatibility.compatible
      ? 'incompatible-blocked'
      : rec.enabled
      ? 'active'
      : 'inactive';
    return {
      instanceId: rec.instanceId,
      moduleId: rec.moduleId,
      machineId: this.hostContext.machineId,
      enabled: rec.enabled,
      bypassed: Boolean(rec.bypassed),
      label: rec.label,
      order: rec.order ?? 0,
      status,
      loadedRuntime: Boolean(runtime),
      allocatedBufferBytes: runtime?.handle.allocatedBufferBytes ?? 0,
      params: { ...rec.params },
      compatibility,
    };
  }

  public createInstance(
    moduleId: string,
    options?: {
      readonly instanceId?: string;
      readonly enabled?: boolean;
      readonly bypassed?: boolean;
      readonly label?: string;
      readonly params?: Record<string, number>;
    }
  ): UniversalModuleHostMutationResult {
    const def = this.registry.getDefinition(moduleId);
    if (!def) {
      return {
        ok: false,
        error: `Módulo universal "${moduleId}" no encontrado en el registro.`,
      };
    }

    const existingForModule = this.records.filter((r) => r.moduleId === def.moduleId);
    if (existingForModule.length >= def.multiInstance.maxInstances) {
      return {
        ok: false,
        error:
          def.multiInstance.policy === 'singleton'
            ? `El módulo "${def.shortName}" es de instancia única (singleton).`
            : `El módulo "${def.shortName}" alcanzó el máximo de ${def.multiInstance.maxInstances} instancias simultáneas.`,
      };
    }

    const evalCtx = this.buildEvaluationContext();
    const decision = this.registry.evaluateCompatibility(def.moduleId, evalCtx);
    const shouldEnable = options?.enabled ?? true;
    if (shouldEnable && !decision.compatible) {
      return {
        ok: false,
        decision,
        error:
          decision.reasons.join(' ') ||
          `El módulo "${def.shortName}" no es compatible con ${this.hostContext.hardwareConfig.identity.shortName}.`,
      };
    }

    const record = createUniversalModuleSessionRecord(def, {
      instanceId: options?.instanceId,
      enabled: shouldEnable,
      bypassed: options?.bypassed,
      label: options?.label,
      order: this.records.length,
      params: options?.params,
    });
    if (this.records.some((r) => r.instanceId === record.instanceId)) {
      return {
        ok: false,
        error: `Ya existe una instancia con el identificador "${record.instanceId}".`,
      };
    }

    this.records = [...this.records, record];
    this.ensureRuntimeForRecord(record, decision);
    return {
      ok: true,
      decision,
      instance: this.toRuntimeInstance(record),
    };
  }

  public setModuleEnabled(
    moduleIdOrInstanceId: string,
    enabled: boolean,
    options?: {
      readonly params?: Record<string, number>;
      readonly cascadeDependents?: boolean;
      readonly label?: string;
    }
  ): UniversalModuleHostMutationResult {
    const existingIdx = this.records.findIndex(
      (r) => r.instanceId === moduleIdOrInstanceId || r.moduleId === moduleIdOrInstanceId
    );

    if (enabled) {
      if (existingIdx < 0) {
        return this.createInstance(moduleIdOrInstanceId, {
          enabled: true,
          params: options?.params,
          label: options?.label,
        });
      }
      const existingRec = this.records[existingIdx];
      const def = this.registry.getDefinition(existingRec.moduleId);
      const evalCtx = this.buildEvaluationContext(existingRec.instanceId);
      const decision = this.registry.evaluateCompatibility(existingRec.moduleId, evalCtx);
      if (!decision.available || !decision.compatible) {
        return {
          ok: false,
          decision,
          error:
            decision.reasons.join(' ') ||
            `No se puede habilitar "${existingRec.moduleId}" en ${this.hostContext.hardwareConfig.identity.shortName}.`,
        };
      }
      const mergedParams = options?.params
        ? sanitizeUniversalModuleParameters({ ...existingRec.params, ...options.params }, def)
        : existingRec.params;
      const updatedRec: UniversalModuleSessionRecord = {
        ...existingRec,
        enabled: true,
        ...(options?.label !== undefined ? { label: options.label } : {}),
        params: mergedParams,
      };
      this.records = this.records.map((r, idx) => (idx === existingIdx ? updatedRec : r));
      this.ensureRuntimeForRecord(updatedRec, decision);
      return {
        ok: true,
        decision,
        instance: this.toRuntimeInstance(updatedRec),
      };
    }

    if (existingIdx < 0) {
      return { ok: true };
    }
    const targetRec = this.records[existingIdx];
    const remainingForModule = this.records.some(
      (r, idx) => idx !== existingIdx && r.moduleId === targetRec.moduleId && r.enabled
    );
    if (!remainingForModule) {
      const activeDependents = this.records.filter((other) => {
        if (!other.enabled || other.instanceId === targetRec.instanceId) return false;
        const otherDef = this.registry.getDefinition(other.moduleId);
        return Boolean(otherDef?.dependencies.some((d) => d.moduleId === targetRec.moduleId));
      });
      if (activeDependents.length > 0 && !options?.cascadeDependents) {
        return {
          ok: false,
          error: `No se puede deshabilitar "${targetRec.moduleId}" porque los siguientes módulos activos dependen de él: ${activeDependents
            .map((d) => d.moduleId)
            .join(', ')}.`,
        };
      }
      if (options?.cascadeDependents) {
        for (const depRec of activeDependents) {
          this.setModuleEnabled(depRec.instanceId, false, { cascadeDependents: true });
        }
      }
    }

    const latestIdx = this.records.findIndex((r) => r.instanceId === targetRec.instanceId);
    if (latestIdx < 0) return { ok: true };
    const latestRec = this.records[latestIdx];
    const updatedRec: UniversalModuleSessionRecord = {
      ...latestRec,
      enabled: false,
    };
    this.records = this.records.map((r, idx) => (idx === latestIdx ? updatedRec : r));
    this.disposeRuntimeEntry(updatedRec.instanceId);
    return {
      ok: true,
      instance: this.toRuntimeInstance(updatedRec),
    };
  }

  public removeInstance(
    instanceId: string,
    options?: { readonly cascadeDependents?: boolean }
  ): UniversalModuleHostMutationResult {
    const idx = this.records.findIndex((r) => r.instanceId === instanceId);
    if (idx < 0) {
      return { ok: false, error: `Instancia "${instanceId}" no encontrada.` };
    }
    const target = this.records[idx];
    if (target.enabled) {
      const disRes = this.setModuleEnabled(target.instanceId, false, {
        cascadeDependents: options?.cascadeDependents,
      });
      if (!disRes.ok) {
        return disRes;
      }
    }
    this.disposeRuntimeEntry(instanceId);
    this.records = this.records.filter((r) => r.instanceId !== instanceId);
    return { ok: true };
  }

  public updateInstanceParameters(
    instanceId: string,
    paramsPatch: Readonly<Record<string, number>>,
    options?: { readonly bypassed?: boolean; readonly label?: string }
  ): UniversalModuleHostMutationResult {
    const idx = this.records.findIndex((r) => r.instanceId === instanceId);
    if (idx < 0) {
      return { ok: false, error: `Instancia "${instanceId}" no encontrada.` };
    }
    const rec = this.records[idx];
    const def = this.registry.getDefinition(rec.moduleId);
    if (!def) {
      return {
        ok: false,
        error: `No se pueden editar parámetros de "${rec.moduleId}" porque no está disponible (configuración de sesión preservada).`,
      };
    }

    const sanitizedParams = sanitizeUniversalModuleParameters(
      { ...rec.params, ...paramsPatch },
      def
    );
    const updatedRec: UniversalModuleSessionRecord = {
      ...rec,
      params: sanitizedParams,
      ...(options?.bypassed !== undefined ? { bypassed: options.bypassed } : {}),
      ...(options?.label !== undefined ? { label: options.label } : {}),
    };
    this.records = this.records.map((r, i) => (i === idx ? updatedRec : r));

    const evalCtx = this.buildEvaluationContext(updatedRec.instanceId);
    const decision = this.registry.evaluateCompatibility(updatedRec.moduleId, evalCtx);
    this.ensureRuntimeForRecord(updatedRec, decision);

    return {
      ok: true,
      decision,
      instance: this.toRuntimeInstance(updatedRec),
    };
  }

  public releaseAllRuntimeResources(): void {
    for (const instanceId of Array.from(this.runtimes.keys())) {
      this.disposeRuntimeEntry(instanceId);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.releaseAllRuntimeResources();
  }

  public getRuntimeStats(): UniversalModuleRuntimeStats {
    let totalAllocatedBufferBytes = 0;
    for (const rt of this.runtimes.values()) {
      totalAllocatedBufferBytes += rt.handle.allocatedBufferBytes;
    }
    let activeCount = 0;
    let unavailablePreservedCount = 0;
    for (const inst of this.listInstances()) {
      if (inst.status === 'active') activeCount++;
      else if (inst.status === 'unavailable-preserved') unavailablePreservedCount++;
    }
    return {
      machineId: this.hostContext.machineId,
      totalSessionRecords: this.records.length,
      activeCount,
      loadedRuntimeCount: this.runtimes.size,
      unavailablePreservedCount,
      totalAllocatedBufferBytes,
      lazyCreationCount: this.lazyCreationCount,
      totalDisposedCount: this.totalDisposedCount,
    };
  }
}
