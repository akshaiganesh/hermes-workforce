# System design: Hermes Workforce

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

**Hermes is the only orchestrator.** The backend never picks an agent, splits work or starts a worker. It passes on what the user does and shows what Hermes reports.

## Where things live
| Data | Owner |
|---|---|
| Conversations, groups, tasks, approvals, agents | Hermes |
| Paired devices (hashes only), approved tasks, workforce chats, security audit (90 days), timeline (90 days), retry keys (24 h), upload records, feed positions | SQLite |
| Running text, open decisions, who is watching | Memory, rebuilt from Hermes after a restart |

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
| `src/security/workforce.ts` | Releases tasks Main Hermes planned; stops work when health is lost |

The backend still never decides what work exists or who does it.

**Limits.** Main Hermes runs as the same Linux user and could remove the guard. That is noticed and stops workforce work, but it cannot be made impossible. A website can still mislead an agent; the guard limits what a misled agent can do. This is not full isolation.

## Critical flow: sending a message
1. The client creates one `requestId` and keeps it for every retry.
2. The backend passes it to Hermes as `input_id`. Hermes returns the original result for a repeat, so the message runs once.
3. Hermes numbers its events. The backend forwards them to every browser watching the conversation.
4. If the link drops, the backend reconnects, asks for events after the last number and forwards only unseen text. If Hermes no longer has them, browsers receive the full current state instead.

## Web app (`apps/web`)
React, Vite and TypeScript. The browser uses one address; in development Vite serves the pages and passes `/api` to the backend with the browser's own `Origin`, so the backend's checks stay in force. Sign-in is the backend's cookie, which scripts cannot read.

| State | Held by |
|---|---|
| Backend data | TanStack Query (`api/`) |
| The live link | `live/connection.ts`, which knows nothing about React |
| The conversation on screen | `live/conversation.ts`. The backend's full state replaces it, events only add to it |
| Where the user is | The address |

The link retries after 1, 2, 4 … 30 seconds. Whenever it opens, or Hermes returns, everything on screen loads again, because events may have been missed. A browser cannot see why a WebSocket was refused, so the app asks `/api/me` whether it is still paired. After the device slept, the link is replaced even if it looks alive.

Text from agents is untrusted (`ui/Markdown.tsx`): HTML is shown as text, pictures become links that load nothing, and only full web and mail addresses can be clicked.

## Failure plan
| What fails | What the user sees | How it recovers |
|---|---|---|
| Hermes stops | "Disconnected"; actions fail at once with `hermes_unavailable` | Reconnects with increasing waits, then refreshes every open conversation |
| Hermes is slow | `hermes_timeout` after 20 s | Retry with the same `requestId` |
| Backend restarts | The browser reconnects | Running replies and open approvals are read back from Hermes |
| Phone loses signal | Reconnects | Full state on `watch` |
| The guard is missing, changed, outdated or silent | "Paused", with the reason | Running specialists, groups and workforce chats are stopped. You start them again after the cause is fixed |
| Backend stops | Workforce work ends within 20 seconds | The guard's permission runs out by itself |
| Browser cannot keep up | Connection closed (1013) | Reconnects to current state |

## Not building yet
| Component | Trigger |
|---|---|
| PostgreSQL, tenant key on every table | A second user |
| Redis or a queue | A second server that must share browser connections |
| Object storage | Files must outlive the Hermes computer |

## Decisions
- **Own thin connection over Hermes's published channel code.** Hermes's full client refuses to choose an agent per conversation. Cost: we maintain about 200 lines.
- **`always` is never offered on an approval.** It would write a permanent rule into the Hermes configuration.
- **Titles are made unique before Hermes sees them.** Hermes treats a title as identity and would return the old conversation.
- **Task assignees are checked first.** Hermes accepts names that do not exist and then never runs the task.
