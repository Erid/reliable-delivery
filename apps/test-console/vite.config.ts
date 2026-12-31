import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const serverUrl = process.env.SERVER_URL ?? "http://localhost:3000"
const guestUrl = process.env.GUEST_URL ?? "http://localhost:4000"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    // The page only talks to its own address, so the server and the device need no CORS settings.
    proxy: {
      "/api": { target: serverUrl, rewrite: (path) => path.replace("/api", "") },
      "/device": { target: guestUrl, rewrite: (path) => path.replace("/device", "") },
    },
  },
})
