# Agents

For anyone who uses the app. No knowledge of Hermes is needed. **Main Hermes** is the assistant that the app shows as **Clusters**.

## Who is who
| | Main Hermes | Scout, Qualifier, Writer | Agents you make |
|---|---|---|---|
| Job | Your own assistant. Leads the team | Find, judge, write drafts | Yours to decide |
| Tools | All of Hermes | Fixed for its job | What you tick |
| Write to other agents | Yes | Yes | Yes |
| Make tasks for the team | Yes | Never | Never |
| Switch off | No | Yes | Yes |
| Delete | No | No | Yes |

## Make an agent
Press **New Bot** above the list, give it a name and a face, and it exists. Everything else starts with plain values. Change them afterwards: open the Bot's chat, **View conversation details**, then **Manage**.

| Field | Meaning |
|---|---|
| Name | Also its identity inside Hermes: "Price Analyst" becomes `price-analyst`. You can change the name later, the identity stays |
| Role | One line. Main Hermes reads it when it decides who gets a task |
| Instructions | How it should work. A fixed safety text is added below yours |
| Model | The same as Main Hermes, or another one of the login you already use. No other login can be used, because that could cost money |
| Websites | It may search and use websites, in a browser of its own |
| To-do list | It may plan its own steps |
| Notes of its own | It may remember things. You accept each note first |
| Kind of result | Findings, leads, decisions or drafts. The guard checks the form, and for leads also the proof. Leads need websites |
| Most steps | 1 to 30 in one task |
| Switched on | Whether it can get work now |

An agent can never get a terminal, files, the right to make tasks or start agents, your personal memory, or notes of other agents. It cannot send, submit, sign in, pay or delete anything without your yes. There is no field for these, and the guard refuses them even if somebody writes them into the agent's settings file.

**In a group** an agent has no tools, and your instructions for it do not apply: Hermes agents take part in groups without their personality. Its notes do apply.

## Working by themselves
| | |
|---|---|
| **Messages** | Agents write to each other without asking you, at most four messages in one exchange. Read them beside a chat: **View conversation details**, **Library**, **Messages from other Bots** |
| **Tasks** | Start within about ten seconds, three at once, one per agent |
| **Routines** | Work on a schedule. Beside a chat: **New routine**. It runs while the app is closed, as long as Hermes runs |
| **Browser** | Beside a chat under **Computer**: see what it shows, or take it over, for example to sign in for the agent. **Forget sign-ins** empties it |
| **Questions to you** | Only before a step with consequences outside. No answer within four minutes counts as no |
| **Stop** | Ends all of it at once |

## What happens when you press Create
1. The app checks the form, the name, the model and that the guard is healthy.
2. It builds the agent's folder aside, with settings, instructions and its own copy of the guard. No login is copied.
3. Hermes takes it in with `hermes profile import`. Nothing that exists is overwritten.
4. The app writes its permissions into the guard's list and adds it to the agents the task board may start.
5. It asks the running Hermes to serve it, without a restart, and has the guard confirm the result.

If a step fails, the earlier ones are undone and you see why. If undoing fails too, the message says so; what is left cannot work and can be deleted.

## Afterwards
| | |
|---|---|
| **Change** | Counts from its next task or chat on. Refused while it works, or if it was changed elsewhere since you opened the form. For the first three, name, instructions, model and steps can be changed; job and permissions cannot |
| **Switch off** | Running work is stopped. It gets no tasks, answers nowhere and is offered nowhere, but keeps everything |
| **Delete** | Asks first. Refused while it has unfinished tasks or is in a group. A full copy goes to `~/.hermes/workforce/deleted-agents/`, then the agent, its notes and its history are removed. A new agent with the same name starts empty. If Hermes stops halfway, press Delete again, or make an agent with the same name: the app then finishes the deletion first |

To bring a deleted agent's texts back, unpack its copy and paste the instructions from `SOUL.md` into a new agent.

## Memory
| | Who reads it |
|---|---|
| Your personal memory | Main Hermes only |
| An agent's notes and history of work | That agent, and you on its memory page |
| Shared knowledge | The whole team. Agents can only suggest entries; Main Hermes or you decide |
