/* Run with node --test tests/wrapped.test.cjs */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = vm.createContext({});
for (const script of ["js/game-stats.js", "site/wrapped-data.js"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", script), "utf8"), context);
}
const { season } = context.Wrapped;
const result = (name, deck, rank, stats) => ({ name, deck, rank, stats });
const game = (date, players, extra) => ({ date, players, ...extra });

test("filters by game date, orders the season and counts draws without wins", () => {
  const games = [
    game("2026-03-01", [result("Ann", "Blue", 1)], { outcome: "draw" }),
    game("2026-02-01", [result("ann", "RED", 1)]),
    game("2026-01-01", [result("Ann", "Red", 1)]),
    game("2025-12-31", [result("Ann", "Other", 1)], { duration_seconds: 900 }),
  ];
  const year = season(games, "2026");
  assert.equal(year.games, 3);
  assert.equal(year.decks, 2);
  assert.equal(year.players.length, 1);
  const [p] = year.players;
  assert.equal(p.wins, 2);
  assert.equal(p.topTwo, 3);
  assert.equal(p.bestStreak, 2);
  assert.equal(p.first.deck, "Red");
  assert.equal(p.favorites[0].games, 2);
  assert.equal(p.stats, undefined);
  assert.equal(year.seconds, 0);
  assert.equal(games[0].date, "2026-03-01");
  assert.equal(season(games, "2024").players.length, 0);
});

test("shared records and awards only use tracked games, even with partial tracking", () => {
  const year = season([
    game("2026-04-01", [result("A", "X", 1), result("B", "Y", 3)]),
    game("2026-04-02", [
      result("A", "Y", 1, { biggest_hit: 49152, damage_dealt: 49192 }),
      result("B", "X", 3),
    ], { duration_seconds: 120 }),
    game("2025-02-03", [result("B", "Z", 1, { biggest_hit: 60000 })]),
  ], 2026);
  assert.equal(year.tracked, 1);
  assert.equal(year.timed, 1);
  assert.equal(year.seconds, 120);
  const [a, b] = year.players;
  assert.equal(a.games, 2);
  assert.equal(a.stats.games, 1);
  assert.equal(a.stats.awardCount, 2);
  assert.equal(a.moment.id, "biggest-hit");
  assert.equal(b.moment, undefined);
  assert.equal(b.stats, undefined);
  assert.equal(a.favorites.length, 2);
  assert.equal(a.regulars.join(), "B");
  assert.equal(a.shared, 2);
});

test("tied opponents are counted independently of who attends the show", () => {
  const players = [result("A", "X", 1), result("B", "Y", 2), result("C", "Z", 3)];
  const [a] = season([game("2026-12-12", players), game("2026-12-20", players)], 2026).players;
  assert.equal(a.shared, 2);
  assert.equal(a.regulars.join(), "B,C");
});
