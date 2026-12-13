/**
 * The dev server's stand-in for the desktop app's `build_sketch` (src-tauri/src/arduino.rs),
 * so C++ projects run on the virtual Arduino under `bun run dev` too. It uses the
 * arduino-cli that `bun run setup:arduino` put in src-tauri, or one on the PATH
 * (or the one named by $ARDUINO_CLI).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Plugin } from 'vite';

const root = path.resolve(import.meta.dirname, '..');

function arduinoCli(): { cmd: string; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...process.env, ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false' };
  const data = path.join(root, 'src-tauri', 'resources', 'arduino-data');
  if (existsSync(path.join(data, 'data'))) {
    env.ARDUINO_DIRECTORIES_DATA = path.join(data, 'data');
    env.ARDUINO_DIRECTORIES_USER = path.join(data, 'user');
  }
  if (process.env.ARDUINO_CLI) return { cmd: process.env.ARDUINO_CLI, env };
  const bin = path.join(root, 'src-tauri', 'binaries');
  const bundled = existsSync(bin) ? readdirSync(bin).find((f) => f.startsWith('arduino-cli-')) : undefined;
  return { cmd: bundled ? path.join(bin, bundled) : 'arduino-cli', env };
}

async function build(code: string, fqbn: string) {
  const work = path.join(tmpdir(), 'diagrammatic-dev');
  const sketch = path.join(work, 'sim');
  const out = path.join(work, 'sim-out');
  mkdirSync(sketch, { recursive: true });
  rmSync(out, { recursive: true, force: true });
  writeFileSync(path.join(sketch, 'sim.ino'), code);
  const { cmd, env } = arduinoCli();
  const output: string[] = [];
  const success = await new Promise<boolean>((resolve) => {
    const child = spawn(cmd, ['compile', '--fqbn', fqbn, '--no-color', '--output-dir', out, sketch], { env });
    child.stdout.on('data', (d) => output.push(String(d)));
    child.stderr.on('data', (d) => output.push(String(d)));
    child.on('error', (e) => {
      output.push(`Could not start arduino-cli (${cmd}): ${e.message}\n`);
      resolve(false);
    });
    child.on('close', (status) => resolve(status === 0));
  });
  const hexFile = path.join(out, 'sim.ino.hex');
  const hex = success && existsSync(hexFile) ? readFileSync(hexFile, 'utf8') : null;
  return { success: success && !!hex, output: output.join(''), hex };
}

export function devBuild(): Plugin {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    name: 'diagrammatic-dev-build',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__diagrammatic/build', (req, res) => {
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
          const { code, fqbn } = JSON.parse(body || '{}');
          // One at a time: they share a folder.
          const job = queue.then(() => build(String(code ?? ''), String(fqbn ?? 'arduino:avr:uno')));
          queue = job.catch(() => undefined);
          job.then(
            (result) => {
              res.setHeader('content-type', 'application/json');
              res.end(JSON.stringify(result));
            },
            (e) => {
              res.statusCode = 500;
              res.end(String(e));
            },
          );
        });
      });
    },
  };
}
