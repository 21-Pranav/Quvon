import { Component } from "react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    console.error("UI error", error, info);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="chat-state-screen">
        <div className="chat-state-box chat-state-box--warning">
          <span className="chat-state-box__tag">// ERROR</span>
          <h1 className="chat-state-box__title">Something went wrong</h1>
          <p className="chat-state-box__desc">Reload the page to continue.</p>
          <button className="btn btn-primary btn-md" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
