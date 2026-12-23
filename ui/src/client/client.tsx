import { I18NProvider } from "../i18n/I18NProvider"
import { allEssentials, languageAtom, languages, useTranslation } from "../i18n/i18n"
import {
  availableTeleportIdsAtom,
  connectionStatusAtom,
  imageUrlAtom,
  replaceTeleportIdInUrl,
  teleportIdAtom,
  teleportIdsStatusAtom,
  useConnectionLoop,
} from "./client-rpc"
import "./client.css"
import { useAtom, useAtomValue } from "jotai"
import { MoreVertical } from "lucide-react"
import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"

function mountClient() {
  const rootElement = document.getElementById("root")
  if (!rootElement) {
    return
  }
  rootElement.classList.add("dark")

  const root = createRoot(rootElement)
  root.render(
    <I18NProvider>
      <ClientApp />
    </I18NProvider>,
  )
}

function ClientApp() {
  const t = useTranslation()
  const [teleportId, setTeleportId] = useAtom(teleportIdAtom)
  const status = useAtomValue(connectionStatusAtom)
  const imageUrl = useAtomValue(imageUrlAtom)
  const [panelOpen, setPanelOpen] = useState(false)
  const ids = useAtomValue(availableTeleportIdsAtom)
  const idsStatus = useAtomValue(teleportIdsStatusAtom)
  const [language, setLanguage] = useAtom(languageAtom)

  useConnectionLoop()

  useEffect(() => {
    document.title = `Teleport - ${teleportId}`
  }, [teleportId])

  useEffect(() => {
    if (!panelOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanelOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [panelOpen])

  const selectId = (id: string) => {
    replaceTeleportIdInUrl(id)
    setTeleportId(id)
  }
  const statusText =
    status === "connected"
      ? t.app.connected
      : status === "connecting"
        ? t.app.connecting
        : t.app.disconnected

  return (
    <main className="h-full w-full bg-background">
      <section className="relative h-full w-full overflow-hidden">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Teleport stream"
            className="absolute inset-0 h-full w-full object-contain"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-900/95 to-zinc-800/85 px-6 text-center text-sm text-zinc-300">
            {t.app.waiting}
          </div>
        )}

        {status !== "connected" && (
          <div
            className={`pointer-events-none absolute left-4 top-4 rounded-full px-3 py-1.5 text-xs font-medium shadow-lg backdrop-blur ${
              status === "connecting"
                ? "bg-zinc-800/80 text-zinc-100"
                : "bg-amber-600/90 text-white"
            }`}
          >
            {status === "connecting" ? t.app.connecting : t.app.disconnected}
          </div>
        )}
        <button
          type="button"
          className="absolute right-4 top-4 rounded p-1 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
          aria-label={t.app.openControls}
          aria-expanded={panelOpen}
          aria-controls="teleport-controls"
          onClick={() => setPanelOpen((open) => !open)}
        >
          <MoreVertical aria-hidden="true" />
        </button>
        {panelOpen && (
          <aside
            id="teleport-controls"
            className="absolute right-4 top-14 flex w-72 max-w-[calc(100%-2rem)] flex-col gap-3 rounded-lg bg-card p-4 text-sm text-card-foreground shadow-lg"
            aria-label={t.app.controls}
          >
            <h2 className="text-base font-semibold">{t.app.controls}</h2>
            <p>
              <strong>{t.app.status}:</strong> {statusText}
            </p>
            <label htmlFor="language">
              <strong>{t.app.language}</strong>
            </label>
            <select
              id="language"
              className="w-full rounded border bg-background p-2 text-foreground"
              value={language}
              onChange={(event) => {
                const selectedLanguage = languages.find((item) => item === event.target.value)
                if (!selectedLanguage) throw new Error("Unsupported language")
                setLanguage(selectedLanguage)
              }}
            >
              {languages.map((item) => (
                <option key={item} value={item}>
                  {allEssentials[item].language}
                </option>
              ))}
            </select>
            <label htmlFor="teleport-id">
              <strong>{t.app.teleportId}</strong>
            </label>
            <select
              id="teleport-id"
              className="w-full rounded border bg-background p-2 text-foreground"
              value={teleportId}
              onChange={(event) => selectId(event.target.value)}
            >
              {!ids.includes(teleportId) && (
                <option value={teleportId}>
                  {teleportId}
                  {idsStatus === "ready" && ` (${t.app.unavailable})`}
                </option>
              )}
              {ids.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            {idsStatus === "loading" && <p role="status">{t.app.loadingIds}</p>}
            {idsStatus === "disconnected" && <p role="status">{t.app.idsDisconnected}</p>}
            {idsStatus === "error" && <p role="alert">{t.app.idsError}</p>}
            {idsStatus === "ready" && ids.length === 0 && <p role="status">{t.app.noIds}</p>}
          </aside>
        )}
      </section>
    </main>
  )
}

mountClient()
