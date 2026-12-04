# Handover – Desktop Pet

Status as of **2026-12-04**. This file covers what exists, what has and hasn't been verified, and what to do next on a new machine.

## Where things are

| Item | Location |
| --- | --- |
| Source | <https://github.com/AK2003x/desktop-pet> (public, branch `main`) |
| Latest release | [v0.2.0](https://github.com/AK2003x/desktop-pet/releases/tag/v0.2.0): Windows `.exe`/`.msi`, macOS universal `.dmg`, signed `latest.json` |
| CI | [Actions](https://github.com/AK2003x/desktop-pet/actions): `CI` on every push; `Build installers` runs manually or on `v*` tags |
| Updater secrets | Repo secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The public key is in `src-tauri/tauri.conf.json`. |
| Updater key backup | Was saved to `~/.tauri/desktop-pet.key*` on the original (work) PC only. **Copy it to a password manager.** If it's lost, see "Rotating the updater key". |
| Docs | `README.md` (features, install, development, architecture), `docs/skins.md` (custom skin format) |

## What's built (v0.2.0)

**Stack:** Tauri 2, with Rust for the native side and TypeScript + Vite for the UI. No UI framework; the pets are drawn on a canvas.

**Pets and behaviour**
- Chibi pixel-art pet based on the owner (three outfits) with 12 animations, including side-view walk/run and sleeping under a blanket. The art is generated in code by `tools/gen-sprites.mjs`.
- One transparent, click-through overlay window per display.
- Pets walk the taskbar or dock, sit on and ride app windows, and can be dragged and thrown with physics.
- Pets cross between monitors.
- Click to pet; right-click for the pet menu; pets chase the cursor (never, sometimes or always).
- Needs (hunger, energy, fun), including decay while the app is closed. Pets greet each other and play tag.
- Up to 8 pets, plus custom skins.

**Reminders**
- Break, water and Pomodoro reminders, shown as speech bubbles and system notifications.
- Idle-aware: time away from the keyboard counts as a break.
- The Pomodoro persists across restarts, and its countdown shows in the tray.

**App shell**
- Tray / menu bar menu, a settings window and launch at login.
- Auto-updater using GitHub Releases.

**Performance**
- Rendering is capped at 30 fps, and unchanged frames are skipped.
- Window positions and the cursor are polled adaptively.

## Verification status

| Area | Status |
| --- | --- |
| Compiles + clippy clean on Windows and macOS | ✅ CI |
| Unit tests: 89 TypeScript (engine, overlay helpers), 7 Rust (geometry, storage) | ✅ CI |
| Installers build (Windows NSIS/MSI, macOS universal DMG) | ✅ v0.2.0 release |
| Updater signature on the released installer verifies against the app's public key | ✅ checked cryptographically |
| UI flows in the browser preview: falling onto windows, menu, Pomodoro, settings | ✅ manually |
| **Running the real app on Windows**: transparency, click-through, tray, notifications, autostart | ⏳ not yet run |
| **Running the real app on macOS**: menu bar, `xattr` install step, window sitting, full-screen spaces | ⏳ not yet run |
| Multi-monitor hand-off with mixed DPI | ⏳ not yet run |
| Idle detection (`GetLastInputInfo` / `CGEventSource`) | ⏳ not yet run |
| Auto-update end to end (needs a 0.2.1 release) | ⏳ not yet run |

The code was written on a machine with no Rust toolchain, so everything native has only been checked by CI. The first real launch is the most important test.

## UAT checklist (first run on a new PC)

1. Install v0.2.0.
   - **Windows:** SmartScreen → *More info* → *Run anyway*.
   - **Mac:** drag to Applications, then run `xattr -cr "/Applications/Desktop Pet.app"`.
2. The pet should drop onto the taskbar or dock. Check you can still click everything else on screen except the pet itself.
3. Click the pet (hearts), drag and throw it, and right-click it (menu).
4. Open a window: the pet should land on it, and dragging the window should carry the pet along.
5. Tray: Settings, Hide pets, Start Pomodoro (the tooltip shows the countdown), Feed and Play.
6. Settings: add a pet, change skins, toggle launch at login, then *Check for updates*.
7. With two monitors: *Move pets to next display*, and throw a pet across the screen edge.
8. Enable the break reminder at 1 minute and stay idle for 5+ minutes. It should not fire while you're away, and should restart when you return.
9. Test the updater:
   1. Bump `version` in `package.json` to `0.2.1` and commit.
   2. Run `git tag v0.2.1 && git push --tags`.
   3. Wait for the *Build installers* workflow to finish.
   4. In the installed 0.2.0 app, *Settings → Check for updates* should install 0.2.1 and restart.

Record bugs as GitHub issues. Useful logs:
- **Windows:** run the app from a terminal.
- **macOS:** `Console.app`, filtering for `desktop-pet`.

## Setting up a dev machine

```bash
git clone https://github.com/AK2003x/desktop-pet.git && cd desktop-pet
npm install
npm test && npm run typecheck
npm run tauri dev          # needs Rust (rustup) + platform build tools, see README
```

- `npm run dev` gives a browser-only preview at `http://localhost:1420`, with a fake desktop.
- `npm run gen:sprites` regenerates the skins and all icons after editing `tools/gen-sprites.mjs`.
- **Behind a TLS-inspecting proxy:** set `NODE_USE_SYSTEM_CA=1` before `npm install`.

## Releasing

1. Bump `version` in `package.json`. That's the only place the version lives.
2. Commit and push to `main`, and wait for CI to go green.
3. Run `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. *Build installers* publishes the release and `latest.json`. Installed copies pick it up within 12 hours, or straight away via *Check for updates*.

If one platform's job fails for a transient reason (for example a GitHub upload DNS error), re-run only the failed job. The release and `latest.json` merge across jobs.

## Rotating the updater key (only if the backup is lost)

1. Run `npm run tauri signer generate -- -w ~/.tauri/desktop-pet.key` and set a password.
2. Update the repo secrets `TAURI_SIGNING_PRIVATE_KEY` (the contents of the key file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
3. Put the new `.pub` contents into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.
4. Release a new version. Existing installs can't verify it, so reinstall manually once.

## Known limitations and next ideas

- **Displays plugged in or out at runtime** are only picked up on the next launch. Next step: listen for monitor changes and rebuild the overlays.
- **macOS over full-screen apps** depends on `visibleOnAllWorkspaces`. It may need `NSWindowCollectionBehaviorFullScreenAuxiliary`.
- **Builds are unsigned.** Proper Windows code signing and Apple notarization need paid certificates or an Apple Developer account.
- **Art is tentative.** Ideas: refine the face and outfits in `tools/gen-sprites.mjs`, and add more idle variations (wave, stretch, yawn).
- **Possible features:** the pet reacting to typing activity, seasonal outfits, and a "do not disturb" mode while sharing your screen.

## Repo map (short)

```
src/engine/     pure logic (pet, surfaces, displays, needs, reminders, skins); unit tested
src/overlay/    overlay window: main.ts (wiring) + interaction.ts (tested helpers) + demo.ts (browser preview)
src/render/     canvas renderer + skin loading / hit testing
src/settings/   settings window
src/shared/     settings model, Tauri/browser bridge
src-tauri/src/  lib.rs (overlays, commands, cursor thread), geometry.rs, tray.rs, storage.rs, platform/{win,mac}.rs
tools/          sprite/icon generator (pure Node, no dependencies)
.github/        ci.yml, build.yml
```
