# System design: Clusters

The app shows Main Hermes under the name Clusters. In the code and here it is Main Hermes.

## Assumptions
One user, a few devices. Peak under 10 requests a second. Mostly reads and streaming. One Ubuntu computer, no infrastructure cost. A multi-user version is possible later and is not built.

## Current stage
One server process beside Hermes.

```
Browser or API client
   │ HTTPS + WebSocket (Tailscale, Phase 6)
   ▼
Backend, 127.0.0.1:8790 ── SQLite: devices, timeline, retry keys, upload records, feed positions
   │ WebSocket + HTTP, single-use tickets
   ▼
Hermes gateway ── agents, conversations, groups, task board, approvals
```

**Hermes does all the orchestration.** The backend never picks an agent or splits work. It lets tasks through once the guard has checked them, passes on what the user does and shows what Hermes reports. Agents may also write to each other without Main Hermes in between.

## Where things live
| Data | Owner |
|---|---|
| Conversations, groups, tasks, approvals, agents | Hermes |
| What agents remember about themselves and the user | Hermes's own memory files, one set per agent |
| History of checked work, shared knowledge | `knowledge.db`, written by the guard and by this app. Separate from the guard's records, so a reset of those does not erase it |
| The team and its permissions, one-time tickets, approval details, the guard's decisions | `guard.db`, inside the Hermes folder. This app keeps its own copy of the team and puts back a changed entry |
| Copies of Main Hermes's settings before each change, deleted agents | `workforce/` inside the Hermes folder |
| Approved tasks, workforce chats, approval history (90 days), security audit (90 days), timeline (90 days), retry keys (24 h), upload records, feed positions | SQLite |
| Scheduled work and its runs | Hermes's scheduler. This app keeps only which jobs were made here |
| Each specialist's cookies, sign-ins and pictures | `browsers/` in this app's data folder, one folder per agent, which no agent can read |
| Connected apps and their sign-ins, models, skills, the model of each chat | Hermes. This app keeps no login and no list of its own |
| Faces, pins, theme | The browser |
| Running text, open decisions, who is watching, which provider has no credit | Memory, rebuilt from Hermes after a restart or learned again |

Nothing in memory is the only copy, so two backends can run side by side (tested). They must share one data folder: approvals from a backend with another folder are treated as forged.

## Workforce safety
```
Backend ── checks files, settings and the running guard every 5 s ──▶ writes a 20-second permission
Guard (a plugin inside Hermes) ── refuses workforce work without it, limits tools, checks every hand-off
```
| Part | Job |
|---|---|
| `guard/workforce-guard` | Runs inside Hermes. Limits what a fooled agent can do |
| `guard/settings` | The exact Hermes settings it needs. The tests use these files |
| `src/security/files.ts` | Compares the installed guard with this project's copy |
| `src/security/records.ts` | The database shared with the guard; this app's own copy of approvals and the audit |
| `src/security/monitor.ts` | Decides "healthy". Every workforce action asks it first |
| `src/security/workforce.ts` | Lets tasks start; stops work when health is lost or the user says stop |
| `src/browser` | One sandboxed browser per specialist, and the rules for what waits for the user |
| `src/routines.ts` | Scheduled work, kept and run by Hermes |

The backend still never decides what work exists or who does it.

**Two checks for each tool call.** Hermes lets a call through when a plugin fails. So the first check writes a one-time ticket for exactly this call, and a second one just before the tool runs refuses without it. If Hermes's plugin system itself fails, both are lost.

**Main Hermes is the unrestricted leader; the specialists are the restricted workforce.** Main Hermes keeps every tool it has, in Telegram, in the terminal and in this app, also in the chat of a goal. Hermes's own approvals for dangerous commands stay in force. The guard checks only what belongs to the team:

| Where | Main Hermes | Specialists |
|---|---|---|
| Telegram, terminal, ordinary chats | All its tools. Team results are not shown there, and it cannot start or change team tasks there | Ordinary chat: the tools of its role, and writing to the team |
| Woken by another agent, a finished task or a routine | Looking things up, notes, tasks for the team. Everything else waits for the user | The tools of its role |
| Chat of a goal | All its tools, and it can plan tasks for the team | Not there |
| Task | Never: the board cannot start Main Hermes | Only the tools of its role |
| Group with a specialist | No tools for anyone, and no personal memory | No tools |
| Group without a specialist | All its tools | Not there |

