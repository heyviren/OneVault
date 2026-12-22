import { hostOf } from './health';
import type { Entry } from './types';

// Popular sites that let you sign in with an authenticator app.
const SITES = [
  'google.com', 'microsoft.com', 'live.com', 'github.com', 'gitlab.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com',
  'linkedin.com', 'amazon.com', 'amazon.in', 'paypal.com', 'dropbox.com', 'discord.com', 'reddit.com', 'slack.com', 'notion.so', 'figma.com',
  'shopify.com', 'stripe.com', 'cloudflare.com', 'vercel.com', 'supabase.com', 'npmjs.com', 'digitalocean.com', 'heroku.com', 'atlassian.com',
  'openai.com', 'epicgames.com', 'ubisoft.com', 'ea.com', 'twitch.tv', 'tiktok.com', 'snapchat.com', 'pinterest.com', 'wordpress.com', 'zoom.us',
  'proton.me', 'coinbase.com', 'binance.com', 'kraken.com', 'zerodha.com', 'godaddy.com', 'namecheap.com', 'mailchimp.com', 'hubspot.com', 'zoho.com',
];

/** Logins for sites that offer two-factor codes but have none saved here. */
export function missingTwoFactor(entries: Entry[]): Set<string> {
  return new Set(
    entries
      .filter((e) => {
        if (e.type !== 'login' || e.deletedAt || e.archivedAt || e.totp || !e.url) return false;
        const host = hostOf(e.url);
        return SITES.some((s) => host === s || host.endsWith(`.${s}`));
      })
      .map((e) => e.id),
  );
}
