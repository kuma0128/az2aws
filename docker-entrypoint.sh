#!/bin/sh

set -eu

# Before 2.3.0 the image ran as root and was started with ~/.aws mounted at
# /root/.aws. That directory is unreadable to the non-root user, so fail with
# migration guidance instead of reporting an unknown profile or configuring
# into the container's ephemeral home directory.
if awk '$5 == "/root/.aws" { found = 1 } END { exit !found }' \
    /proc/self/mountinfo 2>/dev/null; then
    cat >&2 <<'EOF'
This image uses a dedicated AWS directory. The /root/.aws mount is obsolete.
Install docker-launch.sh from the matching release and set up the profiles you need
in its dedicated directory: https://github.com/kuma0128/az2aws#docker
EOF
    exit 1
fi

exec node /az2aws/lib "$@"
