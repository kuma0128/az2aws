# az2aws on Docker

Microsoft Entra ID (Azure AD) SSO for the AWS CLI and SDKs with SAML, MFA and named profiles.

Use this image for an interactive sign-in to an AWS SAML application.
Have your [tenant ID and App ID URI](https://github.com/kuma0128/az2aws/blob/main/docs/profiles.md#tenant-id-and-app-id-uri)
and AWS region ready. The container can read and write the mounted AWS directory.

## Configure a profile

The `taiseiito1000/az2aws:2.2.4` image runs Chromium headlessly on Linux/amd64.
These examples use Docker on macOS with amd64 support.
Mount the same AWS directory for both commands. Choose an unused profile
name in place of `dev-docker` and answer `false` to both prompts below.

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

## Sign in

Run the same image with the configured profile.

```sh
docker run --rm -it --platform linux/amd64 -v "$HOME/.aws:/root/.aws" \
  taiseiito1000/az2aws:2.2.4 --profile dev-docker
```

After sign-in, check the account and role from the host.

```sh
aws sts get-caller-identity --profile dev-docker --query Arn --output text
```

## Browser and refresh options

The [v2.2.4 launcher](https://github.com/kuma0128/az2aws/blob/v2.2.4/docker-launch.sh)
uses the unpinned image and always requests a terminal (`-it`). Use it only for
interactive sessions. For [automatic refresh](https://github.com/kuma0128/az2aws/blob/main/docs/credentials.md),
install az2aws on the host. For a visible browser, use a desktop installation.

[Source code](https://github.com/kuma0128/az2aws) · [Release notes](https://github.com/kuma0128/az2aws/releases) · [Image tags](https://hub.docker.com/r/taiseiito1000/az2aws/tags)
