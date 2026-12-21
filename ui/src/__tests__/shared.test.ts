import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("window ID", () => {
  it("uses the native UUID generator when available", async () => {
    const randomUUID = vi.fn(() => "native-uuid")
    vi.stubGlobal("crypto", { randomUUID })

    const { WINDOW_ID } = await import("../shared")
    expect(WINDOW_ID).toBe("native-uuid")
    expect(randomUUID).toHaveBeenCalledOnce()
  })

  it("generates a version 4 UUID from random bytes when randomUUID is unavailable", async () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.fill(0xff)
      return bytes
    })
    vi.stubGlobal("crypto", { getRandomValues })

    const { WINDOW_ID } = await import("../shared")
    expect(WINDOW_ID).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff")
    expect(getRandomValues).toHaveBeenCalledOnce()
  })
})
