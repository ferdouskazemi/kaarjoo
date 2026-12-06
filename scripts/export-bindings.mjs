// Regenerates apps/desktop/src/bindings.ts from the Rust commands (tauri-specta).
//
// The generator is built only with the `export-bindings` feature, so the app bundle leaves it out:
// the universal macOS bundle stopped on it, and Windows installs carried export_bindings.exe
// (2026-12-06). CI runs the same command and then checks that bindings.ts did not change.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync('cargo', ['run', '--features', 'export-bindings', '--bin', 'export_bindings'], {
  cwd: path.join(root, 'apps', 'desktop', 'src-tauri'),
  stdio: 'inherit',
});
