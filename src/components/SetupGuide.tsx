import { useEffect, useState } from 'react';
import { biometricAvailable, biometricEnabled, biometricName } from '../lib/biometric';
import { isAppleMobile, isInstalled } from '../lib/device';
import { pushOn, pushSupport } from '../lib/push';
import type { VaultSettings } from '../lib/types';
import { Meter } from './ExpensesPanel';
import { Back } from './Icons';

interface Props {
  email: string;
  setup: VaultSettings['setup'];
  hasLogin: boolean;
  recoverable: boolean;
  /** Null until it is known. */
  connected: boolean | null;
  onOpenSettings: (section: string) => void;
  onOpenAssistant: () => void;
  onHide: () => void;
}

/** What is left to set up. Goes away by itself when everything is done. */
export function SetupGuide({ email, setup, hasLogin, recoverable, connected, onOpenSettings, onOpenAssistant, onHide }: Props) {
  const [face, setFace] = useState<boolean | null>(null);
  useEffect(() => { biometricAvailable().then(setFace, () => setFace(false)); }, []);
  if (setup?.hidden || connected === null || face === null) return null;

  const push = pushSupport();
  const steps = [
    ...(isAppleMobile() ? [{ name: 'Add OneVault to your Home Screen', about: 'Opens full screen and allows notifications', done: isInstalled(), open: () => onOpenSettings('install') }] : []),
    ...(face ? [{ name: `Unlock with ${biometricName()}`, about: 'Faster than typing your master password', done: biometricEnabled(email), open: () => onOpenSettings('biometric') }] : []),
    { name: 'Bring your passwords', about: 'Import them from your browser or another app', done: hasLogin, open: () => onOpenSettings('import') },
    { name: 'Make a recovery code', about: 'The only way to set a new master password if you forget yours', done: recoverable, open: () => onOpenSettings('recovery') },
    ...(push === 'ok' ? [{ name: 'Turn on notifications', about: 'Reminders reach you when OneVault is closed', done: pushOn(email), open: () => onOpenSettings('notifications') }] : []),
    { name: 'Connect Claude or ChatGPT', about: 'Let it add notes, reminders and expenses', done: connected, open: onOpenAssistant },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <section className="panel stack setup" aria-label="Finish setting up">
      <div className="health__row"><h2>Finish setting up</h2><button className="link small" onClick={onHide}>Hide</button></div>
      <div className="setup__progress"><Meter value={done} max={steps.length} plain /><span className="small muted">{done} of {steps.length} done</span></div>
      <ul className="people">
        {steps.filter((s) => !s.done).map((s) => (
          <li key={s.name}><button className="item" onClick={s.open}><span className="setup__dot" /><span className="item__text"><span className="item__title">{s.name}</span><span className="item__sub">{s.about}</span></span><Back className="find__arrow" width={16} height={16} /></button></li>
        ))}
      </ul>
    </section>
  );
}
