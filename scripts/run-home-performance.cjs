// Build, preview and measure Home. Only stop processes started by this script.
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const children = new Set();
function start(command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', ...options });
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}
function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = start(command, args, options);
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(Error('Process exited: ' + code)));
  });
}
function cleanup() { for (const child of children) child.kill(); }
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });
async function main() {
  if (!process.argv.includes('--skip-build')) {
    const windows = process.platform === 'win32';
    await run(windows ? 'cmd.exe' : 'npm', windows ? ['/d', '/c', 'npm', 'run', 'build'] : ['run', 'build'], {
      env: { ...process.env, GENERATE_SOURCEMAP: 'false' }
    });
  }
  const preview = start(process.execPath, ['scripts/preview-home.cjs'], {
    stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PORT: '' }
  });
  const url = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(Error('Preview startup timed out')), 30000);
    preview.stdout.on('data', chunk => {
      output += chunk.toString();
      const match = output.match(/HOME_PREVIEW_URL=(http:\/\/127\.0\.0\.1:\d+\/)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    preview.on('error', error => { clearTimeout(timer); reject(error); });
    preview.on('exit', code => { clearTimeout(timer); reject(Error('Preview exited: ' + code)); });
  });
  console.log('Production preview: ' + url);
  let measurementError;
  try {
    await run(process.execPath, ['scripts/measure-home.cjs'], {
      env: { ...process.env, HOME_PREVIEW_URL: url }
    });
  } catch (error) { measurementError = error; }
  await run(process.execPath, ['scripts/analyze-home-bundle.cjs']);
  if (measurementError) throw measurementError;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(cleanup);
