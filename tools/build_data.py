"""Build a Perk Forge dataset from a Perk Export run in Battle Brothers' log.html.

Takes the last export in the log, checks that it is complete, writes perks.json,
stores every image it references in the website's shared image pool, and registers
the dataset in the website's datasets.json. See EXPORT_FORMAT.md.

With --reindex, builds nothing: regenerates datasets.json from the dataset folders in
--site (e.g. after copying in a dataset built elsewhere) and cleans up the image pool.

What this script can do, for anyone checking it before running it:
- Imports only Python standard library modules (the imports at the top of this file): no network access, starts no
  other programs, never runs code found in data
- Reads: the log (--log), the game's data folder (--data: loose files and .dat / .zip archives, never changed),
  families.json next to this script, and the website's data folder (--site)
- Writes and deletes only inside --site. Every such path is built by site_path(), which refuses anything outside
- Asks on the console only for the label and versionFrom of a family it has never seen (see ask())
"""
import argparse
import hashlib
import html
import json
import re
import shutil
import sys
import zipfile
from collections import namedtuple
from datetime import datetime, timezone
from pathlib import Path

# ---- Constants ------------------------------------------------------------------------------------------------------

LINE = re.compile(rb"PERKEXPORT (\d+) (\d+) (\d+) (\d+) ([^<]*)")
FORMAT_VERSION = 2  # Export format this script reads and writes, see EXPORT_FORMAT.md. Must match the mod's FormatVersion
LINK = re.compile(r"\[(?:img)?tooltip=([^\]]+)\]")

# Families as (id, label, versionFrom) in priority order: the first family whose versionFrom mod is installed names the
# dataset, and that mod's version is the dataset version. Read from families.json next to this script if present (so a
# setup of your own needs no code change), else BUILT_IN_FAMILIES. "vanilla" is always built in and last: Modern Hooks
# registers it itself, so it is always present and acts as the fallback; its version is the game version.
# A family's id is part of every dataset ID: never change it once datasets of that family exist
Family = namedtuple("Family", "id label version_from")
FAMILIES_FILE = Path(__file__).with_name("families.json")
BUILT_IN_FAMILIES = [
    Family("hardened", "Hardened", "mod_hardened"),
    Family("reforged", "Reforged", "mod_reforged"),
    Family("legends", "Legends", "mod_legends"),
]
VANILLA = Family("vanilla", "Vanilla", "vanilla")
DEFAULT_FAMILY = "vanilla"  # site default on the first build: the unmodded game is the neutral entry point
UNSAFE = re.compile(r"[^a-z0-9._-]+")

# Neutral mods: guaranteed never to change what a dataset contains (perks, perk groups, tooltips, images). They are left
# out of the dataset variant, a hash over the mod setup (EXPORT_FORMAT.md, "Datasets"), and marked "neutral" in the mod
# list. Not complete, only the commonly used ones. These lists only ever grow: removing an entry would give every later
# export of a setup with that mod a new ID
NEUTRAL_MODS = {
    "mod_perk_export", "mod_modern_hooks",
    "mod_dynamic_spawns", "mod_item_tables", "mod_swifter", "mod_combat_simulator",
    "mod_time_stone", "mod_streamlined_ui", "mod_dev_console",
}
NEUTRAL_PREFIXES = ("dlc_",)  # Modern Hooks registers one entry per owned DLC: they depend on the exporting person's DLCs
VARIANT_LENGTH = 8  # hex characters of SHA-256 (32 bits)

# Shared image pool: <site>/gfx/<first 2 hash chars>/<hash><ext>, one file per distinct content, shared by all datasets
POOL_DIR = "gfx"
HASH_LENGTH = 16  # hex characters of SHA-256 (64 bits)
# A pool file as perks.json names it: "<first 2 hash chars>/<HASH_LENGTH hash chars>.png" (or .jpg), nothing else
POOL_FILE = re.compile(r"([0-9a-f]{2})/\1[0-9a-f]{14}\.(?:png|jpg)")
# Image paths from the log, relative to the game's gfx/: names of letters, digits, _ - space and inner dots, joined by
# "/", ending in .png or .jpg. So never absolute, never "..", never a backslash or drive: they cannot leave gfx/
IMAGE_PATH = re.compile(r"(?:[\w -]+(?:\.[\w -]+)*/)*[\w -]+(?:\.[\w -]+)*\.(?:png|jpg)", re.IGNORECASE)

