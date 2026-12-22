import { afterEach, describe, expect, it } from 'vitest';
import { createCassetteState, SparseTapeMedium } from '../../cassette/Cassette';
import {
  CANONICAL_CASSETTE_PACKAGE_TYPE,
  exportPortableCassettePackage,
  parsePortableCassettePackage,
  type StoredCassetteBundle,
} from '../../cassette/CassetteLibrary';
import { PROJECT_SAMPLE_RATE } from '../../audio/AudioStandard';
import { createInitialCaseSession, createInitialTascam244Session } from '../../session/Session';
import {
  CANONICAL_SESSION_PACKAGE_TYPE,
  CANONICAL_STUDIO_DB_NAME,
  exportPortableSessionPackage,
  LEGACY_STUDIO_DB_NAME,
  listLibraryCassettes,
  listSessionsFromDb,
  parsePortableSessionPackage,
  resetStudioPersistenceCacheForTesting,
} from '../../session/SessionPersistence';

function createMemoryIndexedDbEnvironment(initialDatabases: Record<string, Record<string, unknown[]>>) {
  type StoreData = { keyPath: string; rows: Map<string, unknown> };
  const databases = new Map<string, { version: number; stores: Map<string, StoreData> }>();

  for (const [dbName, storesObj] of Object.entries(initialDatabases)) {
    const stores = new Map<string, StoreData>();
    for (const [storeName, records] of Object.entries(storesObj)) {
      const keyPath = storeName === 'cassettes' ? 'state.id' : 'id';
      const rows = new Map<string, unknown>();
      for (const rec of records) {
        const obj = rec as Record<string, unknown>;
        const key =
          storeName === 'cassettes'
            ? String((obj.state as Record<string, unknown>).id)
            : String(obj.id);
        rows.set(key, structuredClone(rec));
      }
      stores.set(storeName, { keyPath, rows });
    }
    databases.set(dbName, { version: 2, stores });
  }

  const fakeIdb = {
    async databases() {
      return Array.from(databases.entries()).map(([name, info]) => ({
        name,
        version: info.version,
      }));
    },
    open(name: string, requestedVersion?: number) {
      const req: Record<string, unknown> = {
        result: null,
        error: null,
        transaction: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        const existed = databases.has(name);
        let entry = databases.get(name);
        const targetVersion = requestedVersion ?? (entry?.version ?? 1);
        const needsUpgrade = !existed || targetVersion > entry!.version;
        let aborted = false;

        if (!entry) {
          entry = { version: targetVersion, stores: new Map() };
          databases.set(name, entry);
        } else {
          entry.version = Math.max(entry.version, targetVersion);
        }

        const makeDbProxy = () => {
          const storeNamesList = Array.from(entry!.stores.keys());
          const dbProxy = {
            name,
            version: entry!.version,
            objectStoreNames: {
              contains: (storeName: string) => entry!.stores.has(storeName),
              item: (idx: number) => storeNamesList[idx] ?? null,
              get length() {
                return entry!.stores.size;
              },
            },
            createObjectStore: (storeName: string, opts?: { keyPath?: string }) => {
              const store: StoreData = { keyPath: opts?.keyPath ?? 'id', rows: new Map() };
              entry!.stores.set(storeName, store);
              return store;
            },
            transaction: (storeName: string, _mode: string) => {
              const store = entry!.stores.get(storeName);
              const tx: Record<string, unknown> = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                abort: () => {
                  aborted = true;
                  if (!existed) databases.delete(name);
                  (tx.onabort as (() => void) | null)?.();
                },
                objectStore: () => ({
                  getAll: () => {
                    const r: Record<string, unknown> = {
                      result: store ? Array.from(store.rows.values()).map((v) => structuredClone(v)) : [],
                      onsuccess: null,
                      onerror: null,
                    };
                    queueMicrotask(() => (r.onsuccess as (() => void) | null)?.());
                    return r;
                  },
                  get: (key: string) => {
                    const r: Record<string, unknown> = {
                      result: store && store.rows.has(String(key)) ? structuredClone(store.rows.get(String(key))) : undefined,
                      onsuccess: null,
                      onerror: null,
                    };
                    queueMicrotask(() => (r.onsuccess as (() => void) | null)?.());
                    return r;
                  },
                  put: (value: unknown) => {
                    if (store) {
                      const obj = value as Record<string, unknown>;
                      const key =
                        store.keyPath === 'state.id'
                          ? String((obj.state as Record<string, unknown>).id)
                          : String(obj.id);
                      store.rows.set(key, structuredClone(value));
                    }
                    const r: Record<string, unknown> = { result: value, onsuccess: null, onerror: null };
                    queueMicrotask(() => (r.onsuccess as (() => void) | null)?.());
                    return r;
                  },
                  delete: (key: string) => {
                    store?.rows.delete(String(key));
                    const r: Record<string, unknown> = { result: undefined, onsuccess: null, onerror: null };
                    queueMicrotask(() => (r.onsuccess as (() => void) | null)?.());
                    return r;
                  },
                }),
              };
              queueMicrotask(() => {
                if (!aborted) {
                  queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
                }
              });
              return tx;
            },
            close: () => {},
            onclose: null,
            onversionchange: null,
          };
          return dbProxy;
        };

        const dbProxy = makeDbProxy();
        req.result = dbProxy;
        if (needsUpgrade && typeof req.onupgradeneeded === 'function') {
          req.transaction = {
            abort: () => {
              aborted = true;
              if (!existed) databases.delete(name);
            },
          };
          (req.onupgradeneeded as () => void)();
          if (aborted) {
            (req.onerror as (() => void) | null)?.();
            return;
          }
        }
        (req.onsuccess as (() => void) | null)?.();
      });
      return req;
    },
  };

  return { fakeIdb, databases };
}

