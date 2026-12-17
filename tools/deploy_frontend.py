"""Deploy the Perk Forge website: copy the frontend into the site repo.

Copies every file of frontend/ into the site repo (perk-forge) and deletes site files
the frontend no longer has. The site's data/ folder (all published datasets) and its
repo files are never touched; frontend/data, a junction to the site's data, is skipped.
References in HTML, CSS and JS are checked first: absolute paths and a wrong letter case
work on Windows but break on GitHub Pages. See FRONTEND_PLAN.md, "Hosting".
"""

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
# Top-level entries of the site that belong to the site repo, not to the frontend: never deleted
KEEP = {"data", ".git", ".gitattributes", ".gitignore", ".nojekyll", "README.md", "LICENSE", "LICENSE.md", "CNAME"}
# Top-level entries of the frontend that are not deployed
SKIP = {"data"}

REFERENCES = {
    ".html": re.compile(r"""\b(?:src|href)\s*=\s*["']([^"']+)["']"""),
    ".css": re.compile(r"""url\(\s*["']?([^"')]+)"""),
    ".js": re.compile(r"""(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']"""),
}
EXTERNAL = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|#|//)", re.IGNORECASE)


def frontend_files(frontend):
    """Files to deploy: {posix path relative to the frontend: source path}. Skips dotfiles and SKIP."""
    files = {}
    for dirpath, dirnames, filenames in os.walk(frontend):
        rel_dir = Path(dirpath).relative_to(frontend)
        top = rel_dir == Path(".")
        dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and not (top and d in SKIP))
        for name in sorted(filenames):
            if not name.startswith("."):
                files[(rel_dir / name).as_posix()] = Path(dirpath) / name
    return files


def site_files(site):
    """Deployed files of the site: {posix path: path}, without KEEP."""
    files = {}
    for dirpath, dirnames, filenames in os.walk(site):
        rel_dir = Path(dirpath).relative_to(site)
        top = rel_dir == Path(".")
        dirnames[:] = sorted(d for d in dirnames if not (top and d in KEEP))
        for name in sorted(filenames):
            if not (top and name in KEEP):
                files[(rel_dir / name).as_posix()] = Path(dirpath) / name
    return files


def check_references(files):
    """Problems with references between frontend files, as 'file:line: message'."""
    problems = []
    by_lower = {rel.lower(): rel for rel in files}
    for rel, path in files.items():
        pattern = REFERENCES.get(path.suffix.lower())
        if not pattern:
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for match in pattern.finditer(text):
            ref = match.group(1).strip()
            if not ref or EXTERNAL.match(ref) or "${" in ref:
                continue
            where = f"{rel}:{text.count(chr(10), 0, match.start()) + 1}"
            if ref.startswith("/"):
                problems.append(f"{where}: absolute path {ref} (the site lives under /<repo>/: use a relative path)")
                continue
            target = ref.split("#")[0].split("?")[0]
            if not target:
                continue
            joined = os.path.normpath(os.path.join(os.path.dirname(rel), target)).replace("\\", "/")
            if joined.startswith("../") or joined == "..":
                problems.append(f"{where}: {ref} points outside the site")
                continue
            if joined.split("/")[0] in SKIP or joined in files:
                continue
            actual = by_lower.get(joined.lower())
            if actual:
                problems.append(f"{where}: {ref} differs in letter case from {actual} (breaks on GitHub Pages)")
            else:
                problems.append(f"{where}: {ref} not found")
    return problems


def uncommitted(frontend):
    """Uncommitted changes in the frontend as git status lines; None if git cannot tell."""
    try:
        result = subprocess.run(["git", "status", "--porcelain", "--", "."], cwd=frontend,
                                capture_output=True, text=True, check=True)
    except (OSError, subprocess.CalledProcessError):
        return None
    return result.stdout.splitlines()


def remove_empty_dirs(site):
    for dirpath, dirnames, filenames in os.walk(site, topdown=False):
        path = Path(dirpath)
        if path == site:
            continue
        rel = path.relative_to(site)
        if rel.parts[0] in KEEP:
            continue
        if not any(path.iterdir()):
            path.rmdir()


def deploy(files, site, dry_run):
    """Brings the site in line with the frontend. Returns (added, changed, removed, case_only)."""
    deployed = site_files(site)
    deployed_lower = {rel.lower(): rel for rel in deployed}
    # Deletions first: a file renamed only in letter case must lose its old name before the copy
    # (Windows would otherwise write into the old file and keep its old name)
    removed = [rel for rel in deployed if rel not in files]
    case_only = [rel for rel in files if rel not in deployed and rel.lower() in deployed_lower]
    if not dry_run:
        for rel in removed:
            deployed[rel].unlink()
    gone = set(removed)

    added, changed = [], []
    for rel, source in files.items():
        target = site / rel
        if rel in deployed and rel not in gone:
            if target.read_bytes() == source.read_bytes():
                continue
            changed.append(rel)
        else:
            added.append(rel)
        if not dry_run:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)

    if not dry_run:
        remove_empty_dirs(site)
        nojekyll = site / ".nojekyll"
        if not nojekyll.exists():
            nojekyll.write_bytes(b"")  # GitHub Pages would otherwise run Jekyll, which skips files starting with "_"
            added.append(".nojekyll")
    return added, changed, removed, case_only


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--site", type=Path, required=True, help="the site repo (perk-forge), holding data/datasets.json")
    parser.add_argument("--frontend", type=Path, default=FRONTEND, help="the frontend folder (default: ../frontend)")
    parser.add_argument("--dry-run", action="store_true", help="only show what would change")
    parser.add_argument("--force", action="store_true", help="deploy despite reference problems")
    args = parser.parse_args()

    frontend = args.frontend.resolve()
    site = args.site.resolve()
    if not (frontend / "index.html").is_file():
        print(f"ERROR: {frontend} is not the frontend (no index.html)")
        return 1
    if not (site / "data" / "datasets.json").is_file():
        print(f"ERROR: {site} is not the site repo (no data/datasets.json); nothing deployed")
        return 1
    if site == frontend or frontend in site.parents or site in frontend.parents:
        print("ERROR: frontend and site must be separate folders")
        return 1

    files = frontend_files(frontend)
    problems = check_references(files)
    for problem in problems:
        print(f"REFERENCE: {problem}")
    if problems and not args.force:
        print(f"nothing deployed: {len(problems)} reference problems (fix them, or deploy anyway with --force)")
        return 1

    status = uncommitted(frontend)
    if status:
        print(f"WARNING: the frontend has {len(status)} uncommitted changes; "
              "commit perk-forge-tools first, so the deployed site matches a commit:")
        for line in status:
            print(f"  {line}")

    added, changed, removed, case_only = deploy(files, site, args.dry_run)
    for mark, entries in (("+", added), ("~", changed), ("-", removed)):
        for rel in entries:
            print(f"  {mark} {rel}")
    for rel in case_only:
        print(f"WARNING: {rel} was renamed in letter case only; git on Windows may miss it: check git status, "
              "or rename with git mv")

    verb = "would change" if args.dry_run else "changed"
    print(f"{len(files)} frontend files; {verb}: {len(added)} added, {len(changed)} changed, {len(removed)} deleted")
    if not args.dry_run and (added or changed or removed):
        print(f"next: commit and push {site}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
