import fs from 'node:fs';
import path from 'node:path';

export type AsioDiagLevel = 'INFO' | 'WARN' | 'ERROR';

export interface AsioDiagnosticLogInfo {
  logFilePath: string;
  logsDir: string;
  exists: boolean;
  sizeBytes: number;
  recentLines: string[];
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const LOG_FILE_NAME = 'asio-diagnostic.log';
const PREV_LOG_FILE_NAME = 'asio-diagnostic.prev.log';

/**
 * Logger persistente de diagnóstico ASIO dentro de la carpeta de datos del usuario
 * (p. ej. %APPDATA%\TEAC 144 Autónomo\logs\asio-diagnostic.log).
 * Nunca lanza excepciones para no interferir con la aplicación ni el hilo principal.
 */
export class AsioDiagnosticLogger {
  private readonly logsDir: string;
  private readonly logFilePath: string;
  private readonly prevLogFilePath: string;

  constructor(userDataPath: string) {
    this.logsDir = path.join(userDataPath, 'logs');
    this.logFilePath = path.join(this.logsDir, LOG_FILE_NAME);
    this.prevLogFilePath = path.join(this.logsDir, PREV_LOG_FILE_NAME);
    this.ensureDir();
  }

  public getLogsDir(): string {
    return this.logsDir;
  }

  public getLogFilePath(): string {
    return this.logFilePath;
  }

  private ensureDir(): void {
    try {
      fs.mkdirSync(this.logsDir, { recursive: true });
    } catch {
      // Ignore if directory cannot be created (read-only filesystem, etc.)
    }
  }

  private rotateIfNeeded(): void {
    try {
      if (!fs.existsSync(this.logFilePath)) return;
      const st = fs.statSync(this.logFilePath);
      if (st.size >= MAX_LOG_BYTES) {
        try {
          if (fs.existsSync(this.prevLogFilePath)) {
            fs.unlinkSync(this.prevLogFilePath);
          }
          fs.renameSync(this.logFilePath, this.prevLogFilePath);
        } catch {
          // Best-effort rotation
        }
      }
    } catch {
      // Ignore stat failures
    }
  }

  public log(
    level: AsioDiagLevel,
    stage: string,
    message: string,
    details?: Record<string, unknown>
  ): void {
    const ts = new Date().toISOString();
    const safeStage = stage.replace(/[\r\n]/g, ' ');
    const safeMsg = message.replace(/[\r\n]+/g, ' | ');
    let line = `${ts} [${level}] [desktop:${safeStage}] ${safeMsg}`;
    if (details && Object.keys(details).length > 0) {
      try {
        line += ` ${JSON.stringify(details)}`;
      } catch {
        line += ' {"serializationError":true}';
      }
    }
    this.appendRawLine(line);
  }

  public appendRawLine(rawLine: string): void {
    this.ensureDir();
    this.rotateIfNeeded();
    try {
      fs.appendFileSync(this.logFilePath, `${rawLine}\n`, { encoding: 'utf8' });
    } catch {
      // Never crash Electron main process on logging failure
    }
  }

  public readRecentLines(maxLines = 150): string[] {
    try {
      if (!fs.existsSync(this.logFilePath)) return [];
      const content = fs.readFileSync(this.logFilePath, { encoding: 'utf8' });
      const lines = content.split(/\r?\n/).filter((l) => l.length > 0);
      return lines.slice(-Math.max(1, maxLines));
    } catch {
      return [];
    }
  }

  public getInfo(maxLines = 120): AsioDiagnosticLogInfo {
    let exists = false;
    let sizeBytes = 0;
    try {
      if (fs.existsSync(this.logFilePath)) {
        exists = true;
        sizeBytes = fs.statSync(this.logFilePath).size;
      }
    } catch {
      // Ignore stat failure
    }
    return {
      logFilePath: this.logFilePath,
      logsDir: this.logsDir,
      exists,
      sizeBytes,
      recentLines: this.readRecentLines(maxLines),
    };
  }
}
