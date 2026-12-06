import json
from pathlib import Path
import unittest
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


class SeatingArtworkTest(unittest.TestCase):
    def test_chair_foreground_is_only_the_near_backrest_and_armrests(self):
        frames = json.loads((ROOT / "assets/office.json").read_text())["frames"]
        atlas = Image.open(ROOT / "assets/office.png").convert("RGBA")
        f = frames["chair_front"]["frame"]
        front = atlas.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))
        self.assertEqual(front.size, (32, 40))
        self.assertIsNone(front.crop((0, 0, 32, 8)).getbbox())
        self.assertIsNotNone(front.crop((6, 8, 27, 29)).getbbox())
        self.assertIsNone(front.crop((0, 31, 32, 40)).getbbox())

    def test_empty_chair_is_exactly_base_plus_foreground_and_has_no_long_bottom_bar(self):
        frames = json.loads((ROOT / "assets/office.json").read_text())["frames"]
        atlas = Image.open(ROOT / "assets/office.png").convert("RGBA")
        def sprite(name):
            f = frames[name]["frame"]
            return atlas.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))
        base, front, empty = (sprite(name) for name in ("chair_north_base", "chair_front", "chair_north"))
        self.assertEqual(Image.alpha_composite(base, front).tobytes(), empty.tobytes())
        self.assertEqual(base.getpixel((10, 8))[3], 0)
        self.assertGreater(front.getpixel((10, 8))[3], 0)
        for name in ("chair", "chair_north"):
            chair = sprite(name)
            for y in range(chair.height - 6, chair.height):
                opaque = sum(chair.getpixel((x, y))[3] > 200 for x in range(chair.width))
                self.assertLess(opaque, 20, f"{name} still has a long solid base bar")

    def test_seated_directional_frames_are_distinct_from_standing(self):
        sheet = Image.open(ROOT / "assets/characters.png").convert("RGBA")
        self.assertEqual(sheet.size, (768, 2304))
        for variant in range(48):
            for direction in range(4):
                with self.subTest(variant=variant, direction=direction):
                    x, y = direction * 6 * 32, variant * 48
                    standing = sheet.crop((x, y, x + 32, y + 48))
                    seated = sheet.crop((x + 160, y, x + 192, y + 48))
                    self.assertNotEqual(standing.tobytes(), seated.tobytes())
