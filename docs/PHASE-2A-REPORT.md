# Phase 2A report: frontend foundation

Status: complete. Phase 2B has not started.

## What was built
A plain, working web app in `apps/web` (React, Vite, TypeScript) that pairs with the existing backend, stays connected and has an address for every section.

| Part | State |
|---|---|
| Pairing: code, device name, wrong, expired or used code | Works |
| Settings: connection, version warning, paired devices, remove, unpair | Works |
| Live connection: retry, "Retry now", Hermes offline, removed device | Works |
| Navigation, page addresses, light and dark, narrow screens, keyboard use | Works |
| Home, Chats, Agents, Tasks, Approvals | Address only. They say "Not built yet" and show no sample data |

## Tests
| Suite | Result |
|---|---|
| Web unit tests | 32 pass |
| Chrome against the real backend, with Hermes in a sandbox and a fake model | 30 pass (42 s) |
| Phase 1 tests, before and after | 90 pass |
| Type check, `npm audit` | Clean, 0 vulnerabilities |
| `dev:api`, `dev:web` and `pair` commands, with a sandboxed Hermes | Work |

The Chrome tests include: the token cannot be read by scripts; the backend and Hermes each stop and return; a device removed elsewhere returns to pairing at once; every page at 1440, 768 and 390 px in light and dark without overflow or browser errors.

## What was not changed
- **Backend and shared packages:** all 63 files have the same checksums as before.
- **Hermes:** configuration checksum identical, service not restarted. No model allowance used.
- **Existing packages:** none removed or changed version. 16 were added from npm.

Changed outside `apps/web`: four new scripts in `package.json`, `package-lock.json`, and additions to `README.md`, `CLAUDE.md` and `docs/SYSTEM-DESIGN.md`.

## Problems found and solved
- Vite refuses to run two servers for one project, which stopped the parallel tests. The tests now use Vite's `--bypass-lock` option. Normal use keeps the protection.

## Limits
- Not yet tried with your real Hermes. See below.
- Only Chrome is tested. Firefox and Safari are not. Safari may refuse the sign-in cookie on `http://localhost`; HTTPS removes this.
- After a computer sleeps, a dead link can look connected until the browser notices. To handle in 2B with the rest of recovery.
- The backend cannot serve the finished web app yet. That needs a small backend addition, to be asked for separately.

## Try it
In `/home/akshai/hermes-workforce`, in three terminals:
```bash
npm run dev:api
npm run dev:web    # then open http://localhost:8791
npm run pair       # enter this code in the app
```
This connects to your real Hermes. It sends no prompts. It attaches to any local chat that is running and creates `~/.local/share/hermes-workforce`.

## Remaining
- **2B:** agents, chats, streaming, stopping replies, groups, tasks, approvals, activity.
- **2C:** visual design.
- **Hermes settings, to approve before 2B:** `kanban`, approval mode `manual`, and the worker restrictions. Two corrections to the Phase 1 report: `kanban` belongs in `platform_toolsets.cli`, which overrides `toolsets` in this configuration; and the worker rule has nowhere to go until worker agents exist, because on `default` it would stop that agent creating tasks.
- Nothing is committed to git.
