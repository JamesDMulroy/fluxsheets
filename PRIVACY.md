# FluxSheets Privacy Policy

_Last reviewed: 2026-08-25_

**The short version: FluxSheets has no SummitFlux servers, accounts, or cloud
component, and does not collect analytics, telemetry, or tracking data.**
FluxSheets product features initiate the network activity described below only
when you use a feature that requires it (URL import or an AI-assist provider).
The underlying WebView2 runtime may also make network connections; see the
evidence-limited caveat below.

- **Your data stays on your disk by default.** Workbooks are saved as `.fxs`
  files wherever you choose to put them. The app can read or write only the
  files you pick in its own Open and Save dialogs (remembered on this computer),
  so a workbook or formula cannot reach other files on your disk. FluxSheets does not upload your
  workbook data on its own — but two opt-in features do send data over the
  network when you use them; see below.
- **No SummitFlux telemetry, analytics, or tracking.** There is no
  SummitFlux-operated telemetry pipeline, no Google Analytics, and no
  crash-reporting service built into the app.
- **No accounts, no cloud sync.** There is nothing to sign up for, so there is
  no SummitFlux account data to store, retain, or delete.

## What sends data over the network, and when

FluxSheets is offline by default. Two features generate outbound network
requests, and only when you actively use them:

- **Import from URL.** When you use "Import from URL" to retrieve supported
  remote data,
  FluxSheets requests that URL directly. The host you point it at receives a
  normal HTTP(S) request (URL, standard request headers) — the same as
  pasting that URL into a browser. Cleartext `http://` is permitted only for
  `localhost`/`127.0.0.1`; a non-loopback URL must use HTTPS.
- **Optional AI features.** Choose Anthropic, OpenAI, a local model on this
  computer, or a custom HTTPS OpenAI-compatible endpoint. When you run an AI
  feature, FluxSheets sends your prompt and the selected cell data to that
  provider. The provider processes the request under its own terms and privacy
  policy, which SummitFlux does not control. Your AI key is stored in the
  system credential store, and the app never shows it again; Settings shows
  only its last four characters. A saved key is sent only to the provider or
  host it was saved for. A local model on this computer receives requests over
  `127.0.0.1` only.

Source review found no other intended workbook-upload path in FluxSheets
product code. That source-level statement does not establish what the observed
WebView2 runtime traffic contains; the trace limitation is described below.

## Optional local REST API

FluxSheets can expose a small REST API for local automation. It is:

- **off by default** (enabled only via the `FLUXSHEETS_API` environment
  variable),
- **loopback-only** — it binds to `127.0.0.1` and does not accept connections
  from the LAN or the internet,
- **token-gated** — requests require a per-session token generated at
  startup, which is never written to disk.

## WebView2 runtime caveat (evidence-limited)

FluxSheets' desktop UI runs inside the Microsoft Edge WebView2 runtime. A
limited, non-elevated debug
network trace of a development build observed outbound HTTPS connections
owned by WebView2 child processes, with zero connection rows attributed to
the FluxSheets application process itself. That trace did not include packet
inspection, so the identity and purpose of those WebView2 endpoints, and
whether any application data was involved, were not established one way or
the other. A trace of the installed, elevated, production build is still
pending and will be used to update this section once available.

## Uninstall and data deletion

FluxSheets stores your AI key in the system credential store under the service
name `com.summitflux.fluxsheets.secrets`. You can remove it from Settings
("Remove key") or from your credential manager.

Uninstalling FluxSheets does not, by itself, delete workbook files you saved
outside the app's install directory — those `.fxs` files are yours and remain
wherever you saved them. Exact removal behavior for application settings has
not yet been independently verified, so this policy does not promise that
uninstall removes those items.

## Changes

If this policy ever changes, the updated text will be committed to this
repository.