# Fixed key order in the output, so a re-export only changes lines whose values changed (clean git diffs).
# Squirrel tables have no stable key order. Listed keys come first, in this order; all others follow alphabetically,
# which also sorts the tooltips and images by key
KEY_ORDER = ["formatVersion", "generated", "gameVersion", "dataset", "mods", "images",
             "id", "type", "name", "family", "version", "variant", "label", "icon", "image", "text", "description",
             "order", "min", "groups", "perkGroups", "perkGroupCategories",
             "perkId", "perkGroupId", "contentType", "error", "tree", "entries", "children", "script"]
KEY_RANK = {key: i for i, key in enumerate(KEY_ORDER)}


# ---- Files ----------------------------------------------------------------------------------------------------------

def site_path(site, *parts):
    """A path inside the site folder. Every file or folder this script writes, renames or deletes is built here, or is
    a fixed name inside a folder built here, or was found by listing one: anything that would end up outside the site
    folder stops the script."""
    path = site.joinpath(*parts)
    root = site.resolve()
    if root not in path.resolve().parents:
        raise SystemExit(f"Refused: {path} is not inside the site folder {site}")
    return path


def canonical(value):
    """The same data with every object's keys in KEY_ORDER. List order is kept: it is meaningful."""
    if isinstance(value, dict):
        return {k: canonical(value[k]) for k in sorted(value, key=lambda k: (KEY_RANK.get(k, len(KEY_RANK)), k))}
    if isinstance(value, list):
        return [canonical(v) for v in value]
    return value


def write_json(path, data):
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")


# ---- Reading the export ---------------------------------------------------------------------------------------------

def read_records(log_path):
    runs = {}
    for match in LINE.finditer(log_path.read_bytes()):
        run, seq, part, parts = (int(x) for x in match.groups()[:4])
        runs.setdefault(run, {}).setdefault(seq, [None] * parts)[part] = match.group(5)
    if not runs:
        raise SystemExit(f"No PERKEXPORT lines in {log_path}")

    run = list(runs)[-1]  # dicts keep insertion order: the last export in the log
    records = []
    for seq in range(len(runs[run])):
        pieces = runs[run].get(seq)
        if pieces is None or None in pieces:
            raise SystemExit(f"Export {run}: record {seq} is missing or incomplete")
        # Bytes are joined before decoding: a split may fall inside a UTF-8 character
        records.append(json.loads(html.unescape(b"".join(pieces).decode("utf-8"))))

    end = records[-1]
    if end.get("type") != "end" or end.get("records") != len(records):
        raise SystemExit(f"Export {run} is incomplete (no end record, or the record count differs)")
    return records


# ---- Game files and image pool --------------------------------------------------------------------------------------

class GameFiles:
    """Read-only access to the game's data folder: loose files in data/ first, then archives in name order, the later
    archive winning. Callers pass only paths checked against IMAGE_PATH."""

    def __init__(self, data_dir):
        self.data_dir = data_dir
        self.archives = {}
        self.index = {}
        for archive in sorted([*data_dir.glob("*.dat"), *data_dir.glob("*.zip")], key=lambda p: p.name.lower()):
            try:
                zf = zipfile.ZipFile(archive)
            except zipfile.BadZipFile:
                print(f"skipped, not a zip: {archive.name}")
                continue
            self.archives[archive.name] = zf
            for name in zf.namelist():
                self.index.setdefault(name.replace("\\", "/").lower(), []).append((archive.name, name))

    def read(self, path):
        hits = self.index.get(path.lower(), [])
        loose = self.data_dir / path
        if loose.is_file():
            return loose.read_bytes(), (f"loose file, also in {[a for a, _ in hits]}" if hits else None)
        if not hits:
            return None, "not found"
        archive, name = hits[-1]
        note = f"from {archive}, overrides {[a for a, _ in hits[:-1]]}" if len(hits) > 1 else None
        return self.archives[archive].read(name), note


