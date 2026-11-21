import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/index.css';

// 全局兜底：捕获所有未处理的 Promise rejection，防止静默崩溃，保留可追溯日志。
// ErrorBoundary 无法拦截 Promise rejection，此处作为最后一道可观测性防线。
window.addEventListener('unhandledrejection', (event) => {
  console.error('[UnhandledRejection]', event.reason);
  const reason = event.reason instanceof Error ? event.reason.stack ?? event.reason.message : String(event.reason);
  void window.electronAPI.reportError('unhandledrejection', reason).catch(() => {});
});

window.addEventListener('error', (event) => {
  const detail = event.error instanceof Error ? event.error.stack ?? event.error.message : event.message;
  void window.electronAPI.reportError('uncaught', detail).catch(() => {});
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
