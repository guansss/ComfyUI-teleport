import { generateTranslations } from "./scripts/generate-translations.ts"
import react from "@vitejs/plugin-react"
import fs from "fs"
import path from "path"
import { parse as parseToml } from "toml"
import { defineConfig } from "vite"

interface RewriteComfyImportsOptions {
  isDev: boolean
}

function getExtensionNameFromPyproject(): string {
  const pyprojectPath = path.resolve(import.meta.dirname, "../pyproject.toml")

  try {
    const pyproject = fs.readFileSync(pyprojectPath, "utf8")
    const parsed = parseToml(pyproject) as { project?: { name?: unknown } }
    const projectName = parsed.project?.name
    if (typeof projectName === "string" && projectName.length > 0) {
      return projectName
    }
  } catch {
    // Fall back to a stable default if pyproject.toml cannot be read.
  }

  return "comfyui-teleport"
}

const extensionName = getExtensionNameFromPyproject()

// Plugin to correctly handle the ComfyUI scripts in development mode
const rewriteComfyImports = ({ isDev }: RewriteComfyImportsOptions) => {
  return {
    name: "rewrite-comfy-imports",
    resolveId(source: string) {
      if (!isDev) {
        return
      }
      if (source === "/scripts/app.js") {
        return "http://127.0.0.1:8188/scripts/app.js"
      }
      if (source === "/scripts/api.js") {
        return "http://127.0.0.1:8188/scripts/api.js"
      }
      return null
    },
  }
}

export default defineConfig(({ mode }) => ({
  base: "./", // prevent assets from being loaded from the root path
  define: {
    __DEV__: mode === "development" || process.argv.includes("--watch"),
    __EXTENSION_NAME__: JSON.stringify(extensionName),
  },
  plugins: [
    react(),
    rewriteComfyImports({ isDev: mode === "development" }),
    generateTranslations(),
  ],
  build: {
    emptyOutDir: true,
    minify: !process.argv.includes("--watch"),
    rollupOptions: {
      // Don't bundle ComfyUI scripts - they will be loaded from the ComfyUI server
      external: ["/scripts/app.js", "/scripts/api.js"],
      input: {
        main: path.resolve(import.meta.dirname, "src/main.tsx"),
        client: path.resolve(import.meta.dirname, "src/client/client.tsx"),
      },
      output: {
        // Output to the dist directory served by ComfyUI.
        dir: "../dist",
        // ComfyUI auto-loads .js files, so only the host entry should use that extension.
        entryFileNames: (chunk) => (chunk.name === "main" ? "[name].js" : "[name].mjs"),
        chunkFileNames: "[name]-[hash].mjs",
        assetFileNames: "[name][extname]",
        // Split React into a separate vendor chunk for better caching
        manualChunks(id) {
          if (id.includes("/node_modules/react/") || id.includes("/node_modules/react-dom/")) {
            return "vendor"
          }
        },
      },
    },
  },
}))