def store_image(site, image_path, content):
    """Stores the image in the pool under its content hash. Returns its pool file name and whether it is new.
    image_path matches IMAGE_PATH, so its suffix is .png or .jpg."""
    digest = hashlib.sha256(content).hexdigest()[:HASH_LENGTH]
    pool_file = f"{digest[:2]}/{digest}{Path(image_path).suffix.lower()}"
    target = site_path(site, POOL_DIR, pool_file)
    if target.is_file():
        return pool_file, False
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return pool_file, True


def check_pool(site, referenced):
    """Checks every referenced pool file (names matching POOL_FILE): its content must match the hash in its name, so a
    file copied in from elsewhere cannot replace an image under a false name. Returns the missing files; stops on a
    mismatch before anything is written."""
    missing, wrong = [], []
    for name in sorted(referenced):
        path = site_path(site, POOL_DIR, name)
        if not path.is_file():
            missing.append(name)
        elif hashlib.sha256(path.read_bytes()).hexdigest()[:HASH_LENGTH] != Path(name).stem:
            wrong.append(name)
    if wrong:
        raise SystemExit(f"datasets.json not changed: {len(wrong)} pool files do not match the hash in their name, "
                         f"e.g. {', '.join(wrong[:3])}. Replace them with the right files, or delete them.")
    return missing


def prune_pool(site, referenced):
    """Deletes pool files that are not in referenced (the pool files of all datasets). Returns the number deleted."""
    pool = site_path(site, POOL_DIR)
    if not pool.is_dir():
        return 0
    deleted = 0
    for file in pool.glob("*/*"):
        if file.is_file() and f"{file.parent.name}/{file.name}" not in referenced:
            file.unlink()
            deleted += 1
    for folder in pool.iterdir():
        if folder.is_dir() and not any(folder.iterdir()):
            folder.rmdir()
    return deleted


# ---- Dataset identity -----------------------------------------------------------------------------------------------

def version_key(version):
    """Semantic version order: 1.10.0 > 1.9.0, and a release > its pre-release (1.0.0 > 1.0.0-beta.2)."""
    core, _, pre = version.partition("-")
    numbers = tuple(int(n) for n in re.findall(r"\d+", core.split("+")[0]))
    return numbers, pre == "", pre


def family_rank(family, families):
    """Known families in priority order, then others by name."""
    order = [f.id for f in families]
    return (order.index(family), "") if family in order else (len(order), family)


def safe_id(text):
    """Text as an ID (family IDs, dataset IDs, folder names): lower case, runs of other characters than a-z 0-9 . _ -
    become "-"."""
    return UNSAFE.sub("-", text.lower()).strip("-")


def load_families(path=FAMILIES_FILE):
    """The families in priority order as Family tuples, vanilla last: from families.json if present, else
    BUILT_IN_FAMILIES. The file: {"families": [{"id": ..., "label": ..., "versionFrom": <mod ID>}, ...]}"""
    if not path.is_file():
        return BUILT_IN_FAMILIES + [VANILLA]
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise SystemExit(f"Cannot read {path}: {error}")
    if not isinstance(raw, dict) or not isinstance(raw.get("families"), list):
        raise SystemExit(f'{path}: expected {{"families": [...]}}')
    families = []
    for entry in raw["families"]:
        fields = [entry.get(key) if isinstance(entry, dict) else None for key in ("id", "label", "versionFrom")]
        if not all(isinstance(value, str) and value for value in fields):
            raise SystemExit(f"{path}: every family needs the texts id, label and versionFrom: {entry}")
        family = Family(*fields)
        if family.id != safe_id(family.id):
            raise SystemExit(f"{path}: family id '{family.id}' may only contain a-z 0-9 . _ -")
        if family.id == VANILLA.id or family.id in (f.id for f in families):
            raise SystemExit(f"{path}: family id '{family.id}' is built in or listed twice")
        families.append(family)
    return families + [VANILLA]


def is_neutral(mod_id):
    return mod_id in NEUTRAL_MODS or mod_id.startswith(NEUTRAL_PREFIXES)


