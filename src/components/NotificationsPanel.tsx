import { useState } from 'react';
import type { Cloud } from '../lib/cloud';
import { pushOn, pushSupport, turnOffPush, turnOnPush } from '../lib/push';

export function NotificationsPanel({ cloud, email }: { cloud: Cloud; email: string }) {
  const support = pushSupport();
  const [on, setOn] = useState(() => pushOn(email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      await (on ? turnOffPush(cloud, email) : turnOnPush(cloud, email));
      setOn(!on);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <section className="panel stack">
      <h2 id="set-notifications" tabIndex={-1}>Notifications</h2>
      {support === 'install' ? (
        <p className="muted">On iPhone and iPad, first add OneVault to your Home Screen: tap Share, then Add to Home Screen. Open it from there and come back to this page.</p>
      ) : support === 'none' ? (
        <p className="muted">This browser does not support notifications.</p>
      ) : support === 'blocked' ? (
        <p className="muted">Notifications are blocked for OneVault. Allow them in your device or browser settings, then reload.</p>
      ) : (
        <>
          <p className="muted">{on ? 'On for this user on this device.' : 'Get a notification here when a reminder is due, even when OneVault is locked or closed.'}</p>
          <p className="small muted">The reminder's title shows on your lock screen.</p>
          <div><button className={`btn ${on ? '' : 'btn--primary'}`} onClick={toggle} disabled={busy}>{busy ? 'One moment…' : on ? 'Turn off notifications' : 'Turn on notifications'}</button></div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
