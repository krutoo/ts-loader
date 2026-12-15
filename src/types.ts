import type { ParsedCommandLine } from 'typescript/async';

export interface LoaderConfig {
  configPath?: string;
  configParsed?: Pick<ParsedCommandLine, 'fileNames' | 'options'>;
  tsLoader: {
    typescriptPkg: string;
    skipCheck: boolean;
  };
}

export interface InitializeHookData {
  port: string;
}

export interface Api {
  resolve(specifier: string, parentUrl?: string): Promise<string | null>;
  transpile(fileUrl: string): Promise<string | ArrayBuffer | null>;
}
