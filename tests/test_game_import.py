"""Importing the phone tracker's games, checked without starting Flask or table hardware."""
import ast
import re
from datetime import datetime
from pathlib import Path
import unittest
from uuid import uuid4


FUNCTIONS = {'import_submissions', 'imported_created_at', 'game_signature', 'plan_game_import',
             'game_from_payload', 'clean_game_text', 'clean_game_stats',
             'deck_names_match', 'renamed_deck_roster', 'deleted_deck_roster', 'deck_game_count',
             'edited_game'}
CONSTANTS = {'IMPORTABLE_STATUSES', 'GAME_STAT_FIELDS', 'GAME_STAT_MAX', 'GAME_ID_PATTERN',
             'GAME_PLAYER_COUNT', 'GAME_NAME_MAX', 'GAME_DECK_MAX', 'ROSTER_COMMANDER_MAX'}


def game(game_id, date='2026-11-09', ranks=(1, 2, 3, 4), decks=('Niv-Mizzet', 'Zndrsplt', 'Jace', 'Raffine'), **extra):
    names = ('Ny', 'Coach', 'Borgo', 'Milli')
    return {'id': game_id, 'date': date, 'outcome': 'win', **extra,
            'players': [{'name': n, 'deck': d, 'rank': r} for n, d, r in zip(names, decks, ranks)]}


def submission(game_id, replaces=None, new_decks=None, **extra):
    source = {'app': 'phone-tracker'}
    if replaces:
        source['replaces'] = replaces
    return {'id': game_id, 'received_at': '2026-11-09T10:00:00.000Z', 'source': source,
            'game': game(game_id, **extra), 'table': {}, 'timeline': [], 'new_decks': new_decks or []}


A, B, C, D = ('a' * 32), ('b' * 32), ('c' * 32), ('d' * 32)


