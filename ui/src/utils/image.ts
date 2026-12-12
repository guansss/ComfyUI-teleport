const MAX_IMAGE_BYTES = 128 * 1024 * 1024
const MAX_HEADER_BYTES = 16 * 1024

export function encodeImage(image: string | Blob, teleportId: string, serverBase: string) {
  if (typeof image === "string") {
    const url = new URL(image, serverBase)
    if (url.origin !== new URL(serverBase).origin) {
      throw new Error("Teleport image URL is not on the ComfyUI server")
    }
    const message = JSON.stringify({ type: "image", teleportId, url: url.pathname + url.search })
    if (new TextEncoder().encode(message).length > MAX_HEADER_BYTES) {
      throw new Error("Teleport image URL message is too large")
    }
    return message
  }
  if (image.size > MAX_IMAGE_BYTES) {
    throw new Error("Teleport image exceeds the 128 MiB limit")
  }
  const header = new TextEncoder().encode(
    JSON.stringify({ type: "image", teleportId, mime: image.type || "image/png" }),
  )
  if (header.length > MAX_HEADER_BYTES) throw new Error("Teleport image header is too large")
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, header.length)
  return new Blob([length, header, image])
}

export function decodeImage(data: unknown, serverBase: string): string | Blob {
  if (typeof data === "string") {
    const message: unknown = JSON.parse(data)
    if (!message || typeof message !== "object" || !("type" in message)) {
      throw new Error("Invalid Teleport message")
    }
    if (message.type === "error" && "message" in message) {
      throw new Error(String(message.message))
    }
    if (
      message.type !== "image" ||
      !("url" in message) ||
      typeof message.url !== "string" ||
      !message.url.startsWith("/") ||
      message.url.startsWith("//") ||
      message.url.includes("\\")
    ) {
      throw new Error("Invalid Teleport image URL")
    }
    return new URL(message.url, serverBase).toString()
  }
  if (data instanceof ArrayBuffer) {
    if (data.byteLength < 4) throw new Error("Invalid Teleport image frame")
    const headerLength = new DataView(data).getUint32(0)
    if (headerLength > MAX_HEADER_BYTES || headerLength + 4 > data.byteLength) {
      throw new Error("Invalid Teleport image frame header")
    }
    const header: unknown = JSON.parse(
      new TextDecoder().decode(new Uint8Array(data, 4, headerLength)),
    )
    if (
      !header ||
      typeof header !== "object" ||
      !("type" in header) ||
      header.type !== "image" ||
      !("mime" in header) ||
      typeof header.mime !== "string" ||
      !header.mime.startsWith("image/")
    ) {
      throw new Error("Invalid Teleport image frame header")
    }
    return new Blob([data.slice(headerLength + 4)], { type: header.mime })
  }
  throw new Error("Unexpected Teleport message")
}
