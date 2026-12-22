import { MAX_HEADER_BYTES, type TeleportMessage } from "./websocket"

const MAX_IMAGE_BYTES = 128 * 1024 * 1024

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

export function decodeImage(message: TeleportMessage, serverBase: string): string | Blob {
  if (message.type !== "image") throw new Error("Invalid Teleport image message")
  if (message.payload === undefined) {
    const header = message.header
    if (
      typeof header.url !== "string" ||
      !header.url.startsWith("/") ||
      header.url.startsWith("//") ||
      header.url.includes("\\")
    ) {
      throw new Error("Invalid Teleport image URL")
    }
    return new URL(header.url, serverBase).toString()
  }
  const mime = message.header.mime
  if (typeof mime !== "string" || !mime.startsWith("image/")) {
    throw new Error("Invalid Teleport image frame header")
  }
  return new Blob([message.payload], { type: mime })
}
