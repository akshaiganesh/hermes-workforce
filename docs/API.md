# API guide

Every route, field and limit is in [openapi.json](openapi.json) (regenerate with `npm run openapi`). A complete client is in [examples/chat.ts](../apps/server/examples/chat.ts).

## Run it
```bash
npm install
npm start          # http://127.0.0.1:8790
npm run pair       # one-time code, valid for 10 minutes
```
| Setting | Default |
|---|---|
| `WORKFORCE_PORT` | 8790 |
| `WORKFORCE_DATA_DIR` | `~/.local/share/hermes-workforce` |
| `WORKFORCE_HERMES_BIN` | `~/.local/bin/hermes` |
| `WORKFORCE_ORIGINS` | none (comma-separated web addresses allowed to use the API) |
| `WORKFORCE_LOG_LEVEL` | info |

## Sign in
```bash
URL=http://127.0.0.1:8790
TOKEN=$(curl -s $URL/api/pair -H 'content-type: application/json' -d '{"code":"ABCD-2345","name":"Laptop"}' | jq -r .token)
curl -s $URL/api/agents -H "authorization: Bearer $TOKEN"
```
Browsers get the same token as a cookie that scripts cannot read. With the cookie, every change and the WebSocket must carry an allowed `Origin`.

## Common calls
```bash
A="authorization: Bearer $TOKEN"; J='content-type: application/json'
CHAT=$(curl -s $URL/api/agents/default/conversations -H "$A" -H "$J" -d "{\"requestId\":\"$(uuidgen)\"}" | jq -r .id)
curl -s $URL/api/agents/default/conversations/$CHAT/messages -H "$A" -H "$J" -d "{\"requestId\":\"$(uuidgen)\",\"text\":\"Hello\"}"
curl -s "$URL/api/agents/default/conversations/$CHAT/messages?limit=20" -H "$A"
curl -s -X POST $URL/api/agents/default/conversations/$CHAT/interrupt -H "$A"
curl -s $URL/api/decisions -H "$A"
curl -s $URL/api/decisions/DECISION_ID -H "$A" -H "$J" -d '{"choice":"once"}'
curl -s $URL/api/tasks -H "$A" -H "$J" -d "{\"requestId\":\"$(uuidgen)\",\"title\":\"Find three cafes\",\"assigneeId\":\"default\"}"
```
Sending a message or assigning a task runs a real agent and uses the model allowance.

## `requestId`
One per user action, reused on every retry. A repeat returns the first result. Never create a new one for a retry.

## Live events
Connect to `/api/events`, then send `{"type":"watch","agentId":"…","conversationId":"…"}`.

| Event | Do |
|---|---|
| `conversation.state` | Replace what is shown, then reload messages. Sent after `watch` and whenever events may have been missed |
| `conversation.event` | Apply in order: `turn.started`, `text`, `reasoning`, `tool.started`, `tool.finished`, `delegation.*`, `turn.finished`, `notice` |
| `decision.needed`, `decision.settled` | Show or remove an approval or question |
| `conversations.changed`, `groups.changed`, `tasks.changed` | Reload that list |
| `activity` | Add to the timeline |
| `status` | Show whether Hermes is connected |

Types are in [packages/protocol](../packages/protocol/src/index.ts). Close codes: 4401 device removed, 1013 too slow, 1001 server stopping.

## Errors
Always `{"error":{"code":"…","message":"…"}}`.

| Code | Meaning |
|---|---|
| `not_paired` 401 | Pair again |
| `hermes_unavailable` 503 | Hermes is down; the backend is reconnecting |
| `hermes_timeout` 504 | Outcome unknown; retry with the same `requestId` |
| `decision_closed` 410 | Already answered or expired |
| `hermes_refused` | Hermes said no; the message says why |