A group counts as one with specialists when its members cannot be read.

**Agents of the user.** `src/team.ts` makes, changes and deletes agents with Hermes's own commands. An agent can be given websites, a to-do list, notes of its own and one kind of result. There is no way to give it anything else: the guard derives the allowed tools from its own list, not from the agent's settings. See [Agents](AGENTS.md).

**Messages between agents.** Each agent has one chat named "Bot Chat", where others reach it with Hermes's own `message_agent`. An answer goes back by itself. After four messages in one exchange Hermes refuses the next one; it counts for ten minutes, or until the user speaks there.

**What waits for the user** is decided by its consequence: sending to people, submitting forms, signing in, paying, deleting and similar steps outside. In a browser there are two locks: a look at the button before the click, and a hold on every request that carries something the agent wrote. No answer within four minutes counts as no.

**Tasks start by themselves** once the guard has recorded who made them. One that repeats personal memory waits. Once a task was stopped it never starts again without the user.

**Plans, the stricter way (`WORKFORCE_PLANS=ask`).** Tasks wait on the board until the user approves the plan of their goal: one fingerprint over the exact texts. A changed text needs approval again. A task that repeats personal memory, or comes from untrusted text, says so in the plan. Tasks the user writes count as approved.

**If the guard's records are damaged,** workforce work and groups stop. Main Hermes keeps its own tools; in this app it cannot save to memory until the file is replaced.

## Memory
| Layer | Read by | Changed by |
|---|---|---|
| Personal memory | Main Hermes, in Telegram and here | Main Hermes and the user. After reading results of other agents, only with approval of the exact text |
| Specialist notes | That specialist | The user, or the specialist after the user accepted the exact text |
| Specialist history (searches, pages, leads, decisions, drafts, outcomes) | That specialist | Recorded by the guard from results it has checked |
| Shared knowledge | The whole team | Main Hermes and the user. Specialists only propose |

No request of a specialist or a group contains personal memory; the guard checks each request for its entries. A reworded fact is not recognised, which is why a stricter mode exists in which the user reads each plan. Memory is never proof: a lead counts only if its page was opened in the same task. Entries older than 30 days are marked "check again".

**Limits.** Main Hermes runs as the same Linux user and could remove the guard. That is noticed and stops workforce work, but it cannot be made impossible. A website can still mislead an agent; the guard limits what a misled agent can do. This is not full isolation. In the chat of a goal, Main Hermes reads the team's results while it has a terminal. The results are marked as untrusted, but that is a request to the model, not a wall. What stands between a planted instruction and a command is Hermes's approval of dangerous commands.

## Critical flow: sending a message
1. The client creates one `requestId` and keeps it for every retry.
2. The backend passes it to Hermes as `input_id`. Hermes returns the original result for a repeat, so the message runs once.
3. Hermes numbers its events. The backend forwards them to every browser watching the conversation.
4. If the link drops, the backend reconnects, asks for events after the last number and forwards only unseen text. If Hermes no longer has them, browsers receive the full current state instead.

## What the user sees of the work
The default is a conversation. `parts/activity.ts` turns each tool call into a few plain words ("Searching the web for …"); `parts/Steps.tsx` holds the details behind a click. `translate.ts` removes what Hermes writes for the model only, such as places of attached files. What a file, a connection or a question needs from the user stands in the chat itself. An unknown tool is called "Working on your request", never by its technical name.

How the assistant speaks in this app is one entry in Hermes's own settings, `platform_hints.desktop`: [the text](../deploy/hermes-assistant.yaml).

**The team in ordinary chats.** Hermes offers `message_agent` only in the chat named "Bot Chat". Everywhere else the same entry tells the main Bot to look up its team with `hermes profile list` and to ask a Bot with `hermes -p NAME chat --in <its folder> -Q -q`. Ordinary chats are not made team chats for this, because those stop completely while the team is stopped and are written to the activity log. A question asked this way is a new short chat of that Bot each time: it does not remember the last one.

**Models.** A choice counts for one chat and goes through Hermes's `session.mutate`, which refuses it when the chat has changed meanwhile. Only models that Hermes lists are accepted.

**Apps.** Hermes runs the sign-in at the app itself. The browser gets only an `https` address to open, so no password passes through here.

**Files.** Hermes reads them and refuses what holds secrets. Only pictures, sound, video and PDF open in the page; a web page written by an agent is always a download.

