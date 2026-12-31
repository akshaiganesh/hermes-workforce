# Hermes Workforce
Follow [docs/SYSTEM-DESIGN.md](docs/SYSTEM-DESIGN.md). Hermes is the only orchestrator. Tests never touch the real Hermes: use `HermesSandbox`.
All Hermes-specific code stays in `apps/server/src/hermes`, `translate.ts`, `conversations.ts`, `groups.ts`, `tasks.ts`, `goals.ts`, `memory.ts` and `agents.ts`. After a Hermes update run `npm run test:hermes`, then update `hermes/version.ts`.
The web app is `apps/web`. A feature folder may use `api`, `live`, `parts` and `ui`, never another feature; what several features show goes to `parts`. Colours and sizes come from `styles/tokens.css`. Its tests run the real backend: `npm run test:web`.
