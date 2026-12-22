export type ConnectionStatus = "connecting" | "connected" | "disconnected"
export const MAX_HEADER_BYTES = 16 * 1024

export type TeleportMessage = {
  type: string
  header: Record<string, unknown>
  payload?: ArrayBuffer
}

export function decodeMessage(data: unknown): TeleportMessage {
  let header: unknown
  let payload: ArrayBuffer | undefined
  if (typeof data === "string") {
    header = JSON.parse(data)
  } else if (data instanceof ArrayBuffer) {
    if (data.byteLength < 4) throw new Error("Invalid Teleport frame")
    const headerLength = new DataView(data).getUint32(0)
    if (headerLength > MAX_HEADER_BYTES || headerLength + 4 > data.byteLength) {
      throw new Error("Invalid Teleport frame header")
    }
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLength)))
    payload = data.slice(headerLength + 4)
  } else {
    throw new Error("Unexpected Teleport message")
  }
  if (
    !header ||
    typeof header !== "object" ||
    Array.isArray(header) ||
    !("type" in header) ||
    typeof header.type !== "string"
  ) {
    throw new Error("Invalid Teleport message header")
  }
  return { type: header.type, header, payload }
}

export function websocketUrl(base: string, role: "host" | "client"): string {
  const url = new URL(`teleport/ws/${role}`, base)
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
  return url.toString()
}

export function connectWebSocket(
  url: string,
  handlers: {
    open?: (socket: WebSocket) => void
    message?: (event: MessageEvent) => void
    status?: (status: ConnectionStatus) => void
  },
) {
  let socket: WebSocket
  let stopped = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let wasConnected = false

  const connect = () => {
    handlers.status?.(wasConnected ? "disconnected" : "connecting")
    socket = new WebSocket(url)
    socket.binaryType = "arraybuffer"
    socket.onopen = () => {
      wasConnected = true
      handlers.open?.(socket)
      handlers.status?.("connected")
    }
    socket.onmessage = (event) => handlers.message?.(event)
    socket.onerror = (e) => console.warn("Teleport WebSocket connection error", e)
    socket.onclose = () => {
      if (stopped) return
      handlers.status?.("disconnected")
      retry = setTimeout(connect, 1000)
    }
  }
  connect()

  return {
    get socket() {
      return socket
    },
    close() {
      stopped = true
      clearTimeout(retry)
      socket.close()
    },
  }
}
