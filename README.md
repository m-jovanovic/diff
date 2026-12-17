<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="Diff logo" />
</p>

<h1 align="center">Diff</h1>

<p align="center">
  Compare two texts and see every change, right in your browser.
  <br />
  <a href="https://diff.milanjovanovic.tech"><strong>diff.milanjovanovic.tech</strong></a>
</p>

<p align="center">
  <a href="https://github.com/m-jovanovic/diff/actions/workflows/deploy.yml"><img src="https://github.com/m-jovanovic/diff/actions/workflows/deploy.yml/badge.svg" alt="Build and deploy" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4f46e5" alt="MIT license" /></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/screenshot-dark.png">
  <img alt="Diff comparing two versions of an ASP.NET Core Program file, with removed lines in red, added lines in green, and changed words highlighted" src=".github/assets/screenshot-light.png">
</picture>

Paste the original text on the left, the changed text on the right, and Diff shows you exactly what changed.
Everything runs locally in your browser. Your text is never uploaded anywhere.

## Features

- **Side-by-side and unified views.** Read changes in two columns or as a single patch-style list.
- **Inline word highlights.** Changed lines also mark the exact words that differ.
- **Ignore whitespace and case.** Hide noise like re-indentation or capitalization changes.
- **Live updates.** After the first comparison, the diff follows your edits as you type. Very large texts wait for **Compare** instead.
- **Change navigation.** Step through changes with the arrow buttons or press `J` and `K` (`Alt+Down` and `Alt+Up` also work). A counter shows where you are, like "2 of 7".
- **Copy as patch.** Copy the result as a standard unified diff, or download it as `changes.diff`. The ignore options apply to the patch too.
- **Shareable links.** The text is encoded into the URL fragment (the part after `#`), which browsers never send to a server.
- **Keyboard shortcut.** Press `Ctrl+Enter` (or `Cmd+Enter` on macOS) to compare.
- **Local persistence.** Your last comparison is saved in your browser and restored on the next visit.
- **Light and dark themes.** Follows your system setting, or pick one from the switch in the header.
- **Private by design.** A static site with a strict Content Security Policy and no analytics or third-party requests.

## Tech stack

- [Astro](https://astro.build) 7 for the static site, with plain TypeScript on the client and no UI framework
- [jsdiff](https://github.com/kpdecker/jsdiff) for the diff algorithm
- [Inter](https://rsms.me/inter/) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/), self-hosted through Fontsource
- [Vitest](https://vitest.dev) for tests
- [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) static assets for hosting

## Run locally

You need Node.js 22.12 or newer.

```bash
npm ci
npm run dev      # start the dev server at http://localhost:4321
npm test         # run the tests
npm run check    # type check
npm run build    # build the static site into dist/
```

The share card (`public/og.png`) and Apple touch icon are rendered with headless Chrome.
After changing their design, regenerate them with `node scripts/generate-og.mjs` (set `CHROME_PATH` if Chrome is not in its default location).

## Deployment

The site deploys to a [Cloudflare Worker with static assets](https://developers.cloudflare.com/workers/static-assets/) on the custom domain `diff.milanjovanovic.tech`.
The Worker has no script: Cloudflare serves the files in `dist/` directly, with the headers from `public/_headers`.

[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) runs on every push and pull request.
It type checks, tests, and builds the site.
Pushes to `main` then deploy with `wrangler deploy`, and production deploys never overlap.
If the Cloudflare secrets are missing, the deploy job skips with a notice instead of failing.

### Repository secrets

Add these under **Settings > Secrets and variables > Actions**:

| Secret                  | Value                                                                       |
| ----------------------- | --------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | An API token that can deploy Workers and attach the custom domain.          |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account ID, shown on the account home page in the dashboard. |

Create a custom token with these minimal permissions (the **Edit Cloudflare Workers** template, scoped to your account and the `milanjovanovic.tech` zone, also works but grants more):

- **Account > Workers Scripts > Edit**, scoped to your account. This uploads the Worker and its assets and attaches the custom domain.
- **Zone > Workers Routes > Edit**, scoped to the `milanjovanovic.tech` zone. Wrangler needs it to add or change routes and custom domains.

Cloudflare creates the DNS record and certificate for the custom domain on the first deploy, so the token does not need DNS permissions.
See [Workers authorization](https://developers.cloudflare.com/workers/authorization/workers/) and [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) for details.

Never commit tokens, account IDs, or `.env` and `.dev.vars` files.
Secrets live only in GitHub Actions secrets.

To deploy by hand, sign in with Wrangler and run `npm run deploy`.

## License

[MIT](LICENSE)

Built by [Milan Jovanović](https://milanjovanovic.tech).
