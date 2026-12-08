export interface ParsedArgs {
  command: string | null;
  params: string[];
  options: Record<string, string | true>;
}

// Parse command-line arguments
export function parseArgs(argv: string[]): ParsedArgs {
  const args: ParsedArgs = {
    command: null,
    params: [],
    options: {}
  };

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i]!;
    const next = argv[i + 1];

    if (arg.startsWith('--')) {
      // Long flag
      const key = arg.slice(2);
      if (next && !next.startsWith('-')) {
        args.options[key] = next;
        i += 2;
      } else {
        args.options[key] = true;
        i += 1;
      }
    } else if (arg.startsWith('-') && arg !== '-') {
      // Short flag
      const key = arg.slice(1);
      if (next && !next.startsWith('-')) {
        args.options[key] = next;
        i += 2;
      } else {
        args.options[key] = true;
        i += 1;
      }
    } else {
      // Positional argument
      if (!args.command) {
        args.command = arg;
      } else {
        args.params.push(arg);
      }
      i += 1;
    }
  }

  return args;
}
