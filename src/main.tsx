import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { SharePage } from './components/SharePage';
import { parseShareUrl } from './lib/share';
import './styles.css';

// Links in confirmation emails come back with a session in the address. Don't leave it in the history.
if (location.hash.includes('access_token=')) history.replaceState(null, '', location.pathname);

if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const shared = parseShareUrl(location.hash);
// Opening a share link in a tab that already shows OneVault only changes the hash.
window.addEventListener('hashchange', () => location.hash.startsWith('#share/') && location.reload());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {shared ? <SharePage link={shared} /> : <App />}
  </StrictMode>,
);
