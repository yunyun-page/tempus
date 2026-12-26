import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';

// On Windows, a lowercase drive-letter cwd (common when launched from Git Bash)
// makes Node treat `file:///c:/...` and `file:///C:/...` as distinct modules, so
// Vitest loads two runner instances and every suite fails at `describe()`.
// Normalize the drive letter before spawning the Vitest CLI, and derive the CLI
// path from the normalized cwd so its own module URLs use the same casing.
const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const vitestCli = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');

const result = spawnSync(process.execPath, [vitestCli, 'run', ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);
