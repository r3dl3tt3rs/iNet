# I-Net relay

A small Cloudflare Worker that fetches what a browser cannot, for I-Net only:

- recent headlines for any firm (Google News search), private firms included;
- SEC 8-K filings with Item 5.02 (an officer or director appointed or leaving) for listed firms.

It is not a general proxy. It answers only `/health`, `/news` and `/sec/leadership`, and only for requests carrying your token. Nothing personal is in this code; your token and email live in Cloudflare.

## Set up (about 10 minutes, free)

1. Create an account at https://dash.cloudflare.com/sign-up.
2. Workers and Pages, Create, Create Worker. Name it `inet-relay`, deploy the starter.
3. Edit code: replace everything with `worker.js` from this folder. Deploy.
4. Settings, Variables and secrets:
   - `TOKEN` (secret): a long random string.
   - `SEC_UA` (secret): `I-Net personal app you@example.com` (the SEC asks automated requests to name a contact).
   - `ORIGIN` (text): `https://YOUR-USERNAME.github.io` (your app's address, domain only; required)
5. In I-Net, Settings, Market data, Relay: paste the Worker address (`https://inet-relay.<you>.workers.dev`) and the token. Test.

Answers are cached at the edge (news 15 minutes, SEC one hour) and in I-Net (news 3 hours, SEC checks once a day).
