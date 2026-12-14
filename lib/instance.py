"""Instance values ($SGNL_INSTANCE_DIR/sgnl.env) for Python scripts, the {{SGNL_*}} renderer for static config
files, and the choice of instance, which is MANDATORY: no tool ever falls back to one.

Choosing: --instance <name> as the first argument of any tool (removed before the tool reads its arguments).
<name> is the instance's folder under instances/ (instances/<name>/sgnl.env), which must equal its SGNL_ORG_SLUG.
An environment variable never chooses one: a tool started by another SGNL tool (bin/sgnl-env, bin/sgnl-dev,
Kamal and its hooks) inherits the choice as SGNL_INSTANCE_DIR together with SGNL_INSTANCE_CHOSEN, which only these
libraries set; SGNL_INSTANCE_DIR alone, or SGNL_INSTANCE, is refused.

A dev instance (SGNL_ENV=dev, docs/DEV.md) also gets its environment's secrets file, CA bundle and its own bw CLI
data dir, never the real vault's (the same as bin/sgnl-dev sets)."""
import os, re, sys

# Apps an instance can run (SGNL_APPS in its sgnl.env; not set = all of them), by their config/deploy.<app>.yml.
# The login server (id) is always there. An app that is useless without another names it.
APPS = ("id", "vaultwarden", "opencloud", "collabora", "stalwart", "bulwark", "forgejo", "listmonk", "dashy",
        "monitoring", "mcp")
NEEDS = {"opencloud": "collabora", "collabora": "opencloud", "bulwark": "stalwart"}

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _fail(msg):
    sys.exit("sgnl: " + msg)


def _read(env_path):
    vals = {}
    for line in open(env_path):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        k, _, v = line.partition("=")
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        vals[k.strip()] = v
    return vals


def _apps(vals, where):
    """The instance's apps, space-separated, in APPS order; an unknown or incomplete list is an error."""
    if "SGNL_APPS" not in vals:
        return " ".join(APPS)
    want = set(vals["SGNL_APPS"].replace(",", " ").split()) | {"id"}
    if want - set(APPS):
        _fail(f"{where}: SGNL_APPS: no app {', '.join(sorted(want - set(APPS)))} (apps: {' '.join(APPS)})")
    for a in sorted(want):
        if NEEDS.get(a, a) not in want:
            _fail(f"{where}: SGNL_APPS: {a} needs {NEEDS[a]}")
    return " ".join(a for a in APPS if a in want)


def instances():
    """{name: dir relative to the repo} for every instances/<name>/ with a sgnl.env."""
    out, base = {}, os.path.join(ROOT, "instances")
    for d in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        env = os.path.join(base, d, "sgnl.env")
        if os.path.isfile(env):
            slug = _read(env).get("SGNL_ORG_SLUG")
            if slug != d:
                _fail(f"instances/{d}/sgnl.env: SGNL_ORG_SLUG is {slug!r}, must be the folder name {d!r}")
            out[d] = f"instances/{d}"
    return out


def private():
    """Names of the instances that are their own git repo (instances/<name>/.git): the real ones."""
    return [n for n, d in instances().items() if os.path.exists(os.path.join(ROOT, d, ".git"))]


def _abs(d):
    return os.path.realpath(d if os.path.isabs(d) else os.path.join(ROOT, d))


