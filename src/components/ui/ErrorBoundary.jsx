import { Component } from 'react'
import { reportError } from '../../lib/errorReport'

// If a screen crashes, show a calm message with one big button instead of a blank white page.
// The error is reported so it can be fixed. Typed orders are safe in the database only once
// saved, so the message says to check the order list.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    reportError(error, { where: 'screen', componentStack: info?.componentStack })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="grid min-h-dvh place-items-center bg-puti p-6">
        <section className="w-full max-w-sm space-y-4 rounded-card border border-line bg-surface p-6 text-center shadow-raised">
          <p className="text-4xl" aria-hidden="true">😕</p>
          <h1 className="text-section text-uling">Something went wrong</h1>
          <p className="text-base text-muted">
            Tap the button to start again. Saved orders are safe. If you were typing a new order, check the order list before typing it again.
          </p>
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="min-h-14 w-full rounded-control bg-tina-700 px-4 text-lg font-semibold text-white"
          >
            Start again
          </button>
        </section>
      </main>
    )
  }
}
