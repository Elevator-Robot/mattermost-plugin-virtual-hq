import json
from pathlib import Path
import unittest

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


class ConnectedWallArtworkTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.atlas = Image.open(ROOT / "assets/office.png").convert("RGBA")
        cls.frames = json.loads((ROOT / "assets/office.json").read_text())["frames"]

    def tile(self, mask):
        f = self.frames[f"wall_{mask}"]["frame"]
        return self.atlas.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))

    def test_continuations_have_no_repeating_crosswise_trim(self):
        vertical, horizontal = self.tile(5), self.tile(10)
        for x in range(32):
            self.assertEqual({vertical.getpixel((x, y)) for y in range(32)},
                             {vertical.getpixel((x, 0))})
        for y in range(32):
            self.assertEqual({horizontal.getpixel((x, y)) for x in range(32)},
                             {horizontal.getpixel((0, y))})

    def test_corner_edges_match_both_attached_wall_runs(self):
        corner, vertical, horizontal = self.tile(6), self.tile(5), self.tile(10)
        for n in range(32):
            self.assertEqual(corner.getpixel((n, 31)), vertical.getpixel((n, 0)))
            self.assertEqual(corner.getpixel((31, n)), horizontal.getpixel((0, n)))

    def test_all_47_connected_shapes_are_opaque(self):
        names = [name for name in self.frames if name.startswith("wall_")]
        self.assertEqual(len(names), 47)
        for name in names:
            with self.subTest(name=name):
                self.assertEqual(self.tile(int(name.split("_")[1])).getchannel("A").getextrema(), (255, 255))


if __name__ == "__main__":
    unittest.main()