describe('Etapa 2 E — Compatibilidad de persistencia y nomenclatura C.A.S.E.', () => {
  const originalIndexedDb = globalThis.indexedDB;

  afterEach(() => {
    resetStudioPersistenceCacheForTesting();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
  });

  it('emite packageType canónico C.A.S.E. al exportar sesiones y cassettes, y lee ambos formatos (canónico y legado)', () => {
    const cassetteState = createCassetteState({
      id: 'cas-compat-1',
      label: 'Cinta Maestra C.A.S.E.',
      formulationId: 'tdk-sa',
      lengthCode: 'C-60',
    });
    const tape = new SparseTapeMedium(cassetteState.totalLengthMeters, 0.09525, PROJECT_SAMPLE_RATE, 4);
    tape.writeBlock(0, 0, new Float32Array([0.1, -0.2, 0.3, -0.4]), 4);

    // 1. Cassette canónico y legado
    const canonicalCasJson = exportPortableCassettePackage(cassetteState, tape, PROJECT_SAMPLE_RATE);
    const canonicalCasRaw = JSON.parse(canonicalCasJson) as { packageType: string; bundle: StoredCassetteBundle };
    expect(canonicalCasRaw.packageType).toBe(CANONICAL_CASSETTE_PACKAGE_TYPE);
    expect(CANONICAL_CASSETTE_PACKAGE_TYPE).toBe('case-cassette');

    const parsedCanonicalCas = parsePortableCassettePackage(canonicalCasJson);
    expect(parsedCanonicalCas.state.id).toBe('cas-compat-1');

    const legacyCasJson = JSON.stringify({
      ...canonicalCasRaw,
      packageType: 'tascam-244-cassette',
    });
    const parsedLegacyCas = parsePortableCassettePackage(legacyCasJson);
    expect(parsedLegacyCas.state.id).toBe('cas-compat-1');

    // 2. Sesión canónica (p. ej. yamaha-mt44) y legada (tascam-244-session sin machineId)
    const sessionMt44 = createInitialCaseSession({
      id: 'sess-mt44-canonical',
      cassetteId: cassetteState.id,
      machineId: 'yamaha-mt44',
      title: 'Sesión Multi-Modelo',
    });
    const canonicalSessJson = exportPortableSessionPackage(sessionMt44, parsedCanonicalCas);
    const canonicalSessRaw = JSON.parse(canonicalSessJson) as { packageType: string; session: unknown };
    expect(canonicalSessRaw.packageType).toBe(CANONICAL_SESSION_PACKAGE_TYPE);
    expect(CANONICAL_SESSION_PACKAGE_TYPE).toBe('case-session');

    const parsedCanonicalSess = parsePortableSessionPackage(canonicalSessJson);
    expect(parsedCanonicalSess.session.machineId).toBe('yamaha-mt44');
    expect(parsedCanonicalSess.cassette?.state.id).toBe('cas-compat-1');

    const legacyBase = createInitialTascam244Session({
      id: 'sess-legacy-compat',
      cassetteId: 'cas-compat-1',
      title: 'Cinta Histórica 1982',
    });
    const legacySessionObj = JSON.parse(JSON.stringify(legacyBase)) as Record<string, unknown>;
    delete legacySessionObj.machineId;
    const legacySessJson = JSON.stringify({
      packageType: 'tascam-244-session',
      schemaVersion: 1,
      exportedAtIso: new Date().toISOString(),
      session: legacySessionObj,
    });
    const parsedLegacySess = parsePortableSessionPackage(legacySessJson);
    expect(parsedLegacySess.session.id).toBe('sess-legacy-compat');
    expect(parsedLegacySess.session.machineId).toBe('tascam-244');
  });

  it('migra de forma no destructiva tascam_244_studio_v1 a case_studio_v1 sin sobrescribir registros existentes', async () => {
    resetStudioPersistenceCacheForTesting();

    const legacySess = createInitialTascam244Session({
      id: 'sess-idb-legacy',
      cassetteId: 'cas-idb-legacy',
      title: 'Sesión Legada IDB',
    });
    const conflictingSessLegacy = createInitialTascam244Session({
      id: 'sess-idb-shared',
      cassetteId: 'cas-idb-shared',
      title: 'Versión Antigua',
    });
    const conflictingSessCanonical = createInitialCaseSession({
      id: 'sess-idb-shared',
      cassetteId: 'cas-idb-shared',
      machineId: 'tascam-246',
      title: 'Versión Más Nueva en CASE',
    });
    const legacyCassette: StoredCassetteBundle = {
      state: createCassetteState({
        id: 'cas-idb-legacy',
        label: 'Cassette Legado',
        formulationId: 'tdk-sa',
        lengthCode: 'C-60',
      }),
      sampleRate: PROJECT_SAMPLE_RATE,
      chunks: [],
      updatedAtMs: 123456,
    };

    const { fakeIdb, databases } = createMemoryIndexedDbEnvironment({
      [LEGACY_STUDIO_DB_NAME]: {
        cassettes: [legacyCassette],
        sessions: [legacySess, conflictingSessLegacy],
      },
      [CANONICAL_STUDIO_DB_NAME]: {
        cassettes: [],
        sessions: [conflictingSessCanonical],
      },
    });

    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb,
      configurable: true,
      writable: true,
    });

    const migratedSessions = await listSessionsFromDb();
    const migratedCassettes = await listLibraryCassettes();

    expect(migratedSessions.map((s) => s.id).sort()).toEqual(['sess-idb-legacy', 'sess-idb-shared']);
    expect(migratedSessions.find((s) => s.id === 'sess-idb-legacy')?.machineId).toBe('tascam-244');
    // Existing canonical record is preserved rather than overwritten by legacy record
    expect(
      migratedSessions.find((s) => s.id === 'sess-idb-shared')?.productionMetadata.title
    ).toBe('Versión Más Nueva en CASE');
    expect(migratedSessions.find((s) => s.id === 'sess-idb-shared')?.machineId).toBe('tascam-246');

    expect(migratedCassettes.map((c) => c.state.id)).toEqual(['cas-idb-legacy']);
    // Non-destructive: legacy DB retains its original records
    expect(databases.get(LEGACY_STUDIO_DB_NAME)?.stores.get('sessions')?.rows.size).toBe(2);
    expect(databases.get(LEGACY_STUDIO_DB_NAME)?.stores.get('cassettes')?.rows.size).toBe(1);
  });
});
