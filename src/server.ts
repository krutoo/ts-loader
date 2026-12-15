import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import path from 'node:path';
import querystring, { type ParsedUrlQuery } from 'node:querystring';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MemoryCache } from './shared/cache.ts';
import { once } from './shared/once.ts';
import type { LoaderConfig } from './types.ts';
import { TypeScriptAPI } from './typescript.ts';

interface HandlerContext {
  req: IncomingMessage;
  res: ServerResponse;
  params: ParsedUrlQuery;
}

interface Handler {
  (ctx: HandlerContext): Promise<void> | void;
}

const isSourceMapsEnabled = once((): boolean => {
  if (process.env.NODE_V8_COVERAGE) {
    return true;
  }

  const nodeOptions = process.env.NODE_OPTIONS || '';
  if (nodeOptions.includes('--enable-source-maps')) {
    return true;
  }

  if (process.execArgv.includes('--enable-source-maps')) {
    return true;
  }

  return false;
});

async function getFileHashSalt(filename: string) {
  const { mtimeMs, size } = await fs.stat(filename);

  return `${filename}-${mtimeMs}-${size}`;
}

function getParam(params: ParsedUrlQuery, name: string): string | undefined {
  const value = params[name];

  if (!value) {
    return value;
  }

  return typeof value === 'string' ? value : value[0];
}

export function createHttpServer(config: LoaderConfig): Server {
  const api = new TypeScriptAPI({
    pkg: config.tsLoader.typescriptPkg,
  });

  const getConfigFileHashSalt = once(() => {
    return getFileHashSalt(config.configPath ?? '');
  });

  const cacheKeys = {
    async fromFilename(filename: string) {
      // ВАЖНО: учитываем и сам файл, и tsconfig.json и process.sourceMapsEnabled
      const hash = createHash('md5')
        .update(await getConfigFileHashSalt())
        .update(await getFileHashSalt(filename))
        .update(`sourceMapsEnabled = ${isSourceMapsEnabled()}`);

      return hash.digest('hex');
    },
  };
  const cache = new MemoryCache<Buffer<ArrayBuffer>>();

  const handleResolve: Handler = async ({ res, params }) => {
    const specifier = getParam(params, 'specifier');
    const parent = getParam(params, 'parentUrl');

    if (!specifier) {
      res.writeHead(422, { 'content-type': 'text/plain' });
      res.end();
      return;
    }

    const containingFile = parent
      ? fileURLToPath(parent)
      : path.join(process.cwd(), 'nonexistent.ts');

    const { resolvedModule } = await api.resolveModuleName(specifier, containingFile, {
      configParsed: config.configParsed,
    });

    if (!resolvedModule || resolvedModule.isExternalLibraryImport) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end();
      return;
    }

    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(pathToFileURL(resolvedModule.resolvedFileName).href);
  };

  const handleTranspile: Handler = async ({ res, params }) => {
    const fileUrl = getParam(params, 'fileUrl');

    if (!fileUrl) {
      res.writeHead(422, { 'content-type': 'text/plain' });
      res.end();
      return;
    }

    const filename = fileURLToPath(fileUrl);
    const cacheKey = await cacheKeys.fromFilename(filename);
    const cacheItem = cache.getItem(cacheKey);

    // проверяем наличие в кэше
    if (cacheItem) {
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': cacheItem.length,
      });
      res.end(cacheItem);
      return;
    }

    // если в кэше нет — читаем
    const source = await fs.readFile(filename, 'utf-8');

    // компилируем
    const { resultText } = await api.transpileModule(filename, source, {
      configParsed: config.configParsed,
      sourceMaps: isSourceMapsEnabled(),
    });

    // сохраняем в кэш
    const fileBuffer = Buffer.from(resultText, 'utf-8');

    cache.setItem(cacheKey, fileBuffer);

    res.writeHead(201, {
      'content-type': 'application/octet-stream',
      'content-length': fileBuffer.length,
    });
    res.end(fileBuffer);
  };

  const routes: Record<string, Handler | undefined> = {
    '/resolve': handleResolve,
    '/transpile': handleTranspile,
  };

  const server = createServer(async (req, res) => {
    try {
      let pathname: string;
      let params: ParsedUrlQuery;

      if (req.url) {
        const qIndex = req.url.indexOf('?');

        if (qIndex !== -1) {
          pathname = req.url.slice(0, qIndex);
          params = querystring.parse(req.url.slice(qIndex + 1));
        } else {
          pathname = req.url;
          params = {};
        }
      } else {
        pathname = '';
        params = {};
      }

      const route = routes[pathname];

      if (route) {
        await route({
          req,
          res,
          params,
        });
      }

      if (!res.writableEnded) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end();
      }
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end(String(error));
    }
  });

  server.once('close', async () => {
    await api.dispose();
    process.exit();
  });

  return server;
}
