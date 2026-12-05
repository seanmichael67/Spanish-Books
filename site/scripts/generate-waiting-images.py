#!/usr/bin/env python3
"""Generate missing Montessori photos for waiting books via Higgsfield CLI.

Usage:
    python3 site/scripts/generate-waiting-images.py [--only folder:page] [--workers 5] [--model nano_banana_flash]
"""
from __future__ import annotations

import argparse
import io
import json
import os
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
WAITING_PATH = ROOT / "site" / "data" / "books-waiting.json"
PROMPTS_PATH = ROOT / "site" / "data" / "image-prompts.json"


def extract_urls(obj: Any) -> list[str]:
    urls: list[str] = []
    if isinstance(obj, str):
        if obj.startswith("http://") or obj.startswith("https://"):
            urls.append(obj)
    elif isinstance(obj, list):
        for item in obj:
            urls.extend(extract_urls(item))
    elif isinstance(obj, dict):
        for k in ("url", "image_url", "output_url", "urls", "images", "outputs", "results", "result", "data", "artifacts"):
            if k in obj:
                urls.extend(extract_urls(obj[k]))
        if not urls:
            for v in obj.values():
                urls.extend(extract_urls(v))
    return urls


def generate_one(folder: str, page_idx: int, prompt: str, model: str) -> tuple[str, int, str]:
    out_dir = ROOT / "books" / folder / "images"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"page-{page_idx:02d}.webp"
    if out_path.exists() and out_path.stat().st_size > 1000:
        return folder, page_idx, f"skip (exists: {out_path.stat().st_size // 1024} KB)"

    cmd = [
        "higgsfield",
        "generate",
        "create",
        model,
        "--prompt",
        prompt,
        "--aspect_ratio",
        "3:2",
        "--resolution",
        "1k",
        "--wait",
        "--json",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        raise RuntimeError(f"higgsfield failed ({proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}")

    raw = proc.stdout.strip()
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Non-JSON output from higgsfield: {raw[:400]}") from exc

    urls = extract_urls(payload)
    if not urls:
        raise RuntimeError(f"No URL in higgsfield response: {json.dumps(payload)[:400]}")

    pic_url = urls[0]
    data = urllib.request.urlopen(pic_url, timeout=120).read()
    img = Image.open(io.BytesIO(data)).convert("RGB")
    if img.width > 1600:
        img = img.resize((1600, round(img.height * 1600 / img.width)), Image.LANCZOS)
    img.save(out_path, "WEBP", quality=82, method=6)
    return folder, page_idx, f"saved {img.size[0]}x{img.size[1]} ({out_path.stat().st_size // 1024} KB)"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="Optional folder:page filter, e.g. silabas-f:0")
    parser.add_argument("--workers", type=int, default=5)
    parser.add_argument("--model", default="nano_banana_flash")
    args = parser.parse_args()

    waiting = json.loads(WAITING_PATH.read_text(encoding="utf-8"))
    prompts_doc = json.loads(PROMPTS_PATH.read_text(encoding="utf-8"))
    style = prompts_doc.get("style", "")
    book_prompts = prompts_doc.get("books", {})

    jobs: list[tuple[str, int, str]] = []
    for book in waiting:
        folder = book["folder"]
        ps = book_prompts.get(folder, [])
        if not ps:
            print(f"WARN: no prompts for {folder}", file=sys.stderr)
            continue
        for idx, p in enumerate(ps):
            if args.only and args.only != f"{folder}:{idx}":
                continue
            full_prompt = f"{p}. {style}".strip() if style else p
            jobs.append((folder, idx, full_prompt))

    if not jobs:
        print("No matching jobs to run.")
        return 0

    print(f"Running {len(jobs)} image job(s) with model={args.model}, workers={args.workers}...")
    failures = 0
    with ThreadPoolExecutor(max_workers=max(1, min(args.workers, len(jobs)))) as pool:
        futs = {pool.submit(generate_one, f, i, pr, args.model): (f, i) for f, i, pr in jobs}
        for fut in as_completed(futs):
            f, i = futs[fut]
            try:
                folder, idx, status = fut.result()
                print(f"  ✓ {folder}/page-{idx:02d}.webp: {status}")
            except Exception as exc:
                failures += 1
                print(f"  ✗ {f}/page-{i:02d}.webp: {exc}", file=sys.stderr)

    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
