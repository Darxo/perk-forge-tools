"""Build a Perk Forge dataset from a Perk Export run in Battle Brothers' log.html.

Takes the last export in the log, checks that it is complete, writes perks.json,
stores every image it references in the website's shared image pool, and registers
the dataset in the website's datasets.json. See EXPORT_FORMAT.md.
"""
import argparse
import hashlib
import html
import json
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path

LINE = re.compile(rb"PERKEXPORT (\d+) (\d+) (\d+) (\d+) ([^<]*)")
FORMAT_VERSION = 1  # Export format this script reads and writes, see EXPORT_FORMAT.md. Must match the mod's FormatVersion
LINK = re.compile(r"\[(?:img)?tooltip=([^\]]+)\]")

# Main mods in priority order: the first one installed names the dataset family.
# "vanilla" is registered by Modern Hooks itself, so it is always present and acts as the fallback.
FAMILIES = [
    ("hardened", "Hardened", "mod_hardened"),
    ("reforged", "Reforged", "mod_reforged"),
    ("legends", "Legends", "mod_legends"),
    ("vanilla", "Vanilla", "vanilla"),
]
DEFAULT_FAMILY = "vanilla"  # site default on the first build: the unmodded game is the neutral entry point
UNSAFE = re.compile(r"[^a-z0-9._-]+")

# Shared image pool: <site>/gfx/<first 2 hash chars>/<hash><ext>, one file per distinct content, shared by all datasets
POOL_DIR = "gfx"
HASH_LENGTH = 16  # hex characters of SHA-256 (64 bits)

# Fixed key order in the output, so a re-export only changes lines whose values changed (clean git diffs).
# Squirrel tables have no stable key order. Listed keys come first, in this order; all others follow alphabetically,
# which also sorts the tooltips and images by key
KEY_ORDER = ["formatVersion", "generated", "gameVersion", "dataset", "mods", "images",
             "id", "type", "name", "family", "version", "label", "icon", "image", "text", "description",
             "order", "min", "groups", "perkGroups", "perkGroupCategories",
             "perkId", "perkGroupId", "contentType", "error", "tree", "entries", "children", "script"]
KEY_RANK = {key: i for i, key in enumerate(KEY_ORDER)}


def canonical(value):
    """The same data with every object's keys in KEY_ORDER. List order is kept: it is meaningful."""
    if isinstance(value, dict):
        return {k: canonical(value[k]) for k in sorted(value, key=lambda k: (KEY_RANK.get(k, len(KEY_RANK)), k))}
    if isinstance(value, list):
        return [canonical(v) for v in value]
    return value


def write_json(path, data):
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")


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


class GameFiles:
    """Loose files in data/ first, then archives in name order, the later archive winning."""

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
    """Stores the image in the pool under its content hash. Returns its pool file name and whether it is new."""
    digest = hashlib.sha256(content).hexdigest()[:HASH_LENGTH]
    pool_file = f"{digest[:2]}/{digest}{Path(image_path).suffix.lower() or '.png'}"
    target = site / POOL_DIR / pool_file
    if target.is_file():
        return pool_file, False
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return pool_file, True


def prune_pool(site, index):
    """Deletes pool files that no dataset in datasets.json references. Returns the number deleted, or None if skipped."""
    referenced = set()
    for entry in index["datasets"]:
        perks_path = site / entry["id"] / "perks.json"
        try:
            images = json.loads(perks_path.read_text(encoding="utf-8")).get("images")
        except (OSError, ValueError) as error:
            print(f"WARNING: image pool not cleaned up, cannot read {perks_path}: {error}")
            return None
        if images is None:
            print(f"WARNING: dataset {entry['id']} has no image table (old layout): build it again")
        referenced.update((images or {}).values())

    pool = site / POOL_DIR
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


def version_key(version):
    """Semantic version order: 1.10.0 > 1.9.0, and a release > its pre-release (1.0.0 > 1.0.0-beta.2)."""
    core, _, pre = version.partition("-")
    numbers = tuple(int(n) for n in re.findall(r"\d+", core.split("+")[0]))
    return numbers, pre == "", pre


def family_rank(family):
    """Known families in FAMILIES order, then others by name."""
    order = [f for f, _, _ in FAMILIES]
    return (order.index(family), "") if family in order else (len(order), family)


def safe_family(name):
    return UNSAFE.sub("-", name.lower()).strip("-")


def dataset_identity(mods, game_version, args):
    labels = {f: label for f, label, _ in FAMILIES}
    main_mod = {f: mod_id for f, _, mod_id in FAMILIES}
    versions = {m["id"]: m["version"] for m in mods}

    if args.family:
        family = safe_family(args.family)
    else:
        family = next((f for f, _, mod_id in FAMILIES if mod_id in versions), "vanilla")
    if family == "vanilla":
        version = args.version or game_version  # the "vanilla" mod entry has it reshaped (1.5.1-7)
    else:
        version = args.version or versions.get(main_mod.get(family))
    if not version:
        raise SystemExit(f"No version known for family '{family}': pass --version")

    family_label = labels.get(family, family.capitalize())
    return {
        "id": UNSAFE.sub("-", f"{family}-{version}".lower()).strip("-"),
        "family": family,
        "familyLabel": family_label,
        "version": version,
        "label": args.label or f"{family_label} {version}",
    }


