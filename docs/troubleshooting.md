# Troubleshoot az2aws

Start with `az2aws --profile dev --mode gui` to sign in manually or
`az2aws --profile dev --mode debug` to watch the automated steps. For verbose
logging, use `DEBUG=az2aws az2aws --profile dev` in a POSIX shell or set
`$env:DEBUG = 'az2aws'` in PowerShell before running the command.
In Command Prompt, run `set DEBUG=az2aws` first.

## Why does login require `azure_default_role_arn`?

If you see `requires azure_default_role_arn when multiple roles are available`,
the sign-in returned more than one role and az2aws needs a default.
Run `az2aws --profile dev --list-roles` to [find the full ARN](credentials.md#multiple-roles)
even if the saved default is outdated, or use a manual
profile without `--no-prompt` to select the role each time.

## Why can I list roles but not sign in?

`--list-roles` warns and skips invalid SAML mappings. If sign-in stops with
`Invalid role mapping in SAML response`, ask your Entra administrator to check
that each role claim pairs one IAM role ARN with one SAML provider ARN.

## Why does the AWS CLI fail after an upgrade?

If the AWS CLI cannot start az2aws, check the [executable path](credentials.md#executable-path)
in `credential_process`. A standalone install managed by mise can point to an
older version even after the shell starts the new one.

## Why did the credential cache fail to save?

If you see `Unable to persist the credential cache`, check that the cache
directory is writable. On macOS and Linux, a custom `AZ2AWS_CACHE_DIR`
must also be private. See [cache directory permissions](reference.md#environment-variables).

## Browser profiles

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

## Sign-in and MFA

For device compliance errors, try `--mode gui` and point `BROWSER_CHROME_BIN`
at the browser your organization manages.

If you are prompted for your password on every login even though "Stay logged
in" (`azure_default_remember_me`) is enabled, make sure az2aws is driving a
[supported browser](profiles.md#browser-selection). Microsoft Entra ID may
refuse to reuse sign-in sessions created by automation-only browser builds.
After switching browsers, sign in again to establish a new Entra session.

If your Microsoft account requires a saved passkey prompt before the username
or password page appears, that flow is unsupported in `az2aws --mode cli`.
The prompt is rendered by the browser/OS passkey UI instead of the page DOM,
so az2aws cannot dismiss it automatically. Use `--mode gui` and handle it
manually, or use an account that can continue with the standard page-based
username/password/MFA flow.

## Unrecognized login page

If az2aws reports `Unable to recognize page state!`, try `--mode gui` or
`--mode debug`. For CLI or debug mode, you can explicitly capture the page
with `az2aws --screenshot-on-error /private/directory/login-error.png`.

Screenshots are never saved by default, including in debug mode. The option
captures only an unrecognized page timeout. Choose a private, non-synced
directory and a new filename. Existing files and symbolic links are refused, and files are created with `0600`
permissions on POSIX systems. On Windows, restrict access using the directory's
ACL. Capture remains disabled when `CI` or `GITHUB_ACTIONS` is nonempty, even
with the option. Inspect and redact any email addresses or other sensitive
information before attaching an image to an issue.

[Back to the az2aws quick start](../README.md#quick-start)
