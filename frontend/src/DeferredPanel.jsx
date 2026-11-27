import { Component, Suspense } from 'react';

// Keep a failed route download from taking down the persistent site shell.
export class DeferredPanel extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div className="notice error" role="alert">页面资源加载失败，请检查网络后重试。<button onClick={() => window.location.reload()}>重新加载页面</button></div>;
    return <Suspense fallback={<p role="status">正在打开页面…</p>}>{this.props.children}</Suspense>;
  }
}
