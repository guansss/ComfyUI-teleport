import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("../comfy", () => ({
  api: { api_base: `` },
}))

class MockWebSocket {
  static OPEN = 1
  static instances: MockWebSocket[] = []
  readyState = 0
  binaryType = ""
  onopen?: () => void
  onclose?: () => void
  onmessage?: (event: { data: unknown }) => void
  sent: (string | Blob)[] = []
  failNextSend = false

  constructor(public url: string) {
    MockWebSocket.instances.push(this)
  }

  send(value: string | Blob) {
    if (this.failNextSend) {
      this.failNextSend = false
      throw new Error("connection lost")
    }
    this.sent.push(value)
  }

  open() {
    this.readyState = 1
    this.onopen?.()
  }

  close() {
    this.readyState = 3
    this.onclose?.()
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  MockWebSocket.instances = []
  vi.stubGlobal("WebSocket", MockWebSocket)
  vi.stubGlobal("window", { location: { href: "https://server.example/proxy/" } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("keeps the newest pending image per ID and flushes it after reconnect", async () => {
  const { pushImageToClient } = await import("../host-rpc")
  const first = MockWebSocket.instances[0]
  expect(first.url).toBe("wss://server.example/proxy/teleport/ws/host")
  pushImageToClient("/proxy/view?old", "A")
  pushImageToClient("/proxy/view?new", "A")
  first.open()
  expect(first.sent).toEqual(['{"type":"image","teleportId":"A","url":"/proxy/view?new"}'])

  first.close()
  pushImageToClient("/proxy/view?newest", "A")
  vi.advanceTimersByTime(1000)
  const second = MockWebSocket.instances[1]
  second.open()
  expect(second.sent).toEqual(['{"type":"image","teleportId":"A","url":"/proxy/view?newest"}'])
})

it("retries an image when sending fails during a disconnect", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  const { pushImageToClient } = await import("../host-rpc")
  const first = MockWebSocket.instances[0]
  first.open()
  first.failNextSend = true
  pushImageToClient("/proxy/view?image", "A")
  expect(error).toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  const second = MockWebSocket.instances[1]
  second.open()
  expect(second.sent).toEqual(['{"type":"image","teleportId":"A","url":"/proxy/view?image"}'])
  error.mockRestore()
})

it("advertises deduplicated IDs and resends the latest snapshot on reconnect", async () => {
  const { setAvailableTeleportIds } = await import("../host-rpc")
  const first = MockWebSocket.instances[0]
  setAvailableTeleportIds(["B", "A", "A"])
  first.open()
  expect(first.sent).toEqual(['{"type":"ids","ids":["A","B"]}'])
  setAvailableTeleportIds(["A", "B"])
  expect(first.sent).toHaveLength(1)
  first.close()
  setAvailableTeleportIds(["C"])
  vi.advanceTimersByTime(1000)
  const second = MockWebSocket.instances[1]
  second.open()
  expect(second.sent).toEqual(['{"type":"ids","ids":["C"]}'])
})
