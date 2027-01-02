/** What can happen when an action is approved. Fixed text: a model must not describe its own request. */
const TEXT: [RegExp, string][] = [
  [/^(terminal|execute_code|process)$/, 'Runs a command on this computer as your user. It can read, change or delete your files and use the network.'],
  [/^(write_file|patch|edit_file|delete_file)$/, 'Changes files on this computer.'],
  [/^read_file$/, 'Lets the agent read a file. What it reads can end up in its answers.'],
  [/^memory$/, 'Changes your personal memory. Your main Bot uses it in every later chat, also in Telegram.'],
  [/^workforce_share$/, 'Every specialist can read this from now on.'],
  [/^kanban_create$/, 'Gives a specialist new work.'],
  [/^(send_message|telegram|discord)/, 'Sends a message to someone in your name.'],
  [/^browser_send$/, 'Sends or posts what is shown, as the account this browser is signed in with. It usually cannot be taken back.'],
  [/^browser_form$/, 'Submits what is shown to this website. The website and its owner receive it.'],
  [/^browser_login$/, 'Signs in, or changes an account. The agent can then act as that account until you close its browser session.'],
  [/^browser_pay$/, 'Pays or orders something. Money can leave your account.'],
  [/^browser_delete$/, 'Deletes or cancels something on this website. It may not come back.'],
  [/^browser_other$/, 'Confirms a step on this website that others may notice.'],
  [/^(web_|browser_)/, 'Opens a website. What is in the address or a form reaches that site.'],
  [/^cronjob$/, 'Adds or changes work that runs later without asking again.'],
  [/^delegate_task$/, 'Starts another agent with the same access.'],
]
export const UNKNOWN = 'This app does not know what this action can do. Approve it only if you understand it.'
export const consequence = (tool: string | null): string => TEXT.find(([pattern]) => tool !== null && pattern.test(tool))?.[1] ?? UNKNOWN
