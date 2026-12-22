import { afterEach, expect, it, vi } from "vitest"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it("dispatches ID lists and images separately and does not treat unknown messages as images", async () => {
  vi.stubGlobal("crypto", { randomUUID: () => "client" })
  vi.stubGlobal("window", { location: { search: "", href: "https://viewer.example/" } })
  const { dispatchClientMessage } = await import("../client/client-rpc")
  const handlers = { ids: vi.fn(), image: vi.fn() }
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

  dispatchClientMessage('{"type":"ids","ids":["A","B"]}', handlers)
  expect(handlers.ids).toHaveBeenCalledOnce()
  expect(handlers.ids.mock.calls[0][0].header.ids).toEqual(["A", "B"])
  expect(handlers.image).not.toHaveBeenCalled()

  dispatchClientMessage('{"type":"image","url":"/view"}', handlers)
  expect(handlers.image).toHaveBeenCalledOnce()

  const imageHeader = new TextEncoder().encode('{"type":"image","mime":"image/png"}')
  const imageFrame = new Uint8Array(4 + imageHeader.length + 1)
  new DataView(imageFrame.buffer).setUint32(0, imageHeader.length)
  imageFrame.set(imageHeader, 4)
  dispatchClientMessage(imageFrame.buffer, handlers)
  expect(handlers.image).toHaveBeenCalledTimes(2)
  expect(handlers.image.mock.calls[1][0].payload.byteLength).toBe(1)

  const header = new TextEncoder().encode('{"type":"future","mime":"application/octet-stream"}')
  const frame = new Uint8Array(4 + header.length + 1)
  new DataView(frame.buffer).setUint32(0, header.length)
  frame.set(header, 4)
  dispatchClientMessage(frame.buffer, handlers)
  expect(warn).toHaveBeenCalledOnce()
  expect(handlers.image).toHaveBeenCalledTimes(2)
  expect(() => dispatchClientMessage('{"type":"error","message":"bad"}', handlers)).toThrow("bad")
})

it("replaces the selected ID without losing other URL components or history state", async () => {
  const replaceState = vi.fn()
  const state = { existing: true }
  vi.stubGlobal("crypto", { randomUUID: () => "client" })
  vi.stubGlobal("window", {
    location: {
      href: "https://viewer.example/client?server=%2Fproxy%2F&teleportId=A&other=1#preview",
      search: "?server=%2Fproxy%2F&teleportId=A&other=1",
    },
    history: { state, replaceState },
  })

  const { replaceTeleportIdInUrl } = await import("../client/client-rpc")
  replaceTeleportIdInUrl("ID with spaces")
  expect(replaceState).toHaveBeenCalledOnce()
  const [historyState, title, url] = replaceState.mock.calls[0]
  expect(historyState).toBe(state)
  expect(title).toBe("")
  expect(url.searchParams.get("teleportId")).toBe("ID with spaces")
  expect(url.searchParams.get("server")).toBe("/proxy/")
  expect(url.searchParams.get("other")).toBe("1")
  expect(url.hash).toBe("#preview")
})
