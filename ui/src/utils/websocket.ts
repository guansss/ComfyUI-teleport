export type ConnectionStatus = "connecting" | "connected" | "disconnected"

export function websocketUrl(base: string, role: "host" | "client"): string {
  const url = new URL(`api/teleport/ws/${role}`, base)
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
