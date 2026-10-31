import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Runs `gradlew` inside android/ from any npm script.
 * `./gradlew` is not valid syntax for cmd.exe and plain `gradlew` is not found by
 * POSIX shells, so call the absolute path of the right wrapper through a shell.
 */
const task = process.argv[2] ?? 'assembleDebug';
const androidDir = fileURLToPath(new URL('../android/', import.meta.url));
const wrapper = fileURLToPath(
  new URL(process.platform === 'win32' ? '../android/gradlew.bat' : '../android/gradlew', import.meta.url),
);

const result = spawnSync(`"${wrapper}" ${task} --console=plain`, {
  cwd: androidDir,
  stdio: 'inherit',
  shell: true,
});

if (result.error) {
  console.error(`Gagal menjalankan ${wrapper}: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
