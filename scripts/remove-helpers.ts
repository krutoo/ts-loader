import fs from 'node:fs';
import path from 'node:path';

const helperDefRegex =
  /(?:var|const|let)\s+__rewriteRelativeImportExtension\s*=\s*\(this\s*&&\s*this\.__rewriteRelativeImportExtension\)\s*\|\|\s*function\s*\([^)]*\)\s*\{[\s\S]*?\n\};\n?/g;

const helperCallRegex = /__rewriteRelativeImportExtension\(([^)]+)\)/g;

export function removeHelpers(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      removeHelpers(fullPath);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      const code = fs.readFileSync(fullPath, 'utf8');

      if (code.includes('__rewriteRelativeImportExtension')) {
        const cleaned = code.replace(helperDefRegex, '').replace(helperCallRegex, '$1');

        fs.writeFileSync(fullPath, cleaned, 'utf8');
      }
    }
  }
}
