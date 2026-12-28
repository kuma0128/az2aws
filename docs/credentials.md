# Automatic credential refresh with az2aws

Run `az2aws --configure --profile dev` and enter your [profile settings](profiles.md).
During `--configure`, automatic refresh defaults to `true` unless another
tool manages `credential_process`. az2aws leaves another tool's command in place.

## Multiple roles

If you have multiple roles, automatic refresh requires `azure_default_role_arn`
even on the first interactive login. You can leave it blank during setup,
then list the roles for that profile.

```sh
az2aws --profile dev --list-roles
```

Sign in to Entra, then copy the ARN you want into **Default Role ARN** when
you rerun `az2aws --configure --profile dev`. Listing roles ignores a missing
or outdated default. It leaves AWS credentials, the credential cache and
profile settings unchanged.

Each line of stdout contains one distinct role ARN, including the AWS
account ID. Prompts and progress go to stderr.

**If `az2aws --help` does not show `--list-roles`**, use a manual profile
with an unused name in place of `dev`.

1. Run `az2aws --configure --profile dev` and answer `false` to the automatic refresh question.
2. Run `az2aws --profile dev --mode gui` and note the full ARN in the terminal role picker.
3. Run `az2aws --configure --profile dev` again, enable refresh and enter that ARN.

## How AWS calls az2aws

Sign in once with `az2aws --profile dev`. The AWS CLI can then invoke
[credential_process](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sourcing-external.html)
when it needs credentials. If Entra requires interaction, sign in manually
again and retry the AWS command.

## Executable path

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

## Credential caching

az2aws stores issued credentials in
`~/.aws/az2aws/cache/`. On POSIX systems, the default directory uses mode
`0700` and each cache file uses mode `0600`.

Filenames combine the profile name and active AWS config path into a
fixed-length hash, and each entry is also bound to the effective profile
settings. A matching entry with at least 11 minutes left is served without
launching a browser. `--force-refresh` bypasses this check.

In builds from `main` after v2.2.4, a cache hit also skips the browser lock.
When several `credential_process` calls need the same profile and config file,
one signs in and the others reuse the result from the cache. This also works
without a saved browser session. If sign-in fails or caching is unavailable,
the next call signs in again. Each `--force-refresh` call and each direct
`az2aws --profile dev` still signs in.

### Existing credentials

Static keys in `~/.aws/credentials` can take
precedence over `credential_process`. The first direct login after
enabling automatic refresh saves the cache and removes that profile's old
credentials. If the cache write fails, az2aws leaves the old credentials
in place. Other profiles are preserved.

### File updates

az2aws locks config and credentials files, preserves
unrelated settings and comments, and creates temporary credential files
with `0600` permissions on POSIX. Locks are kept beside the protected
resource and can be recovered after a crash.

[Builds from `main` after v2.2.4](https://github.com/kuma0128/az2aws/pull/350)
reapply a profile change if az2aws detects an external edit before replacing
the file. After three conflicting attempts, az2aws stops and asks you to
retry. These builds also keep the old shared credentials if syncing the
cache to disk reports an error.

## Non-interactive sign-in

`--credential-process` never opens terminal prompts. If sign-in needs a
username, password, or MFA interaction that cannot be completed automatically,
retry interactively with `az2aws --profile dev`. Even with `--mode gui` or
`--mode debug`, `--credential-process` drives the visible browser automatically.
It cannot be combined with `--configure` or `--all-profiles`.

For automatic refresh, avoid `#` and `;` in profile names, plus `$` and
backticks on POSIX or `"`, `%` and `!` on Windows. Manual profiles do not
use the generated command.

## Automation

| Command | When it refreshes | Interaction |
| --- | --- | --- |
| `az2aws --profile dev --no-prompt` | Every run | Uses role and duration defaults. Sign-in may need input. |
| `az2aws --all-profiles --no-prompt` | Each eligible profile due for refresh | A prompt can block the batch. The first error stops it. |
| AWS CLI with [credential_process](#how-aws-calls-az2aws) | On a cache miss or near expiry | No terminal prompts. Sign in interactively if required. |

`--no-prompt` can still ask for a missing username or password, a verification
code or an MFA approval. A scheduled job can stall when the Entra session
expires. For unattended AWS CLI calls, configure automatic refresh and handle
a failed sign-in.

`--all-profiles` normally skips credentials with at least 11 minutes left.
Missing credentials, an invalid cache or old shared credentials on a profile
using automatic refresh can also trigger login. Add `--force-refresh` to
refresh all eligible profiles.

## Multiple profiles

Use `az2aws --profile dev` to sign in to one profile or
`az2aws --all-profiles --no-prompt` to refresh eligible profiles.
Set [environment overrides](reference.md#environment-variables) carefully.
A single override applies to every selected profile.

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

[Back to the az2aws quick start](../README.md#quick-start)