def setup_variant(mods):
    """Hash over the mod setup (EXPORT_FORMAT.md, "Datasets"): one line "<id> <version>" per mod that is not neutral,
    sorted, joined by newlines, SHA-256 of the UTF-8 bytes, its first VARIANT_LENGTH hex characters."""
    lines = sorted(f"{m['id']} {m['version']}" for m in mods if not is_neutral(m["id"]))
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()[:VARIANT_LENGTH]


def dataset_identity(mods, game_version, variant, args, families):
    known = {f.id: f for f in families}
    versions = {m["id"]: m["version"] for m in mods}

    if args.family:
        family = safe_id(args.family)
    else:
        family = next((f.id for f in families if f.version_from in versions), VANILLA.id)
    if family == VANILLA.id:
        version = args.version or game_version  # the "vanilla" mod entry has it reshaped (1.5.1-7)
    else:
        version = args.version or (versions.get(known[family].version_from) if family in known else None)
    if not version:
        raise SystemExit(f"No version known for family '{family}': pass --version")

    family_label = known[family].label if family in known else family.capitalize()
    return {
        "id": safe_id(f"{family}-{version}-{variant}"),
        "family": family,
        "version": version,
        "variant": variant,
        "label": args.label or f"{family_label} {version}",
    }


def check_replacement(target_dir, perks, groups):
    """Refuses to replace an existing dataset whose perk or perk group list would change: share links address both by
    position (EXPORT_FORMAT.md, "Datasets"). The lists are compared in their sorted order, so a rename that moves a perk
    counts as a change. Texts may change."""
    old_path = target_dir / "perks.json"
    if not old_path.is_file():
        return
    try:
        old = json.loads(old_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise SystemExit(f"Cannot read the existing {old_path} to compare with: {error}")
    for name, new_ids in (("perk", [p["id"] for p in perks]), ("perk group", [g["id"] for g in groups])):
        old_ids = [r["id"] for r in old.get("perks" if name == "perk" else "perkGroups", [])]
        if old_ids != new_ids:
            added = sorted(set(new_ids) - set(old_ids))
            removed = sorted(set(old_ids) - set(new_ids))
            detail = f"added {added[:3]}, removed {removed[:3]}" if added or removed else "same IDs in another order (renamed)"
            raise SystemExit(f"Dataset {target_dir.name} exists with a different {name} list ({detail}). "
                             "Replacing it would break share links. Nothing was written.")


# ---- Site index -----------------------------------------------------------------------------------------------------

def read_index(site):
    """The current datasets.json, or {} if there is none."""
    index_path = site / "datasets.json"
    if not index_path.is_file():
        return {}
    try:
        index = json.loads(index_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        raise SystemExit(f"Cannot read {index_path}: {error}. Fix it, or delete it: --reindex then writes a new one "
                         "(it only loses the default family and family labels set by hand)")
    return index if isinstance(index, dict) else {}


def ask(question, default):
    """Asks on the console; Enter takes the default. Without a console (input from a pipe or another program), takes
    the default without asking. Windows counts its null device as a console: no input at all also takes the default."""
    if not sys.stdin.isatty():
        return default
    try:
        answer = input(f"{question} [Enter: {'none' if default is None else default}]: ").strip()
    except EOFError:
        print()
        return default
    return answer or default


def scan_datasets(site):
    """Reads every dataset folder in the site. Returns (entries, pool files they reference, skipped folders, warnings).
    A folder whose perks.json cannot be used stops the script before anything is written."""
    entries, referenced, skipped, warnings, errors = [], set(), [], [], []
    for folder in sorted(p for p in site.iterdir() if p.is_dir() and p.name != POOL_DIR):
        perks_path = folder / "perks.json"
        if folder.name.endswith(".tmp") or not perks_path.is_file():
            skipped.append(folder.name)  # an unfinished build, or not a dataset
            continue
        try:
            data = json.loads(perks_path.read_text(encoding="utf-8"))
            dataset = data["dataset"]
            entry = {
                "id": dataset["id"],
                "family": dataset["family"],
                "version": dataset["version"],
                "variant": dataset.get("variant"),  # format 1 datasets have none
                "label": dataset["label"],
                "generated": data["generated"],
                "formatVersion": data["formatVersion"],
            }
            images = set(data["images"].values())
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            errors.append(f"{perks_path}: not a readable dataset ({error!r})")
            continue
        if not all(isinstance(entry[key], str) and entry[key] for key in ("id", "family", "version", "label", "generated")):
            errors.append(f"{perks_path}: id, family, version, label and generated must be texts")
        elif entry["id"] != folder.name:
            errors.append(f"{folder.name}: its perks.json names the dataset '{entry['id']}' (folder renamed?)")
        elif entry["id"] != safe_id(entry["id"]) or entry["family"] != safe_id(entry["family"]):
            errors.append(f"{folder.name}: dataset and family IDs may only contain a-z 0-9 . _ -")
        elif not all(isinstance(name, str) and POOL_FILE.fullmatch(name) for name in images):
            errors.append(f"{folder.name}: its image table names files that are not pool files")
        else:
            entries.append(entry)
            referenced |= images
            if entry["formatVersion"] not in range(1, FORMAT_VERSION + 1):
                warnings.append(f"dataset {entry['id']} has format version {entry['formatVersion']!r}, unknown to "
                                "this script (the website shows it greyed out if it cannot read it)")
    if errors:
        raise SystemExit("datasets.json not changed:\n  " + "\n  ".join(errors))
    return entries, referenced, skipped, warnings


def family_entries(present, families, old_families):
    """The families entries of datasets.json, for the families that have a dataset. Returns (entries, new families).

    label: kept from the old datasets.json (it may be set by hand), else from the family list, else asked (Enter: the
    ID capitalized). versionFrom (the mod whose version names the datasets, shown first in the mod list): from the family
    list, else kept from the old datasets.json, else asked (Enter: none). None for vanilla: its version is the game's.
    """
    listed = {f.id: f for f in families}
    entries, new = [], []
    for family in present:
        old = old_families.get(family)
        if family == VANILLA.id:
            label, version_from = (old or {}).get("label") or VANILLA.label, None
        elif family in listed:
            label, version_from = (old or {}).get("label") or listed[family].label, listed[family].version_from
        elif old:
            label, version_from = old.get("label") or family.capitalize(), old.get("versionFrom")
        else:
            label = ask(f"New family '{family}': label", family.capitalize())
            version_from = ask(f"New family '{family}': mod ID whose version names its datasets (versionFrom)", None)
        entry = {"id": family, "label": label, "versionFrom": version_from}
        if old is None:
            new.append(entry)
        entries.append(entry)
    return entries, new


def reindex(site, default_family=None):
    """Regenerates datasets.json from the dataset folders in the site: every entry is taken from its folder's
    perks.json, so datasets.json always matches the folders (entries of deleted folders disappear). The old file only
    supplies the default family and the family labels and versionFrom. Then deletes unused pool files and prints what
    changed. Checks everything before writing.

    defaultFamily: default_family if given; else the one in the old datasets.json (set by hand or an earlier run), as
    long as that family still has a dataset; else DEFAULT_FAMILY if it has one; else the first family.
    """
    if not site.is_dir():
        raise SystemExit(f"Not a folder: {site}")
    families = load_families()
    old = read_index(site)
    entries, referenced, skipped, warnings = scan_datasets(site)
    if not entries:
        raise SystemExit(f"datasets.json not changed: no dataset folders in {site}")
    missing = check_pool(site, referenced)

    # Stable sorts, last one first: grouped by family, newest version first, newest build first among variants of a
    # version, then by ID: the order depends only on the folders and the family list
    entries.sort(key=lambda d: d["id"])
    entries.sort(key=lambda d: d["generated"], reverse=True)
    entries.sort(key=lambda d: version_key(d["version"]), reverse=True)
    entries.sort(key=lambda d: family_rank(d["family"], families))

    present = sorted({d["family"] for d in entries}, key=lambda f: family_rank(f, families))
    if default_family and default_family not in present:
        raise SystemExit(f"--default-family {default_family}: no dataset of that family (known: {', '.join(present)})")
    default = next(f for f in (default_family, old.get("defaultFamily"), DEFAULT_FAMILY, present[0]) if f in present)
    old_families = {f["id"]: f for f in old.get("families", []) if isinstance(f, dict) and "id" in f}
    family_list, new_families = family_entries(present, families, old_families)

    write_json(site_path(site, "datasets.json"), {"defaultFamily": default, "families": family_list, "datasets": entries})
    deleted = prune_pool(site, referenced)

    old_entries = {d["id"]: d for d in old.get("datasets", []) if isinstance(d, dict) and "id" in d}
    new_ids = {d["id"] for d in entries}
    print(f"datasets.json: {len(entries)} datasets in {len(present)} families, default family {default}")
    unchanged = 0
    for entry in entries:
        if entry["id"] not in old_entries:
            print(f"  added    {entry['id']} ({entry['label']})")
        elif old_entries[entry["id"]] != entry:
            print(f"  updated  {entry['id']} ({entry['label']})")
        else:
            unchanged += 1
    for entry_id, entry in old_entries.items():
        if entry_id not in new_ids:
            print(f"  removed  {entry_id} ({entry.get('label')}): its folder is gone")
    print(f"  {unchanged} unchanged")
    for family in new_families:
        print(f"new family {family['id']}: label {family['label']!r}, versionFrom {family['versionFrom'] or 'none'}")
    if skipped:
        print(f"skipped folders (no perks.json, or an unfinished build): {', '.join(skipped)}")
    if deleted:
        print(f"image pool: {deleted} unused files deleted")
    for warning in warnings:
        print(f"WARNING: {warning}")
    if missing:
        print(f"WARNING: {len(missing)} images missing from the pool, e.g. {', '.join(missing[:3])}")


# ---- Main -----------------------------------------------------------------------------------------------------------

def parse_args():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--log", type=Path, default=Path.home() / "Documents" / "Battle Brothers" / "log.html")
    parser.add_argument("--data", type=Path, help="the game's data folder (required unless --reindex)")
    parser.add_argument("--site", type=Path, required=True, help="the website's data folder, holding datasets.json")
    parser.add_argument("--family", help="dataset family, e.g. hardened (default: detected from the mod list)")
    parser.add_argument("--version", help="dataset version (default: the family's main mod version; the game version for vanilla)")
    parser.add_argument("--label", help="display name (default: '<Family> <version>')")
    parser.add_argument("--default-family", help="family the site shows by default (default: keep the one in datasets.json; "
                                                 f"on the first build {DEFAULT_FAMILY})")
    parser.add_argument("--reindex", action="store_true",
                        help="build nothing: regenerate datasets.json from the dataset folders in --site")
    args = parser.parse_args()
    if args.reindex and (args.data or args.family or args.version or args.label):
        parser.error("--reindex builds nothing: --data, --family, --version and --label do not apply")
    if not args.reindex and not args.data:
        parser.error("--data is required to build a dataset")
    return args


def build(args):
    """Builds one dataset from the last export in the log: checks everything first, then stores the images, writes the
    dataset folder, and ends with the reindex (datasets.json, image pool clean-up)."""
    records = read_records(args.log)
    meta = next(r for r in records if r["type"] == "meta")
    if meta.get("formatVersion") != FORMAT_VERSION:
        raise SystemExit(f"Export format {meta.get('formatVersion')} is not supported: this script reads format {FORMAT_VERSION}. "
                         "Use matching releases of the Perk Export mod and this script.")
    mods = sorted(meta["mods"], key=lambda m: m["name"].lower())
    for mod in mods:
        mod["neutral"] = is_neutral(mod["id"])
    game_version = meta.get("gameVersion")
    families = load_families()
    dataset = dataset_identity(mods, game_version, setup_variant(mods), args, families)

    # Checked before anything is written: the wanted default family must have a dataset after this build
    default_family = safe_id(args.default_family) if args.default_family else None
    if default_family:
        known = {d["family"] for d in read_index(args.site).get("datasets", [])} | {dataset["family"]}
        if default_family not in known:
            raise SystemExit(f"--default-family {default_family}: no dataset of that family (known: {', '.join(sorted(known))})")

    end = records[-1]
    perks = sorted((r for r in records if r["type"] == "perk"), key=lambda r: (r["name"], r["id"]))
    groups = sorted((r for r in records if r["type"] == "perkGroup"), key=lambda r: (r["name"], r["id"]))
    # The game's own category order is unstable for equal "order" values: sort by ID within them
    categories = sorted((r for r in records if r["type"] == "perkGroupCategory"), key=lambda r: (r["order"], r["id"]))
    tooltips = {r.pop("key"): r for r in records if r["type"] == "tooltip"}
    perk_names = {p["id"]: p["name"] for p in perks}
    group_names = {g["id"]: g["name"] for g in groups}

    # Also checked before anything is written: an existing dataset with this ID keeps its perk and perk group lists
    target_dir = site_path(args.site, dataset["id"])
    check_replacement(target_dir, perks, groups)

    for record in [*perks, *groups, *categories, *tooltips.values()]:
        del record["type"]

    # A category may list a group that no longer exists (e.g. removed by a mod): keep only exported groups
    unknown_groups = []
    for category in categories:
        unknown_groups += [f"{category['id']}: {g}" for g in category["groups"] if g not in group_names]
        category["groups"] = [g for g in category["groups"] if g in group_names]
    for tooltip in tooltips.values():
        entries = tooltip.get("entries", [])
        title = next((e.get("text") for e in entries if e.get("type") == "title"), None)
        tooltip["name"] = perk_names.get(tooltip.get("perkId")) or group_names.get(tooltip.get("perkGroupId")) or title
        tooltip["description"] = "\n\n".join(
            e["text"] for e in entries if e.get("type") == "description" and e.get("text"))

    # Images go straight into the shared pool: content-addressed, so writing them is safe even if the build fails later
    args.site.mkdir(parents=True, exist_ok=True)
    game = GameFiles(args.data)
    images = {}
    new_images = 0
    for image in sorted(end["images"]):
        if not isinstance(image, str) or not IMAGE_PATH.fullmatch(image):
            print(f"WARNING: image skipped, not a plain .png / .jpg path inside gfx/: {image!r}")
            continue
        content, note = game.read("gfx/" + image)
        if note:
            print(f"{image}: {note}")
        if content is not None:
            images[image], is_new = store_image(args.site, image, content)
            new_images += is_new

    # Build into <id>.tmp first: an existing dataset is only replaced once the new one is complete
    staging = site_path(args.site, dataset["id"] + ".tmp")
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir()

    generated = datetime.now(timezone.utc).isoformat(timespec="seconds")
    output = {
        "formatVersion": FORMAT_VERSION,
        "generated": generated,
        "gameVersion": game_version,
        "dataset": {k: dataset[k] for k in ("id", "family", "version", "variant", "label")},
        "mods": mods,
        "images": images,
        "perks": perks,
        "perkGroups": groups,
        "perkGroupCategories": categories,
        "defaultPerkGroup": meta.get("defaultPerkGroup"),
        "maxPerkPoints": meta.get("maxPerkPoints"),
        "tooltips": tooltips,
    }
    write_json(staging / "perks.json", canonical(output))

    if target_dir.exists():
        shutil.rmtree(target_dir)
    staging.rename(target_dir)

    errors = {k: t["error"] for k, t in tooltips.items() if "error" in t}
    linked = set(LINK.findall(json.dumps([perks, groups, list(tooltips.values())], ensure_ascii=False)))
    missing = sorted(linked - tooltips.keys())
    print(f"dataset {dataset['id']} ({dataset['label']}) written to {target_dir}")
    print(f"{len(perks)} perks, {len(groups)} perk groups in {len(categories)} categories, {len(tooltips)} tooltips, "
          f"{len(images)} of {len(end['images'])} images found, {new_images} new in the pool")
    if end.get("truncated"):
        print("WARNING: tooltip limit reached, some links were not followed")
    for key, error in errors.items():
        print(f"tooltip error {key}: {error}")
    if missing:
        print(f"WARNING: {len(missing)} linked tooltips were not exported, e.g. {', '.join(missing[:3])}")
    if unknown_groups:
        print(f"WARNING: categories list perk groups that were not exported (left out): {', '.join(unknown_groups)}")

    reindex(args.site, default_family)


if __name__ == "__main__":
    arguments = parse_args()
    if arguments.reindex:
        reindex(arguments.site, safe_id(arguments.default_family) if arguments.default_family else None)
    else:
        build(arguments)
