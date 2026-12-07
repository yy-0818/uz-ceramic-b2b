#!/usr/bin/env python3
"""Generate resumable, colour-managed web assets from a local ZIP or directory.

Requires Pillow (pip install -r scripts/requirements-images.txt).
ImageMagick is optional for formats Pillow cannot decode (e.g. PSB).
Originals are read only. No network requests are made.
"""
import argparse
import csv
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tempfile
import zipfile

from PIL import Image, ImageCms, ImageOps, __version__ as pillow_version

SIZES = {"list": 640, "detail": 1600, "zoom": 2560}
EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".psd", ".psb"}
MAX_FILE_BYTES = 5 * 1024 * 1024
CONFIG = {"version": 1, "sizes": SIZES, "quality": 90, "method": 4, "colour": "sRGB", "pillow": pillow_version}
Image.MAX_IMAGE_PIXELS = None  # Large print originals are decoded at reduced JPEG resolution below.


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def decoded_name(value):
    try:
        return value.encode("cp437").decode("gb18030")
    except UnicodeError:
        return value


def candidates(name):
    stem = PurePosixPath(name).stem.upper()
    found = re.findall(r"(?<![A-Z0-9])[A-Z]{1,8}\d{2,3}[A-Z]\d{3,8}[A-Z]?(?!\d)", stem)
    numeric = re.match(r"^(\d{8,})(?:\D|$)", stem)
    return list(dict.fromkeys(([numeric.group(1)] if numeric else []) + found))


