# genos-desktop

The desktop app for [Genos](https://genosai.dev), built with Electron. Mac first; Windows and
Linux later.

In development. There is no release yet and no download page. CI also builds it for Windows and
Linux; see [Windows and Linux](#windows-and-linux).

The window shows the live Genos site, so the app has every feature the site has, the day it
ships. On top of that:

- **Quick capture** from any program: press the keys (**Cmd+Option+G**, changeable), type, press
  Enter. It saves a to-do, or a note to My Notes. If saving fails, the app says why and keeps what
  you typed, also after a restart.
- **Find on the page** (**Cmd+F**, Ctrl+F on Windows and Linux), as in a browser: see
  [Find on the page](#find-on-the-page).
- **A menu bar icon**: open Genos, quick capture, settings, quit.
- **Settings**: the quick capture keys, start Genos when you log in (it then waits in the menu
  bar), notifications on or off, and on a Mac the notification sound.
- On a Mac the top of the window is a slim strip in the colours of the Genos theme, with the three
  window buttons in it, in place of the macOS title bar.
- Closing the window keeps the app running. **Quit Genos** (menu bar icon or Cmd+Q) ends it.
- **Google and GitHub** (signing in, and connecting an account) and **signing in with Apple** happen
  in your normal browser.
- Links to anywhere else open in your normal browser.
- A Genos link opened in the app (`dev.genosai.desktop:/open?path=...`, which a browser you have
  linked to the app uses for links clicked in other programs) opens in the page that is already
  there, so what you have typed and not sent stays.

![Quick capture](docs/screenshots/capture-light.png)

## Try a build on a Mac

CI keeps the built app as a workflow artifact for 14 days.

1. Open the latest successful [CI run](../../actions/workflows/ci.yml) and download
   `Genos-darwin-arm64-<version>.zip` (Apple Silicon) or `Genos-darwin-x64-<version>.zip` (Intel).
2. Open the zip and move **Genos** to **Applications**.
3. Open it. The app has no paid Apple signature, so macOS says it could not check it. Click
   **Done**, then open **System Settings > Privacy & Security**, scroll down to **Security**, click
   **Open Anyway** next to Genos, and confirm.
4. macOS may ask to let Genos use its "Genos Safe Storage" key in the keychain. That key encrypts
   the saved sign-in. A new build may ask again.

## Find on the page

**Cmd+F** (Ctrl+F on Windows and Linux), or **Edit > Find…**, opens a small bar at the top right.
Matches are highlighted and counted. **Enter** and **Shift+Enter**, or **Cmd+G** and
**Shift+Cmd+G**, go to the next and the previous one. **Esc** closes it. This is not Genos's own
search: it only looks at the words on the page in front of you.

The bar is a view of its own over the window (`src/main/findBar.ts`), so its text is never a match,
and it wears the theme chosen in Genos. A sign-out forgets what was typed.

![Find on the page, on a Mac](docs/screenshots/find-light.png)

**Long lists are searched only as far as they are drawn**, as in a browser. Genos draws only the
rows near the screen:

- **Activity and the chat list:** the rows on screen. Scroll, then press Enter again.
- **Messages in a chat:** the screen and a little above and below it. Next walks further and the
  count grows. Older messages that are not loaded yet are not searched.

## Huddles

Calls in the app work as in the browser. macOS asks before the app may use the microphone or the
camera, and before it may record the screen. On Windows and Linux, where the system does not ask,
the app asks once before their first use, and Settings changes the answer (a call that is already
running keeps what it has).

![The question before the first use of the microphone or camera, on Linux](docs/screenshots/media-question-linux.png)

- **Screen share:** the app asks every time before the screen is captured. On macOS 15 and later
  macOS's own picker then chooses a window or a screen; elsewhere a whole screen is shared.
- **Two or more screens (Windows and Linux):** the question shows a small picture of each screen,
  and a click shares that one. Enter and Escape share nothing; with the keyboard, Tab to a picture
  and press Space. The pictures are shown in that window only and are dropped when it closes.
- Closing the window does not end a call: the app keeps running. Leave the huddle, or quit Genos.
- **Back and forward:** History > Back and Forward (⌘\[ and ⌘\]), or a swipe on the trackpad when
  **System Settings > Trackpad > More Gestures > Swipe between pages** uses three fingers, or two
  or three. Two-finger swiping alone does not move between pages.

![Choosing a screen](docs/screenshots/screens-light.png)

## Windows and Linux

The same app, with these differences:

- The window keeps the system's own title bar and shows the app's menu under it.
- The icon sits by the clock (the notification area, or the panel on Linux). A click opens Genos on
  Windows; on Linux it may open the menu instead, depending on the desktop.
  Stock GNOME shows such icons only with the AppIndicator extension (Ubuntu has it on); without an
  icon, starting Genos again brings the window back.
- The quick capture keys are **Ctrl+Shift+Alt+G** on Windows (Windows reads Ctrl+Alt as AltGr,
  which types a character on some keyboards) and **Ctrl+Alt+G** on Linux. On Linux with Wayland the
  system asks the first time whether the app may have them.
- **Unread messages:** the icon by the clock gets a red dot, and its menu and tooltip say how
  many. On Windows the taskbar button shows the number too; some Linux docks show one.
- **Start Genos when you log in** writes `~/.config/autostart/dev.genosai.desktop.desktop` on
  Linux. Uninstalling leaves that file; the desktop skips it once the app is gone.
- No choice of the notification sound.

Each CI run keeps the builds for 14 days:

- **Windows:** `Genos-Setup.exe` installs for the signed-in user, no administrator needed. It is
  not signed, so Windows warns: **More info > Run anyway**. The zip next to it runs without
  installing, but Windows shows notifications only for an installed app.
- **Linux (Debian, Ubuntu):** `sudo apt install ./dev.genosai.desktop_<version>_amd64.deb`. The
  package is named after the app's id, which Linux asks for before it gives an app a system-wide
  shortcut.

Neither updates itself yet. For Linux the plan is an apt repository of our own, so that the
system's updater brings new versions: `scripts/release/apt-repo.sh` makes a signed one from the
`.deb` files, and CI checks that apt updates the installed app from it. It is not published, and
there is no signing key for it yet. `assets/icon.ico` is made from `assets/logo.png`: the mark alone,
filling its square. `assets/icon.png` has the Mac's margin and is the source of `icon.icns` only.

## What does not work yet

- **Opening a genosai.dev link in the app.** It opens in your browser: macOS hands a site's links
  to an app only once the app has a paid Apple signature. The app takes its own form,
  `dev.genosai.desktop:/open?path=/workspace/...` (only pages of the workspace).
- **Passkeys**, except in a Mac build signed with a provisioning profile (see
  [Passkeys on a Mac](#passkeys-on-a-mac)). Elsewhere on a Mac Genos does not offer them.
- **Notifications on a Mac.** The app raises them while it is not the active window; on a Mac they may
  stay unseen until the app has a paid Apple signature (not tried), and then the chosen sound is
  not heard either. If Genos also notifies in your browser on the same computer, open **Settings >
  Notifications** there and choose **Use the app**: the browser then stays quiet while the app runs.
- **Choosing the sound** is on a Mac only, and has not been tried on one yet.
- **Updates of a CI build.** Download the newer build and replace the app. Only a released Mac
  build updates itself (see [Release a Mac build](#release-a-mac-build)). An app older than Genos
  still takes says **Update Genos**, with a button to the download page.
- The app's own windows and menus are in English only. The Genos site keeps your language.

## Sign-in and network

You stay signed in the way you do in a browser. Without a network:

- Before you have signed in on the computer, the app shows "Genos can't be reached" with
  **Try again**. It also retries every 30 seconds and when the network comes back.
- After you have signed in, the app opens the copy of the Genos site that it saved, and that shows
  the site's own offline screen. The same if the network drops while you use it.
- Quick capture says "Not saved. No connection." and keeps the text.

When the Genos server is down and answers a page with an error of its own (any 5xx, also from the
network in front of it), the app shows "Genos can't be reached" in its place, says that Genos is
having trouble, and tries again in the same way. Other error answers, and requests made by a page that is already open, are left to Genos.

## Google, GitHub and Apple

Apple only signs in (an account made with Apple in the phone app); there is nothing to connect.

1. The button in the app opens your normal browser.
2. You sign in there. A Genos page asks whether to sign in the app (or connect the account).
3. **Continue** returns you to the app, which says which account is signed in.

The browser hands the app a one-time code through the address `dev.genosai.desktop:/oauth`. The app
takes a code only for a sign-in it started itself, once, within 15 minutes. The secret that goes
with the code (PKCE) stays in the desktop part until the browser is back; then code and secret go
to the Genos page in the window, which swaps them for the session. The desktop part never holds a
session.

Signing in and connecting work from the app. If Genos has app sign-in switched off, the buttons say
that they are coming; use email and password then.

### The safer return on a Mac

A build signed with a provisioning profile, on macOS 14.4 or later, uses Apple's own sign-in window
(`ASWebAuthenticationSession`, `src/native/authSession.mm`) and returns over
`https://genosai.dev/oauth/app/return`. macOS hands that address only to an app that the site's
link file names, so no other program receives the return. The window is your default browser when it
supports this, and Safari if not.

The app uses its own address form, as on Windows and Linux, when any of this is missing: the signed
profile, macOS 14.4, or the server saying it takes the https return
(`GET /api/v2/oauth/app/return-address/`). It does the same after the window has failed once, until
it is started again.

### Passkeys on a Mac

A build signed with a provisioning profile, on macOS 13 or later, uses the passkeys of genosai.dev
through Apple's own sheet: Touch ID, iCloud Keychain and other password managers. The page asks for
them as in a browser, and Electron hands the request over (`app.configureWebAuthn`,
`src/main/passkeys.ts`). macOS allows this for the site in the app's `webcredentials` entitlement
and no other, and only while the site's link file names the app. The page learns from
`genosDesktop.passkeys` whether there is a sheet.

Passkeys are not suggested in the email field, and a password manager that does not check who you
are (Touch ID or its password) each time is refused by Genos: Electron does not pass on yet that the
check is required ([electron #56080](https://github.com/electron/electron/issues/56080)).

## Notifications

Every notification of Genos is in one list that genos-api owns. `test/unit/notificationCases.test.ts`
sends each one the Mac app shows through the bridge and the main process.
`npm run notification-cases` copies the list here, and CI fails when the copy is old. To change a
case: the README of genos-api, "Notifications".

## Notification sound

In **Settings > Sound**: the Mac's normal sound, a Genos sound (Genos Rise is the default), Chime,
Drop, Knock, no sound, or a file of yours. Choosing one plays it once. A burst of messages is heard
once: at most one sound in two seconds.

macOS plays the sound together with the notification, so Do Not Disturb and the other Focus modes
hold back both, and **System Settings > Notifications > Genos** still turns sounds off.

- The app's own sounds are computed by `scripts/make-notification-sounds.py` (the Genos sounds, the
  same as in the phone app) and `scripts/make-sounds.mjs` (the other three); nothing is recorded or
  taken from another product. The list and the default are in `src/shared/sound.ts`.
- The default counts until you choose. An earlier app wrote "the Mac's normal sound" down for
  everyone, so that one setting is not told apart from no choice and now plays the default.
- A file of yours is picked in the system's file dialog: WAV, MP3, M4A, AAC, OGG or FLAC, at most
  10 seconds and 5 MB. The app keeps a WAV copy of it in its data folder. It is not uploaded.
- macOS finds a sound only by name, in the app or in `~/Library/Sounds`. So while your own sound is
  chosen, a copy named `Genos-notification-….wav` lies in that folder. Choosing another sound
  removes it. If you delete the app while your own sound is chosen, delete that file too.
- If the app's copy is missing or damaged, the normal sound plays and Settings says so.

## The shortcut

It works while any other program is in front. If another program already uses the keys, the app
says so and keeps your old ones. macOS does not report every conflict (keys that the system keeps
for itself, for example), so if nothing happens when you press them, choose others.

## The top of the window on a Mac

The app hides the macOS title bar and puts the window buttons into a strip of 38 px
(`src/shared/windowStrip.ts`). The page draws that strip, so it follows the theme chosen in Genos. The
page knows from a mark on its `<html>`, `data-window-strip`, that the app puts there; it is a sign
only, with no function behind it. The app also sets the strip's height there
(`--window-strip-h`), so that a zoomed page keeps it at the size of the buttons. In full screen, where there are no buttons, the app takes it away.
The app's own pages in that window draw the same strip. Quick capture and Settings have none.

The Genos site draws the strip since the web change that came before this one. A Genos page without
it would have no place to move the window by.

## How quick capture saves

The desktop part never holds a password or a token. The capture window hands your words to the
Genos page that is already signed in, and that page saves them the way it saves anything else.
The page does this through the function `window.genosDesktop.onCapture`, which only the app
provides. Signed out, quick capture says so and keeps the text.

A link from outside works the same way: the page says how to open a path (`onOpen`), and the app
sends it only a path its link parser accepted. When the page cannot (signed out, still loading,
no network, older than `onOpen`), the app loads the address instead.

The unsaved text is in `quick-capture-draft.json` in the app's data folder
(`~/Library/Application Support/Genos` on a Mac, `%APPDATA%\Genos` on Windows, `~/.config/Genos`
on Linux), readable by your user only.

## Safety rules

The tests are in `test/`.

- Every window: context isolation on, sandbox on, Node integration off. No remote module and no
  `eval`; the app runs no script of its own in the page.
- The page gets seven functions: `onCapture` (quick capture), `onOpen` (open a path of the
  workspace), `onSignIn` (finish a browser sign-in), `connectAccount` (start "Connect Google" or "Connect GitHub"), `setUnread` (the number
  on the Dock icon), `notify` (a notification) and `showWindow` (bring the window forward). Each
  message is checked in the main process: it must come from the top frame of a window the app made,
  at the exact address, with valid arguments. Frames inside the page get nothing.
- `notify` takes words, a tag and a small picture, never a sound or a file path. The sound is the
  one chosen in Settings, which only the app's own settings window can change.
- The browser is opened only for the Genos API's own sign-in pages. A link that comes back into
  the app is read, never loaded.
- Only the exact Genos address opens in the window. Everything else opens in the normal browser,
  and only `http`, `https` and `mailto` links. No page can open a window inside the app.
- Every permission is refused except these, and only for the Genos page itself, never a frame in it
  or another site: **notifications**, **writing to the clipboard** (copy buttons), **full screen**
  (images and video), and for huddles the **microphone, camera** and **screen share**. Reading the
  clipboard, location, devices and the rest are refused. On Windows and Linux the microphone and
  camera are given only after the person has said yes to the app.
- The app's own pages are served from `genos-app://app` with a fixed file list and a strict
  content security policy.
- Electron fuses in the packaged app: no `RunAsNode`, no `NODE_OPTIONS`, no inspector switches,
  cookie encryption on, the app loads only from its archive and checks the archive's integrity.
- A packaged app has no DevTools, always uses `https://genosai.dev`, and stops if started with a
  switch for remote debugging, or one that turns off certificate checks, web security or the
  sandbox.

## Develop

Node 24 (`.nvmrc`).

```bash
npm ci
node node_modules/electron/install.js   # downloads Electron once
# Windows only, once, before `npm run make`:
(cd node_modules/electron-winstaller && node script/select-7z-arch.js)
npm start                               # build and run
```

For development only (ignored by a packaged app):

- `GENOS_DESKTOP_URL` — another Genos address (`https`, or `http` on localhost).
- `GENOS_DESKTOP_DATA_DIR` — another data folder.
- `GENOS_DESKTOP_API_URL` — the API of that Genos, for browser sign-in (same rules as the
  address).

## Check

```bash
npm run typecheck && npm run lint
npm test              # safety rules and logic (Vitest)
npm run test:app      # the real app against a stand-in site (Playwright; on Linux use xvfb-run)
npm run audit         # npm audit, with the accepted advisories written in scripts/audit.mjs
```

`test/e2e/stack.test.ts` drives the app against a whole Genos running locally (sign-in, restart,
chat, notes, quick capture, no network). It is skipped unless the variables at the top of the file
are set, so CI does not run it. `test/e2e/signIn.stack.test.ts` does the same for Google and
GitHub, against a local Genos with stand-in providers.

## Packaging

[Electron Forge](https://www.electronforge.io) (`npm run make`): it is the packaging tool that
Electron's own documentation recommends, it sets the fuses through an official plugin, and it has
makers for Windows (Squirrel installer, zip) and Linux (deb). The app ships no third-party runtime packages. Versions are
pinned exactly, with a lockfile.

Without signing values a Mac build is signed ad hoc (Apple Silicon needs at least that to start
an app). A release is signed and notarized.

## Release a Mac build

**Actions > Release (Mac) > Run workflow** builds for Apple Silicon and Intel. It is started by hand
and publishes nothing. With **draft_release** ticked, on `main`, it also makes a draft release,
which only the repository's maintainers see until one of them publishes it.

It signs with these secrets of the `release` environment (or of the repository). None of them is
ever in the repository.

| Secret                       | What it is                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `MACOS_CERTIFICATE_P12`      | The **Developer ID Application** certificate with its key, exported as `.p12`, then base64                   |
| `MACOS_CERTIFICATE_PASSWORD` | The password chosen at that export                                                                           |
| `APPLE_API_KEY_P8`           | The text of an App Store Connect **team** API key (`.p8`), for notarization                                  |
| `APPLE_API_KEY_ID`           | That key's ID                                                                                                |
| `APPLE_API_ISSUER_ID`        | The issuer ID shown above the list of team keys                                                              |
| `MACOS_PROVISIONING_PROFILE` | Optional, base64: a Developer ID profile with Associated Domains, for genosai.dev links and the https return |

Without the certificate the build is unsigned and says so; without the API key it is signed but not
notarized. Either way no release is drafted.

For each release:

1. Raise `version` in `package.json` (the workflow refuses a version that has a release).
2. Run the workflow on `main` with **draft_release**.
3. Try the draft's `.dmg` on a Mac, then publish the draft.

The workflow also refuses an Electron older than the latest three major versions, which no longer
get security fixes.

### Automatic updates

A notarized build looks for a newer version a minute after it starts, then every six hours, and on
**Check for Updates…**. It reads `https://genosai.dev/desktop/updates-mac-<arch>.json`, which leads
to the latest published release, downloads the new version and installs it at a restart. macOS
installs an update only when it is signed like the running app, and only when the app is in a folder
that can be written to, so the app offers once to move into **Applications**.

CI tries an update on a Mac from one version to the next with a certificate made for that run
(`scripts/release/update-test.mjs`).
