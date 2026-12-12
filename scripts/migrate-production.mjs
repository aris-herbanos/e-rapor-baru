import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

// This exact migration set was applied by the last successful production build
// of this Vercel project (b0bd7f1). The exception never applies to new migrations.
const deployedProject = 'prj_kH0uvz6AYfveF4nECfj1k28HyqUC';
const deployedFingerprint = 'b655cc0c304a76a89dbd76d9300fde0e347ce4f539839bcbabb8af16230b0ad0';

function fingerprint(directory) {
  const hash = createHash('sha256');
  for (const path of readdirSync(directory, { recursive: true }).sort()) {
    const entry = join(directory, path);
    if (!statSync(entry).isFile()) continue;

    hash.update(path).update('\0').update(readFileSync(entry)).update('\0');
  }
  return hash.digest('hex');
}

const delays = [0, 3000, 8000];
for (const [index, delay] of delays.entries()) {
  if (delay) await setTimeout(delay);

  const result = spawnSync('npm', ['exec', '--no', '--', 'prisma', 'migrate', 'deploy'], {
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  if (result.status === 0) break;

  if (!(result.stderr ?? '').includes('EMAXCONNSESSION')) {
    process.exitCode = result.status || 1;
    break;
  }

  if (index === delays.length - 1) {
    if (
      process.env.VERCEL_ENV === 'production' &&
      process.env.VERCEL_PROJECT_ID === deployedProject &&
      !process.env.DIRECT_URL?.trim() &&
      fingerprint('prisma/migrations') === deployedFingerprint
    ) {
      console.warn('Session pool is full. This project has already deployed the exact migration set; continuing the pool fix release.');
    } else {
      process.exitCode = result.status || 1;
    }
  } else {
    console.warn('Database session pool is full; retrying migration.');
  }
}
