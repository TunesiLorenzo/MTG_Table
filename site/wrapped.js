/* /wrapped hosts a group show. wrapped.html opens a personal, shareable story. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const { key, season } = Wrapped;
  const host = document.querySelector("base[data-seats]");
  const seats = host ? JSON.parse(host.dataset.seats).map(key) : [];
  const publicPage = "https://tunesilorenzo.github.io/MTG_Table/wrapped.html";
  const number = n => n.toLocaleString("en-US");
  const count = (n, noun) => number(n) + " " + noun + (n === 1 ? "" : "s");
  const date = value => new Date(value + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const selected = new Set();
  let history, year, portraits, decks, sharing = false;
  let slides = [], index = 0, timer = null;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Draw the same looping line motif on the cover and behind each reveal.
  function orbit(node) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "-102 -102 204 204");
    for (let i = 0; i < 32; i++) {
      const ring = document.createElementNS(svg.namespaceURI, "ellipse");
      ring.setAttribute("rx", "100");
      ring.setAttribute("ry", "44");
      ring.setAttribute("transform", "rotate(" + i * 5.625 + ")");
      svg.append(ring);
    }
    node.append(svg);
  }
  orbit(document.querySelector(".orbit"));

  function photo(name, source, focus) {
    const box = element("span", "photo", name[0].toUpperCase());
    box.setAttribute("aria-hidden", "true");
    if (source) {
      const image = new Image();
      image.alt = "";
      image.onerror = () => image.remove();
      if (focus) image.style.objectPosition = focus;
      image.src = source;
      box.append(image);
    }
    return box;
  }
  const portrait = (p, size = "full") => photo(p.name, portraits.get(p.id)?.portrait?.[size]);

  function updateSelection() {
    for (const button of $("people").children) {
      button.setAttribute("aria-pressed", selected.has(button.dataset.id));
    }
    $("all").textContent = selected.size === year.players.length ? "Clear all" : "Select all";
    $("start").disabled = !selected.size;
    $("start").textContent = selected.size ? "Start Wrapped · " + count(selected.size, "player") + " →" : "Select a player";
  }

  function selectPlayers(ids) {
    selected.clear();
    for (const p of year.players) if (ids.includes(p.id)) selected.add(p.id);
    updateSelection();
  }

  function query(p) {
    return "?" + new URLSearchParams({ year: year.year, player: p.name });
  }

  async function copyLink(p) {
    const url = publicPage + query(p);
    $("url").value = url;
    $("preview").href = "wrapped.html" + query(p);
    $("url").hidden = $("preview").hidden = false;
    try {
      await navigator.clipboard.writeText(url);
      $("message").textContent = "Copied " + p.name + "’s link. It works once this year’s results and Wrapped are published.";
    } catch {
      $("url").select();
      $("message").textContent = "Copy the selected link for " + p.name + ". It works after publishing.";
    }
  }

  function picker() {
    $("heading").textContent = sharing ? "Send a recap" : host ? "Who’s here?" : "Your year";
    $("message").textContent = sharing ? "Tap a name to copy a public link. Absent players come first. Publish Wrapped and the results before sending."
      : host ? "Pick who gets a spotlight. Each player’s full year counts." : "Tap your name to see your MTG Wrapped.";
    $("attendance").hidden = $("start").hidden = !host || sharing;
    $("links").hidden = !host;
    $("links").textContent = sharing ? "← Back to table show" : "Individual links ↗";
    $("url").hidden = $("preview").hidden = true;
    $("people").replaceChildren();
    const list = year.players.slice();
    if (sharing) list.sort((a, b) => Number(selected.has(a.id)) - Number(selected.has(b.id)));
    for (const p of list) {
      const button = element(host ? "button" : "a", "person");
      button.dataset.id = p.id;
      button.append(portrait(p, "thumb"), element("span", "name", p.name));
      if (!host) button.href = query(p);
      else if (sharing) {
        button.classList.add("copy-link");
        button.setAttribute("aria-label", "Copy link for " + p.name);
        button.onclick = () => copyLink(p);
      } else button.onclick = () => {
        if (selected.has(p.id)) selected.delete(p.id);
        else selected.add(p.id);
        updateSelection();
      };
      $("people").append(button);
    }
    $("options").hidden = false;
    if (host && !sharing) updateSelection();
  }

  function chooseYear() {
    year = season(history, $("year").value);
    $("stamp").textContent = year.year;
    $("seated").disabled = !year.players.some(p => seats.includes(p.id));
    selectPlayers(seats);
    picker();
  }
  $("links").onclick = () => { sharing = !sharing; picker(); };
  $("url").onclick = () => $("url").select();
  $("year").onchange = chooseYear;
  $("seated").onclick = () => selectPlayers(seats);
  $("all").onclick = () => selectPlayers(selected.size === year.players.length ? [] : year.players.map(p => p.id));

  function profile(p) {
    const favorite = p.favorites[0];
    const tied = p.favorites.length > 1;
    const decks = p.favorites.length === 2 ? p.favorites.map(d => d.name).join(" & ") : favorite.name;
    return {
      tag: "Player spotlight", title: p.name, player: p, deck: favorite.name,
      line: (tied ? "Joint most played" : "Most played") + " · " + decks + " in " + count(favorite.games, "game")
        + (p.favorites.length === 2 ? " each" : ""),
      facts: [[p.games, "Games"], [p.wins, "Wins"], [Math.round(p.wins / p.games * 100) + "%", "Win rate"]],
      note: count(p.decks.size, "deck") + " played · " + p.topTwo + " top-two " + (p.topTwo === 1 ? "finish" : "finishes"),
    };
  }

  function highlight(p) {
    const m = p.moment, stats = p.stats;
    const tag = p.name + "  /  ";
    if (m) {
      const [value] = m.value.split(" ");
      const amount = value.includes(":") ? value : value.replace(/\d+/, n => number(Number(n)));
      return {
        tag: tag + "Table record", title: amount, player: p,
        line: {
          "biggest-hit": "Damage in a single hit. The biggest of the year.",
          "longest-turn": "The longest turn of the year. Everyone else had time to plan.",
          "most-healing": "Life gained in a single game.",
          "most-kills": "Players eliminated in a single game.",
          "most-damage": "Damage dealt in a single game.",
        }[m.id],
        note: date(m.date) + " " + m.detail + " · " + count(year.tracked, "tracked game") + " at the table",
      };
    }
    if (stats?.awardCount) {
      const { award, count: times } = stats.awards[0];
      return {
        tag: tag + "Your awards", title: award.title, player: p,
        line: award.note + " in " + count(times, "game") + ".",
        note: count(stats.awardCount, "award") + " across " + count(stats.games, "tracked game"),
      };
    }
    if (p.bestStreak > 1) return {
      tag: tag + "On a roll", title: p.bestStreak + " wins", player: p,
      line: "Back to back. Your longest winning streak this year.",
    };
    return {
      tag: tag + "Your opening hand", title: date(p.first.date), deck: p.first.deck, player: p,
      line: "You brought " + p.first.deck + " to your first recorded game of " + year.year + ".",
    };
  }

  function personal(p) {
    const tag = "MTG Wrapped  /  " + year.year;
    const slides = [{
      tag, player: p, title: p.name,
      line: "Your year at the Commander table.",
      note: "Swipe left or tap Next to begin.",
    }, { ...profile(p), tag: "Your season" }];
    if (p.shared > 1 && p.regulars.length <= 3) slides.push({
      tag: "Your regular opponents", title: count(p.shared, "game"),
      group: year.players.filter(other => p.regulars.includes(other.name)),
      line: "You shared the table most often with " + new Intl.ListFormat("en").format(p.regulars) + ".",
      note: p.shared + " of your " + p.games + " games" + (p.regulars.length > 1 ? " with each" : " together"),
    });
    const stats = p.stats;
    if (stats?.turns && stats.playSeconds) slides.push({
      tag: "On the clock", title: GameStats.clock(stats.playSeconds), icon: "clock",
      line: "That’s how much time you spent taking " + count(stats.turns, "turn") + ".",
      note: GameStats.clock(stats.avgTurnSeconds) + " per turn across " + count(stats.games, "tracked game"),
    });
    slides.push(highlight(p));
    if (p.moment && stats?.awardCount) slides.push({
      tag: "Your trophy case", title: count(stats.awardCount, "award"), icon: "trophy",
      line: stats.awards.slice(0, 3).map(a => a.award.title + " ×" + a.count).join(" · "),
      note: "Across " + count(stats.games, "tracked game"),
    });
    slides.push(p.games === 1 ? {
      tag, title: "Run it back?", group: year.players.filter(other => p.opponents.has(other.id)),
      line: "Your opponents were " + new Intl.ListFormat("en").format(p.regulars) + ".",
    } : {
      tag, title: "One more game?", player: p, deck: p.first.deck,
      line: "You started with " + p.first.deck + " on " + date(p.first.date) + ". What’s next?",
      note: p.bestStreak > 1 ? "Your best run this year was " + p.bestStreak + " wins in a row." : "",
    });
    return slides;
  }

  function stories(players) {
    const result = [{
      tag: "MTG Wrapped  /  " + year.year, title: count(year.games, "game"),
      line: count(year.players.length, "player") + " shuffled up with " + count(year.decks, "deck") + ".",
      note: year.timed ? GameStats.clock(year.seconds) + " of play across " + count(year.timed, "timed game") : "",
    }];
    for (const player of players) result.push(profile(player), highlight(player));
    result.push({
      tag: "MTG Wrapped  /  " + year.year, title: "One more game?",
      line: "Thanks for bringing your decks to the table.", group: players,
    });
    return result;
  }

  function showSlide(next) {
    index = next;
    const s = slides[index];
    const slide = element("article", "slide");
    $("stage").dataset.color = index % 4;
    const art = element("div", "art");
    const pattern = element("div", "orbit");
    orbit(pattern);
    art.append(pattern);
    if (s.group) {
      const group = element("div", "group");
      group.append(...s.group.map(p => portrait(p)));
      art.append(group);
    } else if (s.icon) {
      const badge = element("div", "badge");
      badge.innerHTML = GameStats.icon(s.icon);
      art.append(badge);
    } else if (s.player) {
      const deck = s.deck && decks.get(key(s.deck));
      if (deck?.art) {
        art.append(photo(s.deck, deck.art.full, deck.art_focus));
        art.classList.add("with-deck");
      }
      art.append(portrait(s.player));
    } else {
      art.append(element("span", "year-mark", year.year));
    }
    const copy = element("div", "copy");
    copy.append(element("div", "kicker", s.tag), element("h2", s.title.length > 9 ? "long" : "", s.title),
      element("p", "line", s.line));
    if (s.facts) {
      const facts = element("div", "facts");
      for (const [value, label] of s.facts) {
        const fact = element("div", "fact");
        fact.append(element("strong", "", value), element("span", "", label));
        facts.append(fact);
      }
      copy.append(facts);
    }
    if (s.note) copy.append(element("p", "note", s.note));
    slide.append(copy, art);
    $("slides").replaceChildren(slide);
    $("position").textContent = (index + 1) + " / " + slides.length;
    $("progress").style.setProperty("--progress", (index + 1) / slides.length * 100 + "%");
    $("prev").disabled = index === 0;
    const last = index === slides.length - 1;
    $("next").textContent = last ? "Replay ↻" : "Next →";
    $("play").disabled = last;
    autoplay(!last && timer !== null);
    document.querySelector(".frame").scrollTop = 0;
  }

  function autoplay(on) {
    clearTimeout(timer);
    timer = on ? setTimeout(() => showSlide(index + 1), 8000) : null;
    $("play").textContent = on ? "Pause" : "Autoplay";
  }

  function presenting(on, player) {
    $("show").hidden = $("edit").hidden = !on;
    $("setup").hidden = $("back").hidden = on;
    if (on) {
      slides = player ? personal(player) : stories(year.players.filter(p => selected.has(p.id)));
      showSlide(0);
      $("next").focus({ preventScroll: true });
    } else {
      autoplay(false);
      delete $("stage").dataset.color;
      if (host) $("start").focus();
      else {
        window.history.replaceState(null, "", "?year=" + year.year);
        document.title = "MTG Wrapped";
      }
    }
  }
  $("start").onclick = () => presenting(true);
  $("edit").onclick = () => presenting(false);
  $("next").onclick = () => showSlide((index + 1) % slides.length);
  $("prev").onclick = () => showSlide(index - 1);
  $("play").onclick = () => autoplay(timer === null);
  document.addEventListener("keydown", event => {
    if ($("show").hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowRight") $("next").click();
    else if (event.key === "ArrowLeft") $("prev").click();
    else if (event.key === "Escape") presenting(false);
    else return;
    event.preventDefault();
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) autoplay(false); });

  let touch;
  $("slides").addEventListener("touchstart", event => {
    touch = event.touches.length === 1 ? event.touches[0] : null;
  }, { passive: true });
  $("slides").addEventListener("touchend", event => {
    if (!touch || event.touches.length) return;
    const dx = event.changedTouches[0].clientX - touch.clientX;
    const dy = event.changedTouches[0].clientY - touch.clientY;
    touch = null;
    const [along, across] = rotation % 180 ? [dy, dx] : [dx, dy];
    if (Math.abs(along) < 45 || Math.abs(along) < Math.abs(across) * 1.5) return;
    if ((rotation >= 180 ? -along : along) > 0) $("prev").click();
    else if (index < slides.length - 1) $("next").click();
  });

  let rotation = 0;
  if (host) {
    try { rotation = Number(localStorage.getItem("mtg-leaderboard-rotation")) || 0; }
    catch { /* The display still rotates manually if storage is blocked. */ }
  }
  $("rotate").hidden = !host;
  function rotate() {
    $("stage").classList.toggle("sideways", rotation % 180 !== 0);
    $("stage").style.setProperty("--angle", rotation + "deg");
  }
  rotate();
  $("rotate").onclick = () => { rotation = (rotation + 90) % 360; rotate(); };
  $("full").hidden = !document.fullscreenEnabled;
  $("full").onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();

  async function load() {
    const read = async url => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load " + url);
      return response.json();
    };
    const [archive, roster] = await Promise.all([read("game_history.json"), read("roster.json").catch(() => ({}))]);
    const lookup = entries => new Map(Object.entries(entries || {}).map(([name, entry]) => [key(name), entry]));
    portraits = lookup(roster.players);
    decks = lookup(roster.decks);
    history = archive.games;
    const years = [...new Set(history.map(g => g.date.slice(0, 4)))].sort().reverse();
    if (!years.length) {
      $("message").textContent = "Record a game on the leaderboard to unlock MTG Wrapped.";
      return;
    }
    for (const value of years) $("year").add(new Option(value, value));
    $("year").hidden = false;
    const params = new URLSearchParams(location.search);
    const requestedYear = params.get("year");
    if (years.includes(requestedYear)) $("year").value = requestedYear;
    chooseYear();
    if (!host && params.has("player")) {
      const p = year.players.find(p => p.id === key(params.get("player")));
      if (!p || (requestedYear && requestedYear !== year.year)) {
        $("message").textContent = "That recap isn’t available. Choose a year and a player below.";
        return;
      }
      document.title = p.name + " · MTG Wrapped " + year.year;
      presenting(true, p);
    }
  }
  load().catch(() => {
    $("message").textContent = "Couldn’t load the year. Check your connection and refresh.";
  });
})();
