# Running on a server

Nothing here has been done yet: no server was bought and nothing was moved. This is what is ready, and the steps for later.

**Missing: a sign-in.** The app has none, because it runs on one laptop only, and it refuses to start with any other address. Build one before step 8.

## What you need
| | Least | For three agents with browsers at once |
|---|---|---|
| Memory | 4 GB | 8 GB |
| Processors | 2 | 4 |
| Disk | 20 GB | 40 GB |
| System | Ubuntu 24.04 or later, a real virtual machine. Not a shared container: the browsers need their own sandbox | |

One agent's browser took 100 to 280 MB in our measurements. Each has a limit of 1 GB and cannot take more.

## Steps
1. Make an ordinary user and log in as that user with an SSH key. Nothing here runs as root.
2. Install Node 22, `bubblewrap` and Hermes. Set up your model in Hermes, then `hermes gateway install`.
3. Get this project, then `npm ci`, `npm run build:web` and `npx playwright install --with-deps chromium-headless-shell`.
4. Install the guard and its settings as in [Installation](INSTALLATION.md).
5. `cp deploy/hermes-workforce.env.example ~/.config/hermes-workforce.env` and change the addresses in it.
6. `node scripts/check-host.mjs`. Go on only when every line says ok.
7. `cp deploy/hermes-workforce.service ~/.config/systemd/user/`, then `systemctl --user enable --now hermes-workforce`.
8. `tailscale serve --bg 8790`. The app is now at your Tailscale address, for your own devices only.

**Ubuntu forbids the sandbox?** Since 24.04 it may refuse user namespaces to unknown programs. Allow it for `bwrap` alone with an AppArmor profile; do not switch the protection off for everything:
```
abi <abi/4.0>,
include <tunables/global>
profile bwrap /usr/bin/bwrap flags=(unconfined) { userns, }
```
Save it as `/etc/apparmor.d/bwrap`, then `sudo apparmor_parser -r /etc/apparmor.d/bwrap`.

## The walls
- The app listens on 127.0.0.1 only. There is no setting to change that. Never open port 8790 or Hermes's 9120 in a firewall.
- Let in SSH through Tailscale only, or with keys only.
- A browser in the sandbox reaches public addresses only. The server itself, its private network and the provider's metadata address are refused.
- The server holds your model keys and the agents' sign-ins. Give agents accounts of their own, not your main ones.

## Moving from the laptop
Stop both services first. Copy `~/.hermes` and `~/.local/share/hermes-workforce` together: the approvals in one belong to the records in the other. Start the services on the server and only there. Two copies must not work with the same accounts, above all Telegram. The laptop keeps its copy until the server has worked for a week.

## Backups
`hermes backup` for Hermes, and a copy of `~/.local/share/hermes-workforce` made with `sqlite3 workforce.db ".backup …"`, once a day, to another place. Try a restore once before you rely on it.

## What ends with the laptop, and what does not
Routines, tasks, messages between agents and browsers need only the server. Main Hermes's tools for files and programs then work on the server, not on the laptop.

## Not built, and when it would be
| | When |
|---|---|
| A second server, a shared database | More than one user, or work that may not wait for a restart |
| A container per agent | Agents that run programs of their own. Today no specialist can |
