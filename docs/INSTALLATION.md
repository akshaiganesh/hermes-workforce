# Installing the workforce in your Hermes

For whoever runs the Hermes. The app works without this, but then only for chats. **Goals, tasks, groups with specialists and new agents need the guard.**

Tested with Hermes 1.1.2, commit `d8778557`. With any other version the app blocks workforce work until it has been tested: change the commit in `apps/server/src/hermes/version.ts` only after `npm run test:proofs` and `npm run test:guard` pass.

## What is added
| In `~/.hermes` | |
|---|---|
| `plugins/workforce-guard/` | Copy of `guard/workforce-guard`, with an empty `__pycache__` folder inside. Without that folder Python makes it at the first start, which looks like a change of the guard |
| `profiles/scout`, `qualifier`, `writer` | `config.yaml` (your `model` block and the file from `guard/settings`), `SOUL.md`, an empty `memories/MEMORY.md`, and the same copy of the guard under `plugins/` |
| `config.yaml` | Only the lines in [guard/settings/main.yaml](../guard/settings/main.yaml), **added** to what is there |
| `config.yaml` | The entry in [deploy/hermes-assistant.yaml](../deploy/hermes-assistant.yaml): how the assistant speaks in this app. Without it everything works, but answers sound more technical. No restart needed, it counts for new chats |
| `profile.yaml` of Main Hermes and of each agent | The lines `ui_meta:` and, indented below it, `hermes-bots: {}`. Without them agents cannot write to each other. Keep what is already in the file |
| `workforce/` | Made by the guard at its first start |

Nothing else changes: same gateway, model, login, Telegram, plugins and memory. There is no second Hermes.

## Browsers
The agents' browsers need `bubblewrap` and headless Chromium: `npx playwright install chromium-headless-shell`. Without them everything else works and agents only read websites. `WORKFORCE_BROWSER=off` switches them off.

## Steps
1. **Back up** `~/.hermes` with Hermes stopped, or copy its databases with SQLite's own backup command. Copying a database in use can give a broken copy.
2. Stop the gateway: `systemctl --user stop hermes-gateway.service`. Telegram is silent until step 5.
3. Add the files and the lines above. Keep the files readable only by you (`chmod -R go= …`).
4. To start with Scout alone, switch Qualifier and Writer off in the app after step 6.
5. Start the gateway: `systemctl --user start hermes-gateway.service`.
6. Open the app's **Security** page. It must say "Team protected". If not, it names the reason.

## Going back
Stop the gateway. Move `plugins/workforce-guard`, `workforce/` and the agents' folders out of `~/.hermes`. Remove the added lines from `config.yaml`. Start the gateway.

**Never copy a whole old backup over `~/.hermes`.** It would delete the chats and memories made since. To restore one file, copy only that file, with the gateway stopped.

The app remembers that this Hermes had a guard and keeps workforce work blocked. That is intended: a removed guard must not look like one that was never there.

## When something is wrong
| You see | Do |
|---|---|
| "The guard's files are not the ones this app ships" | Copy `guard/workforce-guard` in again for the agent it names, then restart the gateway |
| "Hermes is running different guard code" or "The guard was changed or moved after Hermes started" | Restart the gateway |
| "Hermes was updated after the guard was tested with it" | Hermes was updated. See above |
| A setting such as `kanban.…` or `toolsets` | That line in the named agent's `config.yaml` differs from `guard/settings` |
| A task stays on "ready" | A new one starts within about ten seconds. Longer: is the agent switched on, does it have another task, or are three already running? |
| An agent does not write to another one | The lines in `profile.yaml`, see above. Or the exchange had its four messages: a word from you in that chat starts a new one |
| A routine did not run | Hermes was off at that time. Missed runs are not made up for |
| "No agent can be created right now" | The Security page says why |
| "Main Hermes's login is written inside its settings file" | Move the key out of `config.yaml` with Hermes's own login command |
| Creating or changing an agent went wrong | The settings of Main Hermes before each change are in `~/.hermes/workforce/config-copies/` (the last ten) |
| A chat says it was cut off | Hermes stopped in the middle of an answer. Start a new chat |
| Hermes's own log | `journalctl --user -u hermes-gateway.service -n 100` |
