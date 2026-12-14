"""Whose decks a seat picker lists under each player."""
import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_site


class PlayerDecksTests(unittest.TestCase):
    DECKS = {'Jace': {'owner': 'Borgo'}, 'Niv-Mizzet': {}, 'Urza': {'owner': 'borgo'}, 'Dina': {'owner': 'Guest'}}

    def decks(self, player, *wanted):
        return build_site.player_decks(player, list(wanted), self.DECKS)

    def test_a_borrowed_deck_stays_with_its_owner(self):
        self.assertEqual(self.decks('Coach', 'Jace', 'NivMizzet', 'Dina'), ['Niv-Mizzet'])

    def test_owned_decks_are_listed_played_or_not(self):
        self.assertEqual(self.decks('Borgo', 'Urza'), ['Urza', 'Jace'])

    def test_a_deck_with_no_owner_is_anyones_who_plays_it(self):
        self.assertEqual(self.decks('Borgo', 'Niv-Mizzet', 'Niv-Mizzet', 'Gone'), ['Niv-Mizzet', 'Jace', 'Urza'])


if __name__ == '__main__':
    unittest.main()
