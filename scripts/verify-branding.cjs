const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const yaml = require('yaml')
const { imageSize } = require('image-size')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file))
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const config = yaml.parse(read('electron-builder.yml').toString())
assert.ok(pkg.name)
assert.match(pkg.appVersion, /^\d+\.\d+\.\d+$/)
assert.equal(lock.name, pkg.name)
assert.equal(lock.packages[''].name, pkg.name)
assert.equal(pkg.version, undefined)
assert.equal(lock.version, undefined)
assert.equal(lock.packages[''].version, undefined)
assert(config.extraResources.some(item => item.from === config.icon && item.to === config.icon))

for (const [file, minimumSize] of [[config.icon, 256], ['src/renderer/src/assets/qings-mark.png', 128]]) {
  const bytes = read(file)
  const dimensions = imageSize(bytes)
  assert.equal(dimensions.width, dimensions.height)
  assert(dimensions.width >= minimumSize)
  assert.equal(bytes[25], 6, `${file} must preserve RGBA transparency`)
}
const ico = read(config.win.icon)
assert.equal(ico.readUInt16LE(0), 0)
assert.equal(ico.readUInt16LE(2), 1)
assert.ok(ico.readUInt16LE(4) > 0)
const sizes = []
for (let index = 0; index < ico.readUInt16LE(4); index++) {
  const entry = 6 + 16 * index
  const width = ico[entry] || 256
  assert.equal(ico[entry + 1] || 256, width)
  const length = ico.readUInt32LE(entry + 8)
  const offset = ico.readUInt32LE(entry + 12)
  assert(offset + length <= ico.length)
  assert.equal(imageSize(ico.subarray(offset, offset + length)).width, width)
  sizes.push(width)
}
assert.equal(new Set(sizes).size, sizes.length, 'ICO sizes must be unique')
assert.ok(sizes.includes(256), 'Windows icon must contain a high-resolution entry')
console.log('Verified package metadata consistency, configured packaging icons and valid transparent image assets.')
