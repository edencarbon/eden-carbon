import type { UpdateInfo } from '../types'

export type Installer = { name: string; size: number; sha256: string }

export function installerFor(latest: UpdateInfo['latest']): Installer | undefined {
  const item = latest?.installer
  if (!latest || !item || typeof latest.version !== 'string' || latest.version.length > 47 ||
      !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(latest.version) ||
      latest.tag !== latest.version && latest.tag !== 'v' + latest.version ||
      item.name !== 'EDEN-Carbon-Setup-' + latest.version + '-x64.exe' ||
      !Number.isSafeInteger(item.size) || item.size < 1 ||
      typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(item.sha256)) return
  return { name: item.name, size: item.size, sha256: item.sha256 }
}

// Web Crypto reads a whole buffer. For larger packages, show the published
// fingerprint for an independent comparison without allocating that buffer.
export function canReadInstaller(installer: Installer) {
  return installer.size <= 128 * 1024 * 1024 && !!globalThis.crypto?.subtle?.digest
}

export type Comparison = 'match' | 'mismatch' | 'size' | 'extension' | 'unreadable' | 'unsupported' | 'cancelled'

export async function compareInstaller(
  file: Pick<File, 'name' | 'size' | 'arrayBuffer'>, expected: Installer, valid = () => true,
): Promise<Comparison> {
  if (!valid()) return 'cancelled'
  if (!/\.exe$/i.test(file.name)) return 'extension'
  if (file.size !== expected.size) return 'size'
  if (!canReadInstaller(expected)) return 'unsupported'
  try {
    const bytes = await file.arrayBuffer()
    if (!valid()) return 'cancelled'
    if (bytes.byteLength !== expected.size) return 'size'
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    if (!valid()) return 'cancelled'
    const digest = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
    return digest === expected.sha256 ? 'match' : 'mismatch'
  } catch {
    return valid() ? 'unreadable' : 'cancelled'
  }
}
