[![view on npm](https://img.shields.io/npm/v/az2aws.svg)](https://www.npmjs.com/package/az2aws)
[![npm module downloads per month](https://img.shields.io/npm/dm/az2aws.svg?cacheSeconds=86400)](https://www.npmjs.com/package/az2aws)
[![CI](https://github.com/kuma0128/az2aws/actions/workflows/main.yml/badge.svg)](https://github.com/kuma0128/az2aws/actions/workflows/main.yml)
[![codecov](https://codecov.io/gh/kuma0128/az2aws/graph/badge.svg)](https://codecov.io/gh/kuma0128/az2aws)

# az2aws

Sign in to the AWS CLI and SDKs with Microsoft Entra ID (Azure AD), SAML and MFA.
az2aws exchanges your SAML assertion for temporary AWS role credentials.

## Quick start

Already using [aws-azure-login](#migrating-from-aws-azure-login) or
[azaws](#azaws-compatibility)? Start with your existing profile.

For this walkthrough, you need the AWS CLI, a [supported browser](#browser-requirements),
your AWS region and your [tenant ID and App ID URI](#getting-your-tenant-id-and-app-id-uri).
If your organization uses IAM Identity Center, follow the
[AWS CLI SSO guide](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html).

With [mise](#mise-recommended) on a macOS or Linux desktop, install the
standalone binary. For Windows, use [npm](#npm) or the
[standalone binary](#standalone-binary).

```sh
mise use -g github:kuma0128/az2aws
```

Choose an unused profile name in place of `dev`. Accept the defaults for
**Stay logged in** and [automatic refresh](#aws-cli-credential_process).
If you have multiple roles, enter the full **Default Role ARN**.
To pick a role at each login, answer `false` to the `credential_process` question.

```sh
az2aws --configure --profile dev
```

Then sign in on your desktop.

```sh
az2aws --profile dev --mode gui
```

Complete sign-in in the browser, then answer any role and duration prompts
in the terminal. After az2aws exits successfully, check the account and role
in the ARN returned by the AWS CLI.

```sh
aws sts get-caller-identity --profile dev --query Arn --output text
```

## Migrating from aws-azure-login

Keep your existing SAML profile in `~/.aws/config`. If it has `azure_tenant_id`
and `azure_app_id_uri`, you can skip `--configure`. Set `region` on the profile,
[install az2aws](#installation) and replace `dev` with your profile name.

```sh
az2aws --profile dev --mode gui
aws sts get-caller-identity --profile dev --query Arn --output text
```

Complete MFA and confirm the role and session duration if prompted.
A manual profile writes temporary credentials to `~/.aws/credentials`.
A profile using [az2aws automatic refresh](#aws-cli-credential_process) uses
the az2aws cache. Verify the returned ARN before switching your scripts.

az2aws uses your installed browser, keeps SAML assertions out of its debug
messages and saves login screenshots only on request.
[Compare versions and migrate your scripts](https://github.com/kuma0128/az2aws/discussions/343).

## Browser requirements

The npm and standalone builds use a browser installed on your machine.
The [Docker image](#docker) includes Chromium.

- **Windows** — Microsoft Edge or Google Chrome.
- **macOS** — Google Chrome, Microsoft Edge or Chromium.
- **Linux** — Google Chrome, Chromium or Microsoft Edge.

See [Browser Selection](#browser-selection) for custom paths. Firefox and
Safari are unsupported.

## Contents

- [Quick start](#quick-start)
- [Migrating from aws-azure-login](#migrating-from-aws-azure-login)
- [Browser requirements](#browser-requirements)
- [Installation](#installation)
  - [mise (Recommended)](#mise-recommended)
  - [Standalone binary](#standalone-binary)
  - [npm](#npm)
  - [Docker](#docker)
  - [Migrating from Snap](#migrating-from-snap)
- [Command Options](#command-options)
- [Usage](#usage)
  - [Configuration](#configuration)
  - [GovCloud and China](#govcloud--china-region-support)
  - [Stay logged in](#stay-logged-in)
  - [AWS CLI credential_process](#aws-cli-credential_process)
  - [azaws compatibility](#azaws-compatibility)
  - [Environment Variables](#environment-variables)
  - [Browser Selection](#browser-selection)
  - [Logging In](#logging-in)
  - [Corporate proxies](#corporate-proxies)
- [Troubleshooting](#troubleshooting)
- [Automation](#automation)
  - [Which profiles `--all-profiles` refreshes](#which-profiles---all-profiles-refreshes)
- [Getting Your Tenant ID and App ID URI](#getting-your-tenant-id-and-app-id-uri)
- [How It Works](#how-it-works)
- [Support for Other Authentication Providers](#support-for-other-authentication-providers)
- [Acknowledgements](#acknowledgements)

## Installation

### mise (Recommended)

[Install and activate mise](https://mise.jdx.dev/getting-started.html) for your shell.
On macOS or Linux, use the GitHub backend to install az2aws without Node.js.

```sh
mise use -g github:kuma0128/az2aws
az2aws --version
```

If `mise use -g npm:az2aws` stops at the
[weekly download check](https://mise.jdx.dev/dev-tools/backends/npm),
[install with npm directly](#npm). On macOS or Linux, you can also use the
GitHub command above.

After upgrading az2aws with mise, check the executable path saved for
[automatic refresh](#aws-cli-credential_process).

### Standalone binary

Self-contained executables (no Node.js required) are published to
[GitHub Releases](https://github.com/kuma0128/az2aws/releases/latest) for
Linux, macOS, and Windows:

    # Example: macOS on Apple Silicon
    curl -fL https://github.com/kuma0128/az2aws/releases/latest/download/az2aws-darwin-arm64.tar.gz | tar -xz
    sudo mv az2aws /usr/local/bin/

Assets follow the pattern `az2aws-{linux,darwin}-{x64,arm64}.tar.gz` and
`az2aws-windows-x64.zip`, each with a matching `.sha256` checksum file. A
[supported browser](#browser-requirements) is still required.
Archives also include `LICENSE` and `THIRD_PARTY_NOTICES.txt` for az2aws, its
bundled dependencies and Node.js.

**Windows v2.0.0 through v2.2.4** — These downloads contain tar archives
despite the `.zip` extension. From the download directory, extract with
`tar` or use [npm](#npm).

```powershell
tar -xf .\az2aws-windows-x64.zip
.\az2aws.exe --version
```

Before running `--configure`, move `az2aws.exe` to a permanent directory
on your user `PATH`. Run `az2aws --version` from another directory to verify
the installation. Automatic refresh saves the executable's absolute path.

### npm

Install [Node.js](https://nodejs.org/) 24.22.1 or later within 24.x, or
26.12.1 or later within 26.x, then install az2aws:

    npm install -g az2aws

These minimum versions include the fix for the
[eMudhra intermediate CA compromise](https://github.com/nodejs/node/pull/66871).
Other Node.js major versions are not supported. npm may only warn about an
unsupported Node.js version. Update the runtime before using az2aws.
Standalone executables bundle Node.js, so updating your system's Node.js does
not update an existing executable. Install a release rebuilt with a patched
runtime. Keep your Chromium-based browser up to date as well.

The npm package includes Puppeteer and its dependencies as a prebuilt JavaScript
bundle. Other runtime dependencies are installed normally. No browser is
downloaded. Node.js and an installed Chromium-based browser are required.
Bundled dependency updates arrive with new az2aws releases. Their license texts
are included in `lib/THIRD_PARTY_NOTICES.txt`.

#### Linux Notes

Install a [supported browser](#browser-requirements) using your distribution's
package manager. For example, on Debian run `sudo apt install chromium`.
If npm reports a permissions error, see
[npm's guide to global installs](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally/).

#### Windows Notes

npm installs an `az2aws.cmd` launcher. Edge is usually already installed.
Run `az2aws --version` to check that the launcher is on `PATH`.

### Docker

The v2.2.4 image runs Chromium headlessly on Linux/amd64. These examples use
Docker on macOS with amd64 support. Mount the same AWS directory for both
commands. Choose an unused profile name in place of `dev-docker` and answer
`false` to both prompts below.

- **Stay logged in** — Sign in each time so the container uses a temporary
  browser profile and leaves the host's browser session alone.
- **Let AWS CLI refresh credentials automatically** — Write temporary
  credentials to the mounted directory so the host CLI can use them directly.

On Linux, Docker running as root can create files owned by root with mode
`0600` in your AWS directory. Use npm or a standalone binary on the host
to keep those files accessible to your user.

```sh
mkdir -p "$HOME/.aws"
docker run --rm -it --platform linux/amd64 -v "$HOME/.aws:/root/.aws" \
  taiseiito1000/az2aws:2.2.4 --configure --profile dev-docker
```

To sign in, run the same image with the configured profile.

```sh
docker run --rm -it --platform linux/amd64 -v "$HOME/.aws:/root/.aws" \
  taiseiito1000/az2aws:2.2.4 --profile dev-docker
```

The [v2.2.4 launcher](https://github.com/kuma0128/az2aws/blob/v2.2.4/docker-launch.sh)
uses the unpinned image and always requests a terminal (`-it`). Use it only for
interactive sessions. For [automatic refresh](#aws-cli-credential_process),
install az2aws on the host. For a visible browser, use a desktop installation.

### Migrating from Snap

Snap distribution was retired in az2aws v2, and this repository no longer
includes a Snap build configuration. v2 drives an installed Chromium-based
browser, which is not accessible from the old strictly confined Snap.
Use npm, Docker, or a standalone binary for current releases.

The v1 update notifier may report a newer npm release. `snap refresh` cannot
install v2. Migrate with `npm install -g az2aws`, verify the npm installation,
then remove the old package with `sudo snap remove az2aws`.

## Command Options

| Option | Description |
| --- | --- |
| `--profile (-p) <name>` | Profile to use. Precedence is `--profile`, `AWS_PROFILE`, then `default` |
| `--all-profiles (-a)` | Refresh [eligible profiles](#which-profiles---all-profiles-refreshes) that are due |
| `--force-refresh (-f)` | Bypass freshness checks for `--all-profiles` or `--credential-process` |
| `--configure (-c)` | Configure the profile |
| `--mode (-m) <mode>` | `cli` (default), `gui`, or `debug` |
| `--no-sandbox` | Disable the browser sandbox. The Docker image already sets this flag |
| `--no-prompt` | Use defaults for role and duration. Sign-in may still require input |
| `--no-verify-ssl` | Disable AWS SSL verification |
| `--enable-chrome-seamless-sso` | Enable Microsoft Entra Seamless SSO |
| `--no-disable-extensions` | Keep browser extensions enabled |
| `--disable-gpu` | Disable GPU acceleration |
| `--incognito` | Open the login flow in an incognito browser context |
| `--screenshot-on-error <path>` | Opt in to saving an unrecognized login page as a new PNG (disabled in CI) |
| `--credential-process` | Return AWS credential JSON without terminal prompts |
| `--version (-v)` | Show version number |
| `--help (-h)` | Show command help |

## Usage

### Configuration

Run `az2aws --configure` for the current profile, or name one explicitly.

```sh
az2aws --configure --profile dev
```

Enter your [tenant ID and App ID URI](#getting-your-tenant-id-and-app-id-uri)
as shown in Entra, without INI escapes. Enter your AWS region. Session duration
accepts whole hours from 1 to 12 and defaults to 1. The role's maximum session
duration and [SAML session limits](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRoleWithSAML.html)
also apply.

#### GovCloud / China Region Support

Set `region` on the profile itself in `~/.aws/config`. az2aws uses this field
to choose the AWS SAML endpoint. A CLI default or environment variable alone
does not switch the SAML endpoint.

- **GovCloud** — `us-gov-west-1` or `us-gov-east-1`
- **China** — `cn-north-1` or `cn-northwest-1`

#### Stay Logged In

New profiles enable **Stay logged in** (`azure_default_remember_me`) by
default. This lets az2aws reuse the browser session until Entra requires
another sign-in. To refresh a profile using its saved defaults, run
`az2aws --profile dev --no-prompt`. [Authentication can still require input](#automation).

When az2aws selects a role automatically, it reports the role after a successful
STS exchange. This happens for a single role, with `--no-prompt`, or with an
az2aws `credential_process` profile.

```text
Signed in to AWS role arn:aws:iam::123456789012:role/ReadOnly.
```

Interactive role selection and cache hits skip this message.
In `--credential-process` mode, status goes to stderr so stdout contains
only the AWS credential JSON.

Use `--incognito` for a fresh browser context. AWS credential caching still applies.

#### AWS CLI credential_process

During `--configure`, automatic refresh defaults to `true` unless another
tool manages `credential_process`. az2aws leaves another tool's command in place.

If you have multiple roles, automatic refresh requires `azure_default_role_arn`
even on the first interactive login. To look up the ARN, configure a new
profile with automatic refresh set to `false`. Run `az2aws --profile dev --mode gui`
and note the ARN in the role picker. Then run `az2aws --configure --profile dev`
again to enable refresh and enter that ARN.

Sign in once with `az2aws --profile dev`. The AWS CLI can then invoke
[credential_process](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sourcing-external.html)
when it needs credentials. If Entra requires interaction, sign in manually
again and retry the AWS command.

For an npm installation on macOS or Linux, the generated entry looks like this.

```ini
[profile dev]
credential_process = az2aws --profile=dev --credential-process
```

npm launchers must be on `PATH` (`az2aws.cmd` on Windows). Standalone
installations save the executable's absolute path on all platforms. If a move
or upgrade changes that path, update the executable path in the profile's
`credential_process` entry in `~/.aws/config`. Keep the arguments intact.
Reconfiguring the same profile can preserve the old command.

**Credential caching.** az2aws stores issued credentials in
`~/.aws/az2aws/cache/`. On POSIX systems, the default directory uses mode
`0700` and each cache file uses mode `0600`.

Filenames combine the profile name and active AWS config path into a
fixed-length hash, and each entry is also bound to the effective profile
settings. A matching entry with at least 11 minutes left is served without
launching a browser. `--force-refresh` bypasses this check. Concurrent
refreshes sharing a saved browser profile wait for one another and recheck
the cache after acquiring the lock.

**Existing credentials.** Static keys in `~/.aws/credentials` can take
precedence over `credential_process`. The first direct login after
enabling automatic refresh saves the cache and removes that profile's old
credentials. If the cache write fails, az2aws leaves the old credentials
in place. Other profiles are preserved.

**File updates.** az2aws locks config and credentials files, preserves
unrelated settings and comments, and creates temporary credential files
with `0600` permissions on POSIX. Locks are kept beside the protected
resource and can be recovered after a crash.

[Builds from `main` after v2.2.4](https://github.com/kuma0128/az2aws/pull/350)
reapply a profile change if az2aws detects an external edit before replacing
the file. After three conflicting attempts, az2aws stops and asks you to
retry. These builds also keep the old shared credentials if syncing the
cache to disk reports an error.

`--credential-process` never opens terminal prompts. If sign-in needs a
username, password, or MFA interaction that cannot be completed automatically,
retry interactively with `az2aws --profile dev`. Even with `--mode gui` or
`--mode debug`, `--credential-process` drives the visible browser automatically.
It cannot be combined with `--configure` or `--all-profiles`.

For automatic refresh, avoid `#` and `;` in profile names, plus `$` and
backticks on POSIX or `"`, `%` and `!` on Windows. Manual profiles do not
use the generated command.

#### azaws compatibility

You can sign in with an existing [azaws](https://github.com/knqyf263/azaws)
profile without running `--configure`. Login accepts `azure_app_id` and
`azure_duration_hours` as aliases for `azure_app_id_uri` and
`azure_default_duration_hours`. Nonempty canonical settings take precedence.

**v2.2.4** — If azaws wrapped the App ID URI in backticks, copy the profile
under an unused name such as `azaws-prod-copy`. Remove the backticks in
the copy and escape `#` as `\#` and `;` as `\;`. Replace the example tenant,
URI, duration and region with your own values.

```ini
[profile azaws-prod-copy]
azure_tenant_id = 00000000-0000-0000-0000-000000000000
azure_app_id = https://signin.aws.amazon.com/saml\#example-prod
azure_duration_hours = 12
region = ap-northeast-1
```

```sh
az2aws --profile azaws-prod-copy
```

**Builds from `main` after v2.2.4** also accept the backticks written by
azaws. See the [azaws migration guide](https://github.com/kuma0128/az2aws/discussions/349).

If you run `--configure`, check the proposed session duration before accepting
it. If the wizard offers one hour instead of your `azure_duration_hours`
value, enter the intended duration. For automatic refresh with multiple
roles, also set `azure_default_role_arn` to the full IAM role ARN.

#### Environment Variables

These values override an existing profile at login. The profile section must
exist in the config file. With `--all-profiles` the same overrides apply to
every selected profile.

- `AZURE_TENANT_ID` / `AZURE_APP_ID_URI` (`AZURE_APP_ID` alias) - Microsoft Entra ID settings
- `AZURE_DEFAULT_USERNAME` / `AZURE_DEFAULT_PASSWORD` - Credentials
- `AZURE_DEFAULT_ROLE_ARN` / `AZURE_DEFAULT_DURATION_HOURS` (`AZURE_DURATION_HOURS` alias) - AWS role settings

Environment aliases override values in the config file, including canonical
keys. When both names are provided in the environment, the canonical name wins.

When using `--no-prompt` with multiple available roles, you must set
`AZURE_DEFAULT_ROLE_ARN` (or configure `azure_default_role_arn`) so the CLI can
select a role without prompting. Whenever a default role ARN is set,
non-interactive runs require it to match the SAML response even if only one role
is returned. az2aws stops if the role does not match.

Use a secret manager to supply `AZURE_DEFAULT_PASSWORD` if needed. The CLI
can use it with `--no-prompt` or `--credential-process`.

| Path override | Default |
| --- | --- |
| `AWS_CONFIG_FILE` | `~/.aws/config` |
| `AWS_SHARED_CREDENTIALS_FILE` | `~/.aws/credentials` |
| `AZ2AWS_CACHE_DIR` | `~/.aws/az2aws/cache/` |

Use absolute paths for overrides. az2aws treats a literal `~/` in an
environment variable as a relative path. For `AZ2AWS_CACHE_DIR`, let az2aws
create a dedicated directory. On macOS and Linux, it refuses to cache
credentials in an existing custom directory that grants group or other
access. Use mode `0700` for a private directory.

#### Browser Selection

az2aws looks for a [supported browser](#browser-requirements) in standard
install locations. On any platform, `BROWSER_CHROME_BIN` overrides detection.
Setting `BROWSER_USE_SYSTEM_CHROME=0` disables detection and requires an
explicit executable path.

With **Stay logged in** enabled, az2aws uses `~/.aws/chromium` by default.
To choose a dedicated data directory, set `BROWSER_USER_DATA_DIR` and
optionally `BROWSER_PROFILE_DIR` (the profile name inside it). These settings
are ignored with `--incognito` or when **Stay logged in** is off.

[Chrome 136 and later](https://developer.chrome.com/blog/remote-debugging-port)
require a non-default data directory for browser automation over a debugging
pipe. Leave the managed directory in place or use a separate one.
For automatic refresh, set the same browser variables in the environment
that runs the AWS CLI or SDK so it can reuse the browser session.

```sh
export BROWSER_USER_DATA_DIR="$HOME/.aws/az2aws/browser-dev"
az2aws --profile dev --mode gui
```

### Logging In

Run `az2aws` for the current profile or `az2aws --profile dev` for a named
profile. A direct login starts a sign-in even when AWS credentials are
still valid. Use `AWS_PROFILE` to select the profile for both az2aws and the
AWS CLI.

| Mode | Browser | Who completes sign-in |
| --- | --- | --- |
| `cli` (default) | Hidden | az2aws, with terminal prompts as needed |
| `gui` | Visible | You, in the browser |
| `debug` | Visible | az2aws, with terminal prompts as needed |

The [credential process](#aws-cli-credential_process) always drives sign-in
without terminal prompts. For rendering issues, try `--mode gui --disable-gpu`.

For a shorter command, add `alias aa='az2aws'` or `alias a2='az2aws'` to
`~/.zshrc` or `~/.bashrc`.

#### Corporate proxies

Set `https_proxy` or `http_proxy` (uppercase also works) to a single proxy
URL such as `http://proxy.example.com:8080`.
For HTTP/HTTPS proxy authentication, use `http://username:password@host:port`
(percent-encode special characters in the username and password). az2aws keeps
these credentials out of Chrome's command-line arguments and supplies them only
in response to authentication challenges from the configured proxy.

The browser accepts unauthenticated SOCKS4 and SOCKS5 URLs, but the STS
client uses HTTP CONNECT. Use an HTTP or HTTPS proxy for the full login.

<a id="troubleshooting-1"></a>

## Troubleshooting

Start with `az2aws --profile dev --mode gui` to sign in manually or
`az2aws --profile dev --mode debug` to watch the automated steps. For verbose
logging, use `DEBUG=az2aws az2aws --profile dev` in a POSIX shell or set
`$env:DEBUG = 'az2aws'` in PowerShell before running the command.

### Browser profiles

If you see `TargetCloseError: Protocol error (Target.setAutoAttach): Target closed`,
the saved browser profile may be incompatible with your current browser
version (e.g., after the browser upgraded or you switched browsers). When
using the default managed profile (`~/.aws/chromium`) with "Stay logged in"
enabled, az2aws will automatically reset the profile and retry. If you have
set `BROWSER_USER_DATA_DIR` to point to an existing Chrome profile, az2aws
will **not** reset or delete that directory, but it may update the selected
profile's `Preferences` file to configure automatic client-certificate
selection. You will need to resolve browser-profile incompatibility manually
(e.g., use a different `BROWSER_USER_DATA_DIR`).

### Sign-in and MFA

For device compliance errors, try `--mode gui` and point `BROWSER_CHROME_BIN`
at the browser your organization manages.

If you are prompted for your password on every login even though "Stay logged
in" (`azure_default_remember_me`) is enabled, make sure az2aws is driving a
real browser install (see "Browser Selection") — Microsoft Entra ID may
refuse to reuse sign-in sessions created by automation-only browser builds.
After switching browsers, sign in again to establish a new Entra session.

If your Microsoft account requires a saved passkey prompt before the username
or password page appears, that flow is unsupported in `az2aws --mode cli`.
The prompt is rendered by the browser/OS passkey UI instead of the page DOM,
so az2aws cannot dismiss it automatically. Use `--mode gui` and handle it
manually, or use an account that can continue with the standard page-based
username/password/MFA flow.

### Unrecognized login page

If az2aws reports `Unable to recognize page state!`, try `--mode gui` or
`--mode debug`. For CLI or debug mode, you can explicitly capture the page
with `az2aws --screenshot-on-error /private/directory/login-error.png`.

Screenshots are never saved by default, including in debug mode. The option
captures only an unrecognized page timeout. Choose a private, non-synced
directory and a new filename. Existing
files and symbolic links are refused, and files are created with `0600`
permissions on POSIX systems. On Windows, restrict access using the directory's
ACL. Capture remains disabled when `CI` or `GITHUB_ACTIONS` is nonempty, even
with the option. Inspect and redact any email addresses or other sensitive
information before attaching an image to an issue.

## Automation

| Command | When it refreshes | Interaction |
| --- | --- | --- |
| `az2aws --profile dev --no-prompt` | Every run | Uses role and duration defaults. Sign-in may need input. |
| `az2aws --all-profiles --no-prompt` | Each eligible profile due for refresh | A prompt can block the batch. The first error stops it. |
| AWS CLI with [credential_process](#aws-cli-credential_process) | On a cache miss or near expiry | No terminal prompts. Sign in interactively if required. |

`--no-prompt` can still ask for a missing username or password, a verification
code or an MFA approval. A scheduled job can stall when the Entra session
expires. For unattended AWS CLI calls, configure automatic refresh and handle
a failed sign-in.

`--all-profiles` normally skips credentials with at least 11 minutes left.
Missing credentials, an invalid cache or old shared credentials on a profile
using automatic refresh can also trigger login. Add `--force-refresh` to
refresh all eligible profiles.

### Which profiles `--all-profiles` refreshes

`--all-profiles` iterates every `[default]` / `[profile <name>]` section in
`~/.aws/config` that has **at least one `azure_*` key** (e.g.
`azure_tenant_id`, `azure_app_id_uri`, `azure_default_role_arn`). Sections
without any `azure_*` key — plain AWS profiles, `[sso-session ...]`,
`[services ...]` — are skipped.

Profiles that intentionally keep `azure_tenant_id` / `azure_app_id_uri` in
environment variables (`AZURE_TENANT_ID`, `AZURE_APP_ID_URI`) instead of
the config file are still refreshed, as long as they have some other
`azure_*` key on disk. If values are still missing after
applying environment overrides, the batch stops with
`Profile '<name>' is not configured properly.`

## Getting Your Tenant ID and App ID URI

Ask your Microsoft Entra ID admin for these values, or copy them from the
Microsoft Entra admin center:

- `azure_tenant_id`: Microsoft Entra ID > Overview > Tenant ID
- `azure_app_id_uri`: Enterprise applications > your AWS app > Single sign-on >
  Basic SAML Configuration > Identifier (Entity ID)

In an unquoted App ID URI in `~/.aws/config`, write `#` as `\#` and `;` as `\;`.

    azure_app_id_uri = https://signin.aws.amazon.com/saml\#example-app

To confirm the tenant ID from myapps.microsoft.com, follow these steps.

1. Open https://myapps.microsoft.com.
2. Click the AWS app tile.
3. Copy the `login.microsoftonline.com/<tenant-id>/saml2` URL from the popup or
   browser DevTools Network tab.
4. Use the value between `login.microsoftonline.com/` and `/saml2` as
   `azure_tenant_id`.

## How It Works

az2aws uses [puppeteer-core](https://pptr.dev/guides/what-is-puppeteer) and
the [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)
to drive Chromium over pipes without opening a localhost debugging port.
It intercepts the SAML form in the browser and exchanges the assertion for
temporary credentials with [AWS STS AssumeRoleWithSAML](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRoleWithSAML.html).

## Support for Other Authentication Providers

This tool only supports Microsoft Entra ID. Contributions for other SAML providers are welcome - open an issue on GitHub to discuss.

## Acknowledgements

This project is forked from [aws-azure-login](https://github.com/aws-azure-login/aws-azure-login). Thanks to the original authors and contributors.
