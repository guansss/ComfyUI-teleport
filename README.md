# ComfyUI Teleport

ComfyUI Teleport sends image previews from a workflow to a separate browser window. It is useful for keeping the generation result visible while you adjust settings in a zoomed-in workflow, or for placing a live preview on another monitor or even another device.

The preview follows the selected node and updates as each workflow run progresses.

https://github.com/user-attachments/assets/ebf74280-5748-49bf-a43c-505dbfc31379

## Features

- Two Teleport nodes:
  - **Teleport Next** watches the node connected to its output.
  - **Teleport Previous** watches the node connected to its input.
- Optional `IMAGE` and `LATENT` pass-through inputs and outputs.
- A separate, live-updating viewer window for each Teleport ID.

## Installation

### ComfyUI Manager

Search for **ComfyUI Teleport** in ComfyUI Manager, then install it and restart ComfyUI.

### Comfy CLI

```bash
comfy node install teleport
```

### Manual installation

Stop ComfyUI, open a terminal in your ComfyUI `custom_nodes` directory, and run:

```bash
git clone https://github.com/guansss/ComfyUI-teleport.git
cd ComfyUI-teleport
```

Build the frontend from source. Node.js 24 is recommended:

```bash
cd ui
npm install
npm run build
cd ..
```

Start ComfyUI again. The **Teleport** nodes should appear in the Add Node menu.

## How to use

1. Add **Teleport Next** or **Teleport Previous** to the workflow.
2. Connect the node to the part of the workflow whose preview you want to show.
   - Use **Teleport Next** to watch the node that is connected to the Teleport node's output.
   - Use **Teleport Previous** to watch the node that provides the Teleport node's input.
3. Leave the Teleport node's `ID` as the generated value, or enter a custom name.
4. Click **Open Window** on the Teleport node.
5. Queue the workflow. The browser window updates whenever the watched node produces a preview.

The Teleport nodes pass data through without changing it. `Teleport Next` and `Teleport Previous` primarily decide which neighboring node supplies the preview.

### Node inputs and outputs

Each Teleport node has optional `IMAGE` and `LATENT` inputs and outputs, which pass the corresponding data through without modification.

Choosing which types of inputs and outputs doesn't matter. As long as the Teleport node is connected to a target node that has image previews, the Teleport node will be able to display them.

### Teleport IDs

Every Teleport node has an `ID` field. Nodes with the same ID all send to the same viewer windows, so you can open several windows for one preview or give each preview a separate ID.

The ID will appear in the viewer window's title.

Use the three-dot control in the viewer to see connection details and switch to an active Teleport ID. The list includes IDs from the active workflows of connected hosts, including nested subgraphs.

## Remote viewing

Viewer windows connect to the ComfyUI server over WebSocket. Open ComfyUI using a server address that is reachable from the device where you want to view the preview.

If you connect through a LAN address, hostname, VPN, or reverse proxy, make sure:

- ComfyUI can be accessed over LAN (by launching it with the `--listen` flag);
- the viewer device can reach the ComfyUI server;
- the server port or reverse proxy WebSocket route is accessible;
- the proxy forwards `/api/teleport/ws/host` and `/api/teleport/ws/client`; and
- the proxy does not block WebSocket upgrade requests.

ComfyUI Teleport caches the latest preview for up to 100 IDs and 64 MiB in total while the server is running. Reopening a viewer restores that cached preview when available. Cached entries are cleared when ComfyUI restarts. Live images larger than 128 MiB are rejected.

## Development

The frontend is a Vite + React application in `ui/`.

```bash
cd ui
npm install
npm run dev
npm run build
npm run test
npm run typecheck
npm run lint
```

Run frontend commands from `ui`. Use Node.js 24 for development.

Python tests use the repository virtual environment:

```bash
.venv/Scripts/python.exe -m unittest discover -s tests
```

Python type checking:

```bash
.venv/Scripts/pyrefly.exe check
```

## License

Released under [GPL-3.0 license](LICENSE).
