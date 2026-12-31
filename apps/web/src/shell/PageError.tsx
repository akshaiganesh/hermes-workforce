import { Button } from '../ui/Button.tsx'
import { Notice } from '../ui/Notice.tsx'
import { Page } from '../ui/Page.tsx'

export function PageError() {
  return (
    <Page title="This page stopped working">
      <Notice kind="error">Something went wrong while showing this page. Nothing was sent or changed by this.</Notice>
      <Button onClick={() => window.location.reload()}>Reload</Button>
    </Page>
  )
}
