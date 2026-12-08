import json
from pathlib import Path
import unittest
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


class SeatingArtworkTest(unittest.TestCase):
    def test_open_jacket_has_a_solid_back_in_every_animation_variant(self):
        sheet = Image.open(ROOT / "assets/characters.png").convert("RGBA")
        undershirt = (227, 223, 199, 255)
        fabric = (217, 87, 153, 255)
        for hair in range(4):
            for accessory in range(4):
                variant = (4 + hair) * 4 + accessory
                for frame in range(6):
                    bob = 1 if frame in (2, 4) else 0
                    body_y = 8 + bob + (1 if frame == 5 else 0) + 13
                    with self.subTest(hair=hair, accessory=accessory, frame=frame):
                        back_x = (3 * 6 + frame) * 32
                        front_x = frame * 32
                        y = variant * 48 + body_y
                        self.assertEqual(sheet.getpixel((back_x + 16, y + 6)), fabric)
                        self.assertEqual(sheet.getpixel((front_x + 16, y + 6)), undershirt)
                        back = sheet.crop((back_x + 14, y + 3, back_x + 19, y + 10))
                        self.assertNotIn(undershirt, [back.getpixel((x, y)) for y in range(back.height) for x in range(back.width)])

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
