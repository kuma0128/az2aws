# Configure az2aws and sign in

## Configure a profile

Run `az2aws --configure` for the current profile, or name one explicitly.

```sh
az2aws --configure --profile dev
```

Enter your [tenant ID and App ID URI](#tenant-id-and-app-id-uri)
as shown in Entra, without INI escapes. Enter your AWS region. Session duration
accepts whole hours from 1 to 12 and defaults to 1. The role's maximum session
duration and [SAML session limits](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRoleWithSAML.html)
also apply.

Leave **Stay logged in** enabled to reuse the browser session. For multiple
roles, enter a full default role ARN or disable automatic refresh to pick
the role at each login. [List the roles for the profile](credentials.md#multiple-roles)
if you need the ARN.

## Tenant ID and App ID URI

Ask your Microsoft Entra ID admin for these values, or copy them from the
Microsoft Entra admin center.

- `azure_tenant_id` — Microsoft Entra ID > Overview > Tenant ID
- `azure_app_id_uri` — Enterprise applications > your AWS app > Single sign-on >
  Basic SAML Configuration > Identifier (Entity ID)

In an unquoted App ID URI in `~/.aws/config`, write `#` as `\#` and `;` as `\;`.
Keep `&` as a literal ampersand. az2aws handles XML escaping in the SAML request.

    azure_app_id_uri = https://signin.aws.amazon.com/saml\#example-app

You can also find the tenant ID in the My Apps portal.

1. Open https://myapps.microsoft.com.
2. Click the AWS app tile.
3. Copy the `login.microsoftonline.com/<tenant-id>/saml2` URL from the popup or
   browser DevTools Network tab.
4. Use the value between `login.microsoftonline.com/` and `/saml2` as
   `azure_tenant_id`.

## GovCloud and China

Set `region` on the profile itself in `~/.aws/config`. az2aws uses this field
to choose the AWS SAML endpoint. A CLI default or environment variable alone
does not switch the SAML endpoint.

- **GovCloud** — `us-gov-west-1` or `us-gov-east-1`
- **China** — `cn-north-1` or `cn-northwest-1`

## Login modes

Run `az2aws` for the current profile or `az2aws --profile dev` for a named
profile. A direct login starts a sign-in even when AWS credentials are
still valid. Use `AWS_PROFILE` to select the profile for both az2aws and the
AWS CLI.

| Mode | Browser | Who completes sign-in |
| --- | --- | --- |
| `cli` (default) | Hidden | az2aws, with terminal prompts as needed |
| `gui` | Visible | You, in the browser |
| `debug` | Visible | az2aws, with terminal prompts as needed |

The [credential process](credentials.md) always drives sign-in
without terminal prompts. For rendering issues, try `--mode gui --disable-gpu`.

## Stay logged in

New profiles enable **Stay logged in** (`azure_default_remember_me`) by
default. This lets az2aws reuse the browser session until Entra requires
another sign-in. To refresh a profile using its saved defaults, run
`az2aws --profile dev --no-prompt`. [Authentication can still require input](credentials.md#automation).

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
If you cancel sign-in with Ctrl+C, az2aws closes the browser and removes its
temporary profile. Saved browser profiles are kept.

## Browser selection

az2aws looks for a [supported browser](installation.md#browser-requirements) in standard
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

## Corporate proxies

Set `https_proxy` or `http_proxy` (uppercase also works) to a single proxy
URL such as `http://proxy.example.com:8080`.
For HTTP/HTTPS proxy authentication, use `http://username:password@host:port`
(percent-encode special characters in the username and password). az2aws keeps
these credentials out of Chrome's command-line arguments and supplies them only
in response to authentication challenges from the configured proxy.

The browser accepts unauthenticated SOCKS4 and SOCKS5 URLs, but the STS
client uses HTTP CONNECT. Use an HTTP or HTTPS proxy for the full login.

## Shell aliases

For a shorter command, add `alias aa='az2aws'` or `alias a2='az2aws'` to
`~/.zshrc` or `~/.bashrc`.

[Back to the az2aws quick start](../README.md#quick-start)
