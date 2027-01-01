import { Component, type ReactNode } from 'react'

/** Shows `instead` in place of a part that broke, so that the rest of the app stays. */
export class Boundary extends Component<{ instead: ReactNode; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  override render() { return this.state.broken ? this.props.instead : this.props.children }
}
