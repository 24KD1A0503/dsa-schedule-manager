'use client';
import React from 'react';
/** Never show a blank page: catches render errors AND uncaught script errors, always offers recovery. */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { err: String((e as Error)?.message ?? e) }; }
  componentDidMount() {
    window.addEventListener('error', (e) => { if (/Minified React error #(418|419|422|423|425)|hydrat/i.test(e.message)) return; /* recoverable: React re-renders on the client */ this.setState({ err: e.message }); });
    window.addEventListener('unhandledrejection', (e) => console.error('Unhandled:', e.reason));
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div style={{ maxWidth: 560, margin: '12vh auto', padding: 20 }} className="card">
        <h2 style={{ marginTop: 0 }}>Something went wrong</h2>
        <p style={{ color: 'var(--mu)' }}>{this.state.err}</p>
        <p>Your cloud progress is safe. Try reloading; if the problem persists, clear this device's local cache (cloud data is not touched).</p>
        <button className="btn p" onClick={() => location.reload()}>Reload</button>{' '}
        <button className="btn d" onClick={() => { try { localStorage.removeItem('dsa-sm:cache:v1'); } catch {} location.reload(); }}>Clear local cache &amp; reload</button>
      </div>
    );
  }
}
