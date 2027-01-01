import { createBrowserRouter } from 'react-router'
import { ManagePage } from './features/agents/Manage.tsx'
import { NewBotRoute } from './features/agents/NewBot.tsx'
import { AgentPage, AgentsPage } from './features/agents/pages.tsx'
import { ApprovalsPage } from './features/approvals/pages.tsx'
import { ActivityPage } from './features/activity/pages.tsx'
import { ChatPage, ChatsPage, DraftPage } from './features/conversations/pages.tsx'
import { GoalPage, GoalsPage } from './features/goals/pages.tsx'
import { GroupPage, GroupsPage } from './features/groups/pages.tsx'
import { HomePage } from './features/home/pages.tsx'
import { MemoriesPage, MemoryPage } from './features/memory/pages.tsx'
import { PairPage } from './features/pairing/PairPage.tsx'
import { SecurityPage } from './features/security/pages.tsx'
import { SettingsRoute } from './features/settings/SettingsRoute.tsx'
import { BoardPage, NewTaskPage, TaskPage } from './features/tasks/pages.tsx'
import { MorePage } from './shell/More.tsx'
import { PageError } from './shell/PageError.tsx'
import { PairedOnly } from './shell/PairedOnly.tsx'
import { Start } from './shell/Start.tsx'
import { Page } from './ui/Page.tsx'

export const router = createBrowserRouter([
  { path: '/pair', Component: PairPage, ErrorBoundary: PageError },
  {
    Component: PairedOnly, ErrorBoundary: PageError,
    // A page that breaks is replaced on its own; the navigation around it stays.
    children: [{ ErrorBoundary: PageError, children: [
      { path: '/', Component: Start },
      { path: '/home', Component: HomePage },
      { path: '/chats', Component: ChatsPage },
      { path: '/chats/:agentId', Component: DraftPage },
      { path: '/chats/:agentId/:id', Component: ChatPage },
      { path: '/groups', Component: GroupsPage },
      { path: '/groups/:id', Component: GroupPage },
      { path: '/agents', Component: AgentsPage },
      { path: '/agents/new', Component: NewBotRoute },
      { path: '/agents/:id', Component: AgentPage },
      { path: '/agents/:id/edit', Component: ManagePage },
      { path: '/tasks', Component: BoardPage },
      { path: '/tasks/new', Component: NewTaskPage },
      { path: '/tasks/:id', Component: TaskPage },
      { path: '/goals', Component: GoalsPage },
      { path: '/goals/:id', Component: GoalPage },
      { path: '/approvals', Component: ApprovalsPage },
      { path: '/memory', Component: MemoriesPage },
      { path: '/memory/:owner', Component: MemoryPage },
      { path: '/activity', Component: ActivityPage },
      { path: '/security', Component: SecurityPage },
      { path: '/more', Component: MorePage },
      { path: '/settings', Component: SettingsRoute },
      { path: '*', element: <Page title="Page not found"><p>There is nothing at this address.</p></Page> },
    ] }],
  },
])
