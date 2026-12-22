import { useEffect, useMemo, useState } from 'react';
import { parseTotp, totpCode } from '../lib/totp';
import { Field } from './Field';

/** Live two-factor code with the seconds left before it changes. */
export function TotpField({ secret, clipboardClearSeconds }: { secret: string; clipboardClearSeconds: number }) {
  const config = useMemo(() => parseTotp(secret), [secret]);
  const [now, setNow] = useState(Date.now);
  const [code, setCode] = useState('');
  const step = config ? Math.floor(now / 1000 / config.period) : 0;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!config) return;
    let current = true;
    totpCode(config, step * config.period * 1000).then((c) => current && setCode(c));
    return () => { current = false; };
  }, [config, step]);

  if (!config) return <Field label="Two-factor key (not valid)" value={secret} secret clipboardClearSeconds={clipboardClearSeconds} />;
  const left = config.period - (Math.floor(now / 1000) % config.period);
  const half = Math.ceil(config.digits / 2);
  return (
    <Field
      label={`Two-factor code · changes in ${left}s`}
      copyLabel="Two-factor code"
      value={code}
      mono
      sensitive
      clipboardClearSeconds={clipboardClearSeconds}
      format={(c) => `${c.slice(0, half)} ${c.slice(half)}`}
    />
  );
}
