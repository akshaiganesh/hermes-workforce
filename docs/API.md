# API guide

Every route, field and limit is in [openapi.json](openapi.json) (regenerate with `npm run openapi`). A complete client is in [examples/chat.ts](../apps/server/examples/chat.ts).

## Run it
```bash
npm install
npm start          # http://127.0.0.1:8790
```
| Setting | Default |
|---|---|
| `WORKFORCE_PORT` | 8790 |
| `WORKFORCE_DATA_DIR` | `~/.local/share/cluster` |
| `WORKFORCE_HERMES_BIN` | `~/.local/bin/hermes` |
| `WORKFORCE_ORIGINS` | none (other addresses on this computer that may use the API, comma-separated) |
| `WORKFORCE_TAILNET_URL`, `WORKFORCE_TAILNET_USER` | none (see [phone](PHONE.md)) |
| `WORKFORCE_WEB_DIR` | none (the built web app, to serve it from here as well) |
| `WORKFORCE_LOG_LEVEL` | info |

## Who may call
Only programs on this computer, without a sign-in. Every change and the WebSocket must carry an allowed `Origin`, such as the address of the app itself. Calls from other websites are refused.

## Common calls
```bash
URL=http://127.0.0.1:8790; A="origin: $URL"; J='content-type: application/json'
CHAT=$(curl -s $URL/api/agents/default/conversations -H "$A" -H "$J" -d "{\"requestId\":\"$(uuidgen)\"}" | jq -r .id)
curl -s $URL/api/agents/default/conversations/$CHAT/messages -H "$A" -H "$J" -d "{\"requestId\":\"$(uuidgen)\",\"text\":\"Hello\"}"
curl -s "$URL/api/agents/default/conversations/$CHAT/messages?limit=20" -H "$A"
curl -s -X POST $URL/api/agents/default/conversations/$CHAT/interrupt -H "$A"
curl -s $URL/api/decisions -H "$A"
curl -s $URL/api/decisions/DECISION_ID -H "$A" -H "$J" -d '{"digest":"FROM_THE_DECISION","choice":"once"}'
curl -s $URL/api/tasks -H "$A" -H "$J" -d "{\"requestId\":\"$(uuidgen)\",\"title\":\"Find three cafes\",\"assigneeId\":\"scout\"}"
curl -s $URL/api/security -H "$A"
curl -s "$URL/api/security/audit?decision=block&limit=20" -H "$A"
```
Sending a message or assigning a task runs a real agent and uses the model allowance.

## Workforce safety
Groups, tasks and workforce chats work only while the guard inside Hermes is proven healthy. The backend checks this itself before each of these actions. Otherwise they return `guard_unhealthy`, and `GET /api/security` says why. Reading, stopping and denying always work. Ordinary chats are not affected.

- **Chats with Main Hermes** are ordinary ones with all its tools. `"workforce": true` when creating one makes it the chat of a goal: it keeps all its tools and can also plan tasks for the team.
- **Goals:** `POST /api/goals` gives Main Hermes a goal. The tasks it plans wait until `POST /api/goals/:id/approve`. `POST /api/tasks` starts at once, because you wrote the text yourself.
- **Tasks** can be given only to agents of the team that are switched on.
- **`resultChecked`** on a task is `false` when the guard did not accept its result. Do not rely on that result.
- **Until the guard is installed in your Hermes, all of these are refused.** That is intended.

- **Stop everything:** `POST /api/workforce/stop`. It holds after a restart, until `POST /api/workforce/resume`.

## `digest`
An approval, a plan, a memory proposal and a task (to start or edit it) each carry a `digest` of their exact content. Send it back with your answer. If the content is different by then, nothing happens and you get `decision_changed`, `plan_changed`, `memory_changed` or `task_changed`: load it again and look at it.

## Memory
`GET /api/memories` lists whose memories there are: each agent, and `shared` for the whole team. `GET /api/memories/scout?search=clinic` reads one, `PATCH` and `DELETE` correct and remove an entry. What agents want to keep is in `GET /api/memory-proposals`; nothing there counts before you accept it.

## `requestId`
One per user action, reused on every retry. A repeat returns the first result. Never create a new one for a retry.

## Agents
`GET /api/agents/options` says what an agent can be given and which models there are. `POST /api/agents` makes one, `GET /api/agents/:id/setup` shows its settings and permissions, `PATCH` changes them (send the `digest` from the setup), `POST /api/agents/:id/enabled` switches it, `DELETE` removes it and keeps a copy. A field that is not in the form is refused, not ignored. More in [Agents](AGENTS.md).

