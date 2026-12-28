# Migrate an existing AWS profile

[Install az2aws](installation.md) and run `az2aws --version`. Use the steps for your
current tool and check the AWS role before you change your scripts.

## From aws-azure-login

Keep your existing SAML profile in `~/.aws/config`. If it has `azure_tenant_id`
and `azure_app_id_uri`, you can skip `--configure`. Set `region` on the profile,
then replace `dev` with your profile name.

```sh
az2aws --profile dev --mode gui
aws sts get-caller-identity --profile dev --query Arn --output text
```

Complete MFA and confirm the role and session duration if prompted.
A manual profile writes temporary credentials to `~/.aws/credentials`.
A profile using [az2aws automatic refresh](credentials.md) uses
the az2aws cache. Verify the returned ARN before switching your scripts.

az2aws uses your installed browser, keeps SAML assertions out of its debug
messages and saves login screenshots only on request.
[Compare versions and migrate your scripts](https://github.com/kuma0128/az2aws/discussions/343).

## From azaws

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

Check the account and role with `aws sts get-caller-identity --profile azaws-prod-copy`.
Select the copy explicitly on v2.2.4. [Batch refresh](credentials.md#multiple-profiles)
also considers the original profile and stops at the first login error.

If you run `--configure` on v2.2.4, enter the intended duration when the wizard
offers one hour in place of `azure_duration_hours`. For automatic refresh with
multiple roles, set `azure_default_role_arn` to the full IAM role ARN.

**Source builds after v2.2.4** — The changes on `main` accept
[backticks written by azaws](https://github.com/kuma0128/az2aws/pull/346)
and use the [saved duration as the wizard default](https://github.com/kuma0128/az2aws/pull/351).
See the [azaws migration guide](https://github.com/kuma0128/az2aws/discussions/349).

[Back to the az2aws quick start](../README.md#quick-start)
