// Admin entry (PLAN 13.1): React 19, react-router 7 and TanStack Query 5 (D53). The tokens and base styles are
// plain CSS files that Vite bundles into one stylesheet, so the CSP needs no inline styles or scripts (14.6).
import './ui/tokens.css';
import './ui/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './app/AdminApp';
import { createQueryClient } from './app/queryClient';
import { createAdminRouter } from './app/router';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <AdminApp queryClient={createQueryClient()} router={createAdminRouter()} />
    </StrictMode>,
  );
}
