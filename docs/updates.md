# Updates

Luka keeps itself up to date from the rolling
[`latest` release](https://github.com/dejan/luka/releases/tag/latest), with
Tauri's [updater plugin](https://v2.tauri.app/plugin/updater/).

## What people see

About a minute after Luka starts, and every six hours while it stays open, it
looks for a newer build and downloads it in the background. Nothing pops up and
nothing interrupts a lesson.

- **Mac, and an AppImage** in a folder the person may change: the new version is
  put in place straight away and starts the next time Luka does. A
  **Restart to update** button appears at the right end of the top bar for
  anyone who wants it now.
- **Windows, a `.deb`**, or a Mac app in a folder only an administrator may
  change: the download waits for **Restart to update**. The Windows installer
  closes Luka, updates it and opens it again; a `.deb` asks for the
  computer's password first.

**Settings → About** shows the version, where updating stands and a
**Check for updates** button, and has **Keep Luka up to date** to turn the
background checks off (on a classroom computer that an administrator updates,
for example).

Builds made with `bun tauri dev` or `bun tauri build` on your own computer never
update themselves; only the release build is made to (it sets `LUKA_UPDATES`).

## How it works

1. **Versions.** Every desktop build gets the version `0.1.<run number>`:
   tauri.conf.json's major and minor, and the Build workflow's run number as the
   patch (`bun scripts/release.ts version`). So each build from main is newer
   than the one before. To start a new series, change the version in
   tauri.conf.json to, say, `0.2.0`.
2. **Signatures.** Each update file is signed with the updater's private key, and
   the app checks the signature with the public key in tauri.conf.json
   (`plugins.updater.pubkey`) before installing anything. Tauri signs the Mac's
   `.app.tar.gz` and the Windows installer itself; the workflow signs the
   AppImage (after `build-appimage.ts` repacks it) and the `.deb`. Every
   signature names the version it is for, and the app turns down a download
   whose signature doesn't match the version latest.json announces
   (`requireSignedVersion`), so an old build can't be passed off as a new one.
3. **latest.json.** When every platform's files are on the release, the
   `finalize-release` job writes `latest.json` (`bun scripts/release.ts
   manifest`) with each file's address and signature, then removes the older
   build's files. The app reads it from
   `https://github.com/dejan/luka/releases/download/latest/latest.json`.

| Install | Key in latest.json | File |
| --- | --- | --- |
| Mac, Apple Silicon | `darwin-aarch64` | `Luka_<version>_aarch64.app.tar.gz` |
| Mac, Intel | `darwin-x86_64` | `Luka_<version>_x64.app.tar.gz` |
| Windows | `windows-x86_64` | `Luka_<version>_x64-setup.exe` |
| AppImage | `linux-x86_64` | `Luka_<version>_amd64.AppImage` |
| `.deb` | `linux-x86_64-deb` | `Luka_<version>_amd64.deb` |

If a platform's build fails, `finalize-release` doesn't run, so the previous
`latest.json` and its files stay as they were.

## The signing key

The workflow needs the private key as a repository secret (**Settings → Secrets
and variables → Actions**):

| Secret | Value |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | The whole private key file, as text |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Its password; leave it out for a key without one |

Without it the installers are still built, but they don't look for updates and
no `latest.json` is published.

**Keep a copy of the private key somewhere safe**, such as a password manager.
Installed copies only accept updates signed with it. If it is lost, a new key
pair can be made, but every copy already installed has to be updated by hand,
once, to a build that carries the new public key.

To make a new key pair:

```bash
bun tauri signer generate -w ~/.tauri/luka.key
```

Put the contents of `~/.tauri/luka.key.pub` in `plugins.updater.pubkey` in
tauri.conf.json, and `~/.tauri/luka.key` in the secret.

## Trying an update

1. Install a build from the release.
2. Run the Build workflow on main again (**Actions → Build → Run workflow**).
3. When it has finished, open **Settings → About → Check for updates** in the
   installed copy.

Copies installed before updates were added (version `0.1.0`) don't look for
updates; install a newer build by hand once.
