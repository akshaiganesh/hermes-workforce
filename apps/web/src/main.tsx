import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router/dom'
import { createQueryClient } from './api/queries.ts'
import { startPrefs } from './parts/prefs.ts'
import { router } from './routes.tsx'
import './styles/tokens.css'
import './styles/base.css'

// A font for this computer only, if there is one. The folder is not in Git.
import.meta.glob('./styles/private/*.css', { eager: true })

startPrefs()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
