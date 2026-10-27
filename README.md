# Batiyao developer sample

A small, complete web app that lets a person **Connect with Batiyao** and then
uses every capability of the [Batiyao API](https://developer.batiyao.com):
reading their profile, feed, notifications and chats, publishing a post,
uploading media and posting a story — and disconnecting again.

It is plain Node.js with **no dependencies**: clone it, add your app's client
ID, and run it on `localhost`.

It also has a **mini app**: [Wingbeat](miniapp/wingbeat), a small flying game
that runs *inside* Batiyao, with the SDK and tools to build your own — see
[Mini apps](#mini-apps).

## What you need

- **Node.js 18 or newer** (it uses the built-in `fetch`).
- **A Batiyao account** — any account can register apps; there is no separate
  developer sign-up.

## Run it on localhost

1. **Register an app.** Sign in at
   [batiyao.com → Settings → Developer](https://batiyao.com/settings/developer)
   and choose **Register an app**. Add this redirect URI, exactly:

   ```
   http://localhost:3000/callback
   ```

   `http://localhost` is allowed while you test; anything else must be
   `https://`. You get a **client ID** straight away. It is public: Batiyao
   issues no client secret, and PKCE is what secures the sign-in.

2. **Configure the sample.**

   ```bash
   git clone https://github.com/batiyao-app/developer-sample.git
   cd developer-sample
   cp .env.example .env
   # put your client ID in BATIYAO_CLIENT_ID
   ```

3. **Start it.**

   ```bash
   npm start
   ```

   Open <http://localhost:3000>, choose the permissions to ask for, and
   select **Connect with Batiyao**. Batiyao shows a consent screen naming your
   app and the permissions; approve it and you are back in the sample,
   connected.

To use another port, set both `PORT` and `REDIRECT_URI` in `.env`, and
register that redirect URI on your app too.

## What it shows

| Page | API call | Permission | Cost |
|---|---|---|---|
| Profile | `GET /v1/profile` | `read:feed` | free |
| Feed | `GET /v1/updates?limit=` | `read:feed` | free |
| A single post | `GET /v1/posts/{id}` | `read:feed` | free |
| Notifications | `GET /v1/notifications` | `read:notifications` | free |
| Chats, and one conversation | `GET /v1/chat`, `GET /v1/chat?conversation_id=` | `read:chat` | free |
| New post | `POST /v1/posts` | `write:post` | **1.0 BuckBuck** |
| Upload media | `POST /v1/media` | `write:media` | free |
| Post a story | `POST /v1/stories` | `write:post` + `write:media` | free |
| Disconnect | `POST /oauth/revoke` | — | — |

Ask for the fewest permissions you need. A person can switch any of them off
later in Batiyao → Settings → Connected apps, and that takes effect on your
very next request.

## How it works

Everything Batiyao-specific is in two files, written to be read:

- [`lib/oauth.js`](lib/oauth.js) — the sign-in: PKCE (S256), the authorize
  URL, the code exchange, refresh, and revoke.
- [`lib/api.js`](lib/api.js) — a client for `https://api.batiyao.com/v1`
  that keeps the token fresh and turns status codes into plain outcomes.

[`server.js`](server.js) is the web app around them.

### Connecting (OAuth 2.1 with PKCE)

1. `/connect` makes a fresh PKCE verifier and `state` for this attempt, keeps
   them in the server-side session, and sends the person to
   `https://api.batiyao.com/oauth/authorize` with the challenge.
2. Batiyao shows its consent screen and redirects back to `/callback` with a
   one-time `code`.
3. `/callback` checks that `state` is the one this session started with
   (otherwise the callback belongs to someone else's sign-in), then exchanges
   the code **and the verifier** at `/oauth/token`.

Discovery document:
`https://api.batiyao.com/.well-known/oauth-authorization-server`.

### Tokens

- **Tokens never reach the browser.** The browser holds only an `HttpOnly`
  session cookie; the tokens stay in the server's session.
- **Access tokens last an hour.** The client refreshes a minute before
  expiry, and once more if Batiyao rejects a token early.
- **Refresh tokens rotate.** Each refresh returns a new refresh token and the
  old one stops working, so always store the one you get back.
- **Disconnect** posts the **access token** to `/oauth/revoke`, which ends the
  whole connection on the person's account.

### Things about the API worth knowing

- **Results come in an envelope:** `{"result": "..."}`. For reads, the string
  is a one-line label (`UNTRUSTED PLATFORM DATA (feed) — …`) followed by a JSON
  document. The label is a reminder that the content was written by people:
  **escape everything you display** (this sample does, everywhere).
  `unwrap()` in [`lib/support.js`](lib/support.js) returns the parsed document.
- **Media upload** answers with a sentence whose last line is the media
  reference. Pass that string, unchanged, in a post's `media_urls`; don't
  build or parse it.
- **Posts:** at most 500 characters (an emoji counts as one), **no typed
  `#hashtags`** (Batiyao adds them and rejects typed ones), links bare and on
  their own line at the end. Set `content_rating` honestly (`sfw`,
  `suggestive`, `nsfw`); when unsure, choose the more restrictive one.
- **Stories** reach every follower, including people under 18, so they must
  be suitable for everyone (`content_rating: "sfw"`). They disappear after 48
  hours.
- **Chats:** apps get conversation and member ids, not names, and never see
  a conversation that includes a minor. Don't fetch or show a chat
  attachment's URL; say what it is in words.

### When Batiyao says no

| Status | Means | What this sample does |
|---|---|---|
| 400 | Batiyao refused what was sent: too long, a typed `#hashtag`, a rating it doesn't accept — or **not enough BuckBuck**, which comes back as `post creation failed: status 402`. The message is written for people | Shows the message; for a low balance says so plainly (nothing was spent); doesn't retry |
| 401 | No token was sent | Asks the person to connect |
| 403 | The token is no longer good (expired, or the person disconnected the app), **or** a permission is missing or switched off, **or** this account may not do this (accounts of minors are restricted). Batiyao doesn't say which | Tries one refresh. If the refresh fails (`invalid_grant`, "connection revoked"), the app was disconnected: asks the person to connect again. If a fresh token still gets 403, it's a permission: shows the message, doesn't re-ask for consent |
| 429 | Too many requests | Asks the person to wait |

### Spending someone's BuckBuck

Publishing a post costs 1.0 BuckBuck from the person's balance and cannot be
undone. The sample **asks before it spends**: the post form has a
confirmation box, and nothing is published without it. Never spend on a
schedule or in a loop — see [Costs](https://developer.batiyao.com/costs.html).

## Before you build on this for real

The sample keeps things short on purpose. For production:

- Serve over **https** and register an `https://` redirect URI.
- Store sessions in a persistent, encrypted store and mark the cookie
  `Secure` (here they live in memory; a restart signs everyone out).
- Keep the `state` and CSRF checks.

## Mini apps

A mini app is a different kind of thing from the web app above: a folder of
HTML, CSS and JavaScript that Batiyao hosts and runs for people, sealed off
from the internet. You host nothing. The full guide is at
<https://developer.batiyao.com/miniapps>.

| | |
|---|---|
| [`miniapp-sdk/batiyao-miniapp.js`](miniapp-sdk/batiyao-miniapp.js) | The SDK (1.13.0): one file, copy it into your app. `ready`, `getContext` (with `link` when opened from an invite link, and `input`, `screen` and `tier` on a TV), `storage`, `pay`, `share`, `pickImage`, `pickVideo`, `getNickname`, `db`, `multiplayer` (with `invite()`), `ai` (BGen pictures, BAudio sounds, Batiyao AI answers), `cast` (a TV view), `tv` (running on a TV itself: `backResult`, `askText`), `capability`, `supports`, `getPurchases`, `consume`, `close`, and the `closed` event (opened on another device). |
| [`miniapp-sdk/batiyao-cast.js`](miniapp-sdk/batiyao-cast.js) | The TV page's SDK (1.2.0), for an app with a TV view: `BatiyaoCast.ready`, `send`, `on('message' \| 'ended')`. Your TV page's uncaught errors go to the casting phone's log (a TV has no console you can see). Sound on the TV starts by itself: nobody can tap a TV, and Batiyao lets the page play without a tap. |
| [`miniapp/wingbeat/`](miniapp/wingbeat) | The sample game: saved best score, a consumable (golden feathers), a permanent purchase (night sky), and "Share my score" (a score card drawn on a canvas, offered with `share()`). Live on Batiyao — open Mini apps and play it. |
| [`tools/miniapp-simulator.js`](tools/miniapp-simulator.js) | A stand-in for Batiyao on your machine: same sandbox, a payment sheet from your manifest, share and photo/video sheets, nicknames, a shared store and multiplayer across tabs, a TV beside the phone (casting), a simulated TV that runs the app with a remote (`/?device=tv`), "Open on another device", a log of every SDK call. |
| [`tools/pack-miniapp.js`](tools/pack-miniapp.js) | Checks the folder against Batiyao's upload rules and zips it. |

```bash
npm run miniapp                         # simulate Wingbeat at http://localhost:3100
npm run miniapp -- path/to/your-app     # or your own folder

# Register your app on batiyao.com → Mini apps → Built by me → New app,
# then pack it with the App ID you were given:
npm run pack:miniapp -- miniapp/wingbeat --app-id ma_abcdefgh23
```

Upload the zip on your app's page and press **Test**: that runs your version
exactly as people will see it, with payments that move nothing. An admin
reviews each version; if nobody acts within an hour it goes live by itself.

The rules that shape the code:

- **Bundle everything, with relative paths.** Nothing outside the folder
  loads: no CDN, no remote font, no `fetch` to another host — except **at
  most two addresses of your own**, declared in `manifest.json`:

  ```json
  "network": [{ "url": "https://api.example.com", "purpose": "Saves your scores to the weekly leaderboard." }]
  ```

  Each `url` is a bare `https://` base address (no path). `https://*.example.com`
  is example.com **and all its subdomains**; it is its own entry, approved
  explicitly (approving example.com never covers a subdomain), and it must be
  over a domain you own — `*.com`, `*.co.uk`, `*.github.io` are refused.
  **Testing network access in the simulator** — no account or approval
  needed; the simulator treats every declared address as already approved:
  1. Add the address to `manifest.json`, e.g.
     `"network": [{"url": "https://api.yourgame.com", "purpose": "Saves scores."}]`
     (or `https://*.yourgame.com` for the domain and all its subdomains).
  2. `npm run miniapp -- path/to/your/folder` (or press **Reload** if it is
     running) and open http://localhost:3100. The terminal prints
     `network: https://api.yourgame.com is let through`.
  3. Your server must answer `Origin: null` with CORS
     (`Access-Control-Allow-Origin: *`, and the `OPTIONS` preflight for
     JSON/headers), without cookies.
  4. In the browser console, a *CSP* error means the host isn't declared
     exactly; a *CORS* error means your server's headers. Everything not
     declared stays blocked, as on Batiyao.
  5. **Admin review (simulated)**, at the top of the simulator's side panel,
     lists each declared address and AI capability with **Approve** /
     **Decline**. Everything starts approved; Decline one to see how your app
     behaves when an admin says no (an address change reloads the app).
  6. `npm run pack:miniapp` checks the addresses the way Batiyao's upload
     does; after upload, a **Test** run on Batiyao reaches them before an
     admin decides.
  The simulator re-reads `manifest.json` on every load, so an address you add
  is let through on **Reload**. Blocked anyway? The console says why: a CSP
  error means the host isn't declared (exactly — subdomains need their own
  entry or a wildcard); a CORS error means the server didn't allow
  `Origin: null`; streams inside a playlist (M3U/PLS/HLS) must be on declared
  `https://` addresses too. A Batiyao admin
  approves each one; until then, and for every other host, requests are
  blocked. Your app may `fetch`, use WebSockets (`wss://` on the same host)
  and show images, sound and video from an approved address — never load
  scripts, styles or fonts from it. People and guardians see the addresses
  before they open your app. Requests come from an opaque origin
  (`Origin: null`) with no cookies: answer with CORS
  (`Access-Control-Allow-Origin: *`) and authenticate with what your app
  sends. Put `"network"` in `requires` if your app is useless offline. The
  simulator lets declared addresses through as if approved. Details:
  <https://developer.batiyao.com/miniapps.md> section 13.
- **Where your app is offered.** Leave `"platforms"` out of the manifest
  and your app is offered everywhere: the Android app, the iPhone app and
  batiyao.com (and Google TV, only with a `tv` block — see below). To leave some out, list the others:
  `"platforms": ["android", "web"]`. Batiyao may take an app off a platform
  too (app store rules, usually) and tells you if it does. Test runs are on
  the website and in the Android app; the iPhone app has none. Details:
  <https://developer.batiyao.com/miniapps.md> section 15.2.
- **Show something on a TV** (SDK 1.12.0): a Chromecast from either phone,
  an Apple TV from an iPhone. Your app never goes to the TV — a **TV page**
  of its own does, named in the manifest and reviewed with your version:

  ```json
  "cast": { "entry": "tv.html", "purpose": "Shows the board so the room can watch." }
  ```

  `entry` is an `.html` page of the bundle other than your app's `entry`,
  and it may not lead to any other page (a TV is given only that page and
  your other files, at the same paths as in your folder); `orientation` is `"landscape"` if you give it, and
  `purpose` is 10-140 characters. Offer a view the whole room shares — the
  board, the scores, a replay — never the private parts of a game. On the
  phone:

  ```js
  Batiyao.cast.setAvailable(true);            // Batiyao's TV button appears; the person taps it
  Batiyao.on('cast.state', ({ state }) => {   // 'connected' | 'disconnected', never which TV
    if (state === 'connected') Batiyao.cast.send({ board, scores });
  });
  Batiyao.on('cast.message', (data) => {});   // what the TV page sent
  ```

  `tv.html` includes [`batiyao-cast.js`](miniapp-sdk/batiyao-cast.js):
  `BatiyaoCast.ready()` once it has drawn, `BatiyaoCast.on('message', fn)`,
  `BatiyaoCast.send(data)` back, `on('ended', fn)`. It has no person, no
  storage and no `Batiyao.*` calls. Both ways a message is at most 16 KB as
  JSON, 30 a second (`CAST_LIMIT`); `send()` with no TV rejects
  `NOT_CASTING`. Messages take a moment: send the game's state and let the
  TV page draw and animate it — it is not a video of the phone. Design it
  for 1920 x 1080 seen from across a room: big type, no taps. Your app can
  never start casting. The website doesn't cast: there, and on an older
  Batiyao, `supports('cast')` is false, `setAvailable()` does nothing and
  `state()` is `'disconnected'`. In the simulator the TV pane shows your TV
  page beside the phone, with Batiyao's TV button, a "TV connected" switch
  and a delay (or `/?cast_delay=300`, in milliseconds).
- **Run on a TV** (SDK 1.13.0): your app itself on Google TV, played with the
  remote or a game controller — a different thing from casting above, where
  the phone runs your app. Opt in per version with a `tv` block:

  ```json
  "tv": { "entry": "tv.html", "input": ["remote"], "tier": "b", "purpose": "The board game, played with the remote." }
  ```

  `entry` is optional (your app's `entry` otherwise), `input` lists `remote`
  and/or `gamepad` (no `remote` means `"requires": ["gamepad"]`), `players`
  is optional, `tier` is `a` (4 GB TVs, the default) or `b` (every Google
  TV), `purpose` is 10-140 characters. Not with `orientation: "portrait"`,
  and not with a `requires` a TV lacks (`pickImage`, `pickVideo`, `share`,
  `shareMedia`, `media.background`, `cast`, `ai.*`). The page sees 960 x
  540 CSS px at devicePixelRatio 2 with a 48 x 27 safe area; the remote's
  keys arrive as `keydown` (`ArrowUp`…, `Enter`, `Media*`; `preventDefault()`
  the arrows you use or the TV's spatial navigation moves focus too). Back
  never reaches the page:

  ```js
  Batiyao.on('back', ({ id }) => Batiyao.tv.backResult(id, closeMyMenu()));  // within 300 ms; false = Batiyao closes the app
  Batiyao.on('input', ({ input }) => {});                                     // a controller came or went
  const name = await Batiyao.tv.askText({ title: 'Name your team', kind: 'name' }); // typed on the phone; null if closed
  ```

  Off a TV these do nothing (`askText` resolves `null`). In the simulator,
  "Runs on a TV" → **Run it on a simulated TV** (or `/?device=tv`): a
  960 x 540 screen with the safe area, a remote (and your keyboard:
  arrows, Enter, Backspace/Escape = Back, P = play/pause), Back's rules
  (300 ms, held, three in a row), a tier-b switch and an approximate CPU
  slow-down, your game controller, and a warning when an arrow key isn't
  `preventDefault()`ed. Details:
  <https://developer.batiyao.com/miniapps.md> section 16.
- **One device at a time** (SDK 1.13.0): a person runs your app on one
  device at a time. If they open it elsewhere, your app hears
  `Batiyao.on('closed', ({ reason, device_name }) => …)` with
  `opened_elsewhere`, its calls answer `RUN_ENDED`, and Batiyao closes it —
  so save as you go. The simulator's **Open on another device** button
  plays it. Details: section 17.
- **Batiyao draws the payment sheet, not you.** Call `Batiyao.pay({ product })`
  from a tap; the price and wording come from your reviewed manifest.
- **Batiyao draws the share sheet too.** `Batiyao.share({ image: canvas, text })`
  from a tap; the person picks story, post or chat and decides. Your app only
  hears that the sheet closed — never reward or require sharing.
  Since SDK 1.6.0 it also takes a video (`{ video: blob }`, up to 20 MB and
  60 s) or a sound (`{ audio: blob }`, up to 10 MB and 5 minutes, optionally
  with `image`, the picture it is shown with in a post or story — else your
  icon). Batiyao re-encodes it first (MP4 / M4A, metadata gone); a video goes
  to a story (30 s at most), a post or a chat, a sound to a chat, or to a post
  or story as a video of the picture with the sound. Check
  `supports('shareMedia')`. Details: <https://developer.batiyao.com/miniapps.md>
  section 8.
- **Keep what your app makes on the device with `Batiyao.files`** (SDK
  1.6.0): `files.save(name, blob)`, `files.get(name)`, `files.list()`,
  `files.remove(name)`, `files.usage()`. Pictures, sounds and videos only
  (the type comes from the bytes), 50 MB a file, 200 MB and 500 files per
  person per app, never uploaded and only on that device. Pictures and
  sounds from `Batiyao.ai` fit straight in. Check `supports('files')`.
  Details: <https://developer.batiyao.com/miniapps.md> section 10.4.
- **Let Batiyao play your sound with `Batiyao.audio`** (SDK 1.9.0):
  `audio.play({ src, title, artist, background })` or
  `audio.play({ tracks, index, background })`, then `pause`, `resume`,
  `stop`, `seek(ms)`, `next`, `previous`, `state`. Your app hands over
  tracks — a file of its own (`{ file: 'lesson1.mp3' }`), a `Blob` it made,
  or an https address of yours it may read — and **Batiyao's own player**
  (the one voice messages use) plays them, with its bar above your app. One
  player, one app at a time; the person can always stop it.

  ```js
  if (await Batiyao.supports('audio')) {
    playButton.onclick = async () => {        // from a tap
      const st = await Batiyao.audio.play({
        tracks: [{ src: { file: 'lesson1.mp3' }, title: 'Lesson one', artist: 'Teacher' }],
        background: true,                     // carry on when the person leaves
      });
      nowPlaying(st);                         // { state, track, tracks, title, artist, position_ms, duration_ms, background }
    };
    Batiyao.on('audio.state', nowPlaying);    // the person paused, a track ended
  }
  ```

  Playing on after the person leaves Batiyao or locks the screen needs
  **both** a Batiyao admin's grant — declare
  `"capabilities": {"media.background": {"purpose": "Plays the lesson you
  picked while your screen is off."}}`, and ask only if your app is
  something people listen to — **and** the person's own yes on Batiyao's
  sheet. Without both, the sound stops when your app does;
  `supports('backgroundAudio')` tells you about the grant. Your app's code
  always ends when it closes: only the sound goes on. Errors: `INVALID`,
  `NOT_FOUND`, `NOT_AUDIO`, `FILE_TOO_LARGE`, `NET_NOT_ALLOWED`,
  `NET_PRIVATE_ADDRESS`, `NET_FAILED`, `AUDIO_UNAVAILABLE`, `BUSY`,
  `NEEDS_TAP`. The simulator stands in for Batiyao's player, bar and sheet
  included. Details: <https://developer.batiyao.com/miniapps.md> section 10.5.
- **Show a YouTube video with `Batiyao.video.play`** (SDK 1.10.0): list
  YouTube among your addresses — `"network": [{"url":
  "https://www.youtube.com", "purpose": "Plays the lesson videos."}]` — and
  that's the whole permission (it is one of your two addresses). Your app
  never frames YouTube; **Batiyao's own player** shows the video over your
  app and tells you how far the person watched.

  ```js
  if (await Batiyao.supports('youtube')) {
    lessonButton.onclick = async () => {      // from a tap
      const r = await Batiyao.video.play({ youtube: 'https://youtu.be/VIDEO_ID', start: 30 });
      if (r.ended || r.watched_ms > 0.9 * r.duration_ms) unlockQuiz();
    };
    Batiyao.on('video.state', showProgress);  // { state, position_ms, duration_ms, watched_ms }
  }
  ```

  `watched_ms` counts only time that played (skipping ahead doesn't add to
  it); the player closes itself when the video ends. Errors: `INVALID`,
  `NOT_DECLARED`, `VIDEO_UNAVAILABLE` (removed, private, embedding off, or a
  call), `BUSY`, `NEEDS_TAP`. Phone apps get it once they ship app §110;
  until then `supports('youtube')` is false there. The simulator shows the
  same player. Details: <https://developer.batiyao.com/miniapps.md> section
  13.2.
- **Read a source that sends no CORS headers with `Batiyao.net.fetch`**
  (SDK 1.8.0) — a media source or feed on one of your approved addresses
  whose answer your `fetch()` can't read. **Phone apps only:** the Batiyao
  phone app makes the request on the phone; on batiyao.com
  `supports('net')` is false and calls reject `UNKNOWN_METHOD` (a browser
  can't get around CORS), so keep a plain `fetch()` path for the website.
  Declare it — `"capabilities": {"net.fetch": {"purpose": "Reads the
  station list, which sends no CORS."}}` (needs a `network` address) — and
  a Batiyao admin switches it on for your app, asking for your evidence that
  you may download from each source.

  ```js
  if (await Batiyao.supports('net')) {
    const p = Batiyao.net.fetch('https://radio.example.com/stations.json', {
      response: 'json', onProgress: ({ received, total }) => bar(received, total) });
    const r = await p;                      // { status, status_text, url, headers, json }
    // response: 'text' | 'json' | 'blob' ({ blob, type, size }) | 'file' (kept with Batiyao.files under `name`)
    // Batiyao.net.cancel(p.requestId) stops it.
  }
  ```

  Only your approved addresses (every redirect re-checked), never the
  phone's own network, no cookies, Batiyao's own User-Agent; some headers
  (Cookie, Origin, User-Agent, Sec-*, …) are Batiyao's (`NET_HEADER_FORBIDDEN`).
  Limits: 4 at once, 120 a minute, 500 MB a run, 10 MB text/JSON, 50 MB a
  blob or file, 20 MB body. A 4xx/5xx is an answer, not an error; errors are
  `NET_NOT_ALLOWED`, `NET_PRIVATE_ADDRESS`, `NET_TOO_LARGE`, `NET_TIMEOUT`,
  `NET_CANCELLED`, `NET_NOT_JSON`, `NET_BUSY`, `NET_RATE_LIMITED`,
  `NET_QUOTA`, `NET_FAILED`. The simulator stands in for the phone: it
  makes the request from your machine under the same rules, only when
  `net.fetch` and the address are declared and approved in its Admin review
  panel. Details: <https://developer.batiyao.com/miniapps.md> (section 13.1).
- **Photos and videos come from Batiyao's picker.** A file input in your
  app opens nothing. Call `Batiyao.pickImage({ max_size })` or
  `Batiyao.pickVideo({ max_seconds })` from a tap: Batiyao shows its own
  sheet and the device's picker, and your app gets only the file the person
  chose, as a `Blob`, with its location, camera and time removed. The answer
  is `{ status: 'picked', … }`, `'cancelled'` or `'unavailable'` (a child
  whose guardian hasn't allowed it); carry on in every case. An older
  Batiyao doesn't have these calls, so show the button only when
  `await Batiyao.supports('pickImage')` is true. In the simulator, tick
  "unavailable" (or open `/?pick=unavailable`) to try that answer.

  ```js
  if (await Batiyao.supports('pickImage')) button.hidden = false;
  button.onclick = async () => {
    const r = await Batiyao.pickImage({ max_size: 1024 });
    if (r.status !== 'picked') return;               // cancelled or unavailable
    img.src = URL.createObjectURL(r.image);           // or createImageBitmap(r.image)
  };
  ```
- **Nicknames are Batiyao's too.** Your app never asks for a name.
  `await Batiyao.getNickname()` gives `{ nickname }` (or `null` if the
  person has none yet); `getNickname({ ask: true })`, from a tap, shows
  Batiyao's own sheet first. Children choose from Batiyao's suggestions
  ("Calm Koala 47"). People can change it from Batiyao's menu: listen with
  `Batiyao.on('nickname', fn)`.
- **One store shared by everyone in your app: `Batiyao.db`.** 1 MB in all
  (test runs get their own). Each person writes only their own records, one
  per key, and everyone reads them — a champions list is one key everyone
  writes their best to. Values are text of at most 1,024 bytes. Mark a write
  `replaceable` (with a `rank`, such as the score) and Batiyao may replace it
  when the store is full: no rank before ranked, lower rank first, older
  first. If your write would be the first to go, it isn't saved
  (`{ saved: false }`: it didn't make the board); with nothing replaceable,
  a full store refuses with `STORE_FULL`. Scores come from people's own
  devices, so treat the board as for fun.

  ```js
  if (await Batiyao.supports('db')) {
    await Batiyao.db.set('best', JSON.stringify({ score }), { replaceable: true, rank: score });
    const { records } = await Batiyao.db.list('best', { order: 'rank_desc', limit: 10 });
    records.forEach((r) => addRow(r.player.nickname || 'Player', JSON.parse(r.value).score));
  }
  ```
- **Multiplayer is real-time matches of 2-8, relayed by Batiyao.** Only for
  apps a Batiyao admin has allowed (ask on your app's page), and adults
  only unless the admin allows children too; then a child plays only with
  children of their age, or with adults they have an active one-to-one chat
  with, as their guardian's switches allow. Batiyao checks every join: anyone
  else gets `JOIN_NOT_ALLOWED` with a `reason` (SDK 1.11.0) and a `message`
  you can show, and a match with a child and an adult is never listed. Check
  `supports('multiplayer')`. `host({ max_players, public, meta })` and
  `join({ code })` (from a tap) resolve `{ status: 'joined', match }`,
  `'cancelled'` or `'unavailable'`; Batiyao asks for a nickname first.
  `send(data, { to })` takes any JSON up to 1,024 bytes and resolves at once
  (no receipt; past 20 a second the extra are dropped). Events:
  `multiplayer.on('joined' | 'left' | 'message' | 'host' | 'closed', fn)`.
  Nothing players send is kept. **Never use it to let people chat**: a
  developer whose game does is banned and all their apps are blocked.

  ```js
  const r = await Batiyao.multiplayer.host({ max_players: 2 });
  if (r.status === 'joined') showCode(r.match.code);    // the friend types it into join()
  Batiyao.multiplayer.on('message', ({ from, data }) => applyMove(from.id, data));
  Batiyao.multiplayer.send({ move: 'e4' });
  ```

  **Invite links.** `Batiyao.multiplayer.invite()` (from a tap, while in a
  match; check `supports('invite')`) opens Batiyao's own sheet with a link
  to the match, `https://batiyao.com/apps/<your-app>?join=CODE`, to copy,
  share outside Batiyao, or send in a Batiyao chat / post on Batiyao. Or put
  the invite in your own Share button: `Batiyao.share({ invite: true, text,
  image })` (SDK 1.7.0, `supports('shareInvite')`) — the post or chat message
  then ends with that join link instead of the plain link to your app;
  Batiyao finds the code itself, and a story can't carry it. Whoever opens it gets your app with
  `getContext().link = { join: 'CODE' }` — show a "Join" button and call
  `join({ code })` from its tap. A link followed while your app is open
  arrives as `Batiyao.on('link', ({ join }) => …)`. Like `share()`,
  `invite()` resolves `{}` whatever the person did.

  ```js
  const { link } = await Batiyao.getContext();
  if (link && link.join) joinButton.onclick = () => Batiyao.multiplayer.join({ code: link.join });
  inviteButton.onclick = () => Batiyao.multiplayer.invite();
  ```

  In the simulator every tab is its own player: open two to play against
  yourself. Open `/?join=CODE` to start as if from an invite link, and use
  "Follow a link…" to send the `link` event. `/?age=minor` makes a tab a child, and `/?age=minor&chats=1` a child who chats with the adult tabs (anyone else gets `JOIN_NOT_ALLOWED`); `/?mp=off` and
  `/?mp=ask_guardian` (or the switch on the page) try the other answers.
- **Credit, save, then consume.** Check `getPurchases()` at start-up and
  credit anything new before `consume()`, so nothing is lost if the app
  closes mid-way (see `syncPurchases` in [game.js](miniapp/wingbeat/game.js)).

## Tests

```bash
npm test
```

The end-to-end test runs the real server against a stand-in for Batiyao:
the sign-in with PKCE verified, every page, escaping of user content, the
confirm-before-spending rule, a 402, token refresh, media and story upload,
and Disconnect. No network access or Batiyao account is needed. The mini app
tests check Wingbeat against the upload rules, that remote and root-relative
references are refused, the packer's zip, that the simulator serves the game
sealed off and offers the picker, the SDK's option checks and
`supports()` (including what an older Batiyao without `features` has), the
nickname rules, the order a full shared store replaces records in, match
codes, the simulator's leaderboard and matches, and casting: the manifest's
`cast` rules, both SDKs' limits, and the simulator's TV pane; and running
on a TV: the manifest's `tv` rules, the SDK's `back` answer, `askText`,
`input` and `closed`, the test view's remote keys, and the simulated TV.

## Links

- Documentation: <https://developer.batiyao.com>
- Register an app: <https://batiyao.com/settings/developer>
- People manage connected apps at: <https://batiyao.com/settings/connections>
- Mini apps guide: <https://developer.batiyao.com/miniapps>
- Build a mini app: <https://batiyao.com/apps?tab=built>

MIT licensed. See [LICENSE](LICENSE).
