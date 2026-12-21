/** The command line: flags, messages and opening the browser. */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, createCommandServer, readAppName } from './server.mjs';

const APP_DIR = fileURLToPath(new URL('../app/', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../package.json', import.meta.url));

/** The flags, or a message to print and stop on. */
export function parseArgs(argv) {
  const options = { port: DEFAULT_PORT, open: true, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--version' || arg === '-v') options.version = true;
    else if (arg === '--no-open') options.open = false;
    else if (arg === '--port' || arg === '-p' || arg.startsWith('--port=')) {
      const text = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[++i];
      const port = Number(text);
      if (!/^\d+$/.test(text ?? '') || port < 1 || port > 65535) {
        return { error: `The port must be a number from 1 to 65535, not "${text ?? ''}".` };
      }
      options.port = port;
    } else return { error: `I do not know "${arg}". Try aakar --help.` };
  }
  return options;
}

const usage = (name) =>
  [
    `${name} on this computer, with nothing to install and no network needed.`,
    '',
    'Usage: aakar [options]',
    '',
    '  -p, --port <number>  Serve on this port (default ' + DEFAULT_PORT + ')',
    '      --no-open        Do not open the browser',
    '  -v, --version        Print the version',
    '  -h, --help           Print this help',
    '',
    `Boards are kept in the browser, for the address it is opened at, so use the same port each time.`,
    `The command also passes three paths to your own Ollama on this computer (127.0.0.1:11434), and nothing else.`,
  ].join('\n');

/** Opens the page in the default browser. No shell is involved and the address is made here. */
function openBrowser(url) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['explorer.exe', [url]]
        : ['xdg-open', [url]];
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The address is printed, so the person can open it themselves.
  }
}

/**
 * @param {string[]} argv
 * @param {{ appDir?: string, out?: (line: string) => void, err?: (line: string) => void, open?: (url: string) => void,
 *   upstreamPort?: number, signals?: boolean, started?: (command: ReturnType<typeof createCommandServer>) => void }} [env]
 * @returns {Promise<number>} the exit code; it comes when the command is stopped
 */
export async function main(argv, env = {}) {
  const { appDir = APP_DIR, out = console.log, err = console.error, open = openBrowser } = env;
  const options = parseArgs(argv);
  if ('error' in options) {
    err(options.error);
    return 2;
  }
  const name = readAppName(appDir) ?? 'The app';
  if (options.help) return (out(usage(name)), 0);
  if (options.version) return (out(JSON.parse(readFileSync(PACKAGE, 'utf8')).version), 0);
  if (!existsSync(appDir)) {
    err(`${name} was not built into this copy. From the source folder, run pnpm build:command.`);
    return 1;
  }

  const command = createCommandServer({ appDir, upstreamPort: env.upstreamPort });
  let port;
  try {
    port = await command.listen(options.port);
  } catch (error) {
    if (error && error.code === 'EADDRINUSE') {
      err(
        `Port ${options.port} is busy. Something else is using it, or ${name} is already running there.\n` +
          `Try: aakar --port ${options.port + 1}\n` +
          `Boards are kept for each address, so a different port shows different boards.`,
      );
    } else err(`Could not start: ${error && error.message ? error.message : error}`);
    return 1;
  }
  const url = `http://127.0.0.1:${port}/`;
  out(`${name} is running at ${url}\nPress Ctrl+C to stop.`);
  if (options.open) open(url);
  env.started?.(command);
  if (env.signals === false) return 0;
  await new Promise((done) => {
    const stop = () => command.close().then(done);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}
