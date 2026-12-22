import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron';
import { confirm } from './run-service';

/** Draws the tray icon: a play symbol, in black on macOS, which recolors it to fit the menu bar. */
function trayIcon() {
  const size = 32;
  const isMac = process.platform === 'darwin';
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = x >= 8 && x <= 26 && Math.abs(y - 15.5) <= (26 - x) * 0.6;
      // Blue, green, red, opacity.
      if (inside) pixels.set(isMac ? [0, 0, 0, 255] : [235, 140, 60, 255], (y * size + x) * 4);
    }
  }
  const icon = nativeImage.createFromBitmap(pixels, { width: size, height: size, scaleFactor: 2 });
  icon.setTemplateImage(isMac);
  return icon;
}

/** Something that goes on while the window is closed. */
export interface BackgroundWork {
  /** One name for each thing that is running. */
  names: () => string[];
  stopAll: () => Promise<void>;
}

/**
 * Keeps work running while the window is closed: shows a tray icon so the user knows that the
 * app is still there, and asks before quitting stops them.
 */
export class BackgroundMode {
  #tray: Tray | undefined;
  #isQuitting = false;
  #isAsking = false;

  constructor(
    private readonly tasks: BackgroundWork,
    private readonly sessions: BackgroundWork,
    private readonly showWindow: () => void,
  ) {
    app.on('before-quit', (event) => {
      if (this.#isQuitting || !this.isBusy) return;
      event.preventDefault();
      if (this.#isAsking) return;
      this.#isAsking = true;
      void this.#confirmQuit().finally(() => (this.#isAsking = false));
    });
  }

  get isBusy(): boolean {
    return this.tasks.names().length + this.sessions.names().length > 0;
  }

  /** Call when a run or session starts or ends, and when a window opens or closes. */
  update(): void {
    const tasks = this.tasks.names().length;
    const sessions = this.sessions.names().length;
    const hasWindow = BrowserWindow.getAllWindows().length > 0;
    // On macOS the Dock icon stays when no window is open. Elsewhere, only the tray icon is left.
    if (!this.isBusy && (hasWindow || process.platform === 'darwin')) {
      this.#tray?.destroy();
      this.#tray = undefined;
      return;
    }
    if (!this.#tray) {
      this.#tray = new Tray(trayIcon());
      this.#tray.on('double-click', this.showWindow);
    }
    const status =
      [
        tasks > 0 && (tasks === 1 ? '1 task running' : `${tasks} tasks running`),
        sessions > 0 && (sessions === 1 ? '1 session working' : `${sessions} sessions working`),
      ]
        .filter(Boolean)
        .join(', ') || 'No tasks running';
    this.#tray.setToolTip(`GAF Console: ${status}`);
    this.#tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: status, enabled: false },
        { type: 'separator' },
        { label: 'Open GAF Console', click: this.showWindow },
        { label: 'Quit', click: () => app.quit() },
      ]),
    );
  }

  async #confirmQuit(): Promise<void> {
    const sessions = this.sessions.names();
    const names = [...this.tasks.names(), ...sessions].join(', ');
    const confirmed = await confirm(
      sessions.length > 0 ? 'Stop the work in progress and quit?' : 'Stop running tasks and quit?',
      `Still running: ${names}. To let it finish, cancel and close only the window.`,
      'Stop and quit',
    );
    if (!confirmed) return;
    await Promise.all([this.tasks.stopAll(), this.sessions.stopAll()]);
    this.#isQuitting = true;
    app.quit();
  }
}
