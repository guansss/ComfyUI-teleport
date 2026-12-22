import { api } from "./comfy"
import { emitter } from "./events"
import { encodeImage } from "./utils/image"
import { connectWebSocket, websocketUrl } from "./utils/websocket"

type RegisteredClient = { clientId: string; teleportId: string }
type Image = string | Blob

const pendingImages = new Map<string, Image>()
let clients: RegisteredClient[] = []
let teleportIds: string[] | undefined

export function getServerBase(): string {
  return new URL(api.api_base, window.location.href).toString()
}

function emitClientsChanged() {
  emitter.dispatchEvent(new CustomEvent("clientsChanged", { detail: { clients } }))
}

function isRegisteredClient(value: unknown): value is RegisteredClient {
  if (!value || typeof value !== "object") return false
  return (
    "clientId" in value &&
    typeof value.clientId === "string" &&
    "teleportId" in value &&
    typeof value.teleportId === "string"
  )
}

function flushPending() {
  const socket = connection.socket
  if (socket.readyState !== WebSocket.OPEN) return
  for (const [teleportId, image] of pendingImages) {
    let message: string | Blob
    try {
      message = encodeImage(image, teleportId, getServerBase())
    } catch (error) {
      console.error("Invalid Teleport image:", error)
      pendingImages.delete(teleportId)
      continue
    }
    try {
      socket.send(message)
      pendingImages.delete(teleportId)
    } catch (error) {
      console.error("Failed to send Teleport image:", error)
      socket.close()
      break
    }
  }
}

function sendTeleportIds() {
  if (!teleportIds || connection.socket.readyState !== WebSocket.OPEN) return
  try {
    connection.socket.send(JSON.stringify({ type: "ids", ids: teleportIds }))
  } catch (error) {
    console.error("Failed to send Teleport IDs:", error)
    connection.socket.close()
  }
}

const connection = connectWebSocket(websocketUrl(getServerBase(), "host"), {
  open() {
    sendTeleportIds()
    flushPending()
  },
  status(status) {
    if (status !== "connected" && clients.length) {
      clients = []
      emitClientsChanged()
    }
  },
  message(event) {
    if (typeof event.data !== "string") {
      console.error("Unexpected Teleport host message")
      return
    }
    try {
      const message: unknown = JSON.parse(event.data)
      if (!message || typeof message !== "object" || !("type" in message)) {
        throw new Error("Invalid Teleport host message")
      }
      if (message.type === "error" && "message" in message) {
        console.error("Teleport server error:", message.message)
      } else if (message.type === "clients" && "clients" in message) {
        if (!Array.isArray(message.clients) || !message.clients.every(isRegisteredClient)) {
          throw new Error("Invalid Teleport client list")
        }
        clients = message.clients
        emitClientsChanged()
      } else {
        throw new Error("Unknown Teleport host message")
      }
    } catch (error) {
      console.error("Failed to process Teleport host message:", error)
    }
  },
})

export function getAvailableClients() {
  return clients
}

export function setAvailableTeleportIds(ids: string[]) {
  const next = [...new Set(ids)].sort()
  if (
    teleportIds &&
    next.length === teleportIds.length &&
    next.every((id, i) => id === teleportIds?.[i])
  ) {
    return
  }
  teleportIds = next
  sendTeleportIds()
}

export function pushImageToClient(image: Image, teleportId: string) {
  pendingImages.set(teleportId, image)
  flushPending()
}
