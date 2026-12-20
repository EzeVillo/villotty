import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { isMenuCommand } from '../core/context-menu.ts';
import type { ShellHistory } from '../core/history.ts';
import type { Settings } from '../core/settings.ts';
import type { ShellSpec } from '../core/shells.ts';
import { readUpdateState } from '../core/updates.ts';
import type { TabsAtStart, VillottyApi } from './api.ts';
import { channels } from '../shared/channels.ts';

const api: VillottyApi = {
  listShells: () => ipcRenderer.invoke(channels.listShells) as Promise<ShellSpec[]>,
  startShell: (tabId, id, cols, rows, epoch, folder) =>
    ipcRenderer.invoke(channels.start, tabId, id, cols, rows, epoch, folder) as Promise<void>,
  pickCustomShell: () => ipcRenderer.invoke(channels.pickShell) as Promise<ShellSpec | null>,
  write: (tabId, data) => {
    ipcRenderer.send(channels.write, tabId, data);
  },
  resize: (tabId, cols, rows) => {
    ipcRenderer.send(channels.resize, tabId, cols, rows);
  },
  closeShell: (tabId) => {
    ipcRenderer.send(channels.close, tabId);
  },
  // `clipboard` no existe en un preload con sandbox: lo escribe el proceso principal.
  copy: (text) => {
    ipcRenderer.send(channels.copy, text);
  },
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  savePastedImage: () => ipcRenderer.invoke(channels.saveImage) as Promise<string | null>,
  showViewMenu: (context) => {
    ipcRenderer.send(channels.viewMenu, context);
  },
  showBoxMenu: (context) => {
    ipcRenderer.send(channels.boxMenu, context);
  },
  onMenuCommand: (listener) => {
    const wrapped = (_event: unknown, command: unknown) => {
      if (isMenuCommand(command)) listener(command);
    };
    ipcRenderer.on(channels.menuCommand, wrapped);
    return () => {
      ipcRenderer.removeListener(channels.menuCommand, wrapped);
    };
  },
  getSettings: () => ipcRenderer.invoke(channels.settingsGet) as Promise<Settings>,
  setSettings: (settings) => ipcRenderer.invoke(channels.settingsSet, settings) as Promise<Settings>,
  getHistory: () => ipcRenderer.invoke(channels.historyGet) as Promise<ShellHistory>,
  addHistory: (shellId, line) => ipcRenderer.invoke(channels.historyAdd, shellId, line) as Promise<readonly string[]>,
  tabsAtStart: () => ipcRenderer.invoke(channels.tabsStart) as Promise<TabsAtStart>,
  saveTabs: (tabs) => {
    ipcRenderer.send(channels.tabsSave, tabs);
  },
  onOpenTab: (listener) => {
    const wrapped = (_event: unknown, folder: unknown) => {
      listener(typeof folder === 'string' && folder !== '' ? folder : null);
    };
    ipcRenderer.on(channels.openTab, wrapped);
    return () => {
      ipcRenderer.removeListener(channels.openTab, wrapped);
    };
  },
  openSupport: (link) => {
    ipcRenderer.send(channels.openSupport, link);
  },
  updateState: async () => readUpdateState(await ipcRenderer.invoke(channels.updateState)),
  onUpdateState: (listener) => {
    const wrapped = (_event: unknown, state: unknown) => {
      listener(readUpdateState(state));
    };
    ipcRenderer.on(channels.updateChanged, wrapped);
    return () => {
      ipcRenderer.removeListener(channels.updateChanged, wrapped);
    };
  },
  updateCommand: (command) => {
    ipcRenderer.send(channels.updateCommand, command);
  },
  onData: (listener) => {
    const wrapped = (_event: unknown, tabId: unknown, epoch: unknown, data: unknown) => {
      if (typeof tabId === 'string' && typeof epoch === 'number' && typeof data === 'string') {
        listener(tabId, epoch, data);
      }
    };
    ipcRenderer.on(channels.data, wrapped);
    return () => {
      ipcRenderer.removeListener(channels.data, wrapped);
    };
  },
  onExit: (listener) => {
    const wrapped = (_event: unknown, tabId: unknown, epoch: unknown, exitCode: unknown) => {
      if (typeof tabId !== 'string') return;
      listener(tabId, typeof epoch === 'number' ? epoch : -1, typeof exitCode === 'number' ? exitCode : 0);
    };
    ipcRenderer.on(channels.exit, wrapped);
    return () => {
      ipcRenderer.removeListener(channels.exit, wrapped);
    };
  },
  platform: process.platform,
  debug: process.argv.includes('--villotty-debug'),
  systemLocale: argumentValue('villotty-locale') ?? '',
  startupLanguage: argumentValue('villotty-language') ?? '',
};

function argumentValue(name: string): string | null {
  const prefix = `--${name}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

contextBridge.exposeInMainWorld('villotty', api);
