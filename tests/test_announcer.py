"""Run with python -m unittest tests/test_announcer.py.

Which recording a seat is given, taken out of web.py so nothing starts."""
import ast
import re
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace

BASE = Path(__file__).resolve().parent.parent
WANTED = {"known_or_blank", "deck_key", "validate_announcer_sound", "announcer_for", "seat_announcer",
          "renamed_announcers"}


class SeatAnnouncerTest(unittest.TestCase):
    def setUp(self):
        tree = ast.parse((BASE / "web.py").read_text(encoding="utf-8"))
        nodes = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in WANTED]
        profiles = {"Obeka": {"name": "Dani", "announcer_sound": "Danielo_Obeka.mp3"},
                    "Guff": {"name": "Borgo", "announcer_sound": "gone.mp3"}}
        self.players = [{"name": "Dani", "deck": "Obeka", "announcer_sound": "Danielo_Obeka.mp3"},
                        {"name": "Milli", "deck": "Lumra", "announcer_sound": "none"}]
        self.scope = {
            "re": re, "Path": Path, "NO_ANNOUNCER": "none", "state_lock": threading.Lock(),
            "table_state": {"players": self.players},
            "list_announcer_sounds": lambda: [{"file": "Milli_UrDragon.mp3"}, {"file": "Danielo_Obeka.mp3"}],
            "load_roster": lambda: {"decks": {"Obeka": {}, "Guff": {}, "Ur-Dragon": {}}},
            "build_site": SimpleNamespace(deck_profiles=lambda decks: profiles)}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "web.py", "exec"), self.scope)

    def test_own_recording_by_file_name_or_by_preset(self):
        pick = self.scope["seat_announcer"]
        self.assertEqual(pick("milli", "Ur-Dragon"), "Milli_UrDragon.mp3")
        self.assertEqual(pick("Dani", "Obeka"), "Danielo_Obeka.mp3")

    def test_borrowed_deck_never_gets_its_owners_recording(self):
        pick = self.scope["seat_announcer"]
        self.assertEqual(pick("Borgo", "Ur-Dragon"), "")
        self.assertEqual(pick("Borgo", "Obeka"), "")
        self.assertEqual(pick("Borgo", "Guff"), "")
        self.assertEqual(pick("Borgo", "Brand new deck"), "")

    def test_renaming_a_seat_drops_the_recording_of_who_left(self):
        renamed = self.scope["renamed_announcers"]
        self.assertEqual(renamed({0: "Borgo"}), {0: ""})
        self.assertEqual(renamed({0: "dani"}), {})
        self.assertEqual(renamed({1: "Borgo"}), {}, "the silent choice stays")

    def test_choices(self):
        check = self.scope["validate_announcer_sound"]
        self.assertEqual([check(""), check("none"), check("Milli_UrDragon.mp3")], ["", "none", "Milli_UrDragon.mp3"])
        with self.assertRaises(ValueError):
            check("../x.mp3")


if __name__ == "__main__":
    unittest.main()
