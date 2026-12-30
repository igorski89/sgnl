# Passthrough build so Kamal's SHA-tagged push/pull/proxy lifecycle works.
# No app code here.
#
# The base is the public Community Edition image of OUR Stalwart fork
# (github.com/igorski89/stalwart, FORK.md there): upstream plus three changes
# for the MCP gateway's mail admin: (1) a machine account with sysAccountUpdate
# may change a person's group memberships and quotas, or a group's quotas,
# without holding all of that account's permissions; (2) such an account may
# create a PLAIN group (no permissions, roles, aliases); (3) it may switch a
# plain user's login off and back on (suspend/resume). Built and published by
# the fork's release workflow on a v<upstream>-sgnl.<n>-community tag, for
# amd64 and arm64; its build fails if any code under the Stalwart Enterprise
# License was compiled in. Pinned by digest: changing it is a deliberate update.
# A data store belongs to the edition that created it: this image can't open
# one made by upstream's own image (AGPL3/SEL edition), and the reverse. Moving
# between them: bin/stalwart-move-server (docs/DEPLOY.md).
ARG STALWART_IMAGE=ghcr.io/igorski89/stalwart-community:v1.4.0-sgnl.1-community@sha256:73c4810c56c258664d970426c2e2de9562a52667018b4cd0d04f5b0e64f42cc5
FROM ${STALWART_IMAGE}
# The web interface (/admin, /account) comes from the image, not from GitHub
# at every start (stalwart/plan.ndjson: Application resourceUrl file://).
# Upstream's WebUI release v2.3.1 (Stalwart 1.3 needs 2.3.0+), pinned by
# checksum: changing it is a deliberate update.
# Into an existing dir: --chmod would also give a new parent dir mode 644
# (not enterable).
ADD --chmod=644 --checksum=sha256:8b0151ec68e382c97be9f51d5ea7d6839f0ff3dea15d5763236cc8d9fbcba1dd \
  https://github.com/stalwartlabs/webui/releases/download/v2.3.1/webui.zip /usr/local/share/stalwart-webui.zip
