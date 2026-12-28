[![view on npm](http://img.shields.io/npm/v/az2aws.svg)](https://www.npmjs.org/package/az2aws)
[![npm module downloads per month](http://img.shields.io/npm/dm/az2aws.svg?cacheSeconds=86400)](https://www.npmjs.org/package/az2aws)
[![CI](https://github.com/kuma0128/az2aws/actions/workflows/main.yml/badge.svg)](https://github.com/kuma0128/az2aws/actions/workflows/main.yml)
[![codecov](https://codecov.io/gh/kuma0128/az2aws/graph/badge.svg)](https://codecov.io/gh/kuma0128/az2aws)

# az2aws

Log in to AWS CLI using [Microsoft Entra ID](https://learn.microsoft.com/en-us/entra/identity/) SSO. Supports MFA and places temporary credentials in the proper location for AWS CLI and SDKs.

## Migrating from aws-azure-login

Keep your existing SAML profile in `~/.aws/config`. If it has `azure_tenant_id`
and `azure_app_id_uri`, you can skip `--configure`. [Install az2aws](#installation)
and replace `dev` with your profile name.

```sh
az2aws --profile dev --mode gui
aws sts get-caller-identity --profile dev --query Arn --output text
```

Complete MFA in the browser and confirm the role and session duration in the
terminal if prompted. A successful login updates that profile in
`~/.aws/credentials`. Check the account and role in the returned ARN before
switching your scripts.

az2aws uses your installed browser, keeps SAML assertions out of its debug
messages and saves login screenshots only on request.
[Compare versions and migrate your scripts](https://github.com/kuma0128/az2aws/discussions/343).

## Browser requirements

az2aws drives a browser that is already installed on your machine (Google
Chrome, Microsoft Edge, or Chromium) and does **not** download or bundle one:

- **Windows**: works out of the box (Edge ships with Windows).
- **macOS**: install Google Chrome or Microsoft Edge.
- **Linux**: install `google-chrome`, `chromium`, or `microsoft-edge`.

Firefox and Safari are not supported.

> **💡 Tip:** Let's be honest — typing `az2aws` correctly on the first try is harder than the AWS certification exam. Save your sanity:
>
> ```sh
> # Add to your ~/.zshrc or ~/.bashrc
> alias a2='az2aws'
> # or
> alias aa='az2aws'
> ```
>
> Your fingers will thank you. Your keyboard will thank you.

## Contents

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
  - [Logging In](#logging-in)
- [Automation](#automation)
  - [Which profiles `--all-profiles` refreshes](#which-profiles---all-profiles-refreshes)
- [Getting Your Tenant ID and App ID URI](#getting-your-tenant-id-and-app-id-uri)
- [How It Works](#how-it-works)
- [Troubleshooting](#troubleshooting)
- [Support for Other Authentication Providers](#support-for-other-authentication-providers)
- [Acknowledgements](#acknowledgements)

## Installation

### mise (Recommended)

[mise](https://mise.jdx.dev/) is a version manager that can install az2aws directly.

Install mise:

    curl https://mise.run | sh

Activate mise in your shell:

    # For zsh (macOS default)
    echo 'eval "$(~/.local/bin/mise activate zsh)"' >> ~/.zshrc
    source ~/.zshrc

    # For bash (Linux default)
    echo 'eval "$(~/.local/bin/mise activate bash)"' >> ~/.bashrc
    source ~/.bashrc

Install az2aws:

    # Standalone binary from GitHub Releases (no Node.js required)
    mise use -g github:kuma0128/az2aws

    # Or the npm package (requires Node.js)
    mise use -g npm:az2aws

### Standalone binary

Self-contained executables (no Node.js required) are published to
[GitHub Releases](https://github.com/kuma0128/az2aws/releases/latest) for
Linux, macOS, and Windows:

    # Example: macOS on Apple Silicon
    curl -fL https://github.com/kuma0128/az2aws/releases/latest/download/az2aws-darwin-arm64.tar.gz | tar -xz
    sudo mv az2aws /usr/local/bin/

Assets follow the pattern `az2aws-{linux,darwin}-{x64,arm64}.tar.gz` and
`az2aws-windows-x64.zip`, each with a matching `.sha256` checksum file. A
Chromium-based browser must still be installed (see the note at the top).
Archives also include `LICENSE` and `THIRD_PARTY_NOTICES.txt` for az2aws, its
bundled dependencies, and Node.js.

### npm

Install [Node.js](https://nodejs.org/) 24.22.1 or later within 24.x, or
26.12.1 or later within 26.x, then install az2aws:

    npm install -g az2aws

These minimum versions include the fix for the
[eMudhra intermediate CA compromise](https://github.com/nodejs/node/pull/66871).
Other Node.js major versions are not supported. npm may only warn about an
unsupported Node.js version; update the runtime before using az2aws.
Standalone executables bundle Node.js, so updating your system's Node.js does
not update an existing executable. Install a release rebuilt with a patched
runtime. Keep your Chromium-based browser up to date as well.

The npm package includes Puppeteer and its dependencies as a prebuilt JavaScript
bundle. Other runtime dependencies are installed normally. No browser is
downloaded; Node.js and an installed Chromium-based browser are still required.
Bundled dependency updates arrive with new az2aws releases. Their license texts
are included in `lib/THIRD_PARTY_NOTICES.txt`.

#### Linux Notes

Install a Chromium-based browser first (for example `sudo apt install
chromium` or Google Chrome), then install az2aws:

**Install for all users:**

    sudo npm install -g az2aws

**Install for current user only:**

    mkdir ~/.npm-global
    npm config set prefix '~/.npm-global'
    echo 'export PATH=~/.npm-global/bin:$PATH' >> ~/.profile
    source ~/.profile
    npm install -g az2aws

#### Windows Notes

No extra steps: az2aws uses your installed Chrome or the Microsoft Edge that
ships with Windows.

### Docker

The image runs as a non-root user.
Use a dedicated AWS directory containing only the profiles needed in Docker.
The launcher defaults to `${XDG_CONFIG_HOME:-$HOME/.config}/az2aws/docker`;
set `AZ2AWS_DOCKER_AWS_DIR` to use another dedicated directory. The launcher
creates the directory with mode `0700`. An existing directory must have that
mode and belong to the user running the launcher.

> **Upgrading from 2.2.x or earlier:** Images from 2.3.0 stop with migration guidance when the old launcher mounts `~/.aws` at `/root/.aws`. Install the launcher from v2.3.0 or later and configure the profiles you need in its dedicated directory. To keep using the previous layout temporarily, pin the old launcher's image to `taiseiito1000/az2aws:2.2.2`.

Install the docker-launch.sh script to your PATH:

    # Choose a published version (2.3.0 or later).
    version=2.3.0
    launcher=$(mktemp)
    curl -fL "https://raw.githubusercontent.com/kuma0128/az2aws/v${version}/docker-launch.sh" -o "$launcher"

    # IMPORTANT: Review the script before installing
    cat "$launcher"

    # Install after verification
    sudo install -m 0755 "$launcher" /usr/local/bin/az2aws
    rm "$launcher"

> **Security Note:** Always download from a specific release tag (not `main`) and review the script before installing.

Configure the container profile and sign in once. Accept `true` for
"Let AWS CLI refresh credentials automatically via credential_process".
Set the default role ARN if the account offers several roles.

    az2aws --configure --profile docker
    az2aws --profile docker

In the host's `~/.aws/config`, add a new profile that calls the installed
launcher by its absolute path. The host keeps its AWS configuration and
credentials files outside the mounted directory and reads the temporary
credentials from the launcher's JSON output.

    [profile az2aws-docker]
    credential_process = /usr/local/bin/az2aws --profile=docker --credential-process

Run `aws sts get-caller-identity --profile az2aws-docker` on the host.

The launcher uses your host UID/GID to preserve file ownership and requires a
non-root caller. With Podman it adds `--userns=keep-id`; with rootless Docker it
runs as container root, which maps to your user. Docker Engine with
`userns-remap` cannot use this mapping. Choose a rootless Docker context or
rootless Podman in that case.

On an SELinux-enforcing Podman host, prepare the dedicated directory before
the first launch. The shared container label allows concurrent logins:

    docker_aws_dir="${AZ2AWS_DOCKER_AWS_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/az2aws/docker}"
    (umask 077; mkdir -p "$docker_aws_dir")
    chcon -Rt container_file_t "$docker_aws_dir"

To run the same profile directly on rootful Docker Engine, use the private
directory created by the launcher. For rootless Docker, replace the value
of `--user` with `0:0`.

    docker_aws_dir="${AZ2AWS_DOCKER_AWS_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/az2aws/docker}"
    docker run --rm -it --user "$(id -u):$(id -g)" --env HOME=/tmp \
      --volume "$docker_aws_dir:/tmp/.aws" docker.io/taiseiito1000/az2aws:2.3.0 --no-sandbox \
      --profile docker

The dedicated directory remains writable because login updates credentials,
configuration, locks, and browser sessions. Mount the directory rather than
individual files: atomic saves replace files with `rename`. A compromised
container can still access the data in this directory.

Docker's default seccomp profile, including rootless Docker's, blocks the user
namespaces that Chrome's sandbox requires, so the launcher passes
`--no-sandbox` to az2aws. Podman's default profile allows them: with Podman, set
`AZ2AWS_DOCKER_SANDBOX=1` to keep Chrome's sandbox enabled. Do not set it with
Docker; the browser fails to start, and a remembered browser session may be
reset.

### Migrating from Snap

Snap distribution was retired in az2aws v2, and this repository no longer
includes a Snap build configuration. v2 drives an installed Chromium-based
browser, which is not accessible from the old strictly confined Snap.
Use npm, Docker, or a standalone binary for current releases.

The v1 update notifier may report a newer npm release; `snap refresh` cannot
install v2. Migrate with `npm install -g az2aws`, verify the npm installation,
then remove the old package with `sudo snap remove az2aws`.

## Command Options

| Option                            | Description                                              |
| --------------------------------- | -------------------------------------------------------- |
| `--profile (-p)`                  | Profile name to use. Default: `default` or `AWS_PROFILE` |
| `--all-profiles (-a)`             | Run for all configured profiles                          |
| `--force-refresh (-f)`            | Force refresh even if credentials are valid              |
| `--configure (-c)`                | Configure the profile                                    |
| `--mode (-m) <mode>`              | `cli` (default), `gui`, or `debug`                       |
| `--no-sandbox`                    | Disable the browser sandbox when the environment requires it |
| `--no-prompt`                     | Skip prompts, use defaults                               |
| `--no-verify-ssl`                 | Disable AWS SSL verification                             |
| `--enable-chrome-seamless-sso`    | Enable Microsoft Entra Seamless SSO                      |
| `--no-disable-extensions`         | Keep browser extensions enabled                          |
| `--disable-gpu`                   | Disable GPU acceleration                                 |
| `--incognito`                     | Open the login flow in an incognito browser context      |
| `--screenshot-on-error <path>`    | Opt in to saving an unrecognized login page as a new PNG (disabled in CI) |
| `--credential-process`            | Output credentials for AWS CLI credential_process        |
| `--version (-v)`                  | Show version number                                      |

## Usage

### Configuration

To configure the az2aws client run:

    az2aws --configure

You'll need your [Azure Tenant ID and the App ID URI](#getting-your-tenant-id-and-app-id-uri). To configure a named profile, use the --profile flag.

    az2aws --configure --profile foo

#### GovCloud / China Region Support

Set the `region` in your ~/.aws/config to use non-standard AWS partitions:

- **GovCloud**: us-gov-west-1, us-gov-east-1
- **China**: cn-north-1, cn-northwest-1

For GovCloud, make sure your AWS CLI default region is set to a GovCloud
region if you do not set a profile region; otherwise STS calls may target the
standard partition.

#### Stay Logged In

New profiles enable "Stay logged in" by default during configuration. This lets
`az2aws` refresh AWS credentials with `--no-prompt` without storing passwords:

    az2aws --no-prompt
    az2aws --profile foo --no-prompt

After a successful SSO login, az2aws prints the assumed role ARN whenever role
selection is skipped: with `--no-prompt`, when only one role is available, or
when the profile is wired to az2aws through `credential_process`. Choosing a role
interactively does not print an additional role message.
For example, the command above adds this line when profile
`foo` assumes the `ReadOnly` role in account `123456789012`:

```text
Signed in to AWS role arn:aws:iam::123456789012:role/ReadOnly.
```

In `--credential-process` mode, this message goes to stderr so stdout remains
valid credentials JSON. Serving cached credentials does not perform SSO or
print a new login message. Failed logins do not print the success message.

`--incognito` starts the login flow in a fresh incognito browser context. This
helps avoid reusing an existing browser session, and it overrides any saved
"Stay logged in" browser state for that run.

#### AWS CLI credential_process

`az2aws --configure` offers to wire the profile to AWS CLI
[credential_process](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sourcing-external.html)
automatically (default: yes). It writes this line for you:

    [profile myprofile]
    credential_process = az2aws --profile=myprofile --credential-process

After wiring, run `az2aws --profile=myprofile` once to sign in. From then on,
every `aws` command refreshes credentials on its own — no more manual `az2aws`
runs (az2aws must be on `PATH` for the AWS CLI to invoke it).

**Credential caching.** The AWS CLI re-runs credential_process on every
invocation, so az2aws caches issued credentials in
`~/.aws/az2aws/cache/` (cache files use `0600` permissions on POSIX systems).
Filenames combine the profile name and active AWS config path into a
fixed-length hash, and each entry is also bound to the effective profile
settings. az2aws serves a matching entry without launching a browser while it
is valid for more than 11 more minutes.
Use `--force-refresh` to bypass the cache. Concurrent refreshes sharing a saved
browser profile wait for one another and recheck the cache after acquiring the
lock. Config and credentials updates also use process locks, preserve unrelated
settings and comments, and create temporary credential files with `0600`
permissions. Locks are kept beside the protected resource and are recovered
after a crashed process stops refreshing them. Profiles wired to
credential_process intentionally do **not** get static keys written to
`~/.aws/credentials`: static keys there would take precedence over
credential_process and keep serving stale credentials after expiry. When
wiring an existing profile, az2aws removes its old static credentials only
after the initial login has durably populated the cache.

`--credential-process` never opens terminal prompts. If sign-in needs a
username, password, or MFA interaction that cannot be completed automatically,
it exits with an instruction to run `az2aws --profile=myprofile` interactively
before retrying the AWS command. This also applies with `--mode gui` or
`--mode debug`: the browser may be visible, but credential_process still drives
the flow without prompting. Configure the role and other required defaults first.

On Windows, npm installations use `az2aws.cmd`; standalone installations use
the absolute path to the running executable. On POSIX systems, profile names
containing `$` or backticks cannot be wired to credential_process because AWS
CLI and shell-based SDK consumers interpret them differently. Existing manual
profiles can still use those names.

Standard output is reserved for the AWS CLI JSON payload, while human-readable
status messages are written to stderr.

Example stdout payload:

    {
      "Version": 1,
      "AccessKeyId": "...",
      "SecretAccessKey": "...",
      "SessionToken": "...",
      "Expiration": "2026-01-01T00:00:00.000Z"
    }

#### azaws compatibility

az2aws can read AWS CLI profiles saved by
[`knqyf263/azaws`](https://github.com/knqyf263/azaws).
Keep the backticks that azaws writes around App ID URIs containing `#` or `;`.

    [profile azaws-prod]
    azure_tenant_id = 00000000-0000-0000-0000-000000000000
    azure_app_id = `https://signin.aws.amazon.com/saml#example-prod`
    azure_duration_hours = 12
    region = ap-northeast-1

    az2aws --profile azaws-prod

For azaws compatibility, az2aws accepts `azure_app_id` as an alias for
`azure_app_id_uri` and `azure_duration_hours` as an alias for
`azure_default_duration_hours`.

If the profile can return multiple SAML roles, add `azure_default_role_arn` to
make non-interactive runs deterministic:

    [profile azaws-prod]
    azure_tenant_id = 00000000-0000-0000-0000-000000000000
    azure_app_id = `https://signin.aws.amazon.com/saml#example-prod`
    azure_default_role_arn = arn:aws:iam::123456789012:role/Az2awsSourceRole
    azure_duration_hours = 12

#### Environment Variables

You can set defaults via environment variables (use with `--no-prompt`):

- `AZURE_TENANT_ID` / `AZURE_APP_ID_URI` (`AZURE_APP_ID` alias) - Microsoft Entra ID settings
- `AZURE_DEFAULT_USERNAME` / `AZURE_DEFAULT_PASSWORD` - Credentials
- `AZURE_DEFAULT_ROLE_ARN` / `AZURE_DEFAULT_DURATION_HOURS` (`AZURE_DURATION_HOURS` alias) - AWS role settings

Environment aliases override values in the config file, including canonical
keys. When both names are provided in the environment, the canonical name wins.

When using `--no-prompt` with multiple available roles, you must set
`AZURE_DEFAULT_ROLE_ARN` (or configure `azure_default_role_arn`) so the CLI can
select a role without prompting. Whenever a default role ARN is set,
non-interactive runs require it to match the SAML response even if only one role
is returned; az2aws will not silently switch to a different account or role.

To avoid storing passwords in bash history, use a leading space:

    HISTCONTROL=ignoreboth
     export AZURE_DEFAULT_PASSWORD=mypassword

#### Browser Selection

az2aws automatically detects Google Chrome and Microsoft Edge on Windows, and
Google Chrome, Microsoft Edge, or Chromium on macOS and Linux; it does not
bundle a browser. On Windows or macOS, point `BROWSER_CHROME_BIN` at any other
Chromium-based browser. Using a real browser also keeps Microsoft Entra ID
happy — Entra may treat automation-only builds (such as Chrome for Testing) as
untrusted, for example refusing to reuse "Stay logged in" sessions. Firefox is
not supported. If no browser is found, az2aws exits with instructions instead
of downloading one.

- `BROWSER_CHROME_BIN` - Explicit path to a Chromium-based browser (overrides auto-detection)
- `BROWSER_USE_SYSTEM_CHROME=0` - Disable auto-detection (requires `BROWSER_CHROME_BIN`)
- `BROWSER_USER_DATA_DIR` - Chrome user data directory
- `BROWSER_PROFILE_DIR` - Chrome profile name (e.g., "Default")

Example:

    # macOS
    export BROWSER_CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    export BROWSER_USER_DATA_DIR="$HOME/Library/Application Support/Google/Chrome"

    # Linux
    export BROWSER_CHROME_BIN="/usr/bin/google-chrome"
    export BROWSER_USER_DATA_DIR="$HOME/.config/google-chrome"

    # Common
    export BROWSER_PROFILE_DIR="Default"
    az2aws --mode gui --no-disable-extensions

### Logging In

    az2aws                    # Default profile
    az2aws --profile foo      # Named profile
    az2aws --mode gui         # Use browser UI (more reliable)
    az2aws --mode debug       # Show the browser while az2aws still drives the flow
    az2aws --mode gui --incognito  # Open a fresh incognito login window

You'll be prompted for username, password, and MFA if required. After login, use AWS CLI/SDKs as usual.

`--mode gui` is fully manual and waits for you to complete the browser flow
yourself. If you want the browser to stay visible while az2aws still auto-fills
the login steps, use `--mode debug`.

**Tips:**

- Set `AWS_PROFILE` env var instead of using `--profile`
- Use `--mode gui --disable-gpu` on VMs or if rendering fails
- Set `https_proxy` or `http_proxy` env var for corporate proxy

Proxy settings also accept uppercase `HTTPS_PROXY` and `HTTP_PROXY`.
Use a single proxy URL, such as `http://proxy.example.com:8080`.
For HTTP/HTTPS proxy authentication, use `http://username:password@host:port`
(percent-encode special characters in the username and password). az2aws keeps
these credentials out of Chrome's command-line arguments and supplies them only
in response to authentication challenges from the configured proxy. SOCKS4 and
SOCKS5 proxies are supported without credentials.

#### Troubleshooting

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

If you see device compliance errors (e.g., "Device UnSecured Or Non-Compliant"),
Try:
`--mode gui` and point `BROWSER_CHROME_BIN` at the browser your MDM manages.

If you are prompted for your password on every login even though "Stay logged
in" (`azure_default_remember_me`) is enabled, make sure az2aws is driving a
real browser install (see "Browser Selection") — Microsoft Entra ID may
refuse to reuse sign-in sessions created by automation-only browser builds.
After switching browsers, the first login asks for your credentials once;
subsequent logins reuse the Entra session until it expires.

If your Microsoft account requires a saved passkey prompt before the username
or password page appears, that flow is unsupported in `az2aws --mode cli`.
The prompt is rendered by the browser/OS passkey UI instead of the page DOM,
so az2aws cannot dismiss it automatically. Use `--mode gui` and handle it
manually, or use an account that can continue with the standard page-based
username/password/MFA flow.

If you see "Unable to recognize page state!", Azure's login pages may have
changed. Try:

- `--mode gui` or `--mode debug`
- For CLI/debug mode, explicitly capture the unrecognized page with
  `az2aws --screenshot-on-error /private/directory/login-error.png`

Screenshots are never saved by default, including in debug mode. The option
captures only an unrecognized page timeout; it does not capture every login
failure. Choose a private, non-synced directory and a new filename. Existing
files and symbolic links are refused, and files are created with `0600`
permissions on POSIX systems. On Windows, restrict access using the directory's
ACL. Capture remains disabled when `CI` or `GITHUB_ACTIONS` is nonempty, even
with the option. Inspect and redact any email addresses or other sensitive
information before attaching an image to an issue.

## Automation

Renew all profiles at once:

    az2aws --all-profiles
    az2aws --all-profiles --no-prompt    # With "Stay logged in" enabled

Credentials are only refreshed if expiring within 11 minutes - safe to run as a cron job.

### Which profiles `--all-profiles` refreshes

`--all-profiles` iterates every `[default]` / `[profile <name>]` section in
`~/.aws/config` that has **at least one `azure_*` key** (e.g.
`azure_tenant_id`, `azure_app_id_uri`, `azure_default_role_arn`). Sections
without any `azure_*` key — plain AWS profiles, `[sso-session ...]`,
`[services ...]` — are skipped.

Profiles that intentionally keep `azure_tenant_id` / `azure_app_id_uri` in
environment variables (`AZURE_TENANT_ID`, `AZURE_APP_ID_URI`) instead of
the config file are still refreshed, as long as they have some other
`azure_*` key on disk. If required values are missing even after the
env-var merge, az2aws fails loudly with
`Profile '<name>' is not configured properly.` rather than skipping
silently.

## Getting Your Tenant ID and App ID URI

Ask your Microsoft Entra ID admin for these values, or copy them from the
Microsoft Entra admin center:

- `azure_tenant_id`: Microsoft Entra ID > Overview > Tenant ID
- `azure_app_id_uri`: Enterprise applications > your AWS app > Single sign-on >
  Basic SAML Configuration > Identifier (Entity ID)

In an unquoted App ID URI in `~/.aws/config`, write `#` as `\#` and `;` as `\;`.

    azure_app_id_uri = https://signin.aws.amazon.com/saml\#example-app

If you need to confirm the tenant ID from myapps.microsoft.com:

1. Open https://myapps.microsoft.com.
2. Click the AWS app tile.
3. Copy the `login.microsoftonline.com/<tenant-id>/saml2` URL from the popup or
   browser DevTools Network tab.
4. Use the value between `login.microsoftonline.com/` and `/saml2` as
   `azure_tenant_id`.

## How It Works

az2aws drives your installed Chromium-based browser over the [Chrome DevTools
Protocol](https://chromedevtools.github.io/devtools-protocol/) (via
[puppeteer-core](https://pptr.dev/guides/what-is-puppeteer), which does not
download a browser) to complete the Microsoft Entra ID login. Browser control
uses inherited pipes and does not open a localhost debugging port. The SAML
response is intercepted at the network layer inside the browser, before it
leaves your machine, and exchanged for temporary credentials with [AWS STS
AssumeRoleWithSAML](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRoleWithSAML.html).

## Troubleshooting

If login fails, try these in order:

1. **GUI mode**: `az2aws --mode gui` - most reliable
2. **Debug mode**: `az2aws --mode debug` - see browser while CLI runs
3. **Verbose logging**: `DEBUG=az2aws az2aws` (Windows: `set DEBUG=az2aws && az2aws`)

## Support for Other Authentication Providers

This tool only supports Microsoft Entra ID. Contributions for other SAML providers are welcome - open an issue on GitHub to discuss.

## Acknowledgements

This project is forked from [aws-azure-login](https://github.com/aws-azure-login/aws-azure-login). Thanks to the original authors and contributors.
