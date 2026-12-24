import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const NAME = 'GAF Console';

/**
 * macOS takes the name in the menu bar from the program's own files, which say "Electron" in
 * development. This makes a renamed copy, once per Electron version, and returns its program.
 */
export function namedElectron(appRoot: string): string {
  const electron = path.dirname(
    createRequire(path.join(appRoot, 'package.json')).resolve('electron'),
  );
  const version = readFileSync(path.join(electron, 'dist/version'), 'utf8').trim();
  const cache = path.join(appRoot, 'node_modules/.gaf-console');
  const folder = path.join(cache, version);
  const program = path.join(folder, `${NAME}.app/Contents/MacOS/Electron`);
  if (existsSync(program)) return program;

  // Copies of older versions go too. The new one gets its final place only when it's complete.
  rmSync(cache, { recursive: true, force: true });
  const unfinished = path.join(cache, 'unfinished');
  const copy = path.join(unfinished, `${NAME}.app`);
  mkdirSync(unfinished, { recursive: true });
  // -c shares the disk space with the original where the disk allows it.
  execFileSync('/bin/cp', ['-Rc', path.join(electron, 'dist/Electron.app'), copy]);
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    const plist = path.join(copy, 'Contents/Info.plist');
    execFileSync('/usr/bin/plutil', ['-replace', key, '-string', NAME, plist]);
  }
  renameSync(unfinished, folder);
  return program;
}
