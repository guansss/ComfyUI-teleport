import { FALLBACK_TELEPORT_ID, WINDOW_ID } from "../shared"
import { decodeImage } from "../utils/image"
import {
  type ConnectionStatus,
  type TeleportMessage,
  connectWebSocket,
  decodeMessage,
  websocketUrl,
} from "../utils/websocket"
import { atom, useAtomValue, useSetAtom } from "jotai"
import { useEffect } from "react"

export const imageUrlAtom = atom<string>("")
export const connectionStatusAtom = atom<ConnectionStatus>("connecting")
export const availableTeleportIdsAtom = atom<string[]>([])
export const teleportIdsStatusAtom = atom<"loading" | "ready" | "disconnected" | "error">("loading")

const params = new URLSearchParams(window.location.search)
export const teleportIdAtom = atom<string>(params.get("teleportId")?.trim() || FALLBACK_TELEPORT_ID)

export function getServerBase() {
  return new URL(params.get("server") || "/", window.location.href).toString()
}

export function replaceTeleportIdInUrl(id: string) {
  const url = new URL(window.location.href)
  url.searchParams.set("teleportId", id)
  window.history.replaceState(window.history.state, "", url)
}

function parseIds(value: unknown): string[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("ids" in value) ||
    !Array.isArray(value.ids) ||
    !value.ids.every((id: unknown) => typeof id === "string")
  ) {
    throw new Error("Invalid Teleport ID list")
  }
  return value.ids
}

export function dispatchClientMessage(
  data: unknown,
  handlers: { ids: (message: TeleportMessage) => void; image: (message: TeleportMessage) => void },
) {
  const message = decodeMessage(data)
  switch (message.type) {
    case "ids":
      handlers.ids(message)
      break
    case "image":
      handlers.image(message)
      break
    case "error":
      throw new Error(`Teleport server error: ${String(message.header.message)}`)
    default:
      console.warn("Unknown Teleport message type:", message.type)
  }
}

export function useConnectionLoop() {
  const teleportId = useAtomValue(teleportIdAtom)
  const setStatus = useSetAtom(connectionStatusAtom)
  const setImageUrl = useSetAtom(imageUrlAtom)
  const setIds = useSetAtom(availableTeleportIdsAtom)
  const setIdsStatus = useSetAtom(teleportIdsStatusAtom)

  useEffect(() => {
    let objectUrl: string | undefined
    const serverBase = getServerBase()
    const replaceImage = (url: string, isObjectUrl = false) => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      objectUrl = isObjectUrl ? url : undefined
      setImageUrl(url)
    }
    const connection = connectWebSocket(websocketUrl(serverBase, "client"), {
      open(socket) {
        replaceImage("")
        socket.send(JSON.stringify({ type: "register", clientId: WINDOW_ID, teleportId }))
      },
      status(status) {
        setStatus(status)
        setIdsStatus(status === "disconnected" ? "disconnected" : "loading")
      },
      message(event) {
        try {
          dispatchClientMessage(event.data, {
            ids(message) {
              try {
                if (message.payload !== undefined) throw new Error("Invalid Teleport ID message")
                setIds(parseIds(message.header))
                setIdsStatus("ready")
              } catch (error) {
                setIdsStatus("error")
                throw error
              }
            },
            image(message) {
              const image = decodeImage(message, serverBase)
              if (typeof image === "string") replaceImage(image)
              else replaceImage(URL.createObjectURL(image), true)
            },
          })
        } catch (error) {
          console.error("Failed to process Teleport message:", error)
        }
      },
    })
    return () => {
      connection.close()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setImageUrl("")
    }
  }, [teleportId, setStatus, setImageUrl, setIds, setIdsStatus])
}
