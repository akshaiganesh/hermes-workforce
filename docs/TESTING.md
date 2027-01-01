# Testing

| Command | Proves | Takes | Needs |
|---|---|---|---|
| `npm run test:unit` | Rules, routes, agent changes, undoing | 1 minute | |
| `python3 -B -m unittest discover -s guard/tests` | The guard's rules, without Hermes | seconds | Hermes's Python packages |
| `npx vitest run --project browser` in `apps/server` | The browser sandbox, its two locks and sign-ins kept apart, with a real browser | 1 minute | bubblewrap, Chromium |
| `npm run test:proofs` | What this app relies on inside Hermes | 4 minutes | Hermes, bubblewrap |
| `npm run test:hermes` | Real Hermes gateways: chats, groups, tasks, recovery | 5 minutes | same |
| `npm run test:guard` | The guard inside a real Hermes: attacks, tampering, outages, whole goals, agents made in the app, messages between agents, routines | 12 minutes | same |
| `npm run test:web` | The web app in Chrome, with the real backend and a real Hermes | 10 minutes | same, and Chrome |
| `npm run lab` | Nothing by itself: a practice app to click through | | same |

Every Hermes in these tests is thrown away afterwards, runs in its own sandbox and has a **scripted model**. The tests never touch your own Hermes and cost nothing.

The times were measured on a laptop with the processor held back.

**Run one heavy suite at a time.** Together they can overheat a laptop, and then tests fail only because Hermes starts too slowly.

## What they do not prove
A scripted model does exactly what the test says. So the tests prove that a fooled agent is held back, not how often a real model is fooled. They also say nothing about the quality of plans and leads, cost or speed. Real Telegram, a real login and your other plugins are not part of them.
