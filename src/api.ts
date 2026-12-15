import fs from 'node:fs/promises';
import http from 'node:http';
import type { Api } from './types.ts';

const CONTENT_TYPE_HEADER_NAME = 'content-type';
const STREAM_CONTENT_TYPE = 'application/octet-stream';

export class HttpApi implements Api {
  protected baseUrl: {
    hostname: string;
    port: string;
    pathname: string;
  };
  protected agent: http.Agent;

  constructor(baseUrl: string) {
    const url = new URL(baseUrl);

    this.baseUrl = {
      hostname: url.hostname,
      port: url.port,
      pathname: url.pathname.replace(/\/$/, ''),
    };

    this.agent = new http.Agent({
      keepAlive: true,
      keepAliveMsecs: 60000,
      maxSockets: 50,
      noDelay: true,
    });
  }

  async resolve(specifier: string, parentUrl?: string): Promise<string | null> {
    let path = `${this.baseUrl.pathname}/resolve?specifier=${encodeURIComponent(specifier)}`;

    if (parentUrl) {
      path += `&parentUrl=${encodeURIComponent(parentUrl)}`;
    }

    return await new Promise((done, fail) => {
      const req = http.get(
        {
          hostname: this.baseUrl.hostname,
          port: this.baseUrl.port,
          path,
          agent: this.agent,
        },
        res => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();

            return done(null);
          }

          const chunks: any[] = [];

          res.on('data', chunk => chunks.push(chunk));
          res.on('error', fail);
          res.on('end', () => {
            done(Buffer.concat(chunks).toString('utf8'));
          });
        },
      );

      req.on('error', fail);
    });
  }

  async transpile(fileUrl: string): Promise<string | ArrayBuffer | null> {
    const path = `${this.baseUrl.pathname}/transpile?fileUrl=${encodeURIComponent(fileUrl)}`;

    return await new Promise((done, fail) => {
      const req = http.get(
        {
          hostname: this.baseUrl.hostname,
          port: this.baseUrl.port,
          path,
          agent: this.agent,
        },
        res => {
          if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();

            return done(null);
          }

          const chunks: any[] = [];

          res.on('data', chunk => chunks.push(chunk));
          res.on('error', fail);
          res.on('end', () => {
            const buffer = Buffer.concat(chunks);

            if (res.headers[CONTENT_TYPE_HEADER_NAME] === STREAM_CONTENT_TYPE) {
              const arrayBuffer = buffer.buffer.slice(
                buffer.byteOffset,
                buffer.byteOffset + buffer.byteLength,
              );
              return done(arrayBuffer);
            }

            const filePath = buffer.toString('utf8');

            fs.readFile(filePath, 'utf8').then(done, fail);
          });
        },
      );

      req.on('error', fail);
    });
  }
}
