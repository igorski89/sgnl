"""Which secrets an instance has, who makes each one, and a random value for the ones nobody has to bring.
Used by bin/sgnl-secret --generate (real instances) and bin/sgnl-dev-secrets (dev ones)."""
import base64, os, re, secrets, subprocess, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))

# A person gets these from a service: (names, the apps that need them or "" for always, what and where).
PERSON = [
    (("ses-smtp-username", "ses-smtp-password"), "", "login of the mail service that sends SGNL's mail (SMTP, port 587)"),
    (("backup-s3-access-key-id", "backup-s3-secret-access-key"), "", "backup storage key (Cloudflare R2 or another S3 store); before real data goes in"),
    (("cloudflare-api-token",), "stalwart", "Cloudflare API token, Zone > DNS > Edit (docs/DNS.md): the mail server's certificate"),
    (("aws-access-key-id", "aws-secret-access-key"), "stalwart listmonk", "key of the AWS user for incoming mail and newsletters (aws/bootstrap/README.md)"),
    (("vaultwarden-org-client-id", "vaultwarden-org-client-secret"), "vaultwarden", "the vault organisation's API key, after its first owner made it (docs/DEPLOY.md, 5)"),
]
# A tool stores these while it sets an app up.
TOOL = {"ses-relay-app-password", "stalwart-mcp-gateway-api-key", "stalwart-mcp-gateway-write-api-key", "forgejo-mcp-admin-token"}


def names():
    """Short names of every secret the deploy configs use, plus the backups' password."""
    text = open(os.path.join(ROOT, ".kamal", "secrets")).read()
    return set(re.findall(r"^[A-Z0-9_]+=\$\(bin/sgnl-secret ([a-z0-9-]+)", text, re.M)) | {"restic-password"}


def person(apps):
    """[(names, what)] a person must bring for these apps."""
    return [(n, what) for n, need, what in PERSON if not need or set(need.split()) & set(apps)]


def generated():
    return names() - TOOL - {n for group, _, _ in PERSON for n in group}


def rsa_b64():
    key = subprocess.run(["openssl", "genrsa", "2048"], capture_output=True, check=True).stdout
    return base64.b64encode(key).decode()


def saml_pair(cn="sgnl-saml"):
    """(key, certificate), base64: the login server signs SAML logins (Stripe) with it."""
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", f"/CN={cn}",
                        "-keyout", f"{d}/k", "-out", f"{d}/c"], capture_output=True, check=True)
        return tuple(base64.b64encode(open(f"{d}/{x}", "rb").read()).decode() for x in "kc")


def value(short, pair):
    """A random value in the shape this secret needs. pair: saml_pair(), the same for both names."""
    if short.endswith("-jwk-b64"):
        return rsa_b64()
    if short in ("id-saml-key-b64", "authelia-saml-key-b64"):
        return pair[0]
    if short in ("id-saml-cert-b64", "authelia-saml-cert-b64"):
        return pair[1]
    if short == "stalwart-recovery-admin":
        return "admin:" + secrets.token_urlsafe(36)[:48]
    if short == "opencloud-admin-password":   # its policy: upper, lower, digit, special
        return secrets.token_urlsafe(21)[:28] + "Aa1!"
    if short.endswith(("-password", "-secret", "-key")):
        return secrets.token_urlsafe(32)
    return secrets.token_hex(32)
