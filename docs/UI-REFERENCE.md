# The look of the web app

The web app copies the interface of the Grok Bot desktop app: its layout, sizes, colours, menus and behaviour. This page records what was studied, what was measured, where each part is in our code, and where the two differ. The sizes and colours in use are in [`tokens.css`](../apps/web/src/styles/tokens.css).

Only the layout and the behaviour are followed. The icons and agent faces are our own drawings. The font is [Inter](../apps/web/src/styles/fonts/LICENSE-Inter.txt) (OFL-1.1). No logo, font, picture or code of Grok Bot is in this repository. Someone who has another font on their own computer can use it there: see [Another font](#another-font).

## What was studied

| Source | Used for | Certainty |
|---|---|---|
| The app window on the maker's public product page | Sidebar, chat, approval card, thinking, composer | Measured in pixels |
| The app picture in the maker's public article (an older look) | Details pane, runs of messages, list rows | Measured in pixels |
| The style sheet of the installed app, version 1.17.1 | Radii, shadows, timing, breakpoints, menus, search window | Read, not seen on screen |
| The maker's documentation | Shortcuts, menus, states, flows | Read, not seen on screen |
| The program of the installed app, version 1.17.1, read from its package without running it | How the faces move: states, durations, easings, how far and how fast | Read, not seen moving |
| The running app, version 1.17.1, dark, window of 1888 × 1006 px | Every size and colour of the chat, sidebar, menus, search, details pane, settings, the window for a new bot, the page to manage one and the avatar editor | Measured on screen |

The running app was only looked at: menus and panes were opened and closed, nothing was sent or changed. Our app is compared with it picture by picture, with private text painted over on both sides. Those pictures are not in this project. The window for a new bot was filled in and cancelled, so no bot was made. Two things were not opened there, so they follow the rest of the design instead: a voice call and the connection of an app. The movement of the faces follows numbers that were read.

## Layout

| Part | Size |
|---|---|
| Sidebar | 280 px, from 240 to 420 px by pulling its edge, or 88 px when small |
| Above the chat | A 40 px pill with face and name in the centre, 10 px from the top; Share on the right, 36 px |
| Chat | One column of 768 px; a bubble is at most 560 px wide, a short request 420 px |
| Composer | 44 px pill, 16 px from the bottom, 28 px round buttons |
| Details pane | 320 px on the right |
| Search window | 560 × 640 px |
| Settings | 900 × 700 px, with a list of 216 px on the left |
| New bot | 440 × 527 px over the chat: face of 80 px, name, 14 shapes, 12 colours |
| Manage a bot | The whole space beside the sidebar: a cover of 124 px in the colour of the bot, then one column of 856 px with the tabs Settings and Knowledge |
| Profile of a bot | 560 × 352 px |
| Avatar editor | 298 × 341 px, 6 px below the face |

Sidebar, from the top: round Search and New Bot buttons (36 px), the pinned bots as tiles (95 × 92 px), then rows (54 px, one every 58 px, 36 px face, name, one line of text). At the bottom stand the account and the button for apps.

## Parts and states

| Part | States | Where |
|---|---|---|
| Agent face | idle, thinking, writing, working, waiting for you (orange dot), finished, off (grey); looked at, pressed | `parts/Avatar.tsx`, `parts/motion.ts` |
| Roster | tile, row, hover, selected, hidden, right-click menu | `parts/Roster.tsx` |
| Name pill | rest, pointer on it | `parts/ChatFrame.tsx` |
| Bubble | user (dark, right), agent (light, left), run of several, live answer | `parts/Bubble.tsx`, `features/conversations/Chat.tsx` |
| Waiting | three moving dots with "Thinking", "Writing" or "Waiting for you" | `parts/Bubble.tsx` |
| Line about other bots | "Messaged", "Message from"; one bot, two bots, a list of more; pointer on it | `parts/Exchange.tsx`, `parts/handoffs.ts` |
| Exchange | what two bots told each other; still working, waiting, stopped, refused by the guard | `parts/Exchange.tsx` |
| Approval card | waiting, sending, decided, run out | `parts/Decision.tsx` |
| Composer | empty (voice), text (send), running (stop), files, offline | `parts/Composer.tsx` |
| Details pane | chat, group; over the page on narrow windows | `parts/pane.tsx` |
| Settings | General, Models, Bot, Permissions | `features/settings/Settings.tsx` |
| New bot | empty, named, creating, refused, not possible now | `features/agents/NewBot.tsx` |
| Manage a bot | Settings, Knowledge, Profile; switched off; what cannot be changed | `features/agents/Manage.tsx`, `features/agents/Knowledge.tsx` |
| Avatar editor | Bot, Upload, Reset | `parts/FaceButton.tsx`, `parts/LookPicker.tsx` |
| Name and description | words, pointer on them, being written, saving, refused | `ui/InlineText.tsx` |
| Menu | second menu beside the first, pointer, arrow keys, Home, End, first letter, Escape | `ui/Menu.tsx` |
| Search and shortcuts | results by kind, nothing found | `shell/Palette.tsx` |
| Model menu | models by provider, newest first; not in the plan; no credit left; confirmation | `parts/ModelPicker.tsx` |
| Connect apps | found, connecting, connected, sign-in run out | `features/apps/Apps.tsx`, `parts/Connect.tsx` |
| Steps of an answer | running, done, failed; details behind a click | `parts/Steps.tsx`, `parts/activity.ts` |
| Voice chat | listening, writing down, thinking, speaking, paused | `parts/VoiceChat.tsx` |
| Short word at the bottom | what just happened, such as "Copied" | `parts/later.tsx` |
| Loading, empty, error | a quiet line in the place of the content | `ui/`, each page |

Messages of one speaker are 4 px apart and share flat corners (6 px). A change of speaker leaves 16 px. A time is shown at the start, after an hour of silence and on a new day.

## When bots talk to each other

When the leader (Clusters, inside Hermes called Main Hermes) gives work to a specialist, a quiet line stands in the chat where that happened: "Messaged Scout" (24 px high, 16 px above and below, 12 px text, a face of 16 px). Work given in one go is one line: one name, two names, or "3 Bots" with a list. When the work is done, "Message from Scout" takes the place of Hermes's note. The newest chat of the specialist shows "Message from Clusters", and so does its row in the sidebar until something newer is said there.

A name opens the exchange: a sheet over the chat with the exact task text and the answer. It rises 20 px in 300 ms. "Close chat" and Escape close it.

The lines come from the tasks on the board, not from what Main Hermes tried to do. So nothing is shown for a task that the guard refused, for a plan that still waits for approval, or for one that the user turned down. Only chats of a goal can give work to specialists: in any other chat the guard refuses it, and no line appears.

## Type, colour and motion

- Messages are 15/22 px, everything else 14/20 px, small text 13/18 px. Weights are 400 and 500. Letters stand at their normal distance, headings closer (-0.015em), and small text one pixel higher: so set, Inter comes closest to the font of the reference.
- A bubble has a fill and no line around it.
- Ink is one near-black at several strengths. Colour belongs to the agents and to meaning (good, warning, bad), not to decoration.
- Radii: cards and menus 16 px, bubbles 19 px, dialogs 20 px, rows 12 px, buttons and the composer fully round.
- Menus take 100 ms, hover 120 ms, panes and dialogs 200 ms. Everything stands still when the system asks for reduced motion.

## How the faces move

A face is a flat drawing that behaves like a head. It has a pose: nod, turn and lean in degrees, a place, a squash, a size, eyelids and an expression. A round body turns like a ball, so its eyes travel across it and disappear behind it. The other shapes are flat and turn like a coin. The drawings and every movement are our own; what follows the reference is the structure and the timing. All of it is in [`motion.ts`](../apps/web/src/parts/motion.ts), which does not touch the page and is tested on its own.

| State | Shown when | Movement |
|---|---|---|
| Idle | The agent is free | Mostly a calm breath of 4 s with two blinks. Now and then a look around (6 s) or a full turn (6 s) |
| Thinking | A chat waits for the first word | The face shrinks away into three dots. A wave runs through them every 1.4 s: each rises, grows and darkens in turn |
| Writing | An answer is arriving | Quick bobbing and a spin, 2.4 to 2.6 s each |
| Working | The agent is busy or uses a tool | Five habits of 4 to 8 s: scanning with the head down, peeking closer, a flip, pondering, drifting |
| Waiting for you | An approval or a question is open | A puzzled look to the side (2.1 s) between calm breaths. After two minutes it gets drowsy and sways (1.4 s) |
| Finished | Work has just ended | One spin and a bounce from the ground with happy eyes (1.8 s), then idle |
| Off | Offline or disabled | Grey, sleepy eyes, still |

- **Choosing.** Each state has a bag of movements. They are played in a shuffled order and never twice in a row. Every face starts somewhere else in its first movement, so a list does not move in step.
- **Joining.** Between two movements the pose glides for 0.35 s. A full turn counts as no turn, so nothing unwinds.
- **Eyes.** A blink takes 0.26 s. An expression changes in 0.28 s. There are nine: neutral, happy, surprised, sad, sleepy, squinted, calm, confused and curious.
- **You.** While the pointer is on a row, tile or button, its face turns to the user, sets its eyes upright and follows the pointer with them, most of the way after a third of a second. Half the width of the face is as far as it can look. A face that stands alone does the same when the pointer is on it or close by; a large one (56 px and more) also looks at a pointer further away, less strongly, until that has been still for 2.5 s. A press on a row makes its face nod (0.5 s); a press on a face alone makes it bounce (0.62 s), spin (0.9 s) or nod in turn.
- **Small faces** (under 32 px) only breathe, blink and show their state, and are drawn at most 15 times a second.
- **Cost.** One clock drives every face and writes straight into the page: 30 pictures a second while something happens, 15 for a slow breath, 2 while every face sleeps. Only a face whose eyes follow the pointer is drawn on every frame of the screen. While something scrolls, all faces hold still. A face that is scrolled away or in a hidden tab does not move at all. Measured for the whole browser without a graphics card: four idle faces take about 5 % of one processor core, four working ones 7 %, and 1 % when they stand still. Drawing on every frame of the screen cost twice as much and slowed the tests down, so it is not done.
- **Less motion.** When the system asks for it, no face moves. The state still shows in the eyes: neutral, puzzled or asleep.

## Scrolling

On a screen of normal density the browser paints the whole page again for every step of the wheel, unless it knows that a part will scroll. The chat and the list of agents say so (`will-change: scroll-position`), so the graphics card moves them. Measured on an Intel UHD 630 with 200 messages: from the wheel to the screen 50 ms in the middle instead of 72. A time beside a message appears only when the pointer stays on it, and a message is drawn again only when it changes itself.

## Another font

`apps/web/src/styles/private/` is not in Git. A CSS file in it is loaded after the styles of the app. It can declare a font and set `--font`, `--mono`, `--spacing`, `--tight` and `--lift` in `:root:root`. Without that folder the app uses Inter. A build made with it contains the font: do not publish such a build unless the licence of the font allows it.

## Making and changing a bot

The window for a new bot asks for a name and a face, as the reference does. Hermes needs more than that, so the rest starts with plain values (`parts/about.ts`, `NewBot.tsx`): a general role, short instructions, the model of Main Hermes, a to-do list and notes of its own, no websites, findings as the result and at most 20 steps.

Everything is changed afterwards, and each change is saved at once. The name and the description are written where they stand in the details pane. The instructions are the Profile under Knowledge. What the bot may do is listed as its Skills, and what it can never get as its Rules. The model, the kind of result, the number of steps, switching off and deleting have no place in the reference: they are behind one line, Advanced, at the end of Settings.

## Narrow windows

At 1100 px and below the details pane lies over the chat. At 640 px and below there is either the list of bots or one chat with a button back to the list, and settings and the details pane cover the page.

## Ordinary words first

The app is for people who do not know what a tool call is. So the chat says "Searching the web for …", and the steps open only with a click. Sources stand under an answer as links, a file is a card with a download, and a picture is shown. When an answer needs an app that is not connected, a card with **Sign in** and **Not now** stands in the chat.

The pages this app had before (home, approvals, goals, tasks, memory, activity, security, all agents and chats) have no place in the reference, so nothing leads to them. They still work at their addresses, and `/more` lists them. What needs an answer from the user does not depend on them: requests, questions, notes to keep and tasks that stopped appear in the chat of the bot they come from, plans in the chat of the leader, and requests from a group in the group as well. An orange dot marks the bot or the group in the sidebar. All of this is in `parts/Waiting.tsx`.

"Stop team" is in the settings under Permissions. While the team is stopped, a bar above every page offers to resume it. A single task is stopped with the stop button in the chat of the bot that works on it.

## Shortcuts

`Ctrl K` search, `Ctrl /` all shortcuts, `Ctrl I` write, `Ctrl B` small sidebar, `Ctrl Alt B` details, `Ctrl ,` settings, `Alt ↑ ↓` next agent, `Alt 1…9` an agent by its place. Browsers keep `Ctrl N` and `Ctrl 1…9` for themselves, so those two are not followed.

## What is different, and why

| Grok Bot | Here | Reason |
|---|---|---|
| One endless chat per bot | Several chats per bot; "New chat" is in the right-click menu and the details pane | Hermes keeps separate chats |
| The maker chooses the model | A menu in the chat with every model Hermes is set up for. It counts for that chat | Hermes works with many providers |
| Price, usage, upgrading, account | Left out | The app sells nothing and has no accounts |
| A cloud computer | The browser of each specialist, shown beside the chat. Main Hermes works on this computer | Hermes runs at home |
| Sharing a chat by link | A copy of the chat, or its text | Nothing here is on the internet |
| Meetings, the vault, references, a generated avatar, the choice of a voice | Left out, without a button that leads nowhere | Hermes offers nothing for them |
| Linking a phone number | The messengers that Hermes is already linked to are shown | Linking a new one is done in Hermes |
| Own rules for approvals | "When risky" or "Always", and the button that stops the workforce | These are the choices of Hermes |
| The font of its maker | Inter, unless the computer has a font of its own | Their font is theirs, so it is not published here |
| Buttons of the window | None | A browser window has its own |
| Last message under every name | The chat's title or what the bot is for, when Hermes sends no preview | Hermes sends an empty preview for some chats |
| Faces, pins, unread marks and theme follow the account | Kept in this browser only | Hermes has no place for them |
| The face turns into a ring of dots, a radar or a ring of progress | Only the three dots for thinking; what it does is said in words | Hermes does not say how far it is |
| The face is a lit, rounded body drawn on a canvas | A flat drawing in SVG | Our own faces stay as they are |
