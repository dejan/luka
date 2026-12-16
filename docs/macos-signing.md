# Signing and notarizing the Mac app

macOS only opens downloaded apps without a warning when they are signed with a
Developer ID certificate and notarized by Apple. The Build workflow does both
when the secrets below are set in the repository (**Settings → Secrets and
variables → Actions**). Without them the Mac app is built unsigned, as before.

What the workflow does on the macOS jobs:

1. Imports the certificate into a keychain of its own.
2. Signs every program and library among the bundled Arduino tools
   (`scripts/sign-macos-tools.ts`, which Tauri runs as `beforeBundleCommand`).
   Tauri doesn't sign programs among the resources, and Apple rejects the app
   if any of them is unsigned.
3. `bun tauri build` signs `arduino-cli` and the app with the hardened
   runtime, sends the app to Apple's notary service and staples the ticket.
4. Notarizes and staples the `.dmg` (Tauri has signed it), then checks both the way
   Gatekeeper will.

Notarizing usually takes a few minutes per job, sometimes longer.

## What you need

A paid [Apple Developer Program](https://developer.apple.com/programs/)
membership (99 USD a year). Developer ID certificates can't be made with a free
account.

## 1. The Developer ID certificate

1. On a Mac, open **Keychain Access → Certificate Assistant → Request a
   Certificate From a Certificate Authority…**, enter your email, choose
   **Saved to disk**, and save the `.certSigningRequest` file.
2. At [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/certificates/add),
   add a certificate of type **Developer ID Application** (choose the G2
   Sub-CA), upload the request, download the `.cer` and double-click it to add
   it to your keychain.
3. In Keychain Access, under **My Certificates**, right-click
   *Developer ID Application: Your Name (TEAMID)* → **Export…**, save it as a
   `.p12` and set a password.
4. Add two secrets:
   - `APPLE_CERTIFICATE`: the `.p12`, base64 encoded:
     `base64 -i certificate.p12 | pbcopy`
   - `APPLE_CERTIFICATE_PASSWORD`: the password you set on export.

## 2. Notarization credentials

Either an App Store Connect API key (recommended, not tied to a person's
password) or an Apple ID with an app-specific password.

**App Store Connect API key**

1. At [App Store Connect → Users and Access → Integrations → App Store Connect API](https://appstoreconnect.apple.com/access/integrations/api),
   create a **Team Key** with the **Developer** role and download the
   `AuthKey_XXXXXXXXXX.p8` file (it can be downloaded only once).
2. Add three secrets:
   - `APPLE_API_KEY`: the key's ID (the `XXXXXXXXXX` part).
   - `APPLE_API_ISSUER`: the Issuer ID shown above the list of keys.
   - `APPLE_API_PRIVATE_KEY`: the whole contents of the `.p8` file.

**Or an Apple ID**

1. At [account.apple.com](https://account.apple.com) → **Sign-In and
   Security → App-Specific Passwords**, make a password for the build.
2. Add three secrets:
   - `APPLE_ID`: your Apple ID email.
   - `APPLE_PASSWORD`: the app-specific password.
   - `APPLE_TEAM_ID`: your Team ID, from
     [Membership details](https://developer.apple.com/account#MembershipDetailsCard).

If both are set, the API key is used.

## Signing on your own Mac

With the certificate in your login keychain:

```sh
bun run setup:arduino
export APPLE_SIGNING_IDENTITY="Developer ID Application: Your Name (TEAMID)"
# Notarization: either the API key...
export APPLE_API_KEY=XXXXXXXXXX APPLE_API_ISSUER=… APPLE_API_KEY_PATH=~/keys/AuthKey_XXXXXXXXXX.p8
# ...or an Apple ID
export APPLE_ID=… APPLE_PASSWORD=… APPLE_TEAM_ID=…
bun tauri build
```

Without the notarization variables, Tauri signs the app but skips notarizing.

## When notarization fails

The job prints Apple's log, which lists each file it rejected. The usual cause
is a program in the bundle that isn't signed: check that
`sign-macos-tools.ts` reported signing the Arduino tools, and that a new kind
of file (for example a program inside a `.zip` in the bundled tools) hasn't
been added.
