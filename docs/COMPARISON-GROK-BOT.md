# Clusters and Grok Bot

**Older than the present app.** This compares the first version, before models, apps, voice chat, files and several agents at once. What is the same today and what is not: [The look of the web app](UI-REFERENCE.md#what-is-different-and-why).

State: 1 January 2027. Grok Bot facts come from its own pages unless marked *(third party)*. Nobody tested Grok Bot for this page. Cluster has been tested with a scripted model, **not yet with a real one**.

**In short.** Grok Bot is a finished cloud product: more apps, more devices, nothing to run. Cluster is a private tool on your own computer with much stricter limits for each agent. Choose Grok Bot for reach and comfort, Cluster for control and separation.

| # | | Cluster | Grok Bot |
|---|---|---|---|
| 1 | Core architecture | Web app and small server beside your own Hermes | Cloud service; one cloud computer per user |
| 2 | Main orchestrator | Main Hermes. Only it gives others work | A "Primary Bot" coordinates; Bots can also message each other |
| 3 | Managing specialists | A page per agent with its permissions, status and history | Bots are listed, renamed, hidden, duplicated. About 50 per account |
| 4 | Creating and changing | A form with fixed choices. Changes go through the guard | Name and picture, then by talking to it. Simpler, but less exact |
| 5 | Memory over time | Yes, in Hermes's files. Main Hermes's is small (a few thousand characters) | Yes, per Bot |
| 6 | Memory of specialists | Separate, enforced. New notes wait for you | Separate per Bot, but files and sign-ins are shared on one computer |
| 7 | Coordination | Plan, your approval, linked tasks, report. Groups for discussion only | Hand-offs through messages and shared files. Groups of up to six |
| 8 | At the same time | **One specialist at a time** | Several Bots at once; each uses its screen for one task at a time |
| 9 | Tools | Main Hermes: all of Hermes. Specialists: websites, notes, to-do list | Apps, browser, terminal, files. Approval cards and own rules |
| 10 | Browser automation | Only Main Hermes, as far as Hermes offers it here. Specialists read pages, they do not click | A core feature, with sign-ins that last. Some sites block it |
| 11 | Cloud computer | None | Yes, works while your laptop is closed |
| 12 | Security between agents | Each agent is limited by itself, checked at every tool call. Not separate computers | Separate per user. Its own advice: "Do not use separate Bots as a security boundary" |
| 13 | Privacy | Chats, files and memory stay on your computer. What an agent reads goes to your model provider | In the cloud. You can opt out of training. Deleting the account removes data within 30 days |
| 14 | Reliability | Blocks itself when a check fails. **No record of daily use yet.** One laptop | Public since August 2026. Reports of fast-used allowances and fragile browser steps *(third party)* |
| 15 | Hardware | Your computer, switched on and cool. About 0.5 GB for Hermes and the app, 0.5 GB more per running task | None |
| 16 | Deployment | By hand, on one Linux computer, for one tested Hermes version | Sign up. Mac, Windows, Linux, iPhone, Android |
| 17 | Running cost | No fee for the app. Your model plan and electricity | Part of a paid X plan, with a weekly allowance. About $30, $100 or $200 a month *(third party)* |
| 18 | Extending it | Open code, Hermes plugins. A new tool for specialists needs a change of the guard | Skills, routines, templates. No public API *(third party)* |
| 19 | Use | Web app, also on a phone's screen. No notifications, voice or apps | Desktop and phone apps, video meetings, Slack and Teams |
| 20 | Finding leads | Scout, Qualifier, Writer: each lead needs a page that proves it. Nothing is sent. **Quality with a real model is unknown** | Researches accounts, drafts messages, updates a CRM. Shown as examples of its maker |

## Where Cluster is better
- A specialist that reads websites has no terminal, files or sign-ins that an attacker could use.
- You see and approve the exact plan. A changed word needs a new approval.
- A lead without proof is refused by code, not by good behaviour.
- Data stays at home, and the model can be chosen.

## Where Grok Bot is better
- It works while your computer is off, in real apps with real sign-ins.
- Several Bots work at once, on schedules and events.
- It is a supported product with phone apps.

## Not done here
Scheduled goals, notifications, connections to mail or a CRM, sending anything, browser control for specialists, several specialists at once, use from outside your home.

## What a commercial service would need
None of this is built, and it is a different product, not a next step of this one.

| Need | Why |
|---|---|
| One isolated machine per customer | Hermes is made for one person. Customers must not share a Linux user |
| Accounts, teams, billing, limits per customer | Today there is one user and no password |
| API access to models, paid per use | A personal subscription may not serve customers |
| PostgreSQL, a queue, object storage, backups with tested restore | One SQLite file on one laptop is not enough |
| Secret storage per customer | Logins are in files now |
| Monitoring, updates without downtime, support | |
| Data protection contracts, deletion, a security test by outsiders | The leads are personal data in many countries |
| An agreement with each data source, and rules against spam | Reading websites at scale and cold outreach are regulated |

## Sources
- [Introducing Grok Bot](https://grok.com/news/introducing-grok-bot), 11 August 2026; [Designing Grok Bot](https://grok.com/news/designing-grok-bot), 3 September 2026; [Grok Bot 1.0](https://grok.com/news/grok-bot-1-0), 11 November 2026
- Its [questions and answers](https://docs.grok.com/grok-bot/faq), [approvals, security and privacy](https://docs.grok.com/grok-bot/approvals-security-and-privacy), [Bots](https://docs.grok.com/grok-bot/bots), [plans](https://docs.grok.com/x-subscription/grok-bot)
- Third parties: [Flavio Copes](https://flaviocopes.com/grok-bot/), [Taskade](https://www.taskade.com/blog/grok-bot-explained), [Constellation Research](https://www.constellationr.com/insights/news/spacexai-launches-grok-bot-work-assistant), [AI Perks](https://www.getaiperks.com/en/ai/grok-bot-pricing)

Where the sources disagree, such as one computer per user or per Bot, this page follows the newest official one.
