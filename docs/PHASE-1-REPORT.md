# Phase 1 report: backend

Status: complete. Every acceptance criterion is met by automated tests. Phase 2 has not started.

## What was built
A private backend beside Hermes: 31 API operations, one live WebSocket, device pairing, an activity timeline, a command that prints pairing codes, and an example client. No frontend is needed to use or test it.

## Acceptance criteria
| Criterion | Met | Proof |
|---|---|---|
| Connect to Hermes | Yes | `connection`, `process` tests; read-only check on the real gateway |
| Discover agents | Yes | `chat` tests; real gateway lists `default` |
| Create and open conversations | Yes | `chat` |
| Send messages, exactly once | Yes | `chat`: four simultaneous sends and a later repeat ran once |
| Streaming replies | Yes | `chat` |
| Interrupt | Yes | `chat` |
| Groups | Yes | `groups` |
| Tasks and delegation | Yes | `tasks`: create, assign, stop, restart, result, helper, board task from a chat |
| Approvals: exact action, answered once, expiry | Yes | `decisions` |
| Recovery: Hermes killed, link dropped, backend restarted | Yes | `recovery`, `chat`, `decisions` |
| Unsupported items written down | Yes | Below |

## Tests
90 pass: 45 unit tests (3 s) and 45 against real Hermes gateways in sandboxes with a fake model (about a minute). Type check clean. `npm audit`: 0 vulnerabilities.
The Hermes tests cover 7 files that run at the same time.

## Files
All new, in `/home/akshai/hermes-workforce`. Nothing outside it was changed.
| Path | Content |
|---|---|
| `apps/server/src` | The backend |
| `apps/server/test` | Tests, sandbox, fake model |
| `apps/server/examples/chat.ts` | Example client |
| `packages/protocol` | API types shared with the future web app |
| `packages/hermes-client` | Hermes's own connection code, copied unmodified (MIT) |
| `docs` | API guide, OpenAPI file, system design, this report |

## Problems found and solved
- Hermes returns the *existing* conversation when a new one has the same title. Two chats with one name would have merged. Titles are now made unique first.
- Hermes merges text when replaying missed events. Recovery works by text position, so nothing is lost or repeated.
- Hermes accepts tasks for agents that do not exist and never runs them. The backend refuses them.
- Hermes does not announce approvals inside groups. The backend checks while a group is working.
- A refused WebSocket request kept its socket open and delayed shutdown. Fixed.

## Not supported by Hermes, and what we do
| Missing | Fallback |
|---|---|
| Background task workers cannot ask for approval | Hermes refuses the action. Do risky work from a chat |
| Live text from background workers | Status, history and result only |
| One activity feed for everything | Our timeline covers conversations used here, groups and the task board. Work started in Telegram, cron or the terminal is not in it, except task board changes |
| Permanent "always allow" | Hermes has it; we leave it out because it changes the Hermes configuration |
| Pausing one agent | Only everything at once, which also pauses Telegram and scheduled jobs. Phase 4 |

## Known limitations
- Real model replies through this app are untested. Only the fake model was used.
- Opening a Telegram conversation here attaches to it. Its effect on Telegram is untested.
- The timeline starts at first launch. Older history is not imported.
- The task list is read whole from Hermes, then cut to size. Fine for hundreds of tasks.
- No load test and no independent security review yet (Phase 5).

## Security
- Listens on this computer only. Every route except health and pairing needs a paired device; a test checks every documented route.
- Codes work once, last 10 minutes, and are cancelled after five wrong guesses. Only hashes of codes and tokens are stored. Removing a device closes its connection at once.
- Requests from other websites and unknown host names are refused.
- No Hermes credential is read or stored: Hermes issues 30-second single-use tickets.
- Uploads: known types only, content checked, 15 MB, safe names. Logs and timeline hide things that look like secrets; this is pattern matching, not a guarantee.
- Approvals reach you only when Hermes asks. In `smart` mode it does not always ask (decision 3).
- **A paired device can make agents run commands on this computer.** Treat it like a key. Agents are not sandboxed.

## Claude subscription
Hermes uses the Claude Code login on this computer. Nothing was changed.
- Anthropic's [legal page](https://code.claude.com/docs/en/legal-and-compliance) tells third-party developers to use API keys and not to route requests through Pro or Max logins.
- Its [help article](https://support.claude.com/en/articles/15036540) describes third-party app usage counting against subscription limits.

These do not fully agree, so there is some account risk, and it exists today with Hermes alone. The clean option is an API key with a monthly limit, which costs money.

## Decisions for you
1. **Board tasks from a chat.** With the present setting (`toolsets: hermes-cli, web`) your agent can start helpers but cannot create board tasks. It needs `kanban` added.
2. **Worker rule.** Hermes does not stop workers creating tasks. This rule on each worker does, and is tested: `approvals: tools: {kanban_create: deny, delegate_task: deny}`.
3. **Approval mode.** Your Hermes uses `smart`: a model reviews each risky action and can allow it without asking you. To be asked every time, it must be `manual`. All tests here used `manual`.
4. **Claude login or API key.**

Items 1 to 3 are due before Phase 3. The exact changes will be shown first.

## Unfinished
Nothing in Phase 1. Not started: web app, notifications, start at boot, Tailscale address. Nothing is committed to git.
