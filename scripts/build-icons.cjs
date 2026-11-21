// Run with Electron so all derived icons use the same native PNG resampler.
const fs = require('node:fs')
const path = require('node:path')
const { app, nativeImage } = require('electron')

const root = path.resolve(__dirname, '..')
const source = nativeImage.createFromPath(path.join(root, 'build/qings.png'))
if (source.isEmpty()) throw new Error('Qings icon source is missing or invalid')
const size = source.getSize()
if (size.width !== size.height || size.width < 256) throw new Error('Qings icon must be square and at least 256px')

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const header = Buffer.alloc(6 + 16 * sizes.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(sizes.length, 4)
const images = sizes.map(width => source.resize({ width, height: width, quality: 'best' }).toPNG())
let offset = header.length
for (const [index, width] of sizes.entries()) {
  const entry = 6 + 16 * index
  header[entry] = header[entry + 1] = width === 256 ? 0 : width
  header.writeUInt16LE(1, entry + 4)
  header.writeUInt16LE(32, entry + 6)
  header.writeUInt32LE(images[index].length, entry + 8)
  header.writeUInt32LE(offset, entry + 12)
  offset += images[index].length
}
fs.writeFileSync(path.join(root, 'build/qings.ico'), Buffer.concat([header, ...images]))
fs.writeFileSync(path.join(root, 'src/renderer/src/assets/qings-mark.png'), images[sizes.indexOf(128)])
console.log('Built Qings Windows icon (16–256px) and renderer mark (128px).')
app.exit(0)
