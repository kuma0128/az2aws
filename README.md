[![view on npm](https://img.shields.io/npm/v/az2aws.svg)](https://www.npmjs.com/package/az2aws)
[![npm module downloads per month](https://img.shields.io/npm/dm/az2aws.svg?cacheSeconds=86400)](https://www.npmjs.com/package/az2aws)
[![CI](https://github.com/kuma0128/az2aws/actions/workflows/main.yml/badge.svg)](https://github.com/kuma0128/az2aws/actions/workflows/main.yml)
[![codecov](https://codecov.io/gh/kuma0128/az2aws/graph/badge.svg)](https://codecov.io/gh/kuma0128/az2aws)

# az2aws

Sign in to the AWS CLI and SDKs with **Microsoft Entra ID (Azure AD)**.
az2aws opens a browser for SAML single sign-on (SSO) and MFA, then obtains
temporary AWS role credentials. It supports named profiles and automatic refresh.

## Quick start

Use az2aws if you open an **AWS SAML application** in Entra.
If you sign in through an **AWS IAM Identity Center** access portal,
[use the AWS CLI SSO commands](#when-should-i-use-aws-sso-login) instead.

Already have an [aws-azure-login](#migrating-from-aws-azure-login) or
[azaws](#azaws-compatibility) profile? You can usually skip configuration.

You need the AWS CLI, a [supported browser][browsers], your AWS region and
your [tenant ID and App ID URI][tenant].

**1. Install az2aws.** On macOS or Linux with [mise][mise], run the command
below. On Windows, use [npm][npm] or the [Windows archive][windows].

```sh
mise use -g github:kuma0128/az2aws
```

**2. Configure an unused profile.** Replace `dev` in each command.
Keep **Stay logged in** and **automatic refresh** enabled for a single role.
For multiple roles, supply the [full default role ARN][roles] or answer
`false` to the `credential_process` question to choose a role at login.

```sh
az2aws --configure --profile dev
```

**3. Sign in.** Complete MFA in the browser and answer any role and
session duration prompts in the terminal.

```sh
az2aws --profile dev --mode gui
```

**4. Check your identity.** Confirm the account and role in the returned ARN
before using the profile.

```sh
aws sts get-caller-identity --profile dev --query Arn --output text
```

## Why az2aws?

az2aws is an **aws-azure-login alternative** for teams using Entra SAML.
Keep your AWS profiles, sign in interactively when needed and let the AWS CLI
request fresh credentials through [`credential_process`][refresh].
The standalone binary runs without a separate Node.js installation.

### Which AWS sign-in tool fits my setup?

| Tool | Sign-in workflow | Profile or credential handling |
| --- | --- | --- |
| [az2aws](https://github.com/kuma0128/az2aws) | Entra SAML in CLI or GUI mode | Named profiles, `--all-profiles` and optional `credential_process` refresh |
| [aws-azure-login][upstream] | Azure AD with CLI and GUI modes | Named AWS profiles and batch refresh with `--all-profiles` |
| [azaws][azaws] | Azure AD in Chrome with `--role` | Chooses a role by name and defaults to the `azaws` profile |
| [saml2aws][saml2aws] | Multiple SAML providers including Azure AD, ADFS and Okta | Provider accounts in `~/.saml2aws` and optional credential process output |
| [awzars][awzars] | Entra SAML with browser sign-in | OS keyring storage and `credential_process` |

Comparison based on the linked project documentation, checked December 28, 2026.

## Migration

<a id="migrating-from-aws-azure-login"></a>

**From aws-azure-login.** Keep the profile in `~/.aws/config`. If it has
`azure_tenant_id` and `azure_app_id_uri`, check the region and
[sign in with the existing profile][from-aws-azure-login].

<a id="azaws-compatibility"></a>

**From azaws.** az2aws accepts `azure_app_id` and `azure_duration_hours`.
If the App ID URI contains backticks, check the
[version-specific migration steps][from-azaws] before signing in.

<a id="contents"></a>

## Installation

<a id="migrating-from-snap"></a><a id="browser-requirements"></a><a id="mise-recommended"></a><a id="standalone-binary"></a>
<a id="npm"></a><a id="linux-notes"></a><a id="windows-notes"></a>

- **Desktop** — [Browser requirements][browsers], [mise][mise], [standalone binaries][binary] and [npm][npm].
- **Platform notes** — [Linux][linux], [Windows][windows-notes] and [migrating from Snap][snap].

<a id="docker"></a>

For a container with Chromium included, follow the [Docker guide][docker].

<a id="usage"></a><a id="getting-your-tenant-id-and-app-id-uri"></a><a id="govcloud--china-region-support"></a>

## Configuration

[Configure a profile][profiles] using the [tenant ID and App ID URI][tenant]
from the Entra enterprise application. For [GovCloud or China][regions],
set the region on the profile itself.

<a id="logging-in"></a><a id="stay-logged-in"></a><a id="browser-selection"></a><a id="corporate-proxies"></a>

## Login modes

Use `--mode gui` for interactive sign-in, `--mode cli` for the default hidden
browser or `--mode debug` to watch the automated steps.
See [login modes][modes], [saved sessions][sessions],
[browser selection][browser] and [corporate proxies][proxy].

<a id="aws-cli-credential_process"></a>

## Automatic credential refresh

When `credential_process` is enabled, the AWS CLI can call az2aws on demand.
A valid cached session can satisfy the request without starting a browser.
If Entra needs interaction, [sign in again][refresh] and retry the AWS command.
After upgrading a standalone binary, check the [saved executable path][path].

<a id="automation"></a><a id="which-profiles---all-profiles-refreshes"></a>

## Multiple profiles

`az2aws --profile dev` signs in to one profile. `az2aws --all-profiles`
checks [eligible profiles][batch] for refresh and stops at the first error.

<a id="troubleshooting-1"></a><a id="browser-profiles"></a><a id="sign-in-and-mfa"></a><a id="unrecognized-login-page"></a>

## Troubleshooting

Start with `az2aws --profile dev --mode gui`. See [browser profile errors][browser-errors],
[sign-in and MFA][mfa], [unrecognized login pages][screenshots] or the
[troubleshooting guide][troubleshoot].

## FAQ

### When should I use `aws sso login`?

Use [`aws configure sso`][sso] and [`aws sso login`][sso-login] when your organization
uses IAM Identity Center, even if Entra handles sign-in. Use az2aws for direct
SAML federation from an Entra enterprise application to AWS IAM roles.

### Can I run az2aws unattended with `--no-prompt`?

A job can still pause for credentials or MFA. `--no-prompt` only skips the
role and duration prompts. For AWS CLI calls without terminal prompts,
see [automatic refresh and its limitations][automation].

### Why does az2aws ask for a default role ARN?

With multiple roles, automatic refresh needs an exact ARN even on the
first sign-in. [Find the ARN with a manual profile][roles] or keep choosing
a role interactively.

### Where does az2aws store AWS credentials?

Manual profiles use `~/.aws/credentials`. Automatic refresh uses the
[az2aws cache][cache] under `~/.aws/az2aws/cache/` by default.
The first successful direct login with refresh enabled removes the old
credentials for that profile after saving the cache.

<a id="command-options"></a><a id="environment-variables"></a>

## Reference

- [Command options][flags] and [environment variables][env]
- [Shell aliases][aliases] for `aa` and `a2`

<a id="support-for-other-authentication-providers"></a>

## How it works

az2aws captures the Entra SAML assertion in the browser and exchanges it
for temporary credentials using AWS STS `AssumeRoleWithSAML`.
[Read about the sign-in flow][flow]. az2aws supports Microsoft Entra ID
as its identity provider.

## Acknowledgements

az2aws is a fork of [aws-azure-login](https://github.com/aws-azure-login/aws-azure-login).
Thanks to the original authors and contributors.

[upstream]: https://github.com/aws-azure-login/aws-azure-login/blob/599527317ad2c8ba2cfca4fa361804928fa4bfaa/README.md
[azaws]: https://github.com/knqyf263/azaws/blob/4661a3b2c30033eed416a5442316eb2ba4b249a1/README.md
[saml2aws]: https://github.com/Versent/saml2aws/blob/65195ee65d15f68a7a12da97876f6efbb8618cca/README.md
[awzars]: https://github.com/moyataka/awzars/blob/6a9512da3c7401461c86ba44e1af4e9dfacf5961/README.md
[sso]: https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html
[sso-login]: https://docs.aws.amazon.com/cli/latest/reference/sso/login.html
[browsers]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#browser-requirements
[mise]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#install-with-mise
[npm]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#npm
[windows]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#windows-archives
[windows-notes]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#windows-notes
[linux]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#linux-notes
[binary]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#standalone-binary
[snap]: https://github.com/kuma0128/az2aws/blob/main/docs/installation.md#migrating-from-snap
[docker]: https://github.com/kuma0128/az2aws/blob/main/docs/docker.md
[from-aws-azure-login]: https://github.com/kuma0128/az2aws/blob/main/docs/migration.md#from-aws-azure-login
[from-azaws]: https://github.com/kuma0128/az2aws/blob/main/docs/migration.md#from-azaws
[profiles]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#configure-a-profile
[tenant]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#tenant-id-and-app-id-uri
[regions]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#govcloud-and-china
[modes]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#login-modes
[sessions]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#stay-logged-in
[browser]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#browser-selection
[proxy]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#corporate-proxies
[aliases]: https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#shell-aliases
[roles]: https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md#multiple-roles
[refresh]: https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md
[path]: https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md#executable-path
[batch]: https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md#multiple-profiles
[cache]: https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md#credential-caching
[automation]: https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md#automation
[troubleshoot]: https://github.com/kuma0128/az2aws/blob/main/docs/troubleshooting.md
[browser-errors]: https://github.com/kuma0128/az2aws/blob/main/docs/troubleshooting.md#browser-profiles
[mfa]: https://github.com/kuma0128/az2aws/blob/main/docs/troubleshooting.md#sign-in-and-mfa
[screenshots]: https://github.com/kuma0128/az2aws/blob/main/docs/troubleshooting.md#unrecognized-login-page
[flags]: https://github.com/kuma0128/az2aws/blob/main/docs/reference.md#command-options
[env]: https://github.com/kuma0128/az2aws/blob/main/docs/reference.md#environment-variables
[flow]: https://github.com/kuma0128/az2aws/blob/main/docs/reference.md#how-it-works
