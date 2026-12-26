// ZIP32, Stored. Only deterministic, numbered PNG names enter the archive.
// Crop work to a single frame buffer and let the browser back larger blobs.
const cap = 64 * 1024 * 1024
const table = Uint32Array.from({ length: 256 }, (_, i) => {
  let crc = i
  for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  return crc >>> 0
})
function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}
function headers(index: number, offset: number, bytes: Uint8Array) {
  const name = new TextEncoder().encode('frame-' + String(index).padStart(4, '0') + '.png')
  const crc = checksum(bytes)
  function header(central: boolean) {
    const record = new Uint8Array((central ? 46 : 30) + name.length)
    const view = new DataView(record.buffer)
    view.setUint32(0, central ? 0x02014b50 : 0x04034b50, true)
    const delta = central ? 2 : 0
    if (central) {
      view.setUint16(4, 20, true)
      view.setUint32(42, offset, true)
    }
    view.setUint16(4 + delta, 20, true)
    view.setUint16(12 + delta, 33, true) // 1980-01-01. Never embed system dates or names.
    view.setUint32(14 + delta, crc, true)
    view.setUint32(18 + delta, bytes.length, true)
    view.setUint32(22 + delta, bytes.length, true)
    view.setUint16(26 + delta, name.length, true)
    record.set(name, record.length - name.length)
    return record
  }
  return { local: header(false), central: header(true) }
}
export async function sequence(
  count: number,
  render: (fraction: number) => Promise<Blob>,
  progress: (percent: number) => void,
  signal: AbortSignal,
) {
  if (!Number.isInteger(count) || count < 1 || count > 600) throw Error('Render interrotto')
  const records: BlobPart[] = [],
    directory: BlobPart[] = []
  let offset = 0,
    centralSize = 0
  const aborted = () => {
    if (signal.aborted) throw Error('Render interrotto')
  }
  for (let frame = 1; frame <= count; frame++) {
    aborted()
    const blob = await render((frame - 1) / count)
    aborted()
    if (offset + centralSize + blob.size + 126 > cap) throw Error('Esportazione oltre 64 MB')
    const png = new Uint8Array(await blob.arrayBuffer())
    if (png.length < 33 || new DataView(png.buffer).getUint32(0) !== 0x89504e47)
      throw Error('Render interrotto')
    const { local, central } = headers(frame, offset, png)
    records.push(local, blob)
    directory.push(central)
    offset += local.length + blob.size
    centralSize += central.length
    progress(Math.floor((frame * 100) / count))
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
  aborted()
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, count, true)
  end.setUint16(10, count, true)
  end.setUint32(12, centralSize, true)
  end.setUint32(16, offset, true)
  const archive = new Blob([...records, ...directory, end], { type: 'application/zip' })
  if (archive.size > cap) throw Error('Esportazione oltre 64 MB')
  return new Uint8Array(await archive.arrayBuffer())
}
