import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './constants.ts';
import type { LoaderConfig } from './types.ts';
import { TypeScriptAPI } from './typescript.ts';

export async function defineLoaderConfig(sessionId: string): Promise<LoaderConfig> {
  let config: LoaderConfig;

  // файл конфига в кэше
  const cachePath = path.join(process.cwd(), CACHE_DIR, `${sessionId}.json`);

  if (fs.existsSync(cachePath)) {
    config = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  } else {
    const loaderCfg = parseLoaderConfigFile();
    const tsconfigPath = TypeScriptAPI.findConfigFile(process.cwd());

    if (!tsconfigPath) {
      return {
        tsLoader: {
          typescriptPkg: loaderCfg.typescriptPkg ?? 'typescript',
          skipCheck: loaderCfg.skipCheck ?? false,
        },
      };
    }

    // читаем файл конфига
    const api = new TypeScriptAPI({
      pkg: loaderCfg.typescriptPkg ?? 'typescript',
    });
    const { rawConfig, parsed, errors } = await api.parseConfigFile(tsconfigPath);
    const cfgProp = (rawConfig as any)['ts-loader'] as Partial<LoaderConfig['tsLoader']>;

    await api.dispose();

    if (!parsed || errors) {
      for (const error of errors ?? []) {
        console.error(error.messageChain);
      }
      process.exit(1);
    }

    config = {
      configPath: tsconfigPath,
      configParsed: {
        fileNames: parsed.fileNames,
        options: parsed.options,
      },
      tsLoader: {
        typescriptPkg: loaderCfg.typescriptPkg ?? cfgProp?.typescriptPkg ?? 'typescript',
        skipCheck: loaderCfg.skipCheck ?? cfgProp?.skipCheck ?? false,
      },
    };

    // сохраняем файл конфига в кэш
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });

      // wx бросит ошибку если кто-то уже пишет файл
      // @todo открывать дескриптор записи до поиска?
      fs.writeFileSync(cachePath, JSON.stringify(config), { flag: 'wx' });
    } catch {
      // noop
    }
  }

  return config;
}

function parseLoaderConfigFile() {
  const pathname = path.join(process.cwd(), 'ts-loader.config.json');

  let config: Partial<LoaderConfig['tsLoader']> = {};

  if (fs.existsSync(pathname)) {
    try {
      const raw = JSON.parse(fs.readFileSync(pathname, 'utf8'));

      config = {
        typescriptPkg: raw?.typescriptPkg,
        skipCheck: raw?.skipCheck,
      };
    } catch {
      // noop
    }
  }

  return config;
}
