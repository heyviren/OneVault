// Sends notifications for due reminders. Called every minute by the database (see
// migrations/*_schedule_reminders.sql) with a secret only the database knows, which push_claim checks.
import { newSenderKeys, sendPush, type Device, type SenderKeys } from './webpush.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Promise<Response>): void };

const CONTACT = 'https://onevault-phi.vercel.app';

interface Claim {
  public_key: string | null;
  private_key: JsonWebKey | null;
  reminders: { id: string; title: string; due_at: string; devices: Device[] }[];
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${name} failed`), { status: res.status });
  return (body ? JSON.parse(body) : undefined) as T;
}

Deno.serve(async (req) => {
  try {
    const claim = await rpc<Claim>('push_claim', { p_secret: req.headers.get('x-cron-secret') ?? '' });
    if (!claim.public_key || !claim.private_key) {
      const fresh = await newSenderKeys();
      await rpc('push_set_keys', { p_public: fresh.publicKey, p_private: fresh.privateKey });
      // Devices can only subscribe once the key exists, so there is nothing to send yet.
      return Response.json({ ready: true });
    }
    const keys: SenderKeys = { publicKey: claim.public_key, privateKey: claim.private_key };
    const retry: string[] = [];
    const gone = new Set<string>();
    await Promise.all(
      claim.reminders.map(async (r) => {
        const message = JSON.stringify({ id: r.id, title: r.title, due_at: r.due_at });
        const results = await Promise.all(r.devices.map(async (d) => {
          const result = await sendPush(d, message, keys, CONTACT);
          if (result === 'gone') gone.add(d.endpoint);
          return result;
        }));
        if (!results.includes('sent') && results.includes('failed')) retry.push(r.id);
      }),
    );
    if (retry.length || gone.size) await rpc('push_report', { p_retry: retry, p_gone: [...gone] });
    return Response.json({ reminders: claim.reminders.length, retry: retry.length, gone: gone.size });
  } catch (err) {
    const denied = (err as { status?: number }).status === 401;
    return Response.json({ error: denied ? 'Not allowed' : 'Failed' }, { status: denied ? 401 : 500 });
  }
});
