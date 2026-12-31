/** What can happen when an action is approved. Fixed text: a model must not describe its own request. */
const TEXT: [RegExp, string][] = [
  [/^(terminal|execute_code|process)$/, 'Runs a command on this computer as your user. It can read, change or delete your files and use the network.'],
  [/^(write_file|patch|edit_file|delete_file)$/, 'Changes files on this computer.'],
  [/^read_file$/, 'Lets the agent read a file. What it reads can end up in its answers.'],
  [/^memory$/, 'Changes your personal memory. Main Hermes uses it in every later chat, also in Telegram.'],
  [/^workforce_share$/, 'Every specialist can read this from now on.'],
  [/^kanban_create$/, 'Gives a specialist new work.'],
  [/^(send_message|telegram|discord)/, 'Sends a message to someone in your name.'],
  [/^(web_|browser_)/, 'Opens a website. What is in the address or a form reaches that site.'],
  [/^cronjob$/, 'Adds or changes work that runs later without asking again.'],
  [/^delegate_task$/, 'Starts another agent with the same access.'],
]
export const UNKNOWN = 'This app does not know what this action can do. Approve it only if you understand it.'
export const consequence = (tool: string | null): string => TEXT.find(([pattern]) => tool !== null && pattern.test(tool))?.[1] ?? UNKNOWN
