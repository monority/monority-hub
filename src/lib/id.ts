/**
 * Generates collision-free identifiers using Web Crypto UUID v4.
 * Safe in tight synchronous loops (bulk imports, GitHub syncs, checklist seeds).
 */
export function createUniqueId(prefix?: string): string {
  let uuid: string;
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    uuid = globalThis.crypto.randomUUID();
  } else if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } else {
    uuid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  return prefix ? `${prefix}-${uuid}` : uuid;
}
