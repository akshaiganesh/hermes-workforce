# Hermes Workforce

A private, chat-first app for a team of Hermes agents. They write to each other, work at the same time and on schedules, and ask you only before steps with consequences. Hermes does the orchestration; this shows it and passes on what you do.

> This branch is an experiment: [what it changes and how it did](docs/BOTS-EXPERIMENT.md). Not in use anywhere yet.

**Main Hermes** is your unrestricted assistant and leads. **Specialists** do one job each with few rights: Scout finds, Qualifier judges, Writer drafts, and you can make more with the **New agent** button.

| To | Read |
|---|---|
| Use and make agents | [Agents](docs/AGENTS.md) |
| Put the team into your own Hermes, go back, solve problems | [Installation](docs/INSTALLATION.md) |
| Run it on a server later | [Server](docs/VPS.md) |
| Know what is protected and what is not | [Security](docs/SECURITY.md) |
| Understand or change the code | [System design](docs/SYSTEM-DESIGN.md), [API guide](docs/API.md), [Testing](docs/TESTING.md) |
| Compare it with a commercial product | [Hermes Workforce and Grok Bot](docs/COMPARISON-GROK-BOT.md) |

Reports of earlier phases: [1](docs/PHASE-1-REPORT.md), [2A](docs/PHASE-2A-REPORT.md), [2B](docs/PHASE-2B-REPORT.md). They describe the state at that time.

**Needs Node 22 or later.** In each new terminal, run `nvm install` in this folder: it installs Node 22 the first time and switches that terminal to it. Your default version stays the same.

```bash
npm test             # the backend: unit tests and sandboxed Hermes (about 6 minutes)
npm run test:unit    # no Hermes needed
npm run test:proofs  # what this app relies on inside Hermes; run it after every Hermes update (4 minutes)
npm run test:guard   # the guard and the whole team, also when agents are fooled (heavy: run nothing else meanwhile)
npm run test:hermes  # real Hermes gateways, each in a sandbox with a fake model: free, and separate from your own Hermes
```

## Try it without your own Hermes
```bash
npm run lab   # the app with a throwaway Hermes, the whole team and a scripted model. Free. Ctrl+C deletes it
```
It opens at http://localhost:8891, beside your own app. It refuses to start if it would touch your real Hermes, data or ports.

## Web app
Three terminals, in this folder:
```bash
npm run dev:api   # the backend, allowing the web app's address
npm run dev:web   # the web app: open http://localhost:8791
npm run pair      # prints a one-time code to enter there
```
```bash
npm run test:web  # unit tests, then Chrome against the real backend and a sandboxed Hermes (about 10 minutes, heavy)
```
