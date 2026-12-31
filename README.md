# Hermes Workforce

A private, chat-first app for a team of Hermes agents. Hermes does all the orchestration; this shows it and passes on what you do.

- [API guide](docs/API.md) · [System design](docs/SYSTEM-DESIGN.md) · [Phase 1 report](docs/PHASE-1-REPORT.md) · [Phase 2A report](docs/PHASE-2A-REPORT.md)

**Needs Node 22 or later.** In each new terminal, run `nvm install` in this folder: it installs Node 22 the first time and switches that terminal to it. Your default version stays the same.

```bash
npm test             # everything (about a minute)
npm run test:unit    # no Hermes needed
npm run test:hermes  # real Hermes gateways, each in a sandbox with a fake model: free, and separate from your own Hermes
```

## Web app
Three terminals, in this folder:
```bash
npm run dev:api   # the backend, allowing the web app's address
npm run dev:web   # the web app: open http://localhost:8791
npm run pair      # prints a one-time code to enter there
```
```bash
npm run test:web  # unit tests, then Chrome against the real backend and a sandboxed Hermes (about a minute)
```
