function createWindowId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()

  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const WINDOW_ID = createWindowId()
export const FALLBACK_TELEPORT_ID = generateTeleportId()

export function getWebDir() {
  return `/extensions/${__EXTENSION_NAME__}`
}

export function generateTeleportId(existingIds?: string[]): string {
  let nextTeleportId = 1
  let letters = ""
  do {
    let value = nextTeleportId
    nextTeleportId += 1

    letters = ""
    do {
      value -= 1
      letters = String.fromCharCode(65 + (value % 26)) + letters
      value = Math.floor(value / 26)
    } while (value > 0)
  } while (existingIds?.includes(letters))
  return letters
}
