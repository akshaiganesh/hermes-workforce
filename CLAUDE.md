# Cluster
Follow [docs/SYSTEM-DESIGN.md](docs/SYSTEM-DESIGN.md). Hermes does the orchestration. Steps with consequences outside wait for the user; ordinary work does not. Tests never touch the real Hermes: use `HermesSandbox`.
All Hermes-specific code stays in `apps/server/src/hermes`, `translate.ts`, `conversations.ts`, `groups.ts`, `tasks.ts`, `goals.ts`, `memory.ts`, `agents.ts`, `routines.ts` and `voice.ts`. Only `src/browser` knows about browsers. After a Hermes update run `npm run test:hermes`, then update `hermes/version.ts`.
The web app is `apps/web`. A feature folder may use `api`, `live`, `parts` and `ui`, never another feature; what several features show goes to `parts`. Colours and sizes come from `styles/tokens.css`. Its tests run the real backend: `npm run test:web`.
