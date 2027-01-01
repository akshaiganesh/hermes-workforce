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

The running app was not opened, because it holds a signed-in account. Screens that only exist after signing in were therefore **never compared side by side**. The dark colours are partly derived from the light ones.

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
| Agent face | idle, working, waiting for you (orange dot), off (grey) | `parts/Avatar.tsx` |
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
| Plugins and account at the bottom | Our nine sections | They have to be reachable |
