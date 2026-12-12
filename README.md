# ComfyUI Teleport

ComfyUI Teleport is a custom node extension that mirrors image previews into a separate browser window.

## Features

- Adds a `Teleport` node to ComfyUI workflows.
- Node input/output: `IMAGE -> IMAGE` (pass-through).
- Adds an `Open Teleport Window` button directly on the node.
- Streams the latest Teleport image to a dedicated viewer window.
- Uses the ComfyUI server's WebSocket connections to route images by Teleport ID.

## Installation

### Manual Installation

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/guansss/ComfyUI-teleport.git
cd ComfyUI-teleport/ui
npm install
npm run build
```

Restart ComfyUI after build completes.

## Usage

1. Add the `Teleport` node to your workflow.
2. Connect an image output into the Teleport node input.
3. Click `Open Teleport Window` on the node.
4. Run the workflow. The separate Teleport window updates with the latest image.

## Development

```bash
cd ui
npm install
npm run build
```

Notes:
- Use Node.js 24 for frontend development. Run `npm run test`, `npm run typecheck`,
  and `npm run lint` from `ui`, and run Python tests with `python -m unittest discover -s tests`
  in the project's virtual environment.
- Viewers connect to the ComfyUI server, not directly to a host tab. Matching viewers
  receive updates from any host connected to that server. The server keeps the latest
  image for up to 100 IDs and 64 MiB total until it restarts. Images over 64 MiB are
  forwarded live but not cached; images over 128 MiB are rejected.
- Viewer URLs carry the server address used by the host. For access from another device,
  open the host using an address reachable from that device; configure ComfyUI and any
  reverse proxy to permit the connection.
- `PublisherId` in `pyproject.toml` is intentionally kept as a placeholder until publishing.

## Project Structure

```text
ComfyUI-teleport/
├── __init__.py                 # ComfyUI node + static route registration
├── teleport_server.py          # WebSocket relay and image cache
├── pyproject.toml              # Comfy registry metadata
├── dist/                       # Built frontend assets (generated)
└── ui/
    ├── public/
    │   ├── client.html         # Viewer window shell
    │   └── locales/
    ├── src/
    │   ├── main.tsx            # Teleport node frontend hooks
    │   ├── host-rpc.ts         # Host-side RPC bridge
    │   ├── client/
    │   │   ├── client.tsx      # Teleport viewer app
    │   │   └── client-rpc.ts   # Client-side RPC handlers
    │   └── utils/
    │       ├── image.ts        # Image wire format
    │       └── websocket.ts    # Reconnecting WebSocket transport
```

## License

MIT