## Working by themselves
| | |
|---|---|
| `POST /api/agents/:id/bot-chat` | The one chat in which other agents write to this agent |
| `GET`, `POST /api/routines`, `PATCH`, `DELETE /api/routines/:id` | Work on a schedule: five cron fields or words such as `every 2h`. Also `/pause`, `/resume`, `/run` and `/runs` |
| `GET /api/browsers` | What each specialist's browser shows. `POST` `take`, `give-back` and `close`, and `input` while it is yours. `DELETE` forgets its sign-ins |
| `POST /api/voice/transcribe`, `POST /api/voice/speak` | Sound to words and words to sound, with Hermes's own services |

## Models, apps, skills and files
| | |
|---|---|
| `GET /api/models?agentId=…` | The providers and models Hermes is set up for. `available: false`: not in the plan. `noCredit`: the provider asked for payment within the last hour |
| `POST …/conversations/:id/model` | Changes the model of one chat, never the usual one. An answer with `confirm` changed nothing yet: show the text and send the same again with `confirmed: true`. `later: true`: it counts from the next answer |
| `POST …/conversations/:id/copy` | A new chat with the same history |
| `GET /api/apps`, `POST /api/apps/:id/connect`, `GET /api/apps/connecting/:id`, `DELETE /api/apps/accounts/:id` | Apps such as a mailbox or a calendar. Connecting gives an address where the user signs in, at the app itself. Ask for its progress until it is no longer `waiting` |
| `POST …/conversations/:id/connect` | Answers an agent that asked for an app in the middle of its work |
| `GET`, `POST /api/tool-servers`, `PATCH`, `DELETE /api/tool-servers/:name` | Connections added by their address |
| `GET /api/agents/:id/skills`, `PATCH …/skills/:name` | What an agent has learned to do, on or off |
| `GET /api/files?path=…` | A file an agent made. Pictures, sound, video and PDF are shown, everything else is downloaded |
| `GET`, `PATCH /api/settings` | When Hermes asks first, and which messengers it is linked to |

Steps with consequences outside arrive as ordinary decisions and count as refused after four minutes.

## Live events
Connect to `/api/events`, then send `{"type":"watch","agentId":"…","conversationId":"…"}`.

| Event | Do |
|---|---|
| `conversation.state` | Replace what is shown, then reload messages. Sent after `watch` and whenever events may have been missed |
| `conversation.event` | Apply in order: `turn.started`, `text`, `reasoning`, `tool.started`, `tool.finished`, `delegation.*`, `queue`, `turn.finished`, `notice` |
| `decision.needed`, `decision.settled` | Show or remove an approval or question |
| `conversations.changed`, `groups.changed`, `tasks.changed`, `memory.changed`, `browsers.changed`, `routines.changed` | Reload that list. Goals change with tasks |
| `agents.changed` | Replace the agents and what each is doing |
| `activity` | Add to the timeline |
| `status` | Show whether Hermes is connected |
| `security` | Show whether the workforce can run, and why not |

Types are in [packages/protocol](../packages/protocol/src/index.ts). Close codes: 1013 too slow, 1001 server stopping.

## Errors
Always `{"error":{"code":"…","message":"…"}}`.

| Code | Meaning |
|---|---|
| `hermes_unavailable` 503 | Hermes is down; the backend is reconnecting |
| `hermes_timeout` 504 | Outcome unknown; retry with the same `requestId` |
| `decision_closed` 410 | Already answered or expired |
| `decision_changed`, `plan_changed`, `memory_changed`, `task_changed` 409 | Not what you were shown. Load it again |
| `plan_not_approved` 409 | This task is part of a plan. Approve the plan |
| `guard_unhealthy` 503 | The workforce is paused; the message says why |
| `agent_exists`, `agent_changed`, `agent_busy`, `agent_has_tasks`, `agent_in_group` 409 | The agent cannot be made, changed or deleted now; the message says what to do |
| `permissions_fixed`, `not_deletable`, `not_editable` 409 | Main Hermes and the first three specialists are protected |
| `model_login_private` 409 | The login of this model is written in Main Hermes's own settings. It is not copied into other agents |
| `hermes_failed` 502 | A command of Hermes failed; the message says which step |
| `agent_not_guarded` 409 | That agent is not covered by the guard, so it cannot take part |
| `chat_cut_off` 409 | Hermes stopped in the middle of an answer there; start a new chat |
| `still_running` 409 | Work could not be ended yet, so nothing was resumed. Try again |
| `chat_closed` 409 | The guard's records were reset; start a new workforce chat |
| `hermes_refused` | Hermes said no; the message says why |