class GameImportTests(unittest.TestCase):
    def setUp(self):
        source = ast.parse(Path('web.py').read_text(encoding='utf-8'))
        nodes = [node for node in source.body if
                 isinstance(node, ast.FunctionDef) and node.name in FUNCTIONS or
                 isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id in CONSTANTS for t in node.targets)]
        self.scope = {'re': re, 'datetime': datetime, 'uuid4': uuid4}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), 'web.py', 'exec'), self.scope)

    def plan(self, submissions, history=(), known=lambda name: False):
        return self.scope['plan_game_import'](submissions, list(history), known)

    def statuses(self, plan):
        return [entry['status'] for entry in plan['entries']]

    def test_reads_inbox_download_list_and_bare_game(self):
        read = self.scope['import_submissions']
        inbox = {'format': 'mtg-table-inbox', 'version': 1, 'submissions': [submission(A), submission(B)]}
        download = {'format': 'mtg-table-game', 'version': 1, **submission(C)}
        self.assertEqual(len(read(inbox)), 2)
        self.assertEqual(len(read(download)), 1)
        self.assertEqual(len(read([inbox, download, game(D)])), 4)
        for junk in ({}, 'text', 3, {'games': 'x'}):
            with self.assertRaises(ValueError):
                read(junk)

    def test_new_game_keeps_its_id_and_time(self):
        entry = self.plan([submission(A, created_at='2026-11-08T23:40:55+01:00')])['entries'][0]
        self.assertEqual(entry['status'], 'new')
        self.assertEqual(entry['game']['id'], A)
        self.assertEqual(datetime.fromisoformat(entry['game']['created_at']),
                         datetime.fromisoformat('2026-11-08T23:40:55+01:00'))

    def test_new_deck_keeps_its_owner(self):
        decks = [{'name': 'Jace', 'commander': 'Jace', 'owner': '  Milli '}, {'name': 'Raffine'}]
        plan = self.plan([submission(A, new_decks=decks)])
        self.assertEqual([deck['owner'] for deck in plan['new_decks']], ['Milli', ''])

    def test_already_imported_is_filtered(self):
        history = [dict(game(A), created_at='2026-11-09T11:00:00+01:00')]
        self.assertEqual(self.statuses(self.plan([submission(A), submission(B, ranks=(2, 1, 3, 4))], history)),
                         ['imported', 'new'])

    def test_correction_in_the_same_file_drops_the_original(self):
        plan = self.plan([submission(A), submission(B, replaces=A, ranks=(2, 1, 3, 4))])
        self.assertEqual(self.statuses(plan), ['superseded', 'new'])

    def test_correction_replaces_a_saved_game(self):
        plan = self.plan([submission(B, replaces=A, ranks=(2, 1, 3, 4))], [game(A)])
        self.assertEqual(self.statuses(plan), ['correction'])
        self.assertEqual(plan['entries'][0]['replaces'], A)

    def test_original_stays_out_after_its_correction_was_imported(self):
        plan = self.plan([submission(A), submission(B, replaces=A, ranks=(2, 1, 3, 4))],
                         [game(B, ranks=(2, 1, 3, 4))])
        self.assertEqual(self.statuses(plan), ['superseded', 'imported'])

    def test_same_result_typed_by_hand_is_flagged(self):
        plan = self.plan([submission(A)], [game(C)])
        self.assertEqual(self.statuses(plan), ['match'])
        self.assertEqual(plan['entries'][0]['match_id'], C)
        # A different deck is a different result.
        plan = self.plan([submission(A, decks=('Urza', 'Zndrsplt', 'Jace', 'Raffine'))], [game(C)])
        self.assertEqual(self.statuses(plan), ['new'])

    def test_invalid_and_repeated_entries(self):
        bad = submission(B)
        bad['game']['players'] = bad['game']['players'][:3]
        no_id = submission(C)
        no_id['game']['id'] = 'not-an-id'
        plan = self.plan([submission(A), bad, no_id, submission(A)])
        self.assertEqual(self.statuses(plan), ['new', 'invalid', 'invalid', 'repeat'])
        self.assertIn('four players', plan['entries'][1]['message'])

    def test_new_decks_only_for_imported_games_and_unknown_decks(self):
        ghave = {'name': 'Ghave', 'commander': 'Ghave, Guru of Spores', 'color_identity': ['W', 'B', 'G']}
        urza = {'name': 'Urza', 'commander': 'Urza, Lord High Artificer', 'color_identity': ['U']}
        decks = ('Ghave', 'Urza', 'Jace', 'Raffine')
        plan = self.plan([submission(A, new_decks=[ghave, urza], decks=decks),
                          submission(B, new_decks=[{'name': 'Skipped'}], ranks=(2, 1, 3, 4))],
                         [game(B, ranks=(2, 1, 3, 4))], known=lambda name: name == 'Urza')
        self.assertEqual([(deck['name'], deck['colors'], deck['game']) for deck in plan['new_decks']],
                         [('Ghave', 'WBG', A)])

    def test_renaming_into_an_existing_deck_merges_roster_and_player_lists(self):
        roster = {
            'decks': {
                'Imported deck': {'commander': 'Ghave', 'colors': 'WBG'},
                'Existing deck': {'commander': 'Muldrotha', 'art': 'Backgrounds/Players/existing.jpg'},
            },
            'players': {
                'Ny': {'decks': ['Imported deck', 'Existing deck']},
                'Coach': {'decks': ['Imported deck']},
            },
        }
        merged = self.scope['renamed_deck_roster'](roster, 'Imported deck', 'Existing deck')
        self.assertTrue(merged)
        self.assertNotIn('Imported deck', roster['decks'])
        # The established deck wins fields it has, while the imported deck
        # still supplies information the established entry did not have.
        self.assertEqual(roster['decks']['Existing deck']['commander'], 'Muldrotha')
        self.assertEqual(roster['decks']['Existing deck']['colors'], 'WBG')
        self.assertEqual(roster['players']['Ny']['decks'], ['Existing deck'])
        self.assertEqual(roster['players']['Coach']['decks'], ['Existing deck'])

    def test_deleting_a_deck_clears_its_entry_and_player_lists(self):
        roster = {
            'decks': {'Spare deck': {'commander': 'Ghave'}, 'Kept deck': {'commander': 'Muldrotha'}},
            'players': {
                'Ny': {'decks': ['spare DECK', 'Kept deck'], 'portrait': 'x.jpg'},
                'Coach': {'decks': ['Spare deck']},
                'Borgo': {'portrait': 'y.jpg'},
            },
        }
        self.assertTrue(self.scope['deleted_deck_roster'](roster, 'Spare deck'))
        self.assertEqual(list(roster['decks']), ['Kept deck'])
        self.assertEqual(roster['players']['Ny'], {'decks': ['Kept deck'], 'portrait': 'x.jpg'})
        self.assertEqual(roster['players']['Coach'], {})
        self.assertEqual(roster['players']['Borgo'], {'portrait': 'y.jpg'})
        self.assertFalse(self.scope['deleted_deck_roster'](roster, 'Spare deck'))

    def test_deck_game_count_matches_names_as_the_statistics_do(self):
        history = [game(A), game(B, decks=('niv-mizzet', 'Urza', 'Jace', 'Raffine'))]
        count = self.scope['deck_game_count']
        self.assertEqual(count(history, 'Niv-Mizzet'), 2)
        self.assertEqual(count(history, 'Urza'), 1)
        self.assertEqual(count(history, 'Ghave'), 0)


    def test_editing_a_game_keeps_its_id_and_record_time(self):
        edit = self.scope['edited_game']
        saved = {**game(A, duration_seconds=2569, starting_life=40), 'created_at': '2026-11-10T23:05:08+01:00'}
        saved['players'][1]['stats'] = {'damage_dealt': 25, 'biggest_hit': 25}
        changes = game(B, date='2026-11-11', ranks=(2, 1, 3, 4), duration_seconds=2600, starting_life=40)
        changes['players'][1]['stats'] = {'damage_dealt': 200, 'biggest_hit': 200, 'eliminated_by': 'Milli'}
        edited = edit(saved, changes)
        self.assertEqual(edited['id'], A)
        self.assertEqual(edited['created_at'], saved['created_at'])
        self.assertTrue(edited['edited_at'])
        self.assertEqual((edited['date'], edited['duration_seconds'], edited['starting_life']), ('2026-11-11', 2600, 40))
        self.assertEqual(edited['players'][1], {'name': 'Coach', 'deck': 'Zndrsplt', 'rank': 1,
                                                'stats': {'damage_dealt': 200, 'biggest_hit': 200, 'eliminated_by': 'Milli'}})
        # Stats left out of the edit are gone, not kept from before.
        self.assertNotIn('stats', edited['players'][0])
        for broken in ({**changes, 'date': '11/11/2026'}, {**changes, 'players': changes['players'][:3]},
                       game(B, ranks=(2, 2, 3, 4))):
            with self.assertRaises(ValueError):
                edit(saved, broken)


if __name__ == '__main__':
    unittest.main()
