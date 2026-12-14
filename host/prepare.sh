#!/usr/bin/env bash
# Runs ON a new, empty Ubuntu server as root (bin/sgnl-server-prepare): what
# SGNL expects to find there. Idempotent.
#   1. updates, Docker, the few tools the scripts use, automatic security updates
#   2. ufw: only SSH, 80 and 443 in (465 and 993 too with the mail server)
#   3. host/harden.sh then closes password logins and Docker's own openings
#   usage: prepare.sh <ports...>
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
. /etc/os-release
[[ $ID == ubuntu ]] || { echo "prepare: this is $PRETTY_NAME; SGNL is made for Ubuntu 24.04" >&2; exit 1; }
[[ $(id -u) == 0 ]] || { echo "prepare: run as root" >&2; exit 1; }
# Password logins are switched off next: refuse if no key would be left.
grep -qE '^[^#]*(ssh-|ecdsa-|sk-)' /root/.ssh/authorized_keys 2>/dev/null ||
  { echo "prepare: no SSH key in /root/.ssh/authorized_keys; add one first" >&2; exit 1; }

echo "== updates and tools"
apt-get update -qq
apt-get upgrade -y -qq >/dev/null
apt-get install -y -qq ca-certificates curl openssl rsync ufw unattended-upgrades >/dev/null
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades

echo "== Docker"
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh >/dev/null 2>&1
systemctl enable --now docker >/dev/null 2>&1
docker --version
docker network inspect kamal >/dev/null 2>&1 || docker network create kamal >/dev/null

echo "== firewall"
ssh_port=$(sshd -T 2>/dev/null | awk '$1=="port" && !p {p=$2} END{print p}')   # no early exit: pipefail would stop the script
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
for p in "${ssh_port:-22}" "$@"; do ufw allow "$p/tcp" >/dev/null; done
ufw --force enable >/dev/null
ufw status
[[ ! -e /var/run/reboot-required ]] || echo "NOTE: the updates want a reboot: ssh root@<server> reboot, then run this again"
