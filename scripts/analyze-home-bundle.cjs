// Recompile the same production configuration in memory for module attribution.
// Reported module sizes are webpack source sizes, before minification/gzip.
process.env.NODE_ENV = 'production';
process.env.BABEL_ENV = 'production';
process.env.GENERATE_SOURCEMAP = 'false';
const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const { createFsFromVolume, Volume } = require('memfs');
const config = require('react-scripts/config/webpack.config')('production');
const compiler = webpack(config);
const memory = createFsFromVolume(new Volume());
memory.join = path.join.bind(path);
compiler.outputFileSystem = memory;
compiler.run((error, stats) => {
  if (error || stats.hasErrors()) {
    console.error(error || stats.toString({ all: false, errors: true }));
    process.exitCode = 1;
    return compiler.close(() => {});
  }
  const compilation = stats.compilation;
  const modules = new Map();
  const visited = new Set();
  function visit(module) {
    if (visited.has(module)) return;
    visited.add(module);
    const nested = module.modules && Array.from(module.modules);
    if (nested?.length) { nested.forEach(visit); return; }
    const name = module.resource || module.identifier();
    const bytes = module.size();
    if (bytes) modules.set(name, { name: name.replaceAll('\\', '/'), bytes });
  }
  for (const chunk of compilation.chunks) {
    if (!chunk.canBeInitial()) continue;
    for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) visit(module);
  }
  const packages = new Map();
  for (const module of modules.values()) {
    const name = module.name.replaceAll('\\', '/');
    const match = name.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
    const group = match ? match[1] : 'Application / webpack';
    packages.set(group, (packages.get(group) || 0) + module.bytes);
  }
  const report = {
    note: 'Webpack module source bytes, not compressed bytes. Initial entry chunks only.',
    packages: [...packages].map(([name, bytes]) => ({ name, bytes })).sort((a,b) => b.bytes-a.bytes),
    modules: [...modules.values()].sort((a,b) => b.bytes-a.bytes).slice(0, 40)
  };
  if (!report.modules.length) { console.error('No initial modules found'); process.exitCode = 1; return compiler.close(() => {}); }
  const out = path.resolve('home-performance');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'bundle-analysis.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.packages.slice(0, 15), null, 2));
  compiler.close(() => {});
});
