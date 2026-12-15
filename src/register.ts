import { register } from 'node:module';
import type { InitializeHookData } from './types.ts';

// главный процесс отвечает за typecheck и запуск сервера
if (!process.env.TS_LOADER_SESSION_ID) {
  const sessionId = process.env.TS_LOADER_SESSION_ID || `id${Date.now()}`;

  process.env.TS_LOADER_SESSION_ID = sessionId;

  const { TypeScriptAPI } = await import('./typescript.ts');
  const { defineLoaderConfig } = await import('./utils.ts');
  const { spawnServer } = await import('./server-spawn.ts');

  const config = await defineLoaderConfig(sessionId);

  if (config.configPath && config.configParsed && !config.tsLoader.skipCheck) {
    const api = new TypeScriptAPI({
      pkg: config.tsLoader.typescriptPkg,
    });

    const checking = await api.performTypeCheck(config.configParsed);

    await api.dispose();

    if (!checking.ok) {
      process.exit(1);
    }
  }

  const serverInfo = await spawnServer();

  process.env.TS_LOADER_PORT = serverInfo.port;
}

register('./hooks.js', {
  parentURL: import.meta.url,
  data: {
    port: process.env.TS_LOADER_PORT!,
  } satisfies InitializeHookData,
});
