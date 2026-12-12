import { FALLBACK_TELEPORT_ID, WINDOW_ID } from "../shared"
import { decodeImage } from "../utils/image"
import { type ConnectionStatus, connectWebSocket, websocketUrl } from "../utils/websocket"
import { atom, useAtomValue, useSetAtom } from "jotai"
import { useEffect } from "react"

export const imageUrlAtom = atom<string>("")
export const connectionStatusAtom = atom<ConnectionStatus>("connecting")

const params = new URLSearchParams(window.location.search)
export const teleportIdAtom = atom<string>(params.get("teleportId")?.trim() || FALLBACK_TELEPORT_ID)

function getServerBase() {
  return new URL(params.get("server") || "/", window.location.href).toString()
}

export function useConnectionLoop() {
  const teleportId = useAtomValue(teleportIdAtom)
  const setStatus = useSetAtom(connectionStatusAtom)
  const setImageUrl = useSetAtom(imageUrlAtom)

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
      status: setStatus,
      message(event) {
        try {
          const image = decodeImage(event.data, serverBase)
          if (typeof image === "string") replaceImage(image)
          else replaceImage(URL.createObjectURL(image), true)
        } catch (error) {
          console.error("Failed to process Teleport image:", error)
        }
      },
    })
    return () => {
      connection.close()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setImageUrl("")
    }
  }, [teleportId, setStatus, setImageUrl])
}
