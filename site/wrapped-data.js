/* Statistics for one calendar year. Attendance determines whose stories play,
   never which of their games or opponents count. */
(function (root) {
  "use strict";
  const key = name => name.trim().toLowerCase();

  function season(history, year) {
    const games = history.filter(g => g.date.startsWith(year + "-"))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.created_at || "").localeCompare(b.created_at || ""));
    const players = new Map(), decks = new Set();
    const timed = games.filter(g => g.duration_seconds > 0);
    for (const game of games) {
      for (const result of game.players) {
        const id = key(result.name), deck = key(result.deck);
        decks.add(deck);
        if (!players.has(id)) players.set(id, {
          id, name: result.name, games: 0, wins: 0, topTwo: 0, streak: 0, bestStreak: 0,
          first: { date: game.date, deck: result.deck }, decks: new Map(), opponents: new Map(),
        });
        const p = players.get(id);
        for (const other of game.players) {
          const opponent = key(other.name);
          if (opponent !== id) p.opponents.set(opponent, (p.opponents.get(opponent) || 0) + 1);
        }
        if (!p.decks.has(deck)) p.decks.set(deck, { name: result.deck, games: 0, wins: 0 });
        const d = p.decks.get(deck);
        const win = game.outcome !== "draw" && result.rank === 1;
        p.games++;
        d.games++;
        if (win) { p.wins++; d.wins++; }
        if (result.rank <= 2) p.topTwo++;
        p.streak = win ? p.streak + 1 : 0;
        p.bestStreak = Math.max(p.bestStreak, p.streak);
      }
    }

    for (const total of root.GameStats.playerTotals(games)) {
      players.get(key(total.name)).stats = total;
    }
    // Prefer a concrete moment over a career average when someone holds several records.
    const records = root.GameStats.records(games);
    const moments = ["biggest-hit", "longest-turn", "most-healing", "most-kills", "most-damage"];
    for (const p of players.values()) {
      const sorted = [...p.decks.values()].sort((a, b) => b.games - a.games || b.wins - a.wins);
      p.favorites = sorted.filter(d => d.games === sorted[0].games);
      p.shared = Math.max(0, ...p.opponents.values());
      p.regulars = [...p.opponents].filter(([, n]) => n === p.shared).map(([id]) => players.get(id).name);
      p.moment = moments.map(id => records.find(r => r.id === id && r.holders.some(n => key(n) === p.id)))
        .find(Boolean);
    }
    return {
      year, games: games.length, decks: decks.size,
      timed: timed.length, seconds: timed.reduce((sum, g) => sum + g.duration_seconds, 0),
      tracked: games.filter(g => g.players.some(p => p.stats)).length,
      players: [...players.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  root.Wrapped = { season, key };
})(typeof window !== "undefined" ? window : this);
