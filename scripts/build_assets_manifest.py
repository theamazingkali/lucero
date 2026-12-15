#!/usr/bin/env python3
"""Rebuilds hashed PNG filenames and public/assets/manifest.json after adding or updating assets."""
import hashlib
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS_DIR = os.path.join(ROOT, "public", "assets")
MANIFEST_PATH = os.path.join(ASSETS_DIR, "manifest.json")

manifest = {"version": "2.1.0", "assets": {}, "scenes": []}

for category in ("chars", "scenes", "world"):
    cat_dir = os.path.join(ASSETS_DIR, category)
    if not os.path.isdir(cat_dir):
        continue
    for fname in sorted(os.listdir(cat_dir)):
        if not fname.endswith(".png"):
            continue
        full_path = os.path.join(cat_dir, fname)
        with open(full_path, "rb") as f:
            raw = f.read()
        digest = hashlib.sha256(raw).hexdigest()[:8]
        # Strip existing .<8hex>.png or .png to get canonical asset key
        key = re.sub(r"(\.[0-9a-f]{8})?\.png$", "", fname)
        hashed_name = f"{key}.{digest}.png"
        hashed_path = os.path.join(cat_dir, hashed_name)
        if full_path != hashed_path:
            os.replace(full_path, hashed_path)
        manifest["assets"][key] = {
            "url": f"/assets/{category}/{hashed_name}",
            "category": category,
            "hash": digest,
            "bytes": len(raw),
        }
        if category == "scenes" and not key.endswith("_night"):
            manifest["scenes"].append(key)

manifest["scenes"].sort()
with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
    json.dump(manifest, f, separators=(",", ":"))
print(f"Rebuilt manifest.json: {len(manifest['assets'])} assets ({len(manifest['scenes'])} scenes)")
