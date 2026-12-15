import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { filterArgs, filterNodeOptions, type FilterArgsOptions } from './shared/node.ts';

const VALUE_FLAGS = new Set([
  '--import',
  '--require',
  '-r',
  '--loader',
  '--experimental-loader',
  '--test-reporter',
  '--test-name-pattern',
  '--test-reporter-destination',
  '--conditions',
  '-C',
]);

const DROP_FLAGS = new Set([
  '--test',
  '--watch',
  '--watch-path',
  '--inspect-brk',
  '--inspect-brk-node',
  '--inspect-wait',
  '--cpu-prof',
  '--heap-prof',
]);

const filterOptions: FilterArgsOptions = {
  isExcluded(name) {
    return (
      DROP_FLAGS.has(name) ||
      name.startsWith('--test-') ||
      name.startsWith('--experimental-test') ||
      name === '--import' ||
      name === '--require' ||
      name === '-r' ||
      name === '--loader' ||
      name === '--experimental-loader'
    );
  },
  hasValue(name) {
    return VALUE_FLAGS.has(name);
  },
};

// ВАЖНО: Node.js 24.12+ почему-то не дает серверу получать запросы
// если он запускается в основном процессе загрузчика
// поэтому используем spawn чтобы запустить сервер в отдельном процессе
export async function spawnServer(): Promise<{ port: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        ...filterArgs(process.execArgv, filterOptions),
        path.resolve(import.meta.dirname, 'server-run.js'),
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: false,
        env: {
          PATH: process.env.PATH,
          NODE_PATH: process.env.NODE_PATH,
          NODE_ENV: 'production',
          TERM: 'dumb',
          NO_COLOR: '1',
          NODE_OPTIONS: [
            filterNodeOptions(process.env.NODE_OPTIONS, filterOptions),
            '--no-warnings',
            '--no-deprecation',
          ]
            .filter(Boolean)
            .join(' '),
          TS_LOADER_SESSION_ID: process.env.TS_LOADER_SESSION_ID,
        },
      },
    );

    child.stderr.on('data', data => {
      process.stderr.write(`[ts-loader] Server error: ${data}`);
    });

    const rl = createInterface({ input: child.stdout });
    const prefix = '[TS_LOADER_SERVER_PORT]:';

    rl.on('line', line => {
      if (line.startsWith(prefix)) {
        // чтобы процесс не висел из-за дочернего с сервером
        // - ломаем потоки вывода
        // - отвязываем процесс
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();

        resolve({
          port: line.replace(prefix, ''),
        });
      }
    });

    child.on('error', error => {
      reject(error);
    });

    child.on('exit', code => {
      if (code !== 0) {
        reject(new Error(`[ts-loader] Server exited with code ${code}`));
      }
    });

    const shutdown = (code = 0) => {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
      process.exit(code);
    };

    process.on('exit', shutdown);
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    process.on('uncaughtException', () => shutdown(1));
  });
}