def read_index(site):
    index_path = site / "datasets.json"
    return json.loads(index_path.read_text(encoding="utf-8")) if index_path.is_file() else {}


def register_dataset(site, dataset, generated, default_family=None):
    """Adds the dataset to datasets.json, replacing an entry with the same ID. Returns the new index.

    defaultFamily: default_family if given; else the one already in datasets.json (set by hand or an earlier run),
    as long as that family still has a dataset; else DEFAULT_FAMILY if it has one; else the first family.
    """
    index = read_index(site)

    labels = {f["id"]: f["label"] for f in index.get("families", [])}
    labels.setdefault(dataset["family"], dataset["familyLabel"])

    datasets = [d for d in index.get("datasets", []) if d["id"] != dataset["id"]]
    datasets.append({
        "id": dataset["id"],
        "family": dataset["family"],
        "version": dataset["version"],
        "label": dataset["label"],
        "generated": generated,
        "formatVersion": FORMAT_VERSION,
    })
    datasets.sort(key=lambda d: version_key(d["version"]), reverse=True)
    datasets.sort(key=lambda d: family_rank(d["family"]))  # stable: newest first within each family

    families = sorted({d["family"] for d in datasets}, key=family_rank)
    default = next(f for f in (default_family, index.get("defaultFamily"), DEFAULT_FAMILY, families[0]) if f in families)
    index = {
        "defaultFamily": default,
        "families": [{"id": f, "label": labels.get(f, f.capitalize())} for f in families],
        "datasets": datasets,
    }
    write_json(site / "datasets.json", index)
    return index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--log", type=Path, default=Path.home() / "Documents" / "Battle Brothers" / "log.html")
    parser.add_argument("--data", type=Path, required=True, help="the game's data folder")
    parser.add_argument("--site", type=Path, required=True, help="the website's data folder, holding datasets.json")
    parser.add_argument("--family", help="dataset family, e.g. hardened (default: detected from the mod list)")
    parser.add_argument("--version", help="dataset version (default: the family's main mod version; the game version for vanilla)")
    parser.add_argument("--label", help="display name (default: '<Family> <version>')")
    parser.add_argument("--default-family", help="family the site shows by default (default: keep the one in datasets.json; "
                                                 f"on the first build {DEFAULT_FAMILY})")
    args = parser.parse_args()

    records = read_records(args.log)
    meta = next(r for r in records if r["type"] == "meta")
    if meta.get("formatVersion") != FORMAT_VERSION:
        raise SystemExit(f"Export format {meta.get('formatVersion')} is not supported: this script reads format {FORMAT_VERSION}. "
                         "Use matching releases of the Perk Export mod and this script.")
    mods = sorted(meta["mods"], key=lambda m: m["name"].lower())
    game_version = meta.get("gameVersion")
    dataset = dataset_identity(mods, game_version, args)

    # Checked before anything is written: the wanted default family must have a dataset after this build
    default_family = safe_family(args.default_family) if args.default_family else None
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
        content, note = game.read("gfx/" + image)
        if note:
            print(f"{image}: {note}")
        if content is not None:
            images[image], is_new = store_image(args.site, image, content)
            new_images += is_new

    # Build into <id>.tmp first: an existing dataset is only replaced once the new one is complete
    staging = args.site / (dataset["id"] + ".tmp")
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir()

    generated = datetime.now(timezone.utc).isoformat(timespec="seconds")
    output = {
        "formatVersion": FORMAT_VERSION,
        "generated": generated,
        "gameVersion": game_version,
        "dataset": {k: dataset[k] for k in ("id", "family", "version", "label")},
        "mods": mods,
        "images": images,
        "perks": perks,
        "perkGroups": groups,
        "perkGroupCategories": categories,
        "tooltips": tooltips,
    }
    write_json(staging / "perks.json", canonical(output))

    target_dir = args.site / dataset["id"]
    if target_dir.exists():
        shutil.rmtree(target_dir)  # also removes the gfx/ folder of the old per-dataset layout
    staging.rename(target_dir)
    index = register_dataset(args.site, dataset, generated, default_family)
    pruned = prune_pool(args.site, index)

    errors = {k: t["error"] for k, t in tooltips.items() if "error" in t}
    linked = set(LINK.findall(json.dumps([perks, groups, list(tooltips.values())], ensure_ascii=False)))
    missing = sorted(linked - tooltips.keys())
    print(f"dataset {dataset['id']} ({dataset['label']}) written to {target_dir}")
    print(f"{len(perks)} perks, {len(groups)} perk groups in {len(categories)} categories, {len(tooltips)} tooltips, "
          f"{len(images)} of {len(end['images'])} images found, {new_images} new in the pool")
    print(f"datasets.json: {len(index['datasets'])} datasets in {len(index['families'])} families, "
          f"default family {index['defaultFamily']}")
    if pruned:
        print(f"image pool: {pruned} unused files deleted")
    if end.get("truncated"):
        print("WARNING: tooltip limit reached, some links were not followed")
    for key, error in errors.items():
        print(f"tooltip error {key}: {error}")
    if missing:
        print(f"WARNING: {len(missing)} linked tooltips were not exported, e.g. {', '.join(missing[:3])}")
    if unknown_groups:
        print(f"WARNING: categories list perk groups that were not exported (left out): {', '.join(unknown_groups)}")


if __name__ == "__main__":
    main()