def _choose(name):
    """Sets SGNL_INSTANCE_DIR and SGNL_INSTANCE in os.environ (so child processes inherit the choice), plus a dev
    instance's environment. Returns the exports as (key, value or None for unset)."""
    known = instances()
    names = ", ".join(known) or "none found"
    env_dir, chosen = os.environ.get("SGNL_INSTANCE_DIR"), os.environ.get("SGNL_INSTANCE_CHOSEN")
    # Inherited only from another SGNL tool (the marker matches); anything else in the environment is refused.
    inherited = env_dir if env_dir and chosen and _abs(chosen) == _abs(env_dir) else None
    if not inherited and (env_dir or os.environ.get("SGNL_INSTANCE")):
        _fail("the instance is chosen with --instance <name>, not by an environment variable "
              f"(unset SGNL_INSTANCE / SGNL_INSTANCE_DIR; instances: {names})")
    if name and name not in known:
        _fail(f"no instance {name!r} (instances: {names})")
    if name and inherited and _abs(known[name]) != _abs(inherited):
        _fail(f"--instance {name} disagrees with the instance the calling tool chose ({inherited})")
    if not name and not inherited:
        _fail(f"which instance? Add --instance <name> as the first argument (instances: {names})")
    d = known[name] if name else inherited
    if not os.path.isfile(os.path.join(_abs(d), "sgnl.env")):
        _fail(f"no sgnl.env in {d}")
    vals = _read(os.path.join(_abs(d), "sgnl.env"))
    exports = [("SGNL_INSTANCE_DIR", d), ("SGNL_INSTANCE_CHOSEN", d), ("SGNL_INSTANCE", vals.get("SGNL_ORG_SLUG", "")),
               ("SGNL_APPS", _apps(vals, f"{d}/sgnl.env"))]
    if vals.get("SGNL_ENV") == "dev":
        # Another VM (SGNL_DEV_NAME) and fewer apps (SGNL_DEV_APPS), for trying things (bin/sgnl-dev).
        if os.environ.get("SGNL_DEV_APPS"):
            exports[3] = ("SGNL_APPS", _apps({"SGNL_APPS": os.environ["SGNL_DEV_APPS"]}, "SGNL_DEV_APPS"))
        exports.append(("SGNL_HOST", os.environ.get("SGNL_DEV_NAME", "sgnl-dev")))
        envdir = os.path.join(os.path.expanduser("~/.sgnl-dev"), os.environ.get("SGNL_DEV_NAME", "sgnl-dev"))
        exports += [("BW_SESSION", None), ("BITWARDENCLI_APPDATA_DIR", os.path.join(envdir, "bw")),
                    ("SGNL_BW_SESSION_FILE", os.path.join(envdir, "bw-session"))]
        if not os.environ.get("SGNL_SECRETS"):
            exports.append(("SGNL_SECRETS", "csv:" + os.path.join(envdir, "secrets.csv")))
        bundle, ca = os.path.expanduser("~/.sgnl-dev/ca-bundle.pem"), os.path.expanduser("~/.sgnl-dev/ca/rootCA.pem")
        if os.path.isfile(bundle) and not os.environ.get("SSL_CERT_FILE"):
            exports += [(k, bundle) for k in ("SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE")]
        if os.path.isfile(ca) and not os.environ.get("NODE_EXTRA_CA_CERTS"):
            exports.append(("NODE_EXTRA_CA_CERTS", ca))
    for k, v in exports:
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v
    return exports


def _from_argv():
    """A leading --instance <name> / --instance=<name>, removed from sys.argv in place."""
    a = sys.argv
    if len(a) > 1 and a[1].startswith("--instance="):
        name = a[1].split("=", 1)[1]; del a[1]; return name
    if len(a) > 1 and a[1] == "--instance":
        if len(a) < 3:
            _fail("--instance needs a name")
        name = a[2]; del a[1:3]; return name
    return None


def instance_dir():
    return _abs(os.environ["SGNL_INSTANCE_DIR"])


def path():
    return os.path.join(instance_dir(), "sgnl.env")


def load():
    """KEY=value / KEY="value" lines; the process environment wins."""
    vals = _read(path())
    vals.update({k: v for k, v in os.environ.items() if k.startswith("SGNL_")})
    return vals


def render(text, vals=None):
    """Fills {{SGNL_NAME}}; an unknown name is an error."""
    vals = load() if vals is None else vals

    def fill(m):
        if m.group(1) not in vals:
            raise KeyError(f"{m.group(1)} is not set in {path()}")
        return vals[m.group(1)]
    return re.sub(r"\{\{(SGNL_[A-Z0-9_]+)\}\}", fill, text)


def has_app(name):
    return name in load()["SGNL_APPS"].split()


def get(key):
    v = load().get(key)
    if v is None:
        raise KeyError(f"{key} is not set in {path()}")
    return v


if __name__ == "__main__" and sys.argv[1:2] == ["--private"]:
    # For the git hooks: one private instance name per line (no choice needed).
    print("\n".join(private()))
elif __name__ == "__main__" and sys.argv[1:2] == ["--resolve"]:
    # For lib/instance.sh: the choice as shell exports. Usage: instance.py --resolve [name]
    import shlex
    for k, v in _choose(sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else None):
        print(f"unset {k}" if v is None else f"export {k}={shlex.quote(v)}")
else:
    # Imported by a tool: choose now, before the tool reads its arguments.
    _choose(_from_argv())
