# The look of the web app

The web app follows the layout and the behaviour of the Grok Bot desktop app. This page records what was studied, what was measured, where each part is in our code, and where the two differ. The sizes and colours in use are in [`tokens.css`](../apps/web/src/styles/tokens.css).

Only the layout and the behaviour are followed. The icons and agent faces are our own drawings. The font is [Inter](../apps/web/src/styles/fonts/LICENSE-Inter.txt) (OFL-1.1). No logo, font, picture or code of Grok Bot is in this project.

## What was studied

| Source | Used for | Certainty |
|---|---|---|
| The app window on the maker's public product page | Sidebar, chat, approval card, thinking, composer | Measured in pixels |
| The app picture in the maker's public article (an older look) | Details pane, runs of messages, list rows | Measured in pixels |
| The style sheet of the installed app, version 1.17.1 | Radii, shadows, timing, breakpoints, menus, search window | Read, not seen on screen |
| The maker's documentation | Shortcuts, menus, states, flows | Read, not seen on screen |
| The program of the installed app, version 1.17.1, read from its package without running it | How the faces move: states, durations, easings, how far and how fast | Read, not seen moving |

The running app was not attached to. It was started without a port for a debugger, its switch for attaching one later is off, and the only other way is to close it and start it again, which would interrupt its bots. Screens that only exist after signing in were therefore **never compared side by side**, and the movement of the faces was **never compared on screen**: it follows numbers that were read. The dark colours are partly derived from the light ones.

## Layout

| Part | Size |
|---|---|
| Sidebar | 280 px, or 88 px when small |
| Header | 44 px; a 30 px pill with face and name in the centre, one button on the right |
| Chat | 20 px at the sides; a bubble is at most 560 px wide |
| Composer | 46 px pill, 20 px from the sides, 12 px from the bottom, 28 px round buttons |
| Details pane | 320 px on the right |
| Search window | 560 px wide, radius 18 px |

Sidebar, from the top: round Search and Add buttons (36 px), three pinned agents as tiles (82 × 92 px, gap 4 px), then rows (53 px, one every 55 px, 40 px face, name, time, one line of text). Our sections stand at the bottom, where Grok Bot has Plugins and the account.

## Parts and states

| Part | States | Where |
|---|---|---|
| Agent face | idle, thinking, writing, working, waiting for you (orange dot), finished, off (grey); looked at, pressed | `parts/Avatar.tsx`, `parts/motion.ts` |
| Roster | tile, row, hover, selected, hidden, right-click menu | `parts/Roster.tsx` |
| Name pill | closed, details open | `parts/ChatFrame.tsx` |
| Bubble | user (dark, right), agent (light, left), run of several, tool line, live answer | `parts/Bubble.tsx`, `features/conversations/Chat.tsx` |
| Waiting | three moving dots with "Thinking", "Writing" or "Waiting for you" | `parts/Bubble.tsx` |
| Approval card | waiting, sending, decided, run out | `parts/Decision.tsx` |
| Composer | empty (microphone), text (send), running (stop), files, offline | `parts/Composer.tsx` |
| Details pane | chat, group; over the page on narrow windows | `parts/pane.tsx` |
| Menu | pointer, arrow keys, Home, End, first letter, Escape | `ui/Menu.tsx` |
| Search and shortcuts | results by kind, nothing found | `shell/Palette.tsx` |
| Loading, empty, error | a quiet line in the place of the content | `ui/`, each page |

Messages of one speaker are 4 px apart and share flat corners (6 px). A change of speaker leaves 16 px. A time is shown at the start, after an hour of silence and on a new day.

## Type, colour and motion

- Messages are 14/20 px with tracking −0.012 em, small text 13 px, times 12 px. Weights are 400, 500 and 600.
- Ink is one near-black at several strengths. Colour belongs to the agents and to meaning (good, warning, bad), not to decoration.
- Radii: cards, bubbles and menus 16 px, rows 10 px, buttons and the composer fully round.
- Hover takes 100 ms, menus 150 ms, panes 300 ms. Everything stands still when the system asks for reduced motion.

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
- **You.** The pointer on a row, tile or button surprises its face. A press makes it nod (0.5 s). A large face on its own follows the pointer nearby, and a press on it bounces (0.62 s), spins (0.9 s) or nods in turn.
- **Small faces** (under 32 px) only breathe, blink and show their state, and are drawn at most 15 times a second.
- **Cost.** One clock drives every face and writes straight into the page: 30 pictures a second while something happens, 15 for a slow breath, 2 while every face sleeps. A face that is scrolled away or in a hidden tab does not move at all. Measured for the whole browser without a graphics card: four idle faces take about 5 % of one processor core, four working ones 7 %, and 1 % when they stand still. Drawing on every frame of the screen cost twice as much and slowed the tests down, so it is not done.
- **Less motion.** When the system asks for it, no face moves. The state still shows in the eyes: neutral, puzzled or asleep.

## Narrow windows

At 1100 px and below the details pane lies over the chat. At 640 px and below the sidebar becomes a bar at the bottom, the roster moves to Chats, and the details pane covers the page.

## Shortcuts

`Ctrl K` search, `Ctrl /` all shortcuts, `Ctrl I` write, `Ctrl B` small sidebar, `Ctrl Alt B` details, `Ctrl ,` settings, `Alt ↑ ↓` next agent, `Alt 1…9` an agent by its place. Browsers keep `Ctrl N` and `Ctrl 1…9` for themselves, so those two are not followed.

## What is different, and why

| Grok Bot | Here | Reason |
|---|---|---|
| One endless chat per bot | Several chats per agent; the name pill shows which one | Hermes keeps separate chats |
| Voice input | The microphone is there and says that speaking is not connected | No backend for it |
| A view of the bot's computer, and routines | Not shown | No backend for it |
| Share button | New agent, in the same place | Nothing to share with |
| Sidebar sections, unread marks, reactions | Not shown | No backend for them |
| Last message under every name | The chat's title when Hermes sends no preview | Hermes sends an empty preview for some chats |
| Pins, hidden agents and theme follow the account | Kept in this browser only, removed when the device is unpaired (the theme stays) | No backend for it |
| The face turns into a ring of dots while it waits for something, a radar while it searches, and a ring that fills with progress | Only the three dots for thinking | Hermes does not say which of these it does |
| The face is a lit, rounded body drawn on a canvas | A flat drawing in SVG | Our own faces stay as they are |
| Plugins and account at the bottom | Our nine sections | They have to be reachable |
