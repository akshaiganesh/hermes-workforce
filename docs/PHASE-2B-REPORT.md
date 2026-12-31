# Phase 2B report: the working app

Status: built and tested against throwaway copies of Hermes with a scripted model. **It is not installed in a real Hermes, and no real model has run it.** Phase 2C has not started.

## What works
| Section | What you can do |
|---|---|
| Home | See what needs you, what is running, what failed, recent chats and activity |
| Agents | See role, model, status and current work, and open an agent's chats, tasks and memory |
| Chats | Live answers, thinking when the model sends it, tool use, questions, waiting messages, stop, files, search, rename, archive, restore |
| Goals | Give Main Hermes a goal, read the exact tasks it plans, approve once, follow it to the report |
| Tasks | Board, results with sources, attempts with CPU and memory use, edit, retry, stop, follow-up, archive, outcome of a draft |
| Groups | Topics led by Main Hermes, continue, stop, retry, conclude, turn the discussion into a plan |
| Approvals | The exact action and what it can do. "Approve once" or "Deny". History for 90 days |
| Memory | Read, search, correct and delete what each agent and the team know. Accept or refuse what agents propose |
| Security | What was checked and when, what the guard refused, stop and resume the whole workforce |
| Activity | One timeline, filtered by kind and agent |

With a Hermes that has no guard, chats, approvals, activity and personal memory work. Goals, groups and new tasks are refused by the backend, and the page says why.

## Tests
| Suite | Result |
|---|---|
| Guard rules (Python) | 69 pass |
| Backend unit tests | 202 pass |
| Web unit tests | 102 pass |
| Real Hermes in a sandbox | 48 pass |
| What this app relies on inside Hermes | 26 pass |
| Guarded team, also when agents are fooled | 31 pass |
| Chrome with the real backend and a sandboxed Hermes | 51 pass |
| Type checks, production build, `npm audit` | Clean, 0 known vulnerabilities |

In the last full run 11 tests failed (1 Hermes, 10 Chrome). All 11 expected something the app no longer does, such as a page with only one navigation area. The tests were corrected and those files' affected tests run again. The app was not changed after the full run.

An upgrade of the app's database was tested on a copy.

## Defects found by tests and review, now fixed
- A stop cut short by a backend crash was never finished, and Resume let the old work go on.
- Resume could start approved tasks that had not begun, and waiting tasks could not be stopped.
- A damaged guard file kept the guard from loading.
- Personal memory could pass in a "source" field, across line breaks or as a short number.
- Everyday chats could comment on or reschedule workforce tasks.
- Continuing a group did not check its members.
- An edit could approve text that the user had not seen.

## Known limits
- **A chat cut off by a Hermes crash cannot go on.** Hermes locks it. Releasing the lock works, but the next answer never reaches the model; the cause inside Hermes is not known. The app says so, repeats nothing and offers a new chat. A goal's tasks stay on the board, but Main Hermes no longer reports in that chat.
- Main Hermes runs as the same Linux user and could remove the guard. That is noticed and stops workforce work, but cannot be made impossible.
- If Hermes's plugin system itself fails, both guard checks are lost.
- A personal fact in other words is not recognised. Reading each plan is the protection.
- A website can still mislead an agent. The guard limits what a misled agent can do. This is not full isolation.
- Stop does not undo finished actions, and a tool call already running may finish.
- Groups show whole messages, not word by word, because Hermes delivers them so.
- Deleting a memory does not remove the same words from old chats or backups.

## Change from the plan
Tasks no longer ask for approval one by one. The plan of a goal is approved once, bound to the exact text of every task. A changed or added task needs approval again.

## Measured on the development laptop
| | |
|---|---|
| Home page, loaded | 0.2–0.4 s |
| A word from the model to the screen | 0.14 s at most, over 39 words |
| One specialist | About 464 MB, 16 s and 12 s of CPU time per scripted task |
| CPU temperature in heavy suites | 97–99 °C |

One specialist works at a time. **Check the fans before any long real run.**

## What a scripted model cannot prove
- whether Main Hermes plans well, and whether leads and drafts are good
- how often a real model is fooled by a website
- real cost and speed

## Needs separate permission
1. Installing the guard and the three specialists in a real Hermes, after a backup and with every change shown first
2. Changing memory limits or the approval time there
3. A first real goal of five leads, which uses the model allowance

To try the app without any of this: `npm run lab`.
