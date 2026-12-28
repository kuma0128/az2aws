# az2aws CLI reference

Run `az2aws --help` to see the options in your installed version.

## Command options

| Option | Description |
| --- | --- |
| `--profile (-p) <name>` | Profile to use. Precedence is `--profile`, `AWS_PROFILE`, then `default` |
| `--list-roles` | [List role ARNs](credentials.md#multiple-roles) for one profile without requesting AWS credentials |
| `--all-profiles (-a)` | Refresh [eligible profiles](credentials.md#multiple-profiles) that are due |
| `--force-refresh (-f)` | Bypass freshness checks for `--all-profiles` or `--credential-process` |
| `--configure (-c)` | Configure the profile |
| `--mode (-m) <mode>` | `cli` (default), `gui`, or `debug` |
| `--no-sandbox` | Disable the browser sandbox. The Docker image already sets this flag |
| `--no-prompt` | Use defaults for role and duration. Sign-in may still require input |
| `--no-verify-ssl` | Disable certificate verification for AWS STS requests. Has no effect with `--list-roles` |
| `--enable-chrome-seamless-sso` | Enable Microsoft Entra Seamless SSO |
| `--no-disable-extensions` | Keep browser extensions enabled |
| `--disable-gpu` | Disable GPU acceleration |
| `--incognito` | Open the login flow in an incognito browser context |
| `--screenshot-on-error <path>` | Opt in to saving an unrecognized login page as a new PNG (disabled in CI) |
| `--credential-process` | Return AWS credential JSON without terminal prompts |
| `--version (-v)` | Show version number |
| `--help (-h)` | Show command help |

`--list-roles` accepts browser options such as `--mode gui` and `--incognito`.
It cannot be combined with `--all-profiles`, `--configure`, `--credential-process`
or `--force-refresh`.

## Environment variables

These values override an existing profile at login. The profile section must
exist in the config file. With `--all-profiles` the same overrides apply to
every selected profile.

- `AZURE_TENANT_ID` / `AZURE_APP_ID_URI` (`AZURE_APP_ID` alias) - Microsoft Entra ID settings
- `AZURE_DEFAULT_USERNAME` / `AZURE_DEFAULT_PASSWORD` - Credentials
- `AZURE_DEFAULT_ROLE_ARN` / `AZURE_DEFAULT_DURATION_HOURS` (`AZURE_DURATION_HOURS` alias) - AWS role settings

Environment aliases override values in the config file, including canonical
keys. When both names are provided in the environment, the canonical name wins.

When requesting credentials with `--no-prompt` and multiple available roles, set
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

Use absolute paths with v2.2.4. Builds from `main` after v2.2.4 also expand a
leading `~/` (or `~\` on Windows) in these three paths to your home directory.

For `AZ2AWS_CACHE_DIR`, let az2aws create a dedicated directory.
On macOS and Linux, it refuses to cache
credentials in an existing custom directory that grants group or other
access. Use mode `0700` for a private directory.

For browser paths, saved sessions and proxies, see [browser selection](profiles.md#browser-selection) and [corporate proxies](profiles.md#corporate-proxies).

## How it works

az2aws uses [puppeteer-core](https://pptr.dev/guides/what-is-puppeteer) and
the [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/)
to drive Chromium over pipes without opening a localhost debugging port.
It intercepts the SAML form in the browser and exchanges the assertion for
temporary credentials with [AWS STS AssumeRoleWithSAML](https://docs.aws.amazon.com/STS/latest/APIReference/API_AssumeRoleWithSAML.html).

[Back to the az2aws quick start](../README.md#quick-start)
