import json
from pathlib import Path
import unittest
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


class FurnitureFootprintArtworkTest(unittest.TestCase):
    def test_shared_footprints_match_the_bundled_art_dimensions_and_visible_bases(self):
        profiles = json.loads((ROOT / "internal/geometry/furniture.json").read_text())
        frames = json.loads((ROOT / "assets/office.json").read_text())["frames"]
        atlas = Image.open(ROOT / "assets/office.png").convert("RGBA")
        for kind, profile in profiles.items():
            with self.subTest(kind=kind):
                frame = frames[kind]["frame"]
                self.assertEqual((frame["w"], frame["h"]), (profile["width"], profile["height"]))
                f = profile["footprint"]
                self.assertGreaterEqual(f["x"], 0)
                self.assertGreaterEqual(f["y"], 0)
                self.assertLessEqual(f["x"] + f["w"], frame["w"])
                self.assertLessEqual(f["y"] + f["h"], frame["h"])
                base = atlas.crop((frame["x"] + f["x"], frame["y"] + f["y"],
                                   frame["x"] + f["x"] + f["w"], frame["y"] + f["y"] + f["h"]))
                visible = sum(1 for alpha in base.getchannel("A").tobytes() if alpha)
                self.assertGreater(visible / (f["w"] * f["h"]), 0.5)
