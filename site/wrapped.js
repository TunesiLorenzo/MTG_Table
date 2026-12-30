/* /wrapped hosts a group show. wrapped.html opens a personal, shareable story. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const { key, season } = Wrapped;
  const host = document.querySelector("base[data-seats]");
  const seats = host ? JSON.parse(host.dataset.seats).map(key) : [];
  const publicPage = "https://tunesilorenzo.github.io/MTG_Table/wrapped.html";
  const number = n => n.toLocaleString("it-IT");
  const count = (n, one, many) => number(n) + " " + (n === 1 ? one : many);
  const date = value => new Date(value + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long" });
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
    $("all").textContent = selected.size === year.players.length ? "Nessuno" : "Tutti";
    $("start").disabled = !selected.size;
    $("start").textContent = selected.size ? "Avvia Wrapped · " + count(selected.size, "giocatore", "giocatori") + " →" : "Scegli un giocatore";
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
      $("message").textContent = "Link di " + p.name + " copiato. Mostra gli ultimi risultati pubblicati.";
    } catch {
      $("url").select();
      $("message").textContent = "Copia il link selezionato per " + p.name + ".";
    }
  }

  function picker() {
    $("heading").textContent = sharing ? "Invia il link" : host ? "Chi c’è?" : "Il tuo anno";
    $("message").textContent = sharing ? "Tocca un nome per copiare il link pubblico. Gli assenti sono in cima."
      : host ? "Scegli i presenti. La sala d’onore include tutti i giocatori dell’anno." : "Tocca il tuo nome per scoprire il tuo MTG Wrapped.";
    $("attendance").hidden = $("start").hidden = !host || sharing;
    $("links").hidden = !host;
    $("links").textContent = sharing ? "← Torna al tavolo" : "Link personali ↗";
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
        button.setAttribute("aria-label", "Copia il link di " + p.name);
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

  const awards = {
    longest: ["Il pensatore", "Turno medio più lungo"],
    hitter: ["Mano pesante", "Più danni inflitti"],
    healer: ["Guaritore", "Più punti vita guadagnati"],
    executioner: ["Il boia", "Più avversari eliminati"],
    punch: ["Colpo da KO", "Colpo singolo più potente"],
    general: ["Il generale", "Più danni da comandante"],
    speed: ["Fulmine", "Turno medio più breve"],
    closecall: ["Per un soffio", "In piedi dopo aver toccato il minimo di punti vita"],
    plague: ["Untore", "Più segnalini veleno assegnati"],
    bag: ["Il bersaglio", "Più danni subiti"],
  };
  const names = values => new Intl.ListFormat("it").format(values);
  const games = n => count(n, "partita", "partite");
  const tracked = n => count(n, "partita con statistiche", "partite con statistiche");
  const prizes = n => count(n, "premio", "premi");

  function profile(p) {
    const favorite = p.favorites[0];
    const tied = p.favorites.length > 1;
    const decks = p.favorites.length === 2 ? names(p.favorites.map(d => d.name)) : favorite.name;
    return {
      tag: "Sotto i riflettori", title: p.name, player: p, deck: favorite.name, sound: "magia",
      line: (tied ? "A pari merito" : "Mazzo preferito") + " · " + decks + " in " + games(favorite.games)
        + (p.favorites.length === 2 ? " ciascuno" : ""),
      facts: [[p.games, "Partite"], [p.wins, "Vittorie"], [Math.round(p.wins / p.games * 100) + "%", "% vittorie"]],
      note: count(p.decks.size, "mazzo", "mazzi") + " · " + count(p.topTwo, "volta", "volte") + " nei primi due",
    };
  }

  function deckStories(p) {
    return [...p.decks.values()]
      .sort((a, b) => b.games - a.games || b.wins - a.wins || a.name.localeCompare(b.name, "it"))
      .map(d => ({
        tag: p.name + "  /  Mazzi giocati", title: d.name, player: p, deck: d.name,
        deckReveal: true, wins: d.wins, sound: d.wins ? "premio" : "carta",
        line: games(d.games) + " al tavolo con questo mazzo.",
        note: count(d.wins, "vittoria", "vittorie"),
      }));
  }

  function deckPodium(p) {
    return { podium: { title: "Il tuo podio dei mazzi", tag: p.name + " / Sala d’onore", entries: [...p.decks.values()], kind: "deck" }, sound: "premio" };
  }

  function playerPodium() {
    return { podium: { title: "I planeswalker dell’anno", tag: "Classifica globale / " + year.year, entries: year.players, kind: "player" }, sound: "premio" };
  }

  function highlight(p) {
    const m = p.moment, stats = p.stats;
    const tag = p.name + "  /  ";
    if (m) {
      const amount = m.id === "longest-turn" ? GameStats.clock(m.amount) :
        (m.id === "most-healing" ? "+" : "") + number(m.amount);
      return {
        tag: tag + "Primato del tavolo", title: amount, player: p, sound: "premio",
        line: {
          "biggest-hit": "Danni in un colpo solo. Il più potente dell’anno.",
          "longest-turn": "Il turno più lungo dell’anno. Gli altri hanno avuto tempo per pensarci.",
          "most-healing": "Punti vita guadagnati in una sola partita.",
          "most-kills": "Avversari eliminati in una sola partita.",
          "most-damage": "Danni inflitti in una sola partita.",
        }[m.id],
        note: date(m.date) + " con " + m.deck + " · " + tracked(year.tracked),
      };
    }
    if (stats?.awardCount) {
      const { award, count: times } = stats.awards[0];
      const [title, detail] = awards[award.id];
      return {
        tag: tag + "I tuoi premi", title, player: p, sound: "premio",
        line: detail + " in " + games(times) + ".",
        note: prizes(stats.awardCount) + " in " + tracked(stats.games),
      };
    }
    if (p.bestStreak > 1) return {
      tag: tag + "Inarrestabile", title: p.bestStreak + " vittorie", player: p, sound: "premio",
      line: "Una dopo l’altra. La tua serie migliore dell’anno.",
    };
    return {
      tag: tag + "Mano iniziale", title: date(p.first.date), deck: p.first.deck, player: p,
      line: "Hai iniziato il " + year.year + " con " + p.first.deck + ".",
    };
  }

  function battle(p) {
    const s = p.stats;
    if (!s || !(s.damageDealt || s.lifeGained || s.eliminations)) return null;
    return {
      tag: p.name + "  /  In battaglia", title: number(s.damageDealt), icon: "sword",
      line: "Danni inflitti in " + tracked(s.games) + ".",
      facts: [[s.biggestHit, "Colpo massimo"], [s.lifeGained, "Vite guadagnate"], [s.eliminations, "Eliminazioni"]],
      note: s.commanderDealt ? "Di cui " + number(s.commanderDealt) + " danni da comandante." : "",
    };
  }

  function personal(p) {
    const tag = "MTG Wrapped  /  " + year.year;
    const slides = [{
      tag, player: p, title: p.name,
      line: "Il tuo anno al tavolo di Commander.",
      note: "Scorri verso sinistra o tocca Avanti per iniziare.",
    }, { ...profile(p), tag: "La tua stagione" }];
    slides.push(...deckStories(p));
    if (p.shared > 1 && p.regulars.length <= 3) slides.push({
      tag: "Avversari abituali", title: games(p.shared),
      group: year.players.filter(other => p.regulars.includes(other.name)),
      line: "Hai giocato più spesso con " + names(p.regulars) + ".",
      note: p.shared + " partite su " + p.games + (p.regulars.length > 1 ? " con ciascuno" : " insieme"),
    });
    const stats = p.stats;
    if (stats?.turns && stats.playSeconds) slides.push({
      tag: "Il tempo vola", title: GameStats.clock(stats.playSeconds), icon: "clock",
      line: "È il tempo che hai trascorso giocando " + count(stats.turns, "turno", "turni") + ".",
      note: GameStats.clock(stats.avgTurnSeconds) + " a turno in " + tracked(stats.games),
    });
    slides.push(battle(p), highlight(p));
    if (p.moment && stats?.awardCount) slides.push({
      tag: "La tua bacheca", title: prizes(stats.awardCount), icon: "trophy", sound: "magia",
      line: stats.awards.slice(0, 3).map(a => awards[a.award.id][0] + " ×" + a.count).join(" · "),
      note: "Su " + tracked(stats.games),
    });
    slides.push(p.games === 1 ? {
      tag, title: "Rivincita?", group: year.players.filter(other => p.opponents.has(other.id)),
      line: "Al tavolo con te c’erano " + names(p.regulars) + ".",
    } : {
      tag, title: "Ancora una?", player: p, deck: p.first.deck,
      line: "Il " + date(p.first.date) + " hai esordito con " + p.first.deck + ". Quale sarà il prossimo mazzo?",
      note: p.bestStreak > 1 ? "La tua serie migliore è di " + p.bestStreak + " vittorie consecutive." : "",
    });
    slides.push(deckPodium(p));
    return slides.filter(Boolean);
  }

  function stories(players) {
    const result = [{
      tag: "MTG Wrapped  /  " + year.year, title: games(year.games), sound: "magia",
      line: count(year.players.length, "giocatore", "giocatori") + " e " + count(year.decks, "mazzo", "mazzi") + " al tavolo.",
      note: year.timed ? GameStats.clock(year.seconds) + " di gioco in " + count(year.timed, "partita cronometrata", "partite cronometrate") : "",
    }];
    for (const player of players) result.push(profile(player), ...deckStories(player), battle(player), highlight(player), deckPodium(player));
    result.push({
      tag: "MTG Wrapped  /  " + year.year, title: "Ancora una?",
      line: "Grazie per tutte le partite di quest’anno. Ora tocca ai campioni!", group: players,
      note: year.draws ? count(year.draws, "pareggio", "pareggi") + " in " + games(year.games) : "",
    });
    return result.filter(Boolean);
  }

  function hallPage(page) {
    const slide = element("article", "honours");
    const intro = element("div", "hall-intro");
    const icon = element("span", "medal");
    icon.innerHTML = GameStats.icon("trophy");
    const basis = page.tracked ? tracked(year.tracked) : games(year.games)
      + (page.mixed && year.tracked ? " · " + year.tracked + " con statistiche" : "");
    intro.append(icon, element("div", "kicker", "Sala d’onore  /  " + year.year),
      element("h2", "", page.title), element("p", "note", "Tutto il tavolo · " + basis));
    const list = element("div", "honour-list");
    for (const entry of page.entries) {
      const row = element("div", "honour");
      const faces = element("div", "faces");
      faces.append(...entry.winners.slice(0, 3).map(p => portrait(p, "thumb")));
      const info = element("div", "winners");
      const label = element("span", "");
      label.innerHTML = GameStats.icon(entry.icon);
      label.append(entry.label);
      info.append(label, element("strong", "", names(entry.winners.map(p => p.name))));
      const score = element("b", "", entry.clock ? GameStats.clock(entry.value) : number(entry.value));
      row.append(faces, info, score);
      list.append(row);
    }
    slide.append(intro, list);
    return slide;
  }

  function podiumPage(podium) {
    const slide = element("article", "podium-page");
    slide.append(element("div", "kicker", podium.tag), element("h2", "", podium.title),
      element("p", "podium-caption", "Classifica per vittorie · Stesso posto a pari merito"));
    const sorted = podium.entries.slice().sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name, "it"));
    const scores = [...new Set(sorted.map(entry => entry.wins))].slice(0, 3);
    const grid = element("div", "podium-grid");
    scores.forEach((score, i) => {
      const step = element("div", "podium-step rank-" + (i + 1));
      step.append(element("div", "podium-rank", (i + 1) + "°"));
      for (const entry of sorted.filter(item => item.wins === score)) {
        const card = element("div", "podium-entry");
        const art = podium.kind === "deck" ? decks.get(key(entry.name))?.art : null;
        card.append(podium.kind === "deck" ? photo(entry.name, art?.thumb || art?.full, decks.get(key(entry.name))?.art_focus) : portrait(entry, "thumb"),
          element("strong", "", entry.name));
        step.append(card);
      }
      step.append(element("span", "podium-score", count(score, "vittoria", "vittorie")));
      grid.append(step);
    });
    slide.append(grid);
    return slide;
  }

  function celebrate(slide) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const burst = element("div", "burst");
    burst.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 36; i++) {
      const piece = element("i", "");
      piece.style.left = Math.random() * 100 + "%";
      piece.style.animationDelay = Math.random() * .65 + "s";
      piece.style.setProperty("--drift", (Math.random() - .5) * 32 + "cqw");
      burst.append(piece);
    }
    slide.append(burst);
    setTimeout(() => burst.remove(), 3000);
  }

  function deckAward(wins) {
    const award = element("div", wins ? "victory-medal" : "wooden-cup");
    award.setAttribute("role", "img");
    award.setAttribute("aria-label", wins ? "Medaglia d’oro" : "Coppa di legno");
    award.innerHTML = wins
      ? `<svg viewBox="0 0 64 72" aria-hidden="true" stroke="#291935" stroke-width="2.5" stroke-linejoin="round">
           <path fill="#ff6556" d="M7 3h16l14 26-14 7z"/>
           <path fill="#a38bff" d="M57 3H41L27 29l14 7z"/>
           <circle cx="32" cy="45" r="24" fill="#ffce39"/>
           <circle cx="32" cy="45" r="19" fill="#ffe989" stroke="#ce811b"/>
           <path fill="#ffb721" d="m32 30 4.5 9.5 10.5 1.4-7.6 7.3 1.8 10.4L32 53.7l-9.2 4.9 1.8-10.4-7.6-7.3 10.5-1.4z"/>
         </svg>`
      : `<svg viewBox="0 0 64 64" aria-hidden="true" stroke="#40230f" stroke-width="3" stroke-linejoin="round">
           <path fill="#c5864d" d="M15 10H3q0 22 17 22v-6Q10 26 10 16h6zm34 0h12q0 22-17 22v-6q10 0 10-10h-6z"/>
           <path fill="#df9f60" d="M13 6h38q0 30-15 33v10h9l5 9H14l5-9h9V39Q13 36 13 6Z"/>
           <path fill="none" stroke="#9c5e33" d="M22 8q0 21 7 28M42 8q0 21-7 28M32 8v28"/>
           <path fill="#f3c88a" d="M12 5h40v7H12zm2 48h36v7H14z"/>
         </svg>`;
    if (!wins) award.append(element("span", "", "COPPA DI LEGNO"));
    return award;
  }

  function storyPage(s) {
    const slide = element("article", "slide");
    const art = element("div", "art");
    if (s.deckReveal) slide.classList.add("deck-reveal");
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
      if (s.deckReveal) art.append(deckAward(s.wins));
      art.append(portrait(s.player));
    } else {
      art.append(element("span", "year-mark", year.year));
    }
    const copy = element("div", "copy");
    const longTitle = s.title.length > (s.deckReveal ? 7 : 9);
    copy.append(element("div", "kicker", s.tag), element("h2", longTitle ? "long" : "", s.title),
      element("p", "line", s.line));
    if (s.facts) {
      const facts = element("div", "facts");
      for (const [value, label] of s.facts) {
        const fact = element("div", "fact");
        fact.append(element("strong", "", number(value)), element("span", "", label));
        facts.append(fact);
      }
      copy.append(facts);
    }
    if (s.note) copy.append(element("p", "note", s.note));
    slide.append(copy, art);
    return slide;
  }

  function showSlide(next) {
    index = next;
    const s = slides[index];
    $("stage").dataset.color = s.hall || s.podium ? "gold" : index % 4;
    const slide = s.hall ? hallPage(s.hall) : s.podium ? podiumPage(s.podium) : storyPage(s);
    $("slides").replaceChildren(slide);
    const deck = s.deckReveal && decks.get(key(s.deck));
    WrappedAudio.cue(s.sound || "carta", s.wins === 0 ? null : deck?.sound, deck?.volume);
    if (s.sound === "premio") celebrate(slide);
    $("position").textContent = (index + 1) + " / " + slides.length;
    $("progress").style.setProperty("--progress", (index + 1) / slides.length * 100 + "%");
    $("prev").disabled = index === 0;
    const last = index === slides.length - 1;
    $("next").textContent = last ? "Rivedi ↻" : "Avanti →";
    $("play").disabled = last;
    autoplay(!last && timer !== null);
    document.querySelector(".frame").scrollTop = 0;
  }

  function autoplay(on) {
    clearTimeout(timer);
    timer = on ? setTimeout(() => showSlide(index + 1), 8000) : null;
    $("play").textContent = on ? "Pausa" : "Automatico";
  }

  function presenting(on, player) {
    $("show").hidden = $("edit").hidden = !on;
    $("setup").hidden = $("back").hidden = on;
    if (on) {
      slides = player ? personal(player) : stories(year.players.filter(p => selected.has(p.id)));
      slides.push(...year.hall.map(hall => ({ hall, sound: "premio" })), playerPodium());
      $("hall").hidden = !year.hall.length;
      WrappedAudio.start(!player);
      showSlide(0);
      $("next").focus({ preventScroll: true });
    } else {
      autoplay(false);
      $("hall").hidden = true;
      WrappedAudio.close();
      delete $("stage").dataset.color;
      if (host) $("start").focus();
      else {
        window.history.replaceState(null, "", "?year=" + year.year);
        document.title = "MTG Wrapped";
      }
    }
  }
  $("hall").innerHTML = GameStats.icon("trophy");
  for (const id of ["next", "prev", "play", "hall"]) {
    $(id).addEventListener("click", WrappedAudio.unlock);
  }
  $("hall").onclick = () => showSlide(slides.length - year.hall.length - 1);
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
      $("message").textContent = "Registra una partita per sbloccare MTG Wrapped.";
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
        $("message").textContent = "Questo riepilogo non è disponibile. Scegli un anno e un giocatore.";
        return;
      }
      document.title = p.name + " · MTG Wrapped " + year.year;
      presenting(true, p);
    }
  }
  load().catch(() => {
    $("message").textContent = "Impossibile caricare le partite. Controlla la connessione e riprova.";
  });
})();
