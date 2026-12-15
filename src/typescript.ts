import fs from 'node:fs';
import path from 'node:path';
import type {
  API,
  formatDiagnosticsWithColorAndContext,
  ModuleKind,
  ModuleResolver,
} from 'typescript/async';
import type { ConfigFileResponse, DiagnosticResponse, ResolvedModule } from 'typescript/proto';
import type { LoaderConfig } from './types.ts';

export class TypeScriptAPI {
  static findConfigFile(searchPath: string, configName = 'tsconfig.json'): string | undefined {
    let currentDir = path.resolve(searchPath);

    while (true) {
      const candidate = path.join(currentDir, configName);

      if (fs.existsSync(candidate)) {
        return candidate;
      }

      const parentDir = path.dirname(currentDir);

      if (parentDir === currentDir) {
        return undefined;
      }

      currentDir = parentDir;
    }
  }

  private pkg: 'typescript';
  private typescript: null | {
    api: API;
    formatDiagnosticsWithColorAndContext: typeof formatDiagnosticsWithColorAndContext;
    ModuleKind: typeof ModuleKind;
    ModuleResolver: typeof ModuleResolver;
  };
  private moduleResolver: ModuleResolver | null;

  constructor(options: { pkg: string }) {
    this.pkg = (options?.pkg as 'typescript') ?? 'typescript';
    this.moduleResolver = null;
    this.typescript = null;
  }

  private async getTypescript() {
    if (this.typescript) {
      return this.typescript;
    }

    const { API, formatDiagnosticsWithColorAndContext, ModuleKind, ModuleResolver } = await import(
      `${this.pkg}/async`
    );

    this.typescript = {
      api: new API(),
      formatDiagnosticsWithColorAndContext,
      ModuleKind,
      ModuleResolver,
    };

    return this.typescript;
  }

  async parseConfigFile(
    filePath: string,
  ): Promise<{ rawConfig: unknown; parsed?: ConfigFileResponse; errors?: DiagnosticResponse[] }> {
    const { api } = await this.getTypescript();
    const { config: rawConfig, error } = await api.readConfigFile(filePath);

    if (error) {
      return { rawConfig, errors: [error] };
    }

    const parsed = await api.parseJsonConfigFileContent(rawConfig, {
      configDirectory: path.dirname(filePath),
    });

    if (parsed.errors.length) {
      return { rawConfig, parsed, errors: parsed.errors };
    }

    return { rawConfig, parsed };
  }

  async performTypeCheck(
    configParsed: NonNullable<LoaderConfig['configParsed']>,
  ): Promise<{ ok: boolean }> {
    const { api, formatDiagnosticsWithColorAndContext } = await this.getTypescript();

    const program = await api.createProgram(configParsed.fileNames, configParsed.options);

    const diagnostics = await Promise.all([
      //
      program.getConfigFileParsingDiagnostics(),
      program.getGlobalDiagnostics(),
      program.getSyntacticDiagnostics(),
      program.getSemanticDiagnostics(),
    ]).then(arrays => arrays.flat());

    if (configParsed.options.declaration) {
      const declarationDiagnostics = await program.getDeclarationDiagnostics();

      diagnostics.push(...declarationDiagnostics);
    }

    if (diagnostics.length > 0) {
      process.stderr.write(formatDiagnosticsWithColorAndContext(diagnostics, api));

      return { ok: false };
    }

    await program[Symbol.asyncDispose]();

    return { ok: true };
  }

  async resolveModuleName(
    specifier: string,
    containingFile: string,
    options?: { configParsed?: LoaderConfig['configParsed'] },
  ): Promise<{ resolvedModule: ResolvedModule | undefined }> {
    if (!this.moduleResolver) {
      const { api } = await this.getTypescript();

      this.moduleResolver = await api.createModuleResolver(options?.configParsed?.options ?? {});
    }

    const { resolvedModule } = await this.moduleResolver.resolveModuleName(
      specifier,
      path.dirname(containingFile),
    );

    return {
      resolvedModule,
    };
  }

  async transpileModule(
    fileName: string,
    source: string,
    options?: { configParsed?: LoaderConfig['configParsed']; sourceMaps?: boolean },
  ): Promise<{ resultText: string }> {
    const { api, ModuleKind } = await this.getTypescript();
    const output = await api.transpileModule(source, {
      fileName,
      compilerOptions: {
        ...options?.configParsed?.options,

        // ВАЖНО: для корректного замера покрытия (например средствами v8)
        ...(options?.sourceMaps && {
          sourceMap: true,
          inlineSources: true,
          inlineSourceMap: false,
        }),

        // @todo надо ли ставить CommonJS если у fileName расширение .cts?
        module: ModuleKind.ESNext,
      },
      reportDiagnostics: false,
    });

    let resultText = output.outputText.replace(/\/\/# sourceMappingURL=.+$/, '');

    // если есть sourcemap - докидываем его прямо в файл в виде base64
    // это нужно тк отдельные файлы карт кода не создаются
    if (options?.sourceMaps && output.sourceMapText) {
      const sourcemap = JSON.parse(output.sourceMapText);

      sourcemap.sources = [fileName];

      const base64Map = Buffer.from(JSON.stringify(sourcemap)).toString('base64');
      const sourceMappingURL = `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${base64Map}`;

      resultText = `${resultText}\n${sourceMappingURL}`;
    }

    return { resultText };
  }

  async dispose(): Promise<void> {
    const { api } = await this.getTypescript();

    await Promise.all([
      //
      api[Symbol.asyncDispose](),
      this.moduleResolver?.[Symbol.asyncDispose](),
    ]);
  }
}
