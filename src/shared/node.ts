export interface FilterArgsOptions {
  isExcluded: (flagName: string) => boolean;
  hasValue: (flagName: string) => boolean;
}

export function filterArgs(args: string[], { isExcluded, hasValue }: FilterArgsOptions): string[] {
  const result: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const name = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg;

    if (isExcluded(name)) {
      // если значение отдельным аргументом — пропускаем и его
      if (hasValue(name) && !arg.includes('=')) {
        i++;
      }
      continue;
    }

    result.push(arg);
  }

  return result;
}

function splitNodeOptions(value: string): string[] {
  return value.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
}

export function filterNodeOptions(value: string | undefined, options: FilterArgsOptions): string {
  if (!value) return '';

  return filterArgs(splitNodeOptions(value), options).join(' ');
}
