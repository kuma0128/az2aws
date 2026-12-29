# Install az2aws

On macOS or Linux, [mise](#install-with-mise) installs the standalone CLI.
On Windows, use [npm](#npm) or follow the [archive instructions](#windows-archives).
For a container with Chromium included, see [Docker](docker.md).

Run `az2aws --version` after installation and compare it with the
[release notes](https://github.com/kuma0128/az2aws/releases).

## Browser requirements

The npm and standalone builds use a browser installed on your machine.
The [Docker image](docker.md) includes Chromium.

- **Windows** — Microsoft Edge or Google Chrome.
- **macOS** — Google Chrome, Microsoft Edge or Chromium.
- **Linux** — Google Chrome, Chromium or Microsoft Edge.

See [browser settings](profiles.md#browser-selection) for custom paths. Firefox and
Safari are unsupported.

## Install with mise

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
[automatic refresh](credentials.md#executable-path).

## Standalone binary

Self-contained executables (no Node.js required) are published to
[GitHub Releases](https://github.com/kuma0128/az2aws/releases/latest) for
Linux, macOS and Windows.

Assets follow the pattern `az2aws-{linux,darwin}-{x64,arm64}.tar.gz` and
`az2aws-windows-x64.zip`, each with a matching `.sha256` checksum file. A
[supported browser](#browser-requirements) is still required.
Archives also include `LICENSE` and `THIRD_PARTY_NOTICES.txt` for az2aws, its
bundled dependencies and Node.js.

On a Mac with Apple Silicon, download the archive into an empty directory.

```sh
curl -fLO https://github.com/kuma0128/az2aws/releases/latest/download/az2aws-darwin-arm64.tar.gz
```

### Verify the download (optional)

The release workflow attests the archives and their `.sha256` files.
Releases through v2.2.5 predate these attestations.

Before extracting the archive, use the
[GitHub CLI](https://cli.github.com/manual/gh_attestation_verify) to check
that it came from the az2aws release workflow. Use your platform's filename.

```sh
gh attestation verify az2aws-darwin-arm64.tar.gz --repo kuma0128/az2aws --signer-workflow kuma0128/az2aws/.github/workflows/release.yml
```

To check a specific version, add `--source-ref refs/tags/<tag>`. Replace
`<tag>` with the full release tag, including the leading `v`.

### Install on Apple Silicon

```sh
tar -xzf az2aws-darwin-arm64.tar.gz
sudo mkdir -p /usr/local/bin
sudo mv az2aws /usr/local/bin/
```

### Windows archives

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

The [Windows packaging change](https://github.com/kuma0128/az2aws/pull/347)
on `main` produces ZIP files. It does not change earlier downloads.

## npm

Install [Node.js](https://nodejs.org/) 24.22.1 or later within 24.x, or
26.12.1 or later within 26.x, then install az2aws.

```sh
npm install -g az2aws
```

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

### Linux notes

Install a [supported browser](#browser-requirements) using your distribution's
package manager. For example, on Debian run `sudo apt install chromium`.
If npm reports a permissions error, see
[npm's guide to global installs](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally/).

### Windows notes

npm installs an `az2aws.cmd` launcher. Edge is usually already installed.
Run `az2aws --version` to check that the launcher is on `PATH`.

## Migrating from Snap

Snap distribution was retired in az2aws v2, and this repository no longer
includes a Snap build configuration. v2 drives an installed Chromium-based
browser, which is not accessible from the old strictly confined Snap.
Use [npm](#npm) or a [standalone binary](#standalone-binary) on Linux.

The v1 update notifier may report a newer npm release. `snap refresh` cannot
install v2. Migrate with `npm install -g az2aws`, verify the npm installation,
then remove the old package with `sudo snap remove az2aws`.

[Back to the az2aws quick start](../README.md#quick-start)