def atomic_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def display_image(source, work):
    """Bound memory for billion-pixel JPEGs; preserve ICC until conversion."""
    try:
        with Image.open(source) as original:
            dimensions = list(original.size)
            mode = original.mode
            if original.width * original.height > 2_000_000_000:
                raise ValueError("Source exceeds 2 billion pixels")
            original.draft(original.mode, (2560, 2560))
            if original.width * original.height > 100_000_000:
                raise ValueError("Decoder needs ImageMagick for this large image")
            profile = original.info.get("icc_profile")
            if original.mode == "CMYK" and not profile:
                raise ValueError("CMYK image has no ICC profile; manual colour review required")
            image = ImageOps.exif_transpose(original)
            if profile:
                # Keep alpha outside the colour conversion, if present.
                alpha = image.getchannel("A") if image.mode == "RGBA" else None
                colour = image.convert("RGB") if alpha is not None else image
                image = ImageCms.profileToProfile(
                    colour, ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                    ImageCms.createProfile("sRGB"), outputMode="RGB",
                )
                if alpha is not None:
                    image.putalpha(alpha)
            else:
                image = image.convert("RGBA" if "transparency" in image.info or image.mode == "RGBA" else "RGB")
            image.thumbnail((2560, 2560), Image.Resampling.LANCZOS)
            return image.copy(), dimensions, mode
    except (ImageCms.PyCMSError, ValueError) as error:
        # Never silently guess a missing/broken colour profile.
        if "ICC" in str(error) or isinstance(error, ImageCms.PyCMSError):
            raise
        pillow_error = error
    except (OSError, NotImplementedError) as error:
        pillow_error = error
    magick = shutil.which("magick")
    if not magick:
        raise RuntimeError(f"{pillow_error}; install ImageMagick for this format")
    profile_path = work / "srgb.icc"
    profile_path.write_bytes(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    target = work / "converted.png"
    subprocess.run([
        magick, "-limit", "memory", "256MiB", "-limit", "map", "512MiB", "-limit", "disk", "8GiB",
        "-define", "jpeg:size=2560x2560", f"{source}[0]", "-auto-orient", "-profile", str(profile_path),
        "-thumbnail", "2560x2560>", "-strip", str(target),
    ], check=True, capture_output=True, timeout=180, env={**os.environ, "MAGICK_TEMPORARY_PATH": str(work)})
    with Image.open(target) as converted:
        return converted.convert("RGBA" if converted.mode == "RGBA" else "RGB"), None, "converted"


def generate(source, root, work):
    image, dimensions, mode = display_image(source, work)
    profile = (root / "srgb.icc").read_bytes()
    variants = {}
    for variant, edge in SIZES.items():
        output = work / f"{variant}.webp"
        resized = image.copy()
        resized.thumbnail((edge, edge), Image.Resampling.LANCZOS)
        resized.save(output, "WEBP", quality=90, method=4, icc_profile=profile)
        if output.stat().st_size > MAX_FILE_BYTES:
            raise ValueError(f"{variant} exceeds the 5 MiB upload limit")
        variants[variant] = {"sha256": digest(output), "bytes": output.stat().st_size,
                             "width": resized.width, "height": resized.height}
    asset_id = hashlib.sha256("".join(variants[k]["sha256"] for k in SIZES).encode()).hexdigest()
    directory = root / "assets" / "v1" / asset_id
    directory.mkdir(parents=True, exist_ok=True)
    for variant, metadata in variants.items():
        output = directory / f"{variant}.webp"
        shutil.copyfile(work / f"{variant}.webp", output)
        metadata["path"] = output.relative_to(root).as_posix()
    return {"id": asset_id, "variants": variants, "source_dimensions": dimensions, "source_mode": mode}


def valid_cached(asset, root):
    try:
        return all((root / v["path"]).is_file() and digest(root / v["path"]) == v["sha256"]
                   for v in asset["variants"].values())
    except (KeyError, OSError):
        return False


def mark_conflicts(manifest):
    owners = {}
    for asset in manifest["assets"]:
        for source in asset["sources"]:
            for model in source["candidates"]:
                owners.setdefault(model, set()).add(asset["id"])
    for asset in manifest["assets"]:
        asset["conflicting_models"] = sorted({model for source in asset["sources"]
            for model in source["candidates"] if len(owners[model]) > 1})


def package(root, manifest):
    mark_conflicts(manifest)
    fingerprint = hashlib.sha256(json.dumps(manifest, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]
    packages = root / "packages" / fingerprint
    packages.mkdir(parents=True, exist_ok=True)
    current_paths = []
    batches = []
    current, size = [], 0
    for asset in manifest["assets"]:
        amount = sum(v["bytes"] for v in asset["variants"].values())
        if current and (len(current) >= 60 or size + amount > 160 * 1024 * 1024):
            batches.append(current)
            current, size = [], 0
        current.append(asset)
        size += amount
    if current:
        batches.append(current)
    for number, assets in enumerate(batches, 1):
        # Content-named packages avoid confusing old/new batches after an incremental run.
        batch = {"version": 1, "assets": assets}
        payload = json.dumps(batch, ensure_ascii=False, indent=2).encode()
        fingerprint = hashlib.sha256(payload).hexdigest()[:12]
        path = packages / f"products-{number:03}-{fingerprint}.zip"
        current_paths.append(path.name)
        legacy = root / "packages" / path.name
        if not path.exists() and legacy.is_file():
            os.link(legacy, path)  # Reuse an earlier generated package without duplicating disk space.
        if not path.exists():
            temporary = path.with_suffix(".tmp")
            with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_STORED) as z:
                z.writestr("product-images.json", payload)
                for asset in assets:
                    for v in asset["variants"].values():
                        z.write(root / v["path"], v["path"])
            temporary.replace(path)
    atomic_json(root / "packages" / "current.json", {
        "directory": packages.relative_to(root).as_posix(), "files": current_paths,
        "assets": len(manifest["assets"]),
    })
    print(f"PACKAGES: {len(batches)} current batches in {packages}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Local ZIP or original-image directory")
    parser.add_argument("--output", type=Path, default=Path("docs/product-images"))
    parser.add_argument("--limit", type=int, help="Process the first N eligible originals (smoke test)")
    parser.add_argument("--workers", type=int, default=2, choices=range(1, 5))
    args = parser.parse_args()
    source, root = args.source.resolve(), args.output.resolve()
    if not source.exists():
        parser.error("Source does not exist")
    if source.is_dir() and (source == root or source in root.parents):
        parser.error("Output must be outside the originals directory")
    root.mkdir(parents=True, exist_ok=True)
    state_path = root / "processing-state.json"
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    if state and (state.get("source") != str(source) or state.get("config") != CONFIG):
        parser.error("Output belongs to another source/config; choose a new output directory")
    state.update({"source": str(source), "config": CONFIG})
    if not (root / "srgb.icc").exists():
        (root / "srgb.icc").write_bytes(ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    cache = state.setdefault("completed", {})
    archive = zipfile.ZipFile(source) if source.is_file() else None
    try:
        entries = [(decoded_name(i.filename), i) for i in archive.infolist() if not i.is_dir()] if archive else [
            (p.relative_to(source).as_posix(), p) for p in sorted(source.rglob("*")) if p.is_file()]
        entries = [(n, e) for n, e in entries if PurePosixPath(n).suffix.lower() in EXTENSIONS
                   and "__MACOSX" not in PurePosixPath(n).parts and not PurePosixPath(n).name.startswith("._")]
        if args.limit:
            entries = entries[:args.limit]
        assets, records, failures, by_source = {}, [], [], {}
        for previous in cache.values():
            if previous.get("asset"):
                by_source[previous["source_sha256"]] = previous["asset"]
        def process(name, entry):
            identity = f"{entry.CRC}:{entry.file_size}:{entry.header_offset}" if archive else f"{entry.stat().st_size}:{entry.stat().st_mtime_ns}"
            previous = cache.get(name)
            if previous and previous["identity"] == identity and valid_cached(previous["asset"], root):
                return previous
            with tempfile.TemporaryDirectory(prefix="product-image-") as temp:
                work = Path(temp)
                original = work / ("original" + PurePosixPath(name).suffix.lower())
                if archive:
                    with archive.open(entry) as src, original.open("wb") as dst:
                        shutil.copyfileobj(src, dst, 1024 * 1024)
                else:
                    shutil.copyfile(entry, original)
                sha = digest(original)
                asset = by_source.get(sha)
                if not asset or not valid_cached(asset, root):
                    asset = generate(original, root, work)
                by_source[sha] = asset
                return {"identity": identity, "source_sha256": sha, "asset": asset}

        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = {pool.submit(process, name, entry): name for name, entry in entries}
            for index, future in enumerate(as_completed(futures), 1):
                name = futures[future]
                try:
                    result = future.result()
                    cache[name] = result
                    atomic_json(state_path, state)
                    asset = result["asset"]
                    record = {"path": name, "sha256": result["source_sha256"], "candidates": candidates(name)}
                    if asset["id"] not in assets:
                        assets[asset["id"]] = {**asset, "sources": []}
                    assets[asset["id"]]["sources"].append(record)
                    records.append({"source": name, "source_sha256": record["sha256"], "asset_id": asset["id"],
                                    "candidates": ",".join(record["candidates"]), "confirmed_models": ""})
                    print(f"[{index}/{len(entries)}] OK {name}", flush=True)
                except Exception as error:
                    message = str(error)
                    if isinstance(error, subprocess.CalledProcessError):
                        message = error.stderr.decode("utf-8", errors="replace") if error.stderr else message
                    failures.append({"source": name, "error": message[:1200]})
                    state["failures"] = failures
                    atomic_json(state_path, state)
                    print(f"[{index}/{len(entries)}] ERROR {name}: {message[:240]}", flush=True)
        for asset in assets.values():
            asset["sources"].sort(key=lambda item: item["path"])
        records.sort(key=lambda item: item["source"])
        manifest = {"version": 1, "assets": sorted(assets.values(), key=lambda item: item["id"])}
        mark_conflicts(manifest)
        atomic_json(root / "product-images.json", manifest)
        atomic_json(root / "errors.json", failures)
        with (root / "matching.csv").open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.DictWriter(f, fieldnames=["source", "source_sha256", "asset_id", "candidates", "confirmed_models"])
            writer.writeheader()
            writer.writerows(records)
        package(root, manifest)
        print(json.dumps({"originals_processed": len(records), "unique_assets": len(assets), "errors": len(failures),
                          "web_bytes": sum(v["bytes"] for a in assets.values() for v in a["variants"].values()),
                          "output": str(root)}, ensure_ascii=False), flush=True)
    finally:
        if archive:
            archive.close()


if __name__ == "__main__":
    main()
