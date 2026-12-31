import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const port = Number(process.env.WORKFORCE_WEB_PORT ?? 8791)
// The browser talks to one address, as it will in production. Its Host and Origin headers are passed on unchanged,
// so the backend must list this address in WORKFORCE_ORIGINS and its own checks stay in force.
const proxy = { '/api': { target: process.env.WORKFORCE_API_URL ?? 'http://127.0.0.1:8790', ws: true } }
const here = { host: '127.0.0.1', port, strictPort: true, proxy }

export default defineConfig({ plugins: [react()], server: here, preview: here, build: { target: 'es2023' } })
