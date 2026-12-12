export const WINDOW_ID = crypto.randomUUID()
export const FALLBACK_TELEPORT_ID = ""

export function getWebDir() {
  return `/extensions/${__EXTENSION_NAME__}`
}
