// @ts-expect-error I don't know how to properly get this to work
import { api as rawApi } from "/scripts/api.js"
// @ts-expect-error I don't know how to properly get this to work
import { app as rawApp } from "/scripts/app.js"
import {
  ComfyApi,
  ComfyApp,
  ExecutedWsMessage,
  LGraph,
  LGraphNode,
  NodeId,
  Subgraph,
  SubgraphNode,
} from "@comfyorg/comfyui-frontend-types"

export const app: ComfyApp = rawApp
export const api: ComfyApi = rawApi

export function walkGraph(
  graph: LGraph,
  callback: (node: LGraphNode | SubgraphNode, graph: LGraph) => void,
) {
  for (const node of graph.nodes ?? []) {
    callback(node, graph)
    if ("subgraph" in node && node.subgraph) {
      walkGraph(node.subgraph, callback)
    }
  }
}

type ToNodeIdInput = number | (string & { readonly __brand?: never })

export function toNodeId(value: ToNodeIdInput): NodeId {
  return String(value) as NodeId
}

export function parseNodeId(value: unknown): NodeId | null {
  if (typeof value === "number") {
    return Number.isInteger(value) ? toNodeId(value) : null
  }

  if (typeof value === "string") {
    return value.length > 0 ? toNodeId(value) : null
  }

  return null
}

type RuntimeGraphNode = Omit<LGraphNode, "isSubgraphNode"> &
  Partial<Pick<LGraphNode, "isSubgraphNode">>

function isSubgraphNode(node: RuntimeGraphNode): node is SubgraphNode {
  return node.isSubgraphNode?.call(node) ?? false
}

/**
 * Parses an execution ID into its component parts.
 *
 * @param executionId - The execution ID (e.g., "123:456:789" or "789")
 * @returns Array of node IDs in the path, or null if invalid
 */
export function parseExecutionId(executionId: string): string[] | null {
  if (!executionId || typeof executionId !== "string") return null
  return executionId.split(":").filter((part) => part.length > 0)
}

/**
 * Extracts the local node ID from an execution ID.
 *
 * @param executionId - The execution ID (e.g., "123:456:789" or "789")
 * @returns The local node ID or null if invalid
 */
export function getLocalNodeIdFromExecutionId(executionId: string): string | null {
  const parts = parseExecutionId(executionId)
  return parts ? parts[parts.length - 1] : null
}

/**
 * Extracts the subgraph path from an execution ID.
 *
 * @param executionId - The execution ID (e.g., "123:456:789" or "789")
 * @returns Array of subgraph node IDs (excluding the final node ID), or empty array
 */
export function getSubgraphPathFromExecutionId(executionId: string): string[] {
  const parts = parseExecutionId(executionId)
  return parts ? parts.slice(0, -1) : []
}

/**
 * Traverses a path of subgraphs to reach a target graph.
 *
 * @param startGraph - The graph to start from
 * @param path - Array of subgraph node IDs to traverse
 * @returns The target graph or null if path is invalid
 */
export function traverseSubgraphPath(
  startGraph: LGraph | Subgraph,
  path: string[],
): LGraph | Subgraph | null {
  let currentGraph: LGraph | Subgraph = startGraph

  for (const nodeId of path) {
    const localNodeId = parseNodeId(nodeId)
    if (!localNodeId) return null

    const node = currentGraph.getNodeById(localNodeId)
    if (!node || !isSubgraphNode(node)) return null
    currentGraph = node.subgraph
  }

  return currentGraph
}

/**
 * Get a node by its execution ID from anywhere in the graph hierarchy.
 * Execution IDs use hierarchical format like "123:456:789" for nested nodes.
 *
 * @param rootGraph - The root graph to search from
 * @param executionId - The execution ID (e.g., "123:456:789" or "789")
 * @returns The node if found, null otherwise
 */
export function getNodeByExecutionId(rootGraph: LGraph, executionId: string): LGraphNode | null {
  const localNodeId = getLocalNodeIdFromExecutionId(executionId)
  if (!localNodeId) return null

  const subgraphPath = getSubgraphPathFromExecutionId(executionId)

  // If no subgraph path, it's in the root graph
  const parsedLocalNodeId = parseNodeId(localNodeId)
  if (!parsedLocalNodeId) return null

  if (subgraphPath.length === 0) {
    return rootGraph.getNodeById(parsedLocalNodeId) || null
  }

  // Traverse to the target subgraph
  const targetGraph = traverseSubgraphPath(rootGraph, subgraphPath)
  if (!targetGraph) return null

  // Get the node from the target graph
  return targetGraph.getNodeById(parsedLocalNodeId) || null
}

export function buildImageUrls(
  outputs: ExecutedWsMessage["output"] | undefined,
): string[] | undefined {
  if (!outputs?.images?.length) return

  const rand = app.getRandParam()

  return outputs.images.map((image) => {
    const params = new URLSearchParams(image)
    return api.apiURL(`/view?${params}${rand}`)
  })
}
