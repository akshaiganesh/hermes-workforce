# Security

What protects you, where it is enforced, and what it cannot do.

## The idea
Main Hermes is your own assistant and keeps every tool. Specialists read websites, so they can be fooled. They get very little, and a fooled specialist can do very little. Ordinary work runs without asking; steps that other people notice wait for you.

## Where rules are enforced
The **guard** is a plugin inside Hermes. It checks each tool call just before it runs, in the same process. The web app and the backend cannot loosen it, and nothing depends on the model obeying its instructions.

| Attack | What stops it |
|---|---|
| A website tells Scout to run a command | Scout has no terminal. The guard refuses any tool outside its list |
| A specialist makes tasks, starts agents or publishes knowledge | Refused, whoever asked |
| More tools written into an agent's settings file | The guard does not read permissions from there. The health check notices and stops workforce work |
| The list of permissions is changed in the database | The app compares it with its own copy and puts it back. The rights of the first three are part of the guard's code |
| An agent's folder is copied under another name | Not on the list, so it can do nothing |
| A specialist pretends to be another agent | Identity comes from the folder Hermes runs it from, not from what it says |
| A website makes a specialist send a form, sign in, pay or delete | The step waits for you, with the exact text. If a page hides what a button does, the request itself is held back until you answer |
| A hostile website breaks out of the browser | The browser runs in a sandbox without your files, your network, other programs or other agents' cookies. Its only way out is a proxy that refuses this computer, the home network and cloud addresses |
| A fooled agent writes to Main Hermes to get at this computer | In a turn that another agent, a task or a routine started, Main Hermes may only look things up, take notes and plan tasks. The rest waits for you |
| Agents keep each other busy for ever | Four messages in one exchange, then Hermes refuses |
| A routine does something while you are away | It waits four minutes, then counts as refused |
| A planted "remember this" | New notes wait for you. After reading team results, Main Hermes also asks before it saves |
| Your personal memory reaches a specialist, and from there a website | Whole entries are taken out of each of their requests. A task that repeats your memory does not start by itself |
| A result with made-up companies | A lead counts only if the task opened the page and the words are on it |
| A group whose members cannot be read, or with an agent of another computer | Treated as a group with specialists: no tools |
| The guard is missing, changed, outdated or silent | The app stops giving its permission, which runs out after 20 seconds. Workforce work stops |
| A changed plan after your approval, with `WORKFORCE_PLANS=ask` | Approval covers the exact text. A change needs a new one |

## What it cannot do
- **Main Hermes is not fenced in.** It runs as your Linux user and could remove the guard. That is noticed and stops workforce work, but it cannot be prevented.
- **Main Hermes reads the team's results next to a terminal** in the chat of a goal. They are marked as untrusted. That is a request to the model, not a wall. Keep Hermes's approval of dangerous commands switched on, and read what you approve.
- A reworded personal fact is not recognised. Tasks start by themselves, so nobody reads them first. `WORKFORCE_PLANS=ask` brings that back.
- **Reading is not asked about.** An address that an agent opens can itself carry a few words to a website.
- What a page sends over a WebSocket cannot be held back. The look at the button before the click still applies.
- Whoever you sign in as in an agent's browser, that agent is. Give it accounts of its own.
- A website can still make a specialist's answer wrong.
- Agents are not separate computers. Their browsers are walled off; the agents themselves share one Hermes, one Linux user and one model login.
- If Hermes's plugin system fails as a whole, the guard is gone with it. The app notices within seconds and stops workforce work.

## The app itself
It answers this computer only and has no sign-in: whoever uses this computer can use it, and so can every program that runs on it. Requests from other websites are refused. It refuses to start with the address of another computer, because anyone who reached it could run commands through Hermes. The one exception is [your own phone over Tailscale](PHONE.md): Tailscale names the account, and only that one gets in. **Before it is opened in any other way, it needs a sign-in.** Everything agents write is shown as plain text; pictures are not loaded.
