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
ARG STALWART_IMAGE=ghcr.io/igorski89/stalwart-community:v1.2.4-sgnl.1-community@sha256:7ab47c142a0bb3405ccad88ecd856238dcaa9c706def10538d0f8dd19df85ddd
FROM ${STALWART_IMAGE}
# The web interface (/admin, /account) comes from the image, not from GitHub
# at every start (stalwart/plan.ndjson: Application resourceUrl file://).
# Upstream's WebUI release v2.2.0 (Stalwart 1.2.4 needs 2.2.0+), pinned by
# checksum: changing it is a deliberate update.
# Into an existing dir: --chmod would also give a new parent dir mode 644
# (not enterable).
ADD --chmod=644 --checksum=sha256:444ca1edf67ac984ac207d52457bcb84c7f1746e9871058e1a71771aa01ce010 \
  https://github.com/stalwartlabs/webui/releases/download/v2.2.0/webui.zip /usr/local/share/stalwart-webui.zip