## Web app (`apps/web`)
React, Vite and TypeScript. The browser uses one address; in development Vite serves the pages and passes `/api` to the backend with the browser's own `Origin`, so the backend's checks stay in force. Sign-in is the backend's cookie, which scripts cannot read.

| State | Held by |
|---|---|
| Backend data | TanStack Query (`api/`) |
| The live link | `live/connection.ts`, which knows nothing about React |
| The conversation on screen | `live/conversation.ts`. The backend's full state replaces it, events only add to it |
| Lists that changed | `live/refresh.ts` loads them again, at most every 0.4 seconds |
| Where the user is | The address |

Each folder in `features/` is one section of the app and never imports another one. What several sections show, such as an approval or a plan, is in `parts/`. `ui/` knows nothing about the workforce.

An approval, a plan and a memory proposal carry a fingerprint of what was on screen. The backend refuses an answer to anything else. The web app enforces nothing; it shows what the backend checked.

The link retries after 1, 2, 4 … 30 seconds. Whenever it opens, or Hermes returns, everything on screen loads again, because events may have been missed. After the device slept, the link is replaced even if it looks alive.

Text from agents is untrusted (`ui/Markdown.tsx`): HTML is shown as text, pictures become links that load nothing, and only full web and mail addresses can be clicked.

## Failure plan
| What fails | What the user sees | How it recovers |
|---|---|---|
| Hermes stops | "Disconnected"; actions fail at once with `hermes_unavailable` | Reconnects with increasing waits, then refreshes every open conversation |
| Hermes stops in the middle of an answer | That chat says so and takes no more messages. Nothing is repeated | Start a new chat. A task from that chat keeps its place on the board, but Main Hermes no longer reports there |
| Hermes is slow | `hermes_timeout` after 20 s | Retry with the same `requestId` |
| Backend restarts | The browser reconnects | Running replies and open approvals are read back from Hermes |
| Phone loses signal | Reconnects | Full state on `watch` |
| The guard is missing, changed, outdated or silent | "Team paused for safety", with the reason | Running specialists, groups and workforce chats are stopped. You start them again after the cause is fixed |
| The user presses Stop | "Team stopped by you", also after a restart. It also ends routine runs, answers to other agents and browsers | Only the user resumes, and only once no work is left running. Stopped tasks are started again one by one. Tasks that had not begun lose their approval and wait for a new one. A stop cut short by a crash is finished at the next start |
| An approval gets no answer | "Expired" | Hermes refuses the action. The user can ask again |
| A model has no credit, or its login ended | A sentence that says so, with the button to choose another model | The provider is listed last for an hour |
| A model's plan is too small for the request | The app asks before it switches to one known for it. Hermes may empty the chat | Choose another model, start a new chat |
| One task of a goal fails | The tasks after it keep waiting | Try again, edit it, or tell Main Hermes |
| The guard's records or the knowledge file are damaged | "Team paused for safety"; chats go on and Main Hermes keeps its tools | A new check, then work goes on |
| Backend stops | Workforce work ends within 20 seconds | The guard's permission runs out by itself |
| Browser cannot keep up | Connection closed (1013) | Reconnects to current state |

| Making an agent fails halfway | "Not created, and nothing was left behind", with the reason | Each step is undone. If the computer stops in between, the leftover has no rights, is shown as such and can be deleted |

## Not building yet
| Component | Trigger |
|---|---|
| PostgreSQL, tenant key on every table | A second user |
| Redis or a queue | A second server that must share browser connections |
| Lighter browsers (Obscura) for everything | It can hold back requests with their contents, and its memory gain also shows on real websites. See [the experiment](BOTS-EXPERIMENT.md) |
| A container per agent | Agents that run programs of their own |
| Object storage | Files must outlive the Hermes computer |

## Decisions
- **Own thin connection over Hermes's published channel code.** Hermes's full client refuses to choose an agent per conversation. Cost: we maintain about 200 lines.
- **An approval counts once.** "Always" would write a permanent rule into the Hermes configuration, and "for this chat" would allow actions nobody has seen.
- **Titles are made unique before Hermes sees them.** Hermes treats a title as identity and would return the old conversation.
- **Agents are made from an archive.** Hermes unpacks it aside and moves it in with one rename, so a running Hermes never sees half an agent. Then this app asks Hermes to look at once; otherwise it notices only within half a minute.
- **Task assignees are checked first.** Hermes accepts names that do not exist and then never runs the task.
