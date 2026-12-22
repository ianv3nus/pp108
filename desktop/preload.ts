import { contextBridge, ipcRenderer } from 'electron';

export interface Teac144DesktopRuntimeInfo {
  readonly appName: string;
  readonly appVersion: string;
  readonly electronVersion: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly isPackaged: boolean;
}

export interface Teac144DesktopBridge {
  readonly isDesktop: true;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly getRuntimeInfo: () => Promise<Teac144DesktopRuntimeInfo>;
}

const desktopBridge: Teac144DesktopBridge = Object.freeze({
  isDesktop: true as const,
  platform: process.platform,
  arch: process.arch,
  getRuntimeInfo: (): Promise<Teac144DesktopRuntimeInfo> =>
    ipcRenderer.invoke('teac144:get-runtime-info') as Promise<Teac144DesktopRuntimeInfo>,
});

contextBridge.exposeInMainWorld('teac144Desktop', desktopBridge);
