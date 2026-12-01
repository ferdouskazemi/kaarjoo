import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './i18n';
import './styles/index.css';
import { commands } from './bindings';
import { installExternalLinkHandler } from './utils/externalLinks';

// Links that open a new window do nothing inside the app's window: open them in the browser.
if ('__TAURI_INTERNALS__' in window) {
  installExternalLinkHandler(document, async (url) => {
    const res = await commands.systemOpenUrl(url);
    if (res.status === 'error') throw new Error(res.error);
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5000,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>
);
