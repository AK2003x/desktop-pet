# Desktop Pet

A little chibi pixel-art pet that lives on your desktop, built with [Tauri 2](https://tauri.app) (Rust + TypeScript) for **Windows** and **macOS**.

![Chibi Me sprite sheet](public/skins/chibi-me/sprite.png)

## Features

- **Lives on your desktop**: a transparent, always-on-top overlay. The pet walks along the taskbar or dock.
- **Click-through**: clicks pass through to your apps everywhere except on the pet itself (pixel-accurate).
- **Physics**: pick the pet up, drag it around and throw it. Gravity, wall bounces and landings are included.
- **Sits on windows**: it lands on and walks along the top edges of other app windows and rides along when you move them.
- **Interaction**:
  - Click to pet: hearts appear.
  - Right-click for a menu: feed, play, nap, Pomodoro, add or remove pets, settings.
  - It chases your mouse cursor. Choose never, sometimes or always.
- **Needs (Tamagotchi-style)**: hunger, energy and fun drain over time. The pet gets sad or sleepy and tells you about it. Decay continues while the app is closed, but it's capped so the pet is never miserable after a weekend.
- **Reminders**: break and water reminders, plus a Pomodoro timer. These appear as speech bubbles and optionally as system notifications.
- **Multiple pets and skins**: up to 8 pets with built-in skins. You can add your own sprite-sheet skins (see [docs/skins.md](docs/skins.md)).
- **System tray / menu bar icon**: feed, play, add a pet, Pomodoro, hide pets, move to the next display, settings, quit.
- **Launch at login** (optional).

## Using it

| Action | How |
| --- | --- |
| Pet | Left-click the pet |
| Pick up / throw | Drag the pet and let go while moving |
| Pet menu | Right-click the pet |
| App menu | Tray icon (Windows) or menu bar icon (macOS) |
| Settings | Tray → Settings…, or right-click a pet → Settings… |

Builds are unsigned:

- **Windows**: SmartScreen shows a warning. Choose *More info → Run anyway*.
- **macOS**: the first time, right-click the app and choose *Open*.

## Development

Prerequisites:

- Node.js 20.19+ (24 recommended).
- Rust stable via [rustup](https://rustup.rs).
- **Windows:** Visual Studio C++ Build Tools and WebView2 (preinstalled on Windows 10/11).
- **macOS:** Xcode Command Line Tools (`xcode-select --install`).

```bash
npm install
npm run tauri dev       # run the app with hot reload
npm test                # unit tests (engine: physics, needs, reminders, surfaces, skins, settings)
npm run typecheck
npm run tauri build     # installers in src-tauri/target/release/bundle
```

`npm run dev` on its own serves the UI in a normal browser at <http://localhost:1420>. Outside Tauri it switches to a **browser preview**: a fake desktop with draggable windows, and settings saved in `localStorage`. Open `/settings.html` in a second tab to try the settings window. Tauri-only features (click-through, tray, notifications, launch at login) are no-ops there.

`npm run gen:sprites` regenerates the built-in skins and every app icon from [tools/gen-sprites.mjs](tools/gen-sprites.mjs). The character is drawn in code, so tweak the colours, hair or poses there.

### Behind a TLS-inspecting corporate proxy

If `npm install` fails with `SELF_SIGNED_CERT_IN_CHAIN`, make Node trust the OS certificate store:

- **PowerShell:** `$env:NODE_USE_SYSTEM_CA=1; npm install`
- **bash:** `NODE_USE_SYSTEM_CA=1 npm install`

## Project layout

```
src/
  engine/      pure TypeScript game logic (unit tested, no DOM)
    pet.ts         state machine, physics, walking/chasing/dragging, needs reactions
    surfaces.ts    turns window rectangles into walkable edges
    needs.ts       hunger/energy/fun decay, offline decay, mood
    reminders.ts   break/water reminders + Pomodoro scheduler
    skinManifest.ts skin.json validation + animation fallbacks
  render/      canvas renderer (sprites, bubbles, particles, need bars) and skin loading
  overlay/     the transparent pet window (input, click-through, menu, tray actions, persistence)
  settings/    the settings window
  shared/      settings model + the Tauri/browser bridge
src-tauri/
  src/lib.rs       window setup, commands, cursor polling for click-through
  src/tray.rs      tray / menu bar menu
  src/storage.rs   JSON persistence + custom skin loading (sandboxed to the app data folder)
  src/platform/    native window enumeration (win.rs: Win32, mac.rs: CoreGraphics)
public/skins/  built-in skins (generated)
tools/         sprite + icon generator
```

### How click-through works

The overlay covers the whole work area and normally ignores the mouse. A Rust thread streams the global cursor position to the frontend about 30 times a second. When the cursor is over an opaque pixel of a pet (or over the open menu), the frontend turns mouse capture on. It turns capture off again as soon as the cursor leaves.

## CI / releases

- **CI** ([ci.yml](.github/workflows/ci.yml)): runs on every push and PR to `main`. It does a frontend typecheck, tests and build on Ubuntu, and runs `cargo clippy` and `cargo test` on Windows and macOS.
- **Build installers** ([build.yml](.github/workflows/build.yml)):
  - Run it manually from the *Actions* tab to get a Windows `.msi`/`.exe` and a universal macOS `.dmg`, available as workflow artifacts.
  - Pushing a tag like `v0.1.0` also creates a draft GitHub Release.

macOS runner minutes count 10× against the free quota for private repos, so the installer build is manual or tag-only.

## Known limitations / to test on real hardware

- **macOS:**
  - Over full-screen apps, the overlay depends on `visibleOnAllWorkspaces`.
  - Window titles aren't needed, so no Screen Recording permission is requested.
- **Multiple monitors:** pets live on one display at a time. Use *Move to next display*.
- **Unsigned builds:** notifications on Windows may show the app ID until the app is installed with the installer.
