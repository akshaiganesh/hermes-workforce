# What changed: from Cluster to Clusters

2–3 January 2027, branch `test/grok-bot-architecture`, compared with the tag `before-clusters-redesign`. 101 files, about 4,550 lines added and 1,150 removed. `main` is unchanged.

**In short.** The app was a control panel for a team of agents. It is now an assistant that anyone can talk to. It still runs on your own Hermes, and nothing in it is simulated.

## What you will notice

| Area | Before | Now |
|---|---|---|
| Name | The main agent was called Main Hermes | It is called **Clusters** |
| Status | Names of tools | Plain words, such as "Searching the web for …". The steps open with a click |
| Answers | Text only | Sources as links, pictures shown, files as cards with a download |
| Model | Fixed | A menu in the chat with every model Hermes is set up for. The choice counts for that chat |
| Files | Could not be added to a new chat | Can be added from the first message, also by pasting. Pictures show a preview |
| Voice | Dictation and reading aloud | Also a voice chat: it listens, answers aloud and listens again |
| Apps | "Not available yet" | **Connect apps** lists the apps Hermes offers, such as mail and calendar. A Bot can also ask for one in the chat |
| Skills | "Not available yet" | Clusters' skills are listed under Manage, each with a switch |
| Routines | Only beside a Bot's chat | Also all together, in the menu |
| Share | "Not available yet" | Copy the chat, or copy its text |
| Avatar | Shapes and colours | Also your own picture |
| News | None | An unread dot when a Bot is done or needs you, and desktop notifications if you switch them on |
| Settings | Six pages, several of them empty | General, Models, Bot and Permissions. You can choose when Clusters asks first |
| Questions to you | "Approve once" and "Deny" | "Allow once" and "Don't allow", with what will happen in plain words |
| Errors | "The backend is not reachable" | "Clusters is not running on your computer right now" |

**Taken out:** upgrading, usage, accounts, the changelog and every other button that only said "not available yet".

## What changed inside

**Server (`apps/server/src`)**

| File | Job |
|---|---|
| `models.ts` (new) | Lists the models, changes the model of a chat, and remembers for an hour which provider has no credit |
| `apps.ts` (new) | Connecting and disconnecting apps. The sign-in happens at the app, so no password passes through here |
| `skills.ts` (new) | Lists skills and switches them |
| `media.ts` (new) | Hands over files a Bot made. Only pictures, sound, video and PDF open in the page |
| `settings.ts` (new) | When Hermes asks first, and which messengers are linked |
| `conversations.ts` | Changing the model and copying a chat |
| `translate.ts` | Removes text that Hermes writes for the model only, such as the places of attached files |
| Others | Messages in plain words |

**Web app (`apps/web/src`)**

| File | Job |
|---|---|
| `parts/activity.ts`, `parts/Steps.tsx` (new) | The plain status and the details behind it |
| `parts/Answer.tsx`, `parts/media.ts` (new) | Answers with files |
| `parts/ModelPicker.tsx` (new) | The model menu |
| `parts/Connect.tsx`, `features/apps/` (new) | Connecting apps, in the chat and in its own window |
| `parts/VoiceChat.tsx` (new) | Voice chat |
| `shell/News.tsx` (new) | Unread dots and notifications |
| `features/conversations/Chat.tsx`, `parts/Composer.tsx`, `features/settings/Settings.tsx` | Changed the most |

**Not changed:** the guard and its rules.

**Your Hermes:** one entry was added to `config.yaml`, `platform_hints.desktop`. It tells the assistant to answer warmly and briefly. The text is in [deploy/hermes-assistant.yaml](../deploy/hermes-assistant.yaml). It also counts in Hermes's own desktop app, not in Telegram.

**The main Bot knows its team in every new chat (added afterwards).** Hermes gives its list of teammates and the tool `message_agent` only to the one chat named "Bot Chat". Chats in this app are ordinary ones, so the main Bot said it had no teammates. The entry above now tells it who they are, to look them up each time, and to ask one with Hermes's own command, `hermes -p NAME chat`. The Bot that is asked still runs under the guard, so Stop and its limits apply. The chat shows the step as "Talked to Writer". Chats that began before this keep their old instructions.

## What was tested

| | Result |
|---|---|
| Server unit tests | 329 passed |
| Web unit tests | 131 passed |
| Sandboxed Hermes with a scripted model | 48 passed |
| Browser tests | All passed, over several runs |
| Your real Hermes | Chat, web search with sources, reading a picture and a text file, making a file, changing between Claude Haiku, Claude Sonnet and a free model of Nous, Stop, one Bot asking another |

## What does not work, or was not tried

- **Providers:** DeepSeek had no balance. Groq's free plan is too small for Hermes and can empty a chat, so the app asks before it switches there.
- **Not tried for real:** finishing the sign-in of an app, voice chat with a microphone, a scheduled routine on the real Hermes, and this version on an iPhone.
- **Not offered:** meetings, generated avatars, the vault, references, the choice of a voice and a cloud computer.

## Going back

The state before is kept as the tag `before-clusters-redesign`. Go back to it on this branch, run `npm run build:web`, take the `platform_hints` entry out of Hermes's `config.yaml`, and restart the app. This was not rehearsed.
