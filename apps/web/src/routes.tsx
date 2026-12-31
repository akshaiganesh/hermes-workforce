import { createBrowserRouter } from 'react-router'
import { AgentPage, AgentsPage } from './features/agents/pages.tsx'
import { ApprovalsPage } from './features/approvals/pages.tsx'
import { ChatPage, ChatsPage, GroupPage } from './features/conversations/pages.tsx'
import { HomePage } from './features/home/pages.tsx'
import { PairPage } from './features/pairing/PairPage.tsx'
import { SettingsPage } from './features/settings/SettingsPage.tsx'
import { TaskPage, TasksPage } from './features/tasks/pages.tsx'
import { PageError } from './shell/PageError.tsx'
import { PairedOnly } from './shell/PairedOnly.tsx'
import { Page } from './ui/Page.tsx'

export const router = createBrowserRouter([
  { path: '/pair', Component: PairPage, ErrorBoundary: PageError },
  {
    Component: PairedOnly, ErrorBoundary: PageError,
    // A page that breaks is replaced on its own; the navigation around it stays.
    children: [{ ErrorBoundary: PageError, children: [
      { path: '/', Component: HomePage },
      { path: '/chats', Component: ChatsPage },
      { path: '/chats/:agentId/:id', Component: ChatPage },
      { path: '/groups/:id', Component: GroupPage },
      { path: '/agents', Component: AgentsPage },
      { path: '/agents/:id', Component: AgentPage },
      { path: '/tasks', Component: TasksPage },
      { path: '/tasks/:id', Component: TaskPage },
      { path: '/approvals', Component: ApprovalsPage },
      { path: '/settings', Component: SettingsPage },
      { path: '*', element: <Page title="Page not found"><p>There is nothing at this address.</p></Page> },
    ] }],
  },
])
