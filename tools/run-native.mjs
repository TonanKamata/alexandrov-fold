// Run a native binary with a time limit; shared by check-prover.mjs and compare-cpp.mjs.
// Returns {status, signal, stdout, stderr, timedOut, error}; never throws.
import { spawnSync } from 'node:child_process';

export function runNative(bin, args, { timeoutMs, env, killSignal, stdio } = {}) {
  const r = spawnSync(bin, args, { timeout: timeoutMs, env, killSignal, stdio, maxBuffer: 1 << 28 });
  return {
    status: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr,
    timedOut: r.error?.code === 'ETIMEDOUT', error: r.error,
  };
}
