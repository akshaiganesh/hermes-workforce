# Clusters

A private assistant you talk to, with a team of Bots behind it. It looks things up, makes files, works with the apps you connect and runs on schedules, and it asks you only before steps with consequences. Your own [Hermes](https://github.com/NousResearch/hermes-agent) does the work; this is the app you use it with.

It runs on one computer, for whoever uses that computer: it has no sign-in and answers nobody else, except your own phone if you set that up. How the team works, and how it was tested: [Agents that work like a team of bots](docs/BOTS-EXPERIMENT.md).

**Clusters** is your own assistant and leads. Inside Hermes, and in these documents, it is called Main Hermes. **Specialists** do one job each with few rights: Scout finds, Qualifier judges, Writer drafts, and you can make more with the **New Bot** button.

In a chat you can attach pictures and files, choose the model, talk instead of typing, and connect an app when an answer needs one. What the assistant does is told in plain words; the steps behind it open with a click.

| To | Read |
|---|---|
| Use and make agents | [Agents](docs/AGENTS.md) |
| Put the team into your own Hermes, go back, solve problems | [Installation](docs/INSTALLATION.md) |
| Open it on your phone | [Phone](docs/PHONE.md) |
| Run it on a server later | [Server](docs/VPS.md) |
| Know what is protected and what is not | [Security](docs/SECURITY.md) |
| Understand or change the code | [System design](docs/SYSTEM-DESIGN.md), [API guide](docs/API.md), [Testing](docs/TESTING.md) |
| Compare it with a commercial product | [Cluster and Grok Bot](docs/COMPARISON-GROK-BOT.md) |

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

## Use it with your own Hermes
```bash
npm run build:web && npm run app   # open http://localhost:8791
```
For goals, tasks and the team, put the guard in first: [Installation](docs/INSTALLATION.md). To have it run on its own, use [the service](deploy/cluster.service).

## Work on the web app
Two terminals, in this folder, with the app itself stopped:
```bash
npm run dev:api   # the backend, allowing the web app's address
npm run dev:web   # the web app: open http://localhost:8791
```
```bash
npm run test:web  # unit tests, then Chrome against the real backend and a sandboxed Hermes (about 10 minutes, heavy)
```
