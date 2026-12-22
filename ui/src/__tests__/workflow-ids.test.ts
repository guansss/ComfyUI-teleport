import { afterEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  registerExtension: vi.fn(),
  setAvailableTeleportIds: vi.fn(),
  graph: { nodes: [] as Array<unknown> },
}))

vi.mock("../comfy", () => ({
  api: { queuePrompt: vi.fn(), addEventListener: vi.fn() },
  app: {
    rootGraph: mocks.graph,
    isGraphReady: true,
    registerExtension: mocks.registerExtension,
  },
  walkGraph: (
    graph: { nodes: Array<{ subgraph?: typeof graph }> },
    callback: (node: unknown) => void,
  ) => {
    for (const node of graph.nodes) {
      callback(node)
      if (node.subgraph) {
        const walk = (child: typeof graph) => {
          for (const nested of child.nodes) {
            callback(nested)
            if (nested.subgraph) walk(nested.subgraph)
          }
        }
        walk(node.subgraph)
      }
    }
  },
}))

vi.mock("../host-rpc", () => ({
  getAvailableClients: () => [],
  getServerBase: () => "http://localhost/",
  pushImageToClient: vi.fn(),
  setAvailableTeleportIds: mocks.setAvailableTeleportIds,
}))

afterEach(() => {
  vi.useRealTimers()
  vi.resetModules()
  vi.clearAllMocks()
  mocks.graph.nodes = []
})

it("advertises nested IDs and refreshes when nodes or the active workflow change", async () => {
  vi.useFakeTimers()
  await import("../main")
  const extension = mocks.registerExtension.mock.calls[0][0]
  const node = Object.assign(Object.create({ comfyClass: "TeleportNext" }), {
    id: "1",
    widgets: [] as Array<{ name: string; value: string; callback?: (value: string) => void }>,
    addWidget(type: string, name: string, value: string, callback: (value: string) => void) {
      const widget = { name, value, callback }
      this.widgets.push(widget)
      return widget
    },
  })
  const group = { subgraph: { nodes: [node] } }
  mocks.graph.nodes = [group]
  extension.nodeCreated(node)
  vi.runAllTimers()
  expect(mocks.setAvailableTeleportIds).toHaveBeenLastCalledWith(["A"])

  const id = node.widgets.find((widget: { name: string }) => widget.name === "ID")
  id.value = "renamed"
  id.callback("renamed")
  vi.runAllTimers()
  expect(mocks.setAvailableTeleportIds).toHaveBeenLastCalledWith(["renamed"])

  mocks.graph.nodes = []
  node.onRemoved()
  vi.runAllTimers()
  expect(mocks.setAvailableTeleportIds).toHaveBeenLastCalledWith([])

  mocks.graph.nodes = [group]
  extension.afterLoadGraph()
  vi.runAllTimers()
  expect(mocks.setAvailableTeleportIds).toHaveBeenLastCalledWith(["renamed"])
})
