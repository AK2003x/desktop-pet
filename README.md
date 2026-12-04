# Desktop Pet

A little chibi pixel-art pet that lives on your desktop, built with [Tauri 2](https://tauri.app) (Rust + TypeScript) for **Windows** and **macOS**.

![Chibi Me sprite sheet](public/skins/chibi-me/sprite.png)

## Features

- **Lives on your desktop**: a transparent, always-on-top overlay on every display. The pet walks along the taskbar or dock and can stroll (or be thrown) across to the next monitor.
- **Click-through**: clicks pass through to your apps everywhere except on the pet itself (pixel-accurate, with a small grab margin so the first click never misses).
- **Physics**: pick the pet up, drag it around and throw it. Gravity, wall bounces and landings are included.
- **Sits on windows**: it lands on and walks along the top edges of other app windows and rides along when you move them.
- **Interaction**:
  - Click to pet: hearts appear.
  - Right-click for a menu: feed, play, nap, Pomodoro, add or remove pets, move to the next display, settings.
  - It chases your mouse cursor. Choose never, sometimes or always.
- **Pets socialise**: with more than one pet they greet each other, keep a polite distance and play tag.
- **Needs (Tamagotchi-style)**: hunger, energy and fun drain over time. The pet gets sad or sleepy and tells you about it. Decay continues while the app is closed or the PC sleeps, but it's capped so the pet is never miserable after a weekend.
- **Reminders**:
  - Break and water reminders, plus a Pomodoro timer. These appear as speech bubbles and optionally as system notifications.
  - They're **idle-aware**: if you've been away from the keyboard for 5+ minutes, that counts as your break and the timers restart when you return.
  - The Pomodoro survives restarts, and its countdown shows in the tray tooltip (and in the macOS menu bar).
- **Multiple pets and skins**: up to 8 pets with built-in skins. You can add your own sprite-sheet skins (see [docs/skins.md](docs/skins.md)).
- **System tray / menu bar icon**: feed, play, add a pet, Pomodoro, hide pets, move pets to the next display, settings, quit.
- **Auto-update**: installed copies check GitHub Releases twice a day. Install updates from *Settings → Check for updates*.
- **Launch at login** (optional).

## Installing

Download the latest installer from [Releases](https://github.com/AK2003x/desktop-pet/releases/latest). Builds are unsigned:

- **Windows**: run the `.exe` (or `.msi`). SmartScreen shows a warning; choose *More info → Run anyway*.
- **macOS**: open the `.dmg` and drag *Desktop Pet* to Applications. Then run this once in Terminal, because macOS marks unsigned downloads as "damaged":

  ```bash
  xattr -cr "/Applications/Desktop Pet.app"
  ```

  Alternatively, right-click the app and choose *Open*.

| Action | How |
| --- | --- |
| Pet | Left-click the pet |
| Pick up / throw | Drag the pet and let go while moving |
| Pet menu | Right-click the pet |
| App menu | Tray icon (Windows) or menu bar icon (macOS) |
| Settings | Tray → Settings…, or right-click a pet → Settings… |

## Development

Prerequisites:

- Node.js 20.19+ (24 recommended).
- Rust stable via [rustup](https://rustup.rs).
- **Windows:** Visual Studio C++ Build Tools and WebView2 (preinstalled on Windows 10/11).
- **macOS:** Xcode Command Line Tools (`xcode-select --install`).

```bash
npm install
npm run tauri dev       # run the app with hot reload
npm test                # unit tests (engine + overlay helpers)
npm run typecheck
cd src-tauri && cargo test   # Rust unit tests (coordinate conversion, storage)
```

`npm run dev` on its own serves the UI in a normal browser at <http://localhost:1420>. Outside Tauri it switches to a **browser preview**: a fake desktop with draggable windows, and settings saved in `localStorage`. Open `/settings.html` in a second tab to try the settings window. Tauri-only features (click-through, tray, notifications, launch at login, updates) are no-ops there.

`npm run gen:sprites` regenerates the built-in skins and every app icon from [tools/gen-sprites.mjs](tools/gen-sprites.mjs). The character is drawn in code, so tweak the colours, hair or poses there.

The app version lives only in `package.json`. `tauri.conf.json` and the settings window read it from there.

### Behind a TLS-inspecting corporate proxy

If `npm install` fails with `SELF_SIGNED_CERT_IN_CHAIN`, make Node trust the OS certificate store:

- **PowerShell:** `$env:NODE_USE_SYSTEM_CA=1; npm install`
- **bash:** `NODE_USE_SYSTEM_CA=1 npm install`

## Project layout

```
src/
  engine/      pure TypeScript game logic (unit tested, no DOM)
    pet.ts         state machine, physics, walking/chasing/dragging, social behaviour, needs reactions
    surfaces.ts    turns window rectangles into walkable edges
    displays.ts    multi-monitor geometry, hand-off between displays, pet ownership
    needs.ts       hunger/energy/fun decay, offline decay, mood
    reminders.ts   idle-aware break/water reminders + Pomodoro scheduler (persistable)
    skinManifest.ts skin.json validation + animation fallbacks
  render/      canvas renderer (sprites, bubbles, particles, need bars) and skin loading
  overlay/     the transparent pet window
    main.ts        input, click-through, menu, tray actions, persistence, display hand-off
    interaction.ts drag/throw tracking, frame limiter, redraw skipping, poll intervals (unit tested)
  settings/    the settings window
  shared/      settings model + the Tauri/browser bridge
src-tauri/
  src/lib.rs       overlay windows (one per display), commands, cursor polling
  src/geometry.rs  pure screen ↔ overlay coordinate conversion (unit tested)
  src/tray.rs      tray / menu bar menu
  src/storage.rs   JSON persistence, pet-state merging, custom skins (sandboxed to the app data folder)
  src/platform/    window enumeration + idle time (win.rs: Win32, mac.rs: CoreGraphics)
public/skins/  built-in skins (generated)
tools/         sprite + icon generator
```

### How it works

- **One overlay per display.** Each display has its own transparent window covering its work area. A pet belongs to exactly one display. When it walks or is thrown off an edge that touches another display, it's handed over with its needs and momentum intact.
- **The primary display's overlay is the "leader".** It runs the reminders, the Pomodoro timer, idle detection, the tray countdown and update checks, and broadcasts the results to the other overlays.
- **Click-through.** Overlays normally ignore the mouse. A Rust thread streams the global cursor position at 60 Hz while the mouse moves (20 Hz when it's still; paused while pets are hidden). The thread uses cached window geometry, so it never blocks the UI thread. When the cursor reaches a pet (or the open menu), the overlay starts capturing the mouse, and it stops as soon as the cursor leaves.
- **Battery friendly.**
  - Rendering is capped at 30 fps, and frames where nothing visibly changed are skipped entirely.
  - Window positions are polled every 100 ms only while a pet is standing on (or falling towards) a window, and once a second otherwise.

## CI / releases

- **CI** ([ci.yml](.github/workflows/ci.yml)): every push and PR to `main` runs the frontend typecheck, tests and build on Ubuntu. `cargo clippy` and `cargo test` on Windows and macOS run only when native code (`src-tauri/`) changes.
- **Build installers** ([build.yml](.github/workflows/build.yml)):
  - Run it manually from the *Actions* tab to get a Windows `.msi`/`.exe` and a universal macOS `.dmg`, available as workflow artifacts.
  - **Release:** bump `version` in `package.json`, commit, then push a tag such as `v0.2.0`. This publishes a GitHub Release with the installers and the signed `latest.json` that installed copies update from.
- **Updater signing key:** stored as the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets. Its public half is in `tauri.conf.json`. Keep a backup of the private key. If it's lost, generate a new pair with `npm run tauri signer generate`, update both secrets and `plugins.updater.pubkey`, and reinstall once manually.

## Known limitations / to test on real hardware

- **macOS:**
  - Over full-screen apps, the overlay depends on `visibleOnAllWorkspaces`.
  - Window titles aren't needed, so no Screen Recording permission is requested.
- **Display changes:** displays plugged in or out while the app is running are picked up on the next launch.
- **Unsigned builds:** notifications on Windows may show the app ID until the app is installed with the installer.
