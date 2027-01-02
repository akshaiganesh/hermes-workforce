# Experiment: agents that work like a team of bots

For whoever decides whether this branch goes into use. Branch `test/grok-bot-architecture`, started from `0754feb`. Everything below ran in throwaway copies of Hermes with a scripted model, except for the one test with a real model under [Test results](#test-results), and never in the real one.

## What is different
| | Before | On this branch |
|---|---|---|
| Who gives out work | Main Hermes only, after you approve the plan | Any agent writes to any other; Main Hermes also makes tasks. Nobody waits for a plan |
| What asks you | Every plan | Only sending to people, forms, signing in, paying, deleting and similar steps outside |
| At the same time | One task | Three, one per agent |
| From asked to working | Up to 60 s | 7 to 10 s |
| Websites | Reading only | A browser for each specialist, in a sandbox of its own |
| On a schedule | No | Routines |
| Voice | No | Speak a message, have an answer read aloud, with the voice services Hermes is set up for |
| Start and stop | Stop ends tasks and groups | Stop also ends messages between agents, browsers and routines |

Kept as it was: the activity log, Stop, the guard, personal memory for Main Hermes only, and the older, stricter way with `WORKFORCE_PLANS=ask`.

## What comes from Hermes itself
| | |
|---|---|
| Messages between agents | Hermes's `message_agent` and its limit of four |
| Three at once, quick start | Hermes's task board: settings, and its "look now" call |
| Routines | Hermes's scheduler |
| Voice | Hermes's speech services. Live talking exists only in Hermes's own apps and is not rebuilt |
| Connected apps | Hermes's connectors, used by Main Hermes. What reaches other people waits for you in chats with the team |
| Mobile | This app in a phone's browser over Tailscale, or Hermes's own mobile app |

New here: the browsers, the rules for what waits, and the screens.

## Lighter browsers: Obscura
The address `obsidian-ai/obscura` does not exist. Tested was `h4ckf0r0day/obscura` 0.3.0 (Apache 2.0, very active, first published in April 2026).

Memory, in our sandbox:

| | Obscura | Headless Chromium | Full Chrome |
|---|---|---|---|
| Start | 0.15 s | 0.9 s | 0.8 s |
| Empty | 38 MB | 147 MB | 264 MB |
| Three at once, small React page | 94 MB | 300 MB | 671 MB |
| React documentation | 196 MB, 2.8 s of processor | 251 MB, 1.5 s | |
| Next.js documentation | 229 MB, 4.3 s | 278 MB, 0.9 s | |
| Wikipedia | 234 MB, 2.9 s | 240 MB | |
| vercel.com | 347 MB, 13.6 s | 276 MB, 1.9 s | |

| Needed | Obscura | Chromium |
|---|---|---|
| Opening pages, JavaScript, React, Next.js, clicking, typing, scrolling, pictures | Yes | Yes |
| Signing in, still signed in after a restart, three separate at once | Yes | Yes |
| Our page reader is out of the website's reach | **No** | Yes |
| Shows what a page is about to send | **No** | Yes |
| Holds back every kind of sending | **No** (`sendBeacon` gets through) | Yes |
| Downloads | No | Yes, switched off here |

**Decision: headless Chromium.** It already halves the memory of full Chrome. Obscura's gain nearly disappears on real websites, it needs more processor time, and without the three missing parts "ask before sending" could be fooled by a page. It can be chosen with `WORKFORCE_BROWSER=/path/to/obscura`; agents then only read. Worth another look when those three are fixed.

## How the browsers are walled off
| | |
|---|---|
| Files | No home folder, no Hermes folder, no other agent's cookies. Checked with a hostile program in the browser's place |
| Network | None of its own. Its only way out is a proxy that looks up each name itself and refuses this computer, the home network and cloud addresses |
| Programs | Cannot see or reach others; no Docker, no desktop |
| Memory | At most 1 GB each |
| Sign-ins | One folder per agent, which the agent itself cannot read. You sign in by taking the browser over |

These are Linux's own walls (`bubblewrap`), not a virtual machine: a flaw in the Linux kernel itself would get through.

## Test results
On commit `14cb7ff`, 2 January 2027. All passed.

| | Tests |
|---|---|
| Messages between agents, approvals, routines, attacks, outages, in a real Hermes | 53 |
| Chats, groups, tasks, recovery, in a real Hermes | 48 |
| What this app relies on inside Hermes | 26 |
| Browser sandbox, with a real browser | 17 |
| Backend rules | 334 |
| Guard rules | 98 |
| Web app, in Chrome | 84 |
| Web app, parts | 143 |

### One specialist on a real model, 2 January 2027
The writer ran on `openai/gpt-oss-120b` at Groq. Main and scout stayed scripted. [The test](../apps/server/test/real/one-bot.test.ts) keeps the key outside the sandbox and stops at a limit set beforehand.

| Step | Result | Tokens in / out | Model time | Cost |
|---|---|---|---|---|
| Main sends the writer a job, the writer does it, the result reaches Main | Works. All facts and both sums in the text are right | 4,116 / 625 | 1.3 s | $0.0018 |
| The user asks the writer to find something out from scout; it messages scout, gets the answer and passes it on | Works, in three requests | 12,885 / 352 | 2.3 s | $0.0045 |
| A board task: handed out by Main, started by itself, done, handed in, accepted, reported to Main | Works, in one request. Right again | 5,744 / 528 | 2.0 s | $0.0023 |

Five successful requests, $0.0086 in all at list price. The second and third step ran together in a later run, with a minute between requests to stay under Groq's 8,000 tokens a minute.

A board task did not fit that limit at first: one request was 8,654 tokens. Eight of its twelve board tools are ones that the guard always refuses to a specialist, so the guard now leaves their descriptions out. The first request is about a third smaller with every provider. What is refused has not changed.

This is one harmless task on one model. It says nothing yet about long tasks, work on the web or how often a model gets it wrong.

Not tested: Main or scout on a real model, several agents at once on a real model, real speech services (only with a stand-in), a phone, a real server.

## Weak spots
- Nobody reads a task before it starts. Personal facts that were reworded are not recognised.
- An address an agent opens can carry a few words to a website.
- What a page sends over a WebSocket cannot be held back; only the click before it is checked.
- Hermes counts the four messages over ten minutes. Agents that talk often may meet the limit early; a word from you resets it.
- A routine can start up to a minute late, because Hermes looks at its schedule once a minute.
- `hermes pause` does not hold back a task that this app asks Hermes to start at once. Stop in this app does.
- A real model has done three small jobs, each once. How reliable it is, and what longer work costs, is open.
- A model that has nothing to add answers `[SILENT]`. Hermes hides that in Telegram; this app has no such filter, so the word would stand in the chat (read in the code, not seen on screen).
- On Groq's small plan only one request of a board task fits into a minute, so a task with ten steps takes ten minutes.

## Before this goes into use
Nothing of this has been done; each step needs a yes.
1. Back up Hermes and this app's data folder.
2. Install `bubblewrap` and headless Chromium.
3. Replace the guard for Main Hermes and every agent, and add the lines of [the settings](../guard/settings/main.yaml) and of `profile.yaml`: see [Installation](INSTALLATION.md).
4. Restart the Hermes gateway. Telegram is silent for about a minute.
5. Start with one agent and a harmless task, then a form on a test page.

Going back: the old guard and settings from the backup, and the old version of this app.
