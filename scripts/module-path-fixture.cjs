const path = require('node:path')
const { buildSync } = require('esbuild')

const bundled = new Map()

// Source/esbuild fixtures do not run electron-vite's ?modulePath plugin.
// Keep their imported modules separate, just as the application build does.
function bundleModulePath(filename) {
  if (bundled.has(filename)) return bundled.get(filename)
  const outfile = path.resolve(__dirname, `../out/verification/module-path-${process.pid}`, `${path.basename(filename, '.ts')}.mjs`)
  buildSync({ entryPoints: [filename], outfile, bundle: true, platform: 'node', packages: 'external', format: 'esm', target: 'es2022' })
  bundled.set(filename, outfile)
  return outfile
}

function modulePathPlugin() {
  return { name: 'fixture-module-path', setup(build) {
    build.onResolve({ filter: /\?modulePath$/ }, args => ({
      path: path.resolve(args.resolveDir, args.path.slice(0, -'?modulePath'.length)), namespace: 'module-path',
    }))
    build.onLoad({ filter: /.*/, namespace: 'module-path' }, args => ({ contents: `export default ${JSON.stringify(bundleModulePath(args.path))}` }))
  } }
}

module.exports = { bundleModulePath, modulePathPlugin }
