const fs = require('fs')
const path = require('node:path')
const { transformSync } = require('esbuild')
const { bundleModulePath } = require('./module-path-fixture.cjs')

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8').replace(/import (\w+) from '([^']+\?modulePath)'/g, (_match, name, specifier) =>
    `const ${name} = ${JSON.stringify(bundleModulePath(path.resolve(path.dirname(filename), specifier.slice(0, -'?modulePath'.length))))}`)
  const compiled = transformSync(source, {
    loader: 'ts',
    format: 'cjs',
    target: 'es2022',
    sourcefile: filename,
    sourcemap: 'inline',
  }).code
  module._compile(compiled, filename)
}
