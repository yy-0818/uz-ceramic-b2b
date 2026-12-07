"""Local pipeline integration tests: python3 -m unittest discover -s scripts/tests."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile
from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / 'prepare-product-images.py'
spec = importlib.util.spec_from_file_location('prepare_images', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class ProductImagePipelineTests(unittest.TestCase):
    def test_archive_deduplication_variants_and_resume(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            image_path = root / 'sample.png'
            Image.new('RGBA', (3200, 1600), (80, 120, 140, 150)).save(image_path)
            source = root / 'originals.zip'
            with zipfile.ZipFile(source, 'w') as archive:
                archive.write(image_path, '工厂/A12F004-纹理.png')
                archive.write(image_path, 'other/Y12F902.png')
                archive.writestr('broken.jpg', b'not an image')
                archive.writestr('video.mp4', b'video')
            before = hashlib.sha256(source.read_bytes()).hexdigest()
            output = root / 'web'
            command = [sys.executable, str(SCRIPT), str(source), '--output', str(output), '--workers', '2']
            subprocess.run(command, check=True, capture_output=True)
            manifest = json.loads((output / 'product-images.json').read_text())
            self.assertEqual(len(manifest['assets']), 1)
            asset = manifest['assets'][0]
            self.assertEqual(len(asset['sources']), 2)
            self.assertEqual(asset['sources'][0]['candidates'], ['Y12F902'])
            self.assertEqual(len(json.loads((output / 'errors.json').read_text())), 1)
            stamps = {}
            for variant, edge in module.SIZES.items():
                metadata = asset['variants'][variant]
                path = output / metadata['path']
                stamps[path] = path.stat().st_mtime_ns
                self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), metadata['sha256'])
                with Image.open(path) as image:
                    self.assertEqual(image.size, (edge, edge // 2))
                    self.assertEqual(image.mode, 'RGBA')
                    self.assertTrue(image.info['icc_profile'])
            with zipfile.ZipFile(next((output / 'packages').rglob('*.zip'))) as package:
                self.assertEqual(len([n for n in package.namelist() if n.endswith('.webp')]), 3)
                self.assertFalse(any(n.endswith('.png') for n in package.namelist()))
                self.assertIn('product-images.json', package.namelist())
            subprocess.run(command, check=True, capture_output=True)
            self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), before)
            self.assertTrue(all(path.stat().st_mtime_ns == stamp for path, stamp in stamps.items()))
            # A damaged generated object is repaired on the next run.
            missing = next(iter(stamps))
            missing.write_bytes(b'corrupt output')
            subprocess.run(command, check=True, capture_output=True)
            self.assertNotEqual(missing.read_bytes(), b'corrupt output')

    def test_rejects_writing_inside_originals(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = subprocess.run([sys.executable, str(SCRIPT), tmp, '--output', str(Path(tmp) / 'web')], capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(b'outside the originals', result.stderr)

    def test_conflicts_are_marked_across_package_boundaries(self):
        manifest = {"assets": [
            {"id": "one", "sources": [{"candidates": ["A12F004"]}]},
            {"id": "two", "sources": [{"candidates": ["A12F004", "Y12F902"]}]},
        ]}
        module.mark_conflicts(manifest)
        self.assertEqual(manifest["assets"][0]["conflicting_models"], ["A12F004"])
        self.assertEqual(manifest["assets"][1]["conflicting_models"], ["A12F004"])

    def test_candidate_aliases(self):
        self.assertEqual(module.candidates('A12F007=Y12F902=L12F1411-1.jpg'), ['A12F007', 'Y12F902', 'L12F1411'])
        self.assertEqual(module.candidates('010400001369.jpg'), ['010400001369'])

if __name__ == '__main__':
    unittest.main()
