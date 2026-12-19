// Runs one `folio` invocation (PLAN 13.9). cli.ts calls it with process.argv and the real streams; tests call it
// with their own.
import { ConfigError, loadConfig } from '../config.js';
import { dataPaths } from '../paths.js';
import { COMMANDS, usageText } from './commands.js';
import { CliError, EXIT_ERROR, EXIT_OK, EXIT_USAGE, type CliIo } from './context.js';

export async function runCli(argv: readonly string[], io: CliIo, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const [name, ...args] = argv;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') {
    io.out(usageText());
    return name === undefined ? EXIT_USAGE : EXIT_OK;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) {
    io.err(`folio: unknown command "${name}"\n\n${usageText()}`);
    return EXIT_USAGE;
  }
  let config;
  try {
    config = loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) {
      for (const problem of err.problems) io.err(problem);
      return EXIT_ERROR;
    }
    throw err;
  }
  try {
    return await command.run(args, { config, paths: dataPaths(config.dataDir), io });
  } catch (err) {
    if (err instanceof CliError) {
      io.err(`folio ${name}: ${err.message}`);
      return err.exitCode;
    }
    io.err(`folio ${name}: ${err instanceof Error ? err.message : String(err)}`);
    return EXIT_ERROR;
  }
}
