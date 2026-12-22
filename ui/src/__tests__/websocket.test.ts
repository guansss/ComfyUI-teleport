import { decodeImage, encodeImage } from "../utils/image"
import { connectWebSocket, decodeMessage, websocketUrl } from "../utils/websocket"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

class MockWebSocket {
  static OPEN = 1
  static instances: MockWebSocket[] = []
  readyState = 0
  binaryType = ""
  onopen?: () => void
  onclose?: () => void
  onerror?: () => void
  onmessage?: (event: { data: unknown }) => void
  sent: (string | Blob)[] = []

  constructor(public url: string) {
    MockWebSocket.instances.push(this)
  }

  send(message: string | Blob) {
    this.sent.push(message)
  }

  open() {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.()
  }

  close() {
    this.readyState = 3
    this.onclose?.()
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal("WebSocket", MockWebSocket)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("WebSocket transport", () => {
  it("uses the server's secure origin and proxy path", () => {
    expect(websocketUrl("https://server.example/proxy/", "client")).toBe(
      "wss://server.example/proxy/teleport/ws/client",
    )
    expect(websocketUrl("http://server.example/", "host")).toBe(
      "ws://server.example/teleport/ws/host",
    )
  })

  it("registers on each connection, reports disconnects and stops reconnecting after cleanup", () => {
    const statuses: string[] = []
    const connection = connectWebSocket("ws://server/teleport/ws/client", {
      status: (status) => statuses.push(status),
      open: (socket) => socket.send("register"),
    })
    const first = MockWebSocket.instances[0]
    expect(statuses).toEqual(["connecting"])
    first.open()
    expect(first.sent).toEqual(["register"])
    first.close()
    expect(statuses).toEqual(["connecting", "connected", "disconnected"])
    vi.advanceTimersByTime(1000)
    const second = MockWebSocket.instances[1]
    second.open()
    expect(second.sent).toEqual(["register"])
    expect(statuses[statuses.length - 1]).toBe("connected")
    connection.close()
    vi.advanceTimersByTime(2000)
    expect(MockWebSocket.instances).toHaveLength(2)
  })
})

describe("image transport", () => {
  it("sends server-relative image URLs and resolves them against the viewer's server", () => {
    const message = encodeImage(
      "https://server.example/proxy/view?filename=a",
      "A",
      "https://server.example/proxy/",
    )
    expect(typeof message).toBe("string")
    expect(decodeImage(decodeMessage(message), "https://server.example/proxy/")).toBe(
      "https://server.example/proxy/view?filename=a",
    )
    expect(() =>
      encodeImage("https://elsewhere.example/a", "A", "https://server.example/"),
    ).toThrow()
    expect(() =>
      decodeImage(
        decodeMessage('{"type":"image","url":"/\\\\elsewhere.example/a"}'),
        "https://server.example/",
      ),
    ).toThrow()
  })

  it("transfers preview bytes instead of a host-local blob URL", async () => {
    const preview = new Blob(["preview"], { type: "image/jpeg" })
    const frame = encodeImage(preview, "A", "https://server.example/")
    expect(frame).toBeInstanceOf(Blob)
    const decoded = decodeImage(
      decodeMessage(await (frame as Blob).arrayBuffer()),
      "https://server.example/",
    )
    expect(decoded).toBeInstanceOf(Blob)
    expect((decoded as Blob).type).toBe("image/jpeg")
    expect(await (decoded as Blob).text()).toBe("preview")
  })
})
