# patch.py - THXNET REAL Middle Commentator
# I tell thxnet.py: copy these codes I bring into you.
# When I bring another, you copy too. thxnet.py go obey.
# Na we go always change me when update comes.
# REAL: I read thxnet.py, I find OLD, I replace with NEW, I save, I backup.

import pathlib
import shutil
import time
import os

FILENAME = "thxnet.py"
BACKUP_DIR = "backups"

# --- REAL PATCH LIST ---
# Each patch na dict: {"old": "exact text for thxnet.py", "new": "new text to replace am"}
# When update comes, we go add new dict here, no need to rewrite thxnet.py.
# For tonight, list empty = no change, thxnet.py go run as e be. No fake.
PATCHES = [
    # Example of REAL patch format (commented, no run until we uncomment):
    # {"old": "FEE_NORMAL = 0.10", "new": "FEE_NORMAL = 0.12"},
    # {"old": "FAMILY_MAX = 5", "new": "FAMILY_MAX = 6"},
]

def backup():
    # REAL backup before patching, so if patch fail, we fit restore
    os.makedirs(BACKUP_DIR, exist_ok=True)
    src = pathlib.Path(FILENAME)
    if not src.exists():
        print(f"[PATCH] {FILENAME} no dey - nothing to patch")
        return None
    stamp = time.strftime("%Y%m%d_%H%M%S")
    dst = pathlib.Path(BACKUP_DIR) / f"{FILENAME}.{stamp}.bak"
    shutil.copy(src, dst)
    print(f"[PATCH] Backup saved: {dst}")
    return dst

def apply_one(old, new):
    p = pathlib.Path(FILENAME)
    if not p.exists():
        print(f"[PATCH SKIP] {FILENAME} no dey")
        return False
    text = p.read_text(encoding="utf-8")
    if old not in text:
        print(f"[PATCH SKIP] Not found in {FILENAME}: {old[:80]}")
        return False
    # No duplicate: if new already dey, skip
    if new in text and old != new:
        print(f"[PATCH SKIP] New already dey, no duplicate: {new[:80]}")
        return False
    text = text.replace(old, new, 1)
    p.write_text(text, encoding="utf-8")
    print(f"[PATCH DONE] {old[:80]} -> {new[:80]}")
    return True

def run_all():
    if not PATCHES:
        print("[PATCH] I be middle commentator - No update for now, thxnet.py go run as e be. REAL, no fake.")
        return 0
    print(f"[PATCH] I see {len(PATCHES)} real patch(es) - I go apply am now")
    backup()
    done = 0
    for patch in PATCHES:
        if apply_one(patch["old"], patch["new"]):
            done += 1
    print(f"[PATCH] Done: {done}/{len(PATCHES)} patches applied to {FILENAME}")
    return done

# When thxnet.py import patch, I go run automatically - middle commentator obey
if __name__ == "__main__":
    run_all()
else:
    # Imported by thxnet.py - auto-run
    run_all()
