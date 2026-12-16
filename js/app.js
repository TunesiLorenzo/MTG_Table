/* ==========================================================================
   MTG Commander Table — core state and interaction.

   Seats are laid out clockwise from the top-left quadrant. Each seat carries
   its own rotation so a screen lying flat in the middle of the table can be
   read from any chair.
   ========================================================================== */

(function () {
  'use strict';

  var STORAGE_KEY = 'mtg-table-state-v1';
  /* Set by build_site.py on the GitHub Pages copy (/tracker/): no table
     server behind the page, so no lights, no server controls, and nothing to
     ask it. Results go to the Drive inbox or a file instead. */
  var STATIC_SITE = window.MTG_TABLE_STATIC === true;
  /* The phone tracker's pictures are the published copies in the site's
     img/ (from tracker/catalog.json); a new deck's come from Scryfall. */
  var SCRYFALL_IMAGE = /^https:\/\/cards\.scryfall\.io\//;
  var START_CHOICES = [20, 30, 40];

  /* Seats fill the grid row by row, but the turn passes around the physical
     table: top-left, top-right, bottom-right, bottom-left. */
  var TABLE_RING = [0, 1, 3, 2];

  /* Commander rules: 21 damage from any single commander, or 10 poison. */
  var COMMANDER_LETHAL = 21;
  var POISON_LETHAL = 10;
  var POISON_COLOR = '#8fbf4a';

  /* A crown reads as commander damage; a biohazard reads as poison. Each is
     tinted — commander icons take the dealing player's seat colour. */
  var COMMANDER_ICON = '♛';  // ♛
  var POISON_ICON = '☣';     // ☣
  var TAX_ICON = '⬆';        // ⬆ rising cost to recast
  var ENERGY_ICON = '⚡';     // ⚡
  var ENERGY_COLOR = '#3fc7c7';
  var EXPERIENCE_ICON = '★'; // ★
  var EXPERIENCE_COLOR = '#a374d9';

  /* Designations are not counters: they are held, not counted. The monarch and
     the initiative sit with exactly one player at a time and move between
     seats; the city's blessing is each player's own and never moves.

     The monarch's crown is deliberately not the ♛ above — two crowns on one
     panel is one too many to tell apart from across a table. */
  var EMBLEM_ICON = '◈';
  var EXCLUSIVE_MARKS = [
    { key: 'monarch', icon: '👑', label: 'Monarch', color: '#c9a13f' },
    { key: 'initiative', icon: '⚔', label: 'Initiative', color: '#d9884f' }
  ];
  var BLESSING_MARK = { key: 'blessing', icon: '✦', label: "City's Blessing", color: '#6fa8ff' };
  /* Day and night belong to the table, not to a seat, so they cycle in the hub
     rather than sitting in anyone's tray. */
  /* 88 emblems is too many to scroll on a touch screen, so the picker is a
     search box and only ever shows the first few matches. */
  var EMBLEM_RESULT_LIMIT = 8;
  /* One digit's worth of copies of the same emblem. */
  var EMBLEM_STACK_MAX = 9;
  var DIRECTION_CHOICES = [
    { value: 'cw', label: '↻ Clockwise' },
    { value: 'ccw', label: '↺ Counter' }
  ];

  /* Default seating: two players per long side, so the top pair reads upside
     down relative to the bottom pair. Side seats can rotate to 90/270. */
  var SEAT_DEFAULTS = [
    { name: 'Player 1', rotation: 180, accent: '#d94f4f' },
    { name: 'Player 2', rotation: 180, accent: '#4f8fd9' },
    { name: 'Player 3', rotation: 0,   accent: '#57b86a' },
    { name: 'Player 4', rotation: 0,   accent: '#c9a13f' }
  ];

  /* Commander tax rises by 2 each time the commander is cast again. */
  var TAX_STEP = 2;
  /* A picture kept on this device is the whole picture, so its framing can
     be changed later; it is re-encoded to this size so four of them still
     fit in localStorage, which is only a few megabytes, and smaller again if
     even that does not fit. */
  var IMAGE_MAX_EDGES = [1400, 900];
  var IMAGE_QUALITY = 0.8;
  /* Commander art is enlarged dramatically during its reveal, so retain
     enough source detail that the center card still reads as printed art. */
  var COMMANDER_IMAGE_MAX_EDGE = 1400;
  var COMMANDER_MOVE_MS = 1700;
  /* The revealed pair starts heading home this long before its sound ends,
     so the clip's last second plays under the return instead of a pause. */
  var COMMANDER_RETURN_LEAD_SECONDS = 1;
  var COMMANDER_FLIP_MS = 650;
  /* The single card arrives face down and comes apart into a mirrored pair —
     one face-up copy for each side of the table. The split (and the flip
     inside it) starts this long before the fly-in lands, so it reads as one
     continuous motion rather than "arrive, pause, split". */
  var COMMANDER_SPLIT_LEAD_MS = 350;
  var COMMANDER_SPLIT_MS = 820;
  var COMMANDER_BURN_SPLIT_MS = 600;
  var COMMANDER_MERGE_MS = 520;
  /* How far the dividing seam leans off the seat's vertical, in degrees. The
     lean makes each half of the screen widen toward the side that reads it. */
  var COMMANDER_SPLIT_TILT = 18;
  var COMMANDER_BURN_MS = 6200;
  var COMMANDER_FIRE_VOLUME = 0.4;
  /* Enlarges only the centered animated copy; the parked mini-card keeps its
     CSS size. */
  var COMMANDER_REVEAL_SCALE = 1.2;
  var ANNOUNCER_WINNER_FILE = 'Winner.mp3';
  /* The card's sink-and-burn (commander-scorch in CSS) starts a beat after
     the flame appears and runs in whatever's left of the burn window; kept
     here too so the fire video's playback rate can be timed to match. */
  var COMMANDER_BURN_VANISH_MS = 4500;
  /* A Bluetooth/AUX amp waking from standby genuinely takes hundreds of
     milliseconds — this has to outlast that, not just outlast a UI debounce,
     or the very first sound of the session fires into a still-sleeping amp. */
  var AUDIO_WAKE_MS = 500;
  /* A long stop for a clip that never reports ending. */
  var ANNOUNCER_MAX_MS = 20000;
  /* How close (seconds) a clip's lead point must be before a timer takes
     over from the coarse timeupdate events to hit it exactly. */
  var LEAD_TIMER_WINDOW = 0.3;
  /* The commander recording's dip as the winner's name starts (seconds). */
  var COMMANDER_DUCK_SECONDS = 0.25;
  /* The fanfare starts at its first audible sound rather than any silence it
     was recorded with, up to this far in (seconds). */
  var WIN_FANFARE_MAX_SKIP = 1.0;
  /* The title card stays up for at least BOARD_REVEAL_MS, and in any case
     until the player's announcement has finished; it then slides out over
     BOARD_REVEAL_EXIT_MS (matching board-reveal-out in CSS). */
  var BOARD_REVEAL_MS = 4000;
  var BOARD_REVEAL_EXIT_MS = 1100;
  var ENTRANCE_INTRO_MS = 4000;
  var ENTRANCE_DROP_MS = 900;
  var ENTRANCE_OVERLAP_MS = 1000;
  /* The crowd starts this long before the announcement ends, silent, and
     fades up to CROWD_VOLUME by the time the last word lands. */
  var ENTRANCE_CROWD_LEAD_MS = 2500;
  var CROWD_VOLUME = 0.55;
  /* 120Hz sits inside the passband small/Bluetooth speakers actually
     reproduce — 25Hz was sub-bass that many drivers roll off before an
     auto-standby circuit downstream ever sees it, so the "keepalive" was
     often not audible to the thing it exists to keep awake. */
  var AUDIO_KEEPALIVE_HZ = 120;
  var AUDIO_KEEPALIVE_GAIN = 0.008;
  /* One tap's whole-screen flash: a quick rise, a brief hold, and a fade over
     the rest of SCREEN_TINT_MS. Presses closer together than the sustain — a
     held button, a burst of taps — keep it up rather than strobing. */
  var SCREEN_TINT_MS = 900;
  var SCREEN_TINT_ATTACK_MS = 160;
  var SCREEN_TINT_HOLD_MS = 60;
  var SCREEN_TINT_SUSTAIN_MS = 450;
  /* The middle of each seat's quadrant, as a percentage of the screen: where
     that seat's flash spreads from. */
  var SEAT_ORIGIN = [[25, 25], [75, 25], [25, 75], [75, 75]];
  /* Each seat's direction from the centre of the screen, in degrees clockwise
     from twelve o'clock, for the turn compass round the turn button. */
  var SEAT_ANGLE = [315, 45, 225, 135];
  /* How far either side of its seat's direction a compass arc reaches, and the
     ring's radius in the compass's own 200-unit box. The gaps left at the four
     compass points are where the satellite buttons sit. */
  var COMPASS_ARC_SPAN = 26;
  var COMPASS_RADIUS = 80;
  /* A life total at or below these fractions of the starting life reads as
     low, then critical: 10 and 5 in a 40-life game. From low down it pulses,
     one beat every LIFE_PULSE_SLOW_S at the low mark, quickening to
     LIFE_PULSE_FAST_S as the total reaches zero. */
  var LIFE_LOW_FRACTION = 1 / 4;
  var LIFE_CRITICAL_FRACTION = 1 / 8;
  var LIFE_PULSE_SLOW_S = 1.8;
  var LIFE_PULSE_FAST_S = 0.85;
  /* A counter this far towards lethal takes its warning colour: 15 commander
     damage, or 7 poison. */
  var LETHAL_WARN_FRACTION = 0.7;
  /* How long a batch of life changes stays up as one "-7" before it floats
     away, and how long the float takes (css/style.css, .seat__delta). */
  var DELTA_BATCH_MS = 1800;
  var DELTA_LEAVE_MS = 480;
  /* Game statistics. A turn shorter than this was a slipped pass, not a turn,
     and is not counted. Life changes that follow each other this closely are
     one event: -5 then +5 to fix a mis-tap nets to nothing, not 5 damage and
     5 life gained. */
  var STAT_TURN_MIN_MS = 5000;
  var STAT_BATCH_MS = DELTA_BATCH_MS;
  var CONFETTI_COUNT = 70;
  /* A held +/- renews the room lights' flash at most this often; the server
     holds the colour a little longer than that after the last renewal. */
  var LIGHT_FLASH_RENEW_MS = 150;
  /* How far through the burn the commander reaches the middle of the table. */
  var COMMANDER_BURN_ARRIVE = 0.18;
  /* The range the server accepts for a seat's background brightness, in %,
     and a background's zoom: 1 fills the panel, up to three times closer.
     Above loadState, which checks saved seats against them. */
  var BACKGROUND_BRIGHTNESS_MIN = 20;
  var BACKGROUND_BRIGHTNESS_MAX = 300;
  var BACKGROUND_ZOOM_MIN = 1;
  var BACKGROUND_ZOOM_MAX = 3;

  var state = loadState();
  /* The life change each seat is in the middle of, for the statistics: who
     was up when it began and its running net. Not saved — at worst a refresh
     mid-burst ends the burst early. */
  var statBatches = [null, null, null, null];
  /* Damage is reversible independently from an ordinary life gain. Keeping
     this separate means a correction never becomes healing in the recap or
     its awards. Entries live only for this table session, like stat batches. */
  var damageHistory = [[], [], [], []];
  var seatViews = [];
  var winnerCelebrationTimer = null;
  var boardRevealTimer = null;
  var boardRevealShown = 0;
  var entranceSequence = null;
  /* A Ctrl+click skip's covers on their way down (skipEntrance). */
  var entranceSkip = null;
  var entranceLayeredAudio = [];
  var winnerLayeredAudio = [];
  var drawSequence = null;
  var drawLayeredAudio = [];
  /* Chosen on the lights page and saved with each player's light profile, so
     they arrive from the server rather than being known here. */
  var announcerSounds = ['', '', '', ''];
  /* The split recordings ("BORGO!" and "with LUMRA!") a seat without a
     recording of its own is announced from; see announcerUrl. */
  var announcerParts = { names: [], decks: [] };
  var announcerJoinSettings = { gap: 0 };
  /* The Sound & timing tab's mixer (cues.py, "sound_levels"): one fader per
     kind of sound and one over them all, in percent, applied on top of every
     other volume. The status poll brings the saved ones. */
  var soundLevels = {
    master: 100, life: 100, counters: 100, turn: 100, clicks: 100,
    commander: 100, announcer: 100, sequences: 100, coin: 100
  };

  /* How loud one kind of sound plays as a share of its own volume (1 = as set). */
  function soundLevel(group) {
    var own = Object.prototype.hasOwnProperty.call(soundLevels, group) ? soundLevels[group] : 100;
    return soundLevels.master / 100 * own / 100;
  }
  var crowdSounds = [];
  var commanderSounds = ['', '', '', ''];
  /* Each seat's two commander animations ({effect, focus, glow, area}) and
     the Settings tab's choices for them; drawn by js/commander-fx.js. */
  var commanderFx = [[null, null], [null, null], [null, null], [null, null]];
  var commanderFxSettings = { always: false, strength: 100 };
  /* The reveal pair animates at full rate; the parked mini cards are small
     and many, so they are held to this. */
  var COMMANDER_FX_PARKED_FPS = 30;
  var displayBrightness = [
    { background: 100, commander: 70 },
    { background: 100, commander: 70 },
    { background: 100, commander: 70 },
    { background: 100, commander: 70 }
  ];
  /* A brightness set from a tray is sent to the server, but a poll already on
     its way would put the old value back for a moment; until then it is held. */
  var backgroundBrightnessHeld = [0, 0, 0, 0];


  function clampBackgroundZoom(value) {
    var zoom = Number(value);
    if (!Number.isFinite(zoom)) return 1;
    return Math.round(Math.min(BACKGROUND_ZOOM_MAX, Math.max(BACKGROUND_ZOOM_MIN, zoom)) * 1000) / 1000;
  }

  /* "x% y%" as numbers, the centre when blank or unreadable. */
  function parseFocus(focus) {
    var match = /^\s*(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%\s*$/.exec(focus || '');
    return match ? { x: Math.min(100, Number(match[1])), y: Math.min(100, Number(match[2])) } : { x: 50, y: 50 };
  }

  function clampBackgroundBrightness(value) {
    return Math.round(Math.min(BACKGROUND_BRIGHTNESS_MAX, Math.max(BACKGROUND_BRIGHTNESS_MIN, Number(value) || 100)));
  }

  // The phone keeps its own; seen at once, even if the catalogue never loads.
  if (STATIC_SITE) {
    state.seats.forEach(function (seat, index) {
      if (Number.isFinite(seat.backgroundBrightness)) displayBrightness[index].background = seat.backgroundBrightness;
    });
  }
  var announcerVoice = null;
  var announcerTimer = null;
  var winnerAnnouncement = null;
  /* Silence at the start of win.mp3, skipped once clip analysis has found it. */
  var winFanfareSkip = 0;
  /* The winner sequence's volumes (percent) and timings (seconds), set on the
     lights page's Sound & timing tab; these are its defaults until the status
     poll brings the saved ones (cues.py, "winner_sound"). */
  var winnerSoundSettings = {
    reveal_at: 6.0,
    drum_volume: 100,
    commander_volume: 130,
    announce_delay: 0.5,
    announcer_volume: 100,
    commander_under_name: 60,
    fanfare_gap: 0.0,
    fanfare_volume: 100,
    celebration_hold: 5.6
  };
  /* The winner's light show is playing and has not yet handed the room to the
     house lights; a celebration cut short puts the turn lighting back. */
  var winnerLightsOut = false;
  var imageCrop = null;
  var lifeHoldStops = [];
  var commanderAnimating = [false, false, false, false];
  /* The comet's running angle, which only ever grows or shrinks, so it always
     travels the way play went instead of snapping the short way round. */
  var compass = { angle: null, seat: null, motion: 0 };
  var reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  /* Quiet mode, on the phone tracker: for playing somewhere a speaker and a
     light show are not wanted. Every sound but the click goes (the effects
     that answer a tap become the click), and so do the animations, the card
     effects, and the announced moments: the player entrance, eliminations,
     and the win and draw sequences, which go straight to the recap. */
  function quietMode() {
    return STATIC_SITE && !!(state && state.quietMode);
  }

  function prefersReducedMotion() {
    return quietMode() || !!(reducedMotion && reducedMotion.matches);
  }

  /* A one-off Web Animation for feedback that has to restart on every press,
     which a CSS class cannot do without a forced reflow each time. */
  function play(element, keyframes, options) {
    if (!element || !element.animate || prefersReducedMotion()) return null;
    try {
      return element.animate(keyframes, options);
    } catch (err) {
      /* An engine without some part of this: the change still shows, unanimated. */
      return null;
    }
  }

  /* ---------------------------------------------------------------- sound -- */

  /* What each action sounds like. Gaining life heals, losing life or taking
     commander damage thuds, poison hisses, the turn passing chimes; anything
     else — undoing a counter, the tax — is a plain click.

     Pool size is how many copies of that sound can overlap: one <audio>
     element cannot restart fast enough for a held +/- button. */
  var SOUNDS = {
    click:  { file: 'click.mp3',  pool: 5, volume: 1 },
    heal:   { file: 'heal.mp3',   pool: 4, volume: 0.65 },
    thud:   { file: 'thud.mp3',   pool: 4, volume: 0.50 },
    poison: { file: 'poison.mp3', pool: 3, volume: 0.75 },
    turn:   { file: 'turn.mp3',   pool: 2, volume: 1 },
    win:    { file: 'win.mp3',    pool: 1, volume: 1 }
  };
  // Which of the mixer's faders each of these answers to, unless the caller says.
  var SOUND_GROUPS = {
    click: 'clicks', heal: 'life', thud: 'life', poison: 'counters', turn: 'turn', win: 'sequences'
  };

  var soundPools = {};
  var audioContext = null;
  var audioKeepAlive = null;
  var audioWarmUntil = 0;

  function buildSounds() {
    Object.keys(SOUNDS).forEach(function (name) {
      var spec = SOUNDS[name];
      var pool = [];
      for (var i = 0; i < spec.pool; i++) {
        var audio = new Audio('sound/' + spec.file);
        audio.preload = 'auto';
        audio.volume = spec.volume;
        pool.push(audio);
      }
      soundPools[name] = { pool: pool, next: 0 };
    });

    /* Browser autoplay rules require a gesture. Capture it before the button's
       own handler so the AUX wake tone starts before that handler asks for its
       effect sound. Once started, the tone keeps auto-standby amplifiers awake. */
    document.addEventListener('pointerdown', keepAudioAwake, { capture: true, passive: true });
    document.addEventListener('keydown', keepAudioAwake, true);
  }

  function keepAudioAwake() {
    var AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      if (!audioContext) {
        audioContext = new AudioContextClass();
        var oscillator = audioContext.createOscillator();
        var gain = audioContext.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = AUDIO_KEEPALIVE_HZ;
        gain.gain.value = AUDIO_KEEPALIVE_GAIN;
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start();
        audioKeepAlive = { oscillator: oscillator, gain: gain };
        audioWarmUntil = window.performance.now() + AUDIO_WAKE_MS;
      }
      if (audioContext.state === 'suspended') audioContext.resume().catch(function () {});
    } catch (err) {
      /* Unsupported or disconnected audio output: normal effects still try. */
    }
  }

  /* An unknown name falls back to the click, so a new action still makes a
     sound before it earns one of its own. */
  function playSound(name, volume, fromSeconds, group) {
    var mix = soundLevel(group || SOUND_GROUPS[name] || 'clicks');
    if (quietMode()) {
      name = 'click';
      volume = undefined;
      fromSeconds = 0;
    }
    var entry = soundPools[name] || soundPools.click;
    if (!entry) return;

    var element = entry.pool[entry.next];
    entry.next = (entry.next + 1) % entry.pool.length;
    function start() {
      try {
        var level = typeof volume === 'number' ? volume : (SOUNDS[name] || SOUNDS.click).volume;
        element.volume = Math.max(0, Math.min(1, level * mix));
        element.currentTime = fromSeconds > 0 ? fromSeconds : 0;
        var started = element.play();
        /* A browser that has not seen a gesture yet rejects playback; the table
           must carry on silently rather than throw. */
        if (started && started.catch) started.catch(function () {});
      } catch (err) {
        /* No audio device, or the file is missing: stay silent. */
      }
    }

    var wait = audioWarmUntil - window.performance.now();
    if (wait > 0) window.setTimeout(start, wait);
    else start();
  }

  /* --- Announcements ---
     Player introductions live in sound/Announcer and are picked per player on
     the lights page, so unlike the fixed effects they cannot be pooled up
     front: the file names only arrive with the server state. One voice speaks
     at a time — a new announcement cuts off the one before it rather than
     talking over it. */
  function stopAnnouncer() {
    if (!announcerVoice) return;
    try {
      announcerVoice.pause();
      announcerVoice.currentTime = 0;
    } catch (err) {
      /* Already gone: nothing left to stop. */
    }
    announcerVoice = null;
  }

  /* `done(ok)` runs exactly once, whatever happens: at the end of the clip, on
     a file that is missing or refused (ok = false), and on a long stop timer.
     A sequence waiting on the voice must never be left hanging by an audio
     element that goes quiet without ever saying so. Shared by the per-player
     introductions and fixed spoken cues, so cancelling one cuts off whichever
     of them is currently playing. */
  function playOneShot(url, done, volume, leadSeconds, leadDone, group) {
    var guard = null;
    var finished = false;
    var leadFinished = false;
    var leadTimer = null;

    // `leadDone(remainingSeconds)` hears how much of the clip is still to
    // play, so a follow-on sound can time a fade to the clip's last word.
    function finishLead(remaining) {
      if (leadFinished) return;
      leadFinished = true;
      if (leadDone) leadDone(remaining || 0);
    }

    function finish(ok) {
      if (finished) return;
      finished = true;
      window.clearTimeout(guard);
      finishLead(0);
      if (done) done(ok !== false);
    }

    if (!url || quietMode()) {
      finish(false);
      return;
    }

    stopAnnouncer();
    var audio = new Audio(url);
    audio.preload = 'auto';
    var level = (typeof volume === 'number' ? volume : 1) * soundLevel(group || 'announcer');
    audio.volume = Math.max(0, Math.min(1, level));
    if (typeof leadSeconds === 'number' && leadDone) {
      // timeupdate only fires every quarter second or so: once the lead point
      // is that close, a timer lands on it exactly instead.
      audio.addEventListener('timeupdate', function () {
        if (!Number.isFinite(audio.duration) || leadTimer !== null) return;
        var wait = audio.duration - audio.currentTime - leadSeconds;
        if (wait > LEAD_TIMER_WINDOW) return;
        leadTimer = window.setTimeout(function () {
          // Cut off in the meantime (stopAnnouncer pauses it): no lead.
          if (audio.paused && !audio.ended) return;
          finishLead(Math.max(0, audio.duration - audio.currentTime));
        }, Math.max(0, wait) * 1000 / (audio.playbackRate || 1));
      });
    }
    audio.addEventListener('ended', function () { finish(true); });
    audio.addEventListener('error', function () { finish(false); });
    announcerVoice = audio;
    guard = window.setTimeout(function () { finish(true); }, ANNOUNCER_MAX_MS);

    function start() {
      // Cut off while the amplifier woke up: the newer announcement owns the
      // room now, and this one's caller has already been cancelled with it.
      if (announcerVoice !== audio) return;
      try {
        var started = audio.play();
        if (started && started.catch) started.catch(function () { finish(false); });
      } catch (err) {
        finish(false);
      }
    }

    var wait = audioWarmUntil - window.performance.now();
    if (wait > 0) window.setTimeout(start, wait);
    else start();
  }

  function playAnnouncer(seatIndex, done, leadSeconds, leadDone, volume) {
    playOneShot(announcerUrl(seatIndex), done, volume, leadSeconds, leadDone);
  }

  function playBaseAnnouncer(file, done) {
    playOneShot(file ? 'sound/Announcer/Base/' + encodeURIComponent(file) : '', done);
  }

  /* The entrance opens with two intentionally overlapping tracks. Keep these
     separate from announcerVoice, whose normal job is to prevent voices from
     talking over one another. */
  function playLayeredAudio(collection, url, loop, done, volume, leadSeconds, leadDone, group) {
    if (quietMode()) {
      // Not played, but over as far as anything waiting on it is concerned.
      var silent = new Audio();
      silent._level = 0;
      window.setTimeout(function () {
        if (leadDone) leadDone();
        if (done) done(false);
      }, 0);
      return silent;
    }
    var audio = new Audio(url);
    var finished = false;
    var leadFinished = false;
    var level = Math.max(0, (typeof volume === 'number' ? volume : 1) * soundLevel(group || 'sequences'));
    audio.preload = 'auto';
    audio.loop = !!loop;
    audio.volume = Math.min(1, level);
    if (level > 1) boostAudio(audio, level);
    // What it actually plays at: a boost needs an audio context to exist.
    audio._level = audio._boost ? level : Math.min(1, level);
    collection.push(audio);

    function finishLead() {
      if (leadFinished) return;
      leadFinished = true;
      if (leadDone) leadDone();
    }

    function finish(ok) {
      if (finished) return;
      finished = true;
      finishLead();
      var index = collection.indexOf(audio);
      if (index !== -1) collection.splice(index, 1);
      if (done) done(ok !== false);
    }
    audio.addEventListener('ended', function () { finish(true); }, { once: true });
    audio.addEventListener('error', function () { finish(false); }, { once: true });
    if (typeof leadSeconds === 'number' && leadDone) {
      audio.addEventListener('timeupdate', function () {
        if (Number.isFinite(audio.duration) && audio.duration - audio.currentTime <= leadSeconds) {
          finishLead();
        }
      });
    }

    function start() {
      if (collection.indexOf(audio) === -1) return;
      try {
        var playing = audio.play();
        if (playing && playing.catch) playing.catch(function () { finish(false); });
      } catch (err) {
        finish(false);
      }
    }

    var wait = audioWarmUntil - window.performance.now();
    if (wait > 0) window.setTimeout(start, wait);
    else start();
    return audio;
  }

  /* An <audio> element tops out at the clip's recorded level. Past that, the
     clip goes through the page's audio context with a gain of its own; with no
     context yet (no tap so far) it plays at its recorded level instead. */
  function boostAudio(audio, level) {
    if (!audioContext) return;
    try {
      var source = audioContext.createMediaElementSource(audio);
      var gain = audioContext.createGain();
      gain.gain.value = level;
      source.connect(gain);
      gain.connect(audioContext.destination);
      audio._boost = gain;
    } catch (err) {
      /* Left playing at its recorded level. */
    }
  }

  /* A layer's level as playLayeredAudio set it (1 = as recorded), changed
     through its boost gain when it has one and its own volume otherwise. */
  function setLayerLevel(audio, level) {
    level = Math.max(0, level);
    audio._level = level;
    if (audio._boost) {
      audio._boost.gain.value = level;
      audio.volume = 1;
    } else {
      audio.volume = Math.min(1, level);
    }
  }

  function fadeLayerLevel(audio, target, seconds) {
    var from = typeof audio._level === 'number' ? audio._level : audio.volume;
    var began = window.performance.now();
    window.clearInterval(audio._fade);
    audio._fade = window.setInterval(function () {
      var t = seconds > 0 ? Math.min(1, (window.performance.now() - began) / (seconds * 1000)) : 1;
      setLayerLevel(audio, from + (target - from) * t);
      if (t >= 1) window.clearInterval(audio._fade);
    }, 20);
  }

  /* --- Clip analysis ---
     Recordings carry silence at both ends, and their loudness is whatever it
     was recorded at. Each file is decoded once into 50 ms loudness blocks,
     which tell the winner sequence where the audible part starts and ends and
     how loud it is, so the fanfare can follow the name's last word and the
     commander sound can sit under the name. Resolves null when the file
     cannot be fetched or decoded; callers then fall back to the clip's ends. */
  var CLIP_BLOCK_SECONDS = 0.05;
  var clipProfiles = {};
  var decodeClip = window.AnnouncerJoin.decodeClip;
  var measureClip = window.AnnouncerJoin.measureClip;
  var clipLoudness = window.AnnouncerJoin.clipLoudness;

  function clipProfile(url) {
    if (!url) return Promise.resolve(null);
    if (clipProfiles[url]) return clipProfiles[url];
    var profile = decodeClip(url).then(function (buffer) {
      return measureClip(buffer, CLIP_BLOCK_SECONDS);
    }).catch(function () {
      delete clipProfiles[url];
      return null;
    });
    clipProfiles[url] = profile;
    return profile;
  }

  /* --- Name + deck, joined ---
     A recording says one player with one deck ("BORGO, with LUMRA!"), so a
     borrowed deck has none. Such a seat is announced from two split clips:
     sound/Announcer/Players/Names/<player> and sound/Announcer/Players/Decks/<deck>, matched
     to whoever sits there with whatever they play, like the elimination
     clips. They are joined into one recording ahead of time, so the
     entrance, the winner and the draw play and measure it as any other. The
     joining itself is js/announcer-join.js. */
  var NO_ANNOUNCER = 'none';
  var joinedClips = {};

  /* What announces a seat: its own recording, else its two clips joined,
     else (no clip for the deck, or the join not ready) the name alone. */
  function announcerUrl(seatIndex) {
    var file = announcerSounds[seatIndex];
    if (file === NO_ANNOUNCER) return '';
    if (file) return 'sound/Announcer/Players/' + encodeURIComponent(file);
    var seat = state.seats[seatIndex];
    var name = window.AnnouncerJoin.findClip(announcerParts.names, seat.name);
    var deck = window.AnnouncerJoin.findClip(announcerParts.decks, seat.deck);
    if (!name) return '';
    var nameUrl = 'sound/Announcer/Players/Names/' + encodeURIComponent(name);
    if (!deck) return nameUrl;
    return joinedClipUrl(nameUrl, 'sound/Announcer/Players/Decks/' + encodeURIComponent(deck)) || nameUrl;
  }

  /* The joined recording's address, or '' while it is still being made. */
  function joinedClipUrl(nameUrl, deckUrl) {
    var gap = announcerJoinSettings.gap;
    var key = [nameUrl, deckUrl, gap].join('|');
    if (typeof joinedClips[key] === 'string') return joinedClips[key];
    joinedClips[key] = '';
    window.AnnouncerJoin.join(nameUrl, deckUrl, gap).then(function (blob) {
      joinedClips[key] = window.URL.createObjectURL(blob);
    }).catch(function () {
      // Tried again at the next status poll.
      delete joinedClips[key];
    });
    return '';
  }

  function playEntranceLayer(url, loop, done, volume, leadSeconds, leadDone, group) {
    return playLayeredAudio(entranceLayeredAudio, url, loop, done, volume, leadSeconds, leadDone, group);
  }

  function stopAudioLayers(collection) {
    collection.forEach(function (audio) {
      window.clearInterval(audio._fade);
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (err) {
        /* A failed or already-ended layer has nothing left to stop. */
      }
    });
    collection.length = 0;
  }

  function stopEntranceLayers() {
    stopAudioLayers(entranceLayeredAudio);
  }

  /* Winner.mp3 contains its own drum build. At `reveal_at` the winner screen
     and commander recording land, and the player's name is announced over the
     commander recording `announce_delay` later. As the name starts the
     commander recording dips until it is no louder than `commander_under_name`
     percent of the name. At the name's last word (the silence the recording
     ends on is skipped) the room lights head home to the house lights
     (cues.winner keeps the same clock), and `fanfare_gap` after it — before
     it, when negative — `done` starts the fanfare. With no name recorded the
     end of the commander recording takes its place. Every volume and timing
     comes from the lights page's Sound & timing tab. */
  function announceWinner(winnerIndex, midDone, done) {
    cancelWinnerAnnouncement();
    var voiceUrl = announcerUrl(winnerIndex);
    var commander = commanderSounds[winnerIndex] || '';
    var commanderUrl = commander ? 'sound/Commander/' + encodeURIComponent(commander) : '';
    var timing = winnerSoundSettings;
    var profiles = { voice: null, commander: null };
    var commanderAudio = null;

    var token = {};
    winnerAnnouncement = token;
    function guarded(step) {
      // Anything that ends the game — a revival, a reset — drops the token, and
      // every later step of a cancelled announcement becomes a no-op.
      return function () { if (winnerAnnouncement === token) step(); };
    }

    // The drum roll leaves seconds to decode these before they are needed;
    // one not ready in time is simply played as recorded.
    clipProfile(voiceUrl).then(function (profile) { profiles.voice = profile; });
    clipProfile(commanderUrl).then(function (profile) { profiles.commander = profile; });
    clipProfile('sound/' + SOUNDS.win.file).then(function (profile) {
      winFanfareSkip = profile ? Math.min(profile.start, WIN_FANFARE_MAX_SKIP) : 0;
    });

    function afterName(waitSeconds) {
      winnerLightsOut = false;
      sendLightCue('winner_home');
      announcerTimer = window.setTimeout(guarded(function () {
        winnerAnnouncement = null;
        done();
      }), Math.max(0, waitSeconds) * 1000);
    }

    function duckCommander() {
      if (!commanderAudio || commanderAudio.ended) return;
      var cap = timing.commander_under_name / 100;
      var voiceLevel = Math.min(1, timing.announcer_volume / 100 * soundLevel('announcer'));
      var level = commanderAudio._level;
      var target;
      if (profiles.voice && profiles.commander) {
        // Compare the name with the stretch of the commander recording it
        // will actually play over.
        var at = commanderAudio.currentTime;
        var nameLoudness = clipLoudness(profiles.voice, profiles.voice.start, profiles.voice.end) * voiceLevel;
        var underLoudness = clipLoudness(profiles.commander, at + profiles.voice.start,
          at + profiles.voice.end) * level;
        if (!nameLoudness || !underLoudness) return;
        target = level * cap * nameLoudness / underLoudness;
      } else {
        target = voiceLevel * cap;
      }
      if (target < level) fadeLayerLevel(commanderAudio, target, COMMANDER_DUCK_SECONDS);
    }

    function announceName() {
      duckCommander();
      // How long before the clip's end the fanfare is due: the silence after
      // the last word, less the gap. Past the end, the rest is waited out.
      var tail = profiles.voice ? Math.max(0, profiles.voice.duration - profiles.voice.end) : 0;
      var lead = tail - timing.fanfare_gap;
      // The very clip measured above: a join finished since is another one.
      playOneShot(voiceUrl, null, timing.announcer_volume / 100, Math.max(0, lead), guarded(function () {
        afterName(-lead);
      }));
    }

    // A layer rather than the announcer voice, so the name starting over it
    // does not cut off the tail of the drum roll.
    playLayeredAudio(winnerLayeredAudio, 'sound/Announcer/Base/' + encodeURIComponent(ANNOUNCER_WINNER_FILE),
      false, null, timing.drum_volume / 100);
    announcerTimer = window.setTimeout(guarded(function () {
      if (midDone) midDone();
      if (commander) {
        commanderAudio = playLayeredAudio(winnerLayeredAudio, commanderUrl, false,
          voiceUrl ? null : guarded(function () { afterName(timing.fanfare_gap); }),
          timing.commander_volume / 100, undefined, undefined, 'commander');
      }
      if (voiceUrl) {
        announcerTimer = window.setTimeout(guarded(announceName), timing.announce_delay * 1000);
      } else if (!commander) {
        afterName(timing.fanfare_gap);
      }
    }), timing.reveal_at * 1000);
  }

  function cancelWinnerAnnouncement() {
    // This runs on every life change with two players left standing, so it
    // only silences the voice when it is the winner's: otherwise it would cut
    // off an elimination announcement at the next tap.
    var announcing = winnerAnnouncement !== null;
    winnerAnnouncement = null;
    window.clearTimeout(announcerTimer);
    announcerTimer = null;
    if (announcing) stopAnnouncer();
    stopAudioLayers(winnerLayeredAudio);
  }

  /* --- Elimination announcement ---
     A random line from sound/Announcer/Base/Death ("Down goes another one!"),
     then the player's own clip from sound/Announcer/Players/Death, matched to
     the seat's name (Borgo.mp3 for "borgo"). The name starts `overlap` seconds
     before the line ends, over its tail, so the two read as one call. Either
     folder may be empty: the other still plays.

     Meanwhile the player's background sweeps in as the entrance title card --
     same frame, same size and shape as their quadrant -- and, as the name is
     called, burns away the way a commander card does.

     Players knocked out together go one after another, and a winner sequence
     started meanwhile waits for the last of them (runWinnerSequence), so the
     final elimination leads into the drum roll instead of under it. */
  var deathSounds = { intros: [], players: [] };
  var deathSoundSettings = { announce: true, burn: true, conceded: true, overlap: 0.4, volume: 100 };
  var DEATH_BETWEEN_MS = 350;
  /* The card's sweep in (board-reveal-in, 760 ms) is let finish before it
     burns, and it burns DEATH_BURN_LATEST_MS in at the latest when no name is
     called. The burn itself matches death-burn-* in CSS. */
  var DEATH_CARD_IN_MS = 800;
  var DEATH_BURN_LATEST_MS = 3500;
  var DEATH_SINK_DELAY_MS = 300;
  var DEATH_SINK_MS = 3800;
  var deathQueue = [];
  var deathSpeaking = null;
  var deathVoice = null;
  var deathToken = 0;
  var deathTimers = [];
  var deathWaiters = [];
  var deathLayeredAudio = [];
  var lastDeathIntro = '';

  function deathClipFor(seat) {
    return window.AnnouncerJoin.findClip(deathSounds.players, seat && seat.name);
  }

  /* At random, but never the same line twice in a row. */
  function pickDeathIntro() {
    var pool = deathSounds.intros.filter(function (file) { return file !== lastDeathIntro; });
    if (!pool.length) pool = deathSounds.intros;
    if (!pool.length) return '';
    lastDeathIntro = pool[Math.floor(Math.random() * pool.length)];
    return lastDeathIntro;
  }

  function canBurnDeathCard(seatIndex) {
    return deathSoundSettings.burn && !!state.seats[seatIndex].image && !prefersReducedMotion() &&
      !!document.getElementById('death-reveal');
  }

  function announceDeath(seatIndex) {
    if (quietMode()) return;
    var seat = state.seats[seatIndex];
    if (!deathSoundSettings.announce && !canBurnDeathCard(seatIndex)) return;
    if (seat.out && seat.outReason === 'conceded' && !deathSoundSettings.conceded) return;
    if (deathSpeaking === seatIndex || deathQueue.indexOf(seatIndex) !== -1) return;
    deathQueue.push(seatIndex);
    if (deathSpeaking === null) nextDeathAnnouncement();
  }

  function finishDeathAnnouncements() {
    deathSpeaking = null;
    deathVoice = null;
    var waiting = deathWaiters;
    deathWaiters = [];
    waiting.forEach(function (run) { run(); });
  }

  /* The entrance title card's look, sized from the player's own quadrant. */
  function showDeathCard(seatIndex) {
    var overlay = document.getElementById('death-reveal');
    var seat = state.seats[seatIndex];
    var playerWindow = seatViews[seatIndex].el.getBoundingClientRect();
    overlay.style.setProperty('--board-reveal-accent', seatColor(seatIndex));
    overlay.style.setProperty('--board-reveal-aspect', playerWindow.width + ' / ' + playerWindow.height);
    overlay.style.setProperty('--board-reveal-brightness', displayBrightness[seatIndex].background / 100);
    overlay.querySelectorAll('.board-reveal__art').forEach(function (art) {
      art.style.backgroundImage = 'url("' + seat.image + '")';
      art.style.backgroundPosition = seat.imageFocus || '';
    });
    overlay.querySelectorAll('.board-reveal__name').forEach(function (name) {
      name.textContent = seat.name;
    });
    overlay.classList.toggle('is-proxy', isProxyPlayer(seat));
    overlay.hidden = false;
    overlay.classList.remove('is-active', 'is-burning');
    void overlay.offsetWidth;
    overlay.classList.add('is-active');
  }

  function burnDeathCard() {
    var overlay = document.getElementById('death-reveal');
    var burnSeconds = (DEATH_SINK_DELAY_MS + DEATH_SINK_MS) / 1000;
    overlay.classList.add('is-burning');
    playLayeredAudio(deathLayeredAudio, 'sound/Commander/Fire.mp3', false, null, COMMANDER_FIRE_VOLUME,
      undefined, undefined, 'commander');
    // The room burns with it: the commander burn's own lighting.
    sendLightCue('commander_burn', {
      fire_at: DEATH_SINK_DELAY_MS / 1000,
      fire_seconds: DEATH_SINK_MS / 1000,
      end: burnSeconds + 0.6
    });
    overlay.querySelectorAll('.death-reveal__fire').forEach(function (fireVideo) {
      function startFireVideo() {
        if (Number.isFinite(fireVideo.duration) && fireVideo.duration > 0) {
          fireVideo.playbackRate = Math.max(0.25, Math.min(4, fireVideo.duration / burnSeconds));
        }
        fireVideo.currentTime = 0;
        var playing = fireVideo.play();
        if (playing && playing.catch) playing.catch(function () {});
      }
      if (fireVideo.readyState >= 1) startFireVideo();
      else fireVideo.addEventListener('loadedmetadata', startFireVideo, { once: true });
    });
  }

  function hideDeathCard() {
    var overlay = document.getElementById('death-reveal');
    if (!overlay) return;
    overlay.classList.remove('is-active', 'is-burning');
    overlay.hidden = true;
    overlay.querySelectorAll('.death-reveal__fire').forEach(function (fireVideo) {
      try { fireVideo.pause(); } catch (err) { /* Nothing playing. */ }
    });
  }

  /* Cuts whatever is playing for the current elimination: its line, its name,
     its fire. A stale callback from it finds the token moved on and stops. */
  function stopCurrentDeath() {
    deathToken++;
    deathTimers.forEach(function (timer) { window.clearTimeout(timer); });
    deathTimers = [];
    stopAudioLayers(deathLayeredAudio);
    if (deathVoice && announcerVoice === deathVoice) stopAnnouncer();
    hideDeathCard();
  }

  function nextDeathAnnouncement() {
    deathTimers.forEach(function (timer) { window.clearTimeout(timer); });
    deathTimers = [];
    if (!deathQueue.length) {
      finishDeathAnnouncements();
      return;
    }
    var seatIndex = deathQueue.shift();
    var token = ++deathToken;
    var volume = deathSoundSettings.volume / 100;
    var speak = deathSoundSettings.announce;
    var intro = speak ? pickDeathIntro() : '';
    var clip = speak ? deathClipFor(state.seats[seatIndex]) : '';
    var burn = canBurnDeathCard(seatIndex);
    var shownAt = window.performance.now();
    var nameStarted = false;
    var burnStarted = false;
    // The line, the name and the burn: the next player waits for all three.
    var pending = 3;
    deathSpeaking = seatIndex;
    deathVoice = null;

    function guarded(step) {
      return function () { if (token === deathToken) step(); };
    }

    function later(ms, step) {
      deathTimers.push(window.setTimeout(guarded(step), ms));
    }

    function partDone() {
      if (--pending > 0) return;
      later(deathQueue.length ? DEATH_BETWEEN_MS : 0, nextDeathAnnouncement);
    }

    function startBurn() {
      if (burnStarted) return;
      burnStarted = true;
      if (!burn) {
        partDone();
        return;
      }
      later(Math.max(0, DEATH_CARD_IN_MS - (window.performance.now() - shownAt)), function () {
        burnDeathCard();
        later(DEATH_SINK_DELAY_MS + DEATH_SINK_MS + 150, function () {
          hideDeathCard();
          partDone();
        });
      });
    }

    function startName() {
      if (nameStarted) return;
      nameStarted = true;
      startBurn();
      if (!clip) {
        partDone();
        return;
      }
      // A voice rather than a layer, so a later announcement (a draw, a
      // commander reveal) still cuts it off as it does any other.
      playOneShot('sound/Announcer/Players/Death/' + encodeURIComponent(clip), guarded(partDone), volume);
      deathVoice = announcerVoice;
    }

    if (burn) {
      showDeathCard(seatIndex);
      later(DEATH_BURN_LATEST_MS, startBurn);
    }
    if (intro) {
      // A layer, so the name starting over its last moments does not cut it.
      playLayeredAudio(deathLayeredAudio, 'sound/Announcer/Base/Death/' + encodeURIComponent(intro), false,
        guarded(function () { startName(); partDone(); }), volume,
        deathSoundSettings.overlap, guarded(startName), 'announcer');
    } else {
      startName();
      partDone();
    }
  }

  /* Back in the game: a line still waiting is dropped, one playing is cut. */
  function withdrawDeathAnnouncement(seatIndex) {
    var queued = deathQueue.indexOf(seatIndex);
    if (queued !== -1) deathQueue.splice(queued, 1);
    if (deathSpeaking !== seatIndex) return;
    stopCurrentDeath();
    nextDeathAnnouncement();
  }

  /* A new game: everything stops, and nothing waiting on it runs. */
  function cancelDeathAnnouncements() {
    stopCurrentDeath();
    deathQueue = [];
    deathWaiters = [];
    deathSpeaking = null;
    deathVoice = null;
  }

  function afterDeathAnnouncements(run) {
    if (deathSpeaking === null && !deathQueue.length) run();
    else deathWaiters.push(run);
  }

  /* -------------------------------------------------------------- emblems -- */

  /* js/emblems.js is a plain script that sets this global, so it is bundled
     rather than fetched — the table has to work with no internet. A missing
     file leaves an empty picker rather than breaking the tracker. */
  function emblemList() {
    return window.MTG_EMBLEMS || [];
  }

  function emblemById(id) {
    var all = emblemList();
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === id) return all[i];
    }
    return null;
  }

  /* --------------------------------------------------------------- state -- */

  function freshState() {
    return {
      startingLife: 40,
      currentPlayer: 0,
      direction: 'cw',
      // When the current turn began (epoch ms), for the clock in its badge.
      // Saved, so a refresh mid-turn keeps counting from the same moment.
      turnStartedAt: Date.now(),
      turnClock: true,
      lightsFollowTurn: true,
      entranceMode: false,
      quietMode: false,
      entranceRevealed: [false, false, false, false],
      // Local table only: after New game, each seat is claimed from its own
      // picker on the table (see the New game section). lobbyGame tells this
      // game's seat keys from the last one's.
      lobby: false,
      lobbyGame: '',
      eliminationOrder: [],
      gameResultPrompted: false,
      // Who holds each roaming designation, or null while nobody does.
      monarch: null,
      initiative: null,
      // 'day', 'night', or null for a game that is neither.
      daytime: null,
      stats: freshStats(),
      seats: SEAT_DEFAULTS.map(function (seat) {
        return {
          name: seat.name,
          life: 40,
          rotation: seat.rotation,
          // The city's blessing is the one designation that is per player.
          blessing: false,
          // Emblem ids from js/emblems.js. A seat can hold any number.
          emblems: [],
          // The table said an effect keeps this player in despite the numbers.
          // Cleared the moment the numbers are survivable again.
          spared: false,
          // Commander damage taken from each seat, indexed by the dealer's
          // seat. The entry for a player's own seat is never used.
          commander: [0, 0, 0, 0, 0, 0, 0, 0],
          twoCommanders: false,
          commanderNames: ['', ''],
          secondCommander: { commanderImage: null, commanderRevealed: false },
          poison: 0,
          energy: 0,
          experience: 0,
          // Commander tax: what the extra cost is up to, in generic mana.
          tax: 0,
          secondTax: 0,
          // Out for a reason the counters do not capture: removed by an effect,
          // or the player conceded. Both skip the seat in the rotation.
          out: false,
          outReason: 'out',
          color: seat.accent,
          image: null,
          // Where the background is centred: set by a deck preset's crop,
          // empty for a picture dropped and cropped here.
          imageFocus: '',
          // How far the background is zoomed past filling the panel; 1 is not
          // at all. With imageFocus it is the crop, kept apart from the
          // picture so the framing can be changed again later.
          imageZoom: 1,
          // Phone tracker only: the background brightness set from the seat's
          // tray, over the deck preset's. Null follows the preset. With the
          // server behind the page, the server keeps it instead.
          backgroundBrightness: null,
          commanderImage: null,
          commanderRevealed: false,
          // The deck preset loaded on the lights page, for the result window.
          deck: '',
          // Whose deck that is, or '' when nobody has said (see isProxyPlayer).
          deckOwner: '',
          // Phone tracker only: who sits here and their deck, picked in the
          // Player & deck window. { player, deck, custom, at }: `custom` is a
          // new deck { name, commander, owner, scryfall_id, color_identity, art_url,
          // card_url } instead of one from the catalogue; `at` changes on
          // every pick, so the seat is dressed again even as the same deck.
          pick: null,
          // The pictures the server last handed this seat. Only a change to
          // them replaces the art, so a picture dropped here afterwards stays.
          // preset_load is the server's token for the last preset loaded onto
          // the seat: a new one puts the preset's pictures back even unchanged.
          tablePictures: { background_image: '', commander_image: '', second_commander_image: '', preset_load: '',
                           background_focus: null, background_zoom: null }
        };
      })
    };
  }

  /* A dropped picture is kept as a data URL; a deck preset's is a file in
     Backgrounds, next to this page — relative, so the same page works from the
     table's server and from GitHub Pages' /MTG_Table/tracker/. Saves from
     before that hold the old absolute form, which still loads at the table. */
  function isSeatPicture(value) {
    return typeof value === 'string' &&
      (value.slice(0, 11) === 'data:image/' || value.slice(0, 12) === 'Backgrounds/' ||
       value.slice(0, 13) === '/Backgrounds/' || value.slice(0, 7) === '../img/' ||
       value.indexOf(window.location.origin + '/') === 0 || SCRYFALL_IMAGE.test(value));
  }

  /* A full URL, resolved against the page: the pictures also reach the
     stylesheet through custom properties (--commander-image), and a relative
     url() there would be read from css/, not from the page. */
  function pictureUrl(path) {
    if (!path) return null;
    if (SCRYFALL_IMAGE.test(path)) return path;
    try {
      return new URL(path.split('/').map(encodeURIComponent).join('/'), document.baseURI).href;
    } catch (error) {
      return path;
    }
  }

  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return freshState();

      var saved = JSON.parse(raw);
      var base = freshState();

      // Merge field by field: a saved payload from an older build should not
      // be able to leave the table in a half-initialised state.
      if (START_CHOICES.indexOf(saved.startingLife) !== -1) base.startingLife = saved.startingLife;
      if (TABLE_RING.indexOf(saved.currentPlayer) !== -1) base.currentPlayer = saved.currentPlayer;
      if (saved.direction === 'cw' || saved.direction === 'ccw') base.direction = saved.direction;
      // A start in the future would be a clock set wrong since: count from now.
      if (Number.isFinite(saved.turnStartedAt) && saved.turnStartedAt <= Date.now()) {
        base.turnStartedAt = saved.turnStartedAt;
      }
      if (typeof saved.turnClock === 'boolean') base.turnClock = saved.turnClock;
      if (typeof saved.lightsFollowTurn === 'boolean') base.lightsFollowTurn = saved.lightsFollowTurn;
      if (typeof saved.entranceMode === 'boolean') base.entranceMode = saved.entranceMode;
      if (typeof saved.quietMode === 'boolean') base.quietMode = saved.quietMode;
      if (!STATIC_SITE && typeof saved.lobby === 'boolean') base.lobby = saved.lobby;
      if (typeof saved.lobbyGame === 'string') base.lobbyGame = saved.lobbyGame;
      if (Array.isArray(saved.entranceRevealed) && saved.entranceRevealed.length === base.seats.length) {
        base.entranceRevealed = saved.entranceRevealed.map(function (revealed) { return revealed === true; });
      }
      if (Array.isArray(saved.eliminationOrder)) {
        base.eliminationOrder = saved.eliminationOrder.filter(function (index, position, values) {
          return TABLE_RING.indexOf(index) !== -1 && values.indexOf(index) === position;
        });
      }
      if (typeof saved.gameResultPrompted === 'boolean') base.gameResultPrompted = saved.gameResultPrompted;
      if (TABLE_RING.indexOf(saved.monarch) !== -1) base.monarch = saved.monarch;
      if (TABLE_RING.indexOf(saved.initiative) !== -1) base.initiative = saved.initiative;
      if (saved.daytime === 'day' || saved.daytime === 'night') base.daytime = saved.daytime;
      base.stats = loadStats(saved.stats);
      if (Array.isArray(saved.seats)) {
        base.seats.forEach(function (seat, i) {
          var savedSeat = saved.seats[i];
          if (!savedSeat) return;
          if (typeof savedSeat.name === 'string' && savedSeat.name.trim()) seat.name = savedSeat.name.trim().slice(0, 18);
          if (Number.isFinite(savedSeat.life)) seat.life = savedSeat.life;
          if ([0, 90, 180, 270].indexOf(savedSeat.rotation) !== -1) seat.rotation = savedSeat.rotation;
          if (Array.isArray(savedSeat.commander)) {
            seat.commander = seat.commander.map(function (value, source) {
              var saved = savedSeat.commander[source];
              return Number.isFinite(saved) ? Math.max(0, saved) : value;
            });
          }
          if (Number.isFinite(savedSeat.poison)) seat.poison = Math.max(0, savedSeat.poison);
          if (Number.isFinite(savedSeat.energy)) seat.energy = Math.max(0, savedSeat.energy);
          if (Number.isFinite(savedSeat.experience)) seat.experience = Math.max(0, savedSeat.experience);
          if (Number.isFinite(savedSeat.tax)) seat.tax = Math.max(0, savedSeat.tax);
          if (Number.isFinite(savedSeat.secondTax)) seat.secondTax = Math.max(0, savedSeat.secondTax);
          if (typeof savedSeat.blessing === 'boolean') seat.blessing = savedSeat.blessing;
          if (typeof savedSeat.spared === 'boolean') seat.spared = savedSeat.spared;
          if (Array.isArray(savedSeat.emblems)) {
            // Drop ids the bundled list no longer knows about: an emblem gone
            // from the data file must not leave an unnameable token on a panel.
            // Repeats are kept — one entry per copy is how a stack is stored.
            var kept = {};
            seat.emblems = savedSeat.emblems.filter(function (id) {
              if (typeof id !== 'string' || !emblemById(id)) return false;
              kept[id] = (kept[id] || 0) + 1;
              return kept[id] <= EMBLEM_STACK_MAX;
            });
          }
          if (typeof savedSeat.out === 'boolean') seat.out = savedSeat.out;
          if (savedSeat.outReason === 'out' || savedSeat.outReason === 'conceded') {
            seat.outReason = savedSeat.outReason;
          }
          if (/^#[0-9a-f]{6}$/i.test(savedSeat.color || '')) seat.color = savedSeat.color;
          if (isSeatPicture(savedSeat.image)) {
            seat.image = savedSeat.image;
            if (typeof savedSeat.imageFocus === 'string') seat.imageFocus = savedSeat.imageFocus;
            if (Number.isFinite(savedSeat.imageZoom)) seat.imageZoom = clampBackgroundZoom(savedSeat.imageZoom);
          }
          if (Number.isFinite(savedSeat.backgroundBrightness)) {
            seat.backgroundBrightness = clampBackgroundBrightness(savedSeat.backgroundBrightness);
          }
          if (typeof savedSeat.deck === 'string') seat.deck = savedSeat.deck;
          if (typeof savedSeat.deckOwner === 'string') seat.deckOwner = savedSeat.deckOwner;
          seat.pick = cleanPick(savedSeat.pick);
          if (savedSeat.tablePictures && typeof savedSeat.tablePictures === 'object') {
            Object.keys(seat.tablePictures).forEach(function (key) {
              var value = savedSeat.tablePictures[key];
              if (typeof value === 'string' || Number.isFinite(value)) seat.tablePictures[key] = value;
            });
          }
          seat.twoCommanders = savedSeat.twoCommanders === true;
          var second = savedSeat.secondCommander;
          if (second && isSeatPicture(second.commanderImage)) {
            seat.secondCommander.commanderImage = second.commanderImage;
            seat.secondCommander.commanderRevealed = second.commanderRevealed === true;
          }
          if (isSeatPicture(savedSeat.commanderImage)) {
            seat.commanderImage = savedSeat.commanderImage;
          }
          if (typeof savedSeat.commanderRevealed === 'boolean') {
            seat.commanderRevealed = savedSeat.commanderRevealed;
          }
        });
      }
      return base;
    } catch (err) {
      return freshState();
    }
  }

  function saveState() {
    scheduleRemoteSnapshot();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      /* Private-mode or quota failure: the table still works, just forgets. */
      return false;
    }
  }

  /* ---------------------------------------------------------------- build -- */

  function buildSeats() {
    var table = document.getElementById('table');
    var template = document.getElementById('seat-template');

    state.seats.forEach(function (seatState, index) {
      var node = template.content.cloneNode(true);
      var seatEl = node.querySelector('.seat');

      seatEl.dataset.seat = String(index);

      var view = {
        index: index,
        el: seatEl,
        inner: seatEl.querySelector('.seat__inner'),
        name: seatEl.querySelector('.seat__name'),
        entrance: seatEl.querySelector('.seat__entrance'),
        entranceName: seatEl.querySelector('.seat__entrance-name'),
        seatPick: seatEl.querySelector('.seat__pick'),
        taxAsk: seatEl.querySelector('.seat__ask'),
        lobbySeat: seatEl.querySelector('.seat__entrance-seat'),
        number: seatEl.querySelector('.seat__number'),
        delta: seatEl.querySelector('.seat__delta'),
        timer: seatEl.querySelector('.seat__timer'),
        stampTitle: seatEl.querySelector('.seat__stamp-title'),
        stampDetail: seatEl.querySelector('.seat__stamp-detail'),
        stepButtons: seatEl.querySelectorAll('.seat__step'),
        counters: seatEl.querySelector('.seat__counters'),
        marks: seatEl.querySelector('.seat__marks'),
        tray: seatEl.querySelector('.seat__tray'),
        bg: seatEl.querySelector('.seat__bg'),
        bgArt: seatEl.querySelector('.seat__bg-art'),
        avatar: seatEl.querySelector('.seat__avatar'),
        avatarSrc: '',
        commander: seatEl.querySelector('.commander-card'),
        pending: 0,
        pendingTimer: null,
        entranceTimer: null,
        // What each counter chip read at the last render, so only a chip whose
        // number actually moved gets the bump.
        chipValues: null
      };

      bindName(view);
      Array.prototype.forEach.call(view.stepButtons, function (button) {
        bindHold(button, index, Number(button.dataset.delta));
      });
      seatEl.querySelector('.seat__rotate').addEventListener('click', function () {
        rotateSeat(index);
      });
      view.entrance.addEventListener('click', function (event) {
        event.stopPropagation();
        if (event.ctrlKey || event.metaKey) skipEntrance();
        // New game: until every seat is taken, a tap on a cover opens that
        // seat's picker, to choose, or to change a choice already made.
        else if (!STATIC_SITE && state.lobby && !lobbyReady()) openSeatPicker(index);
        else revealEntrance(index);
      });
      if (view.taxAsk) {
        view.taxAsk.addEventListener('click', function (event) {
          event.stopPropagation();
          var button = event.target.closest('[data-tax-answer]');
          if (button) answerTaxRaise(index, null, button.dataset.taxAnswer === 'yes');
        });
      }
      if (view.seatPick) {
        view.seatPick.addEventListener('click', function (event) {
          event.stopPropagation();
          if (event.target.closest('.seat__pick-close')) closeSeatPicker();
        });
      }
      view.commander.addEventListener('click', function (event) {
        event.stopPropagation();
        animateCommander(index);
      });

      // Any chip opens this seat's tray; the tray itself handles its buttons.
      view.counters.addEventListener('click', function (event) {
        if (event.target.closest('.counter-chip')) openTray(index);
      });

      /* Delegated, because renderMarks replaces these elements wholesale. The
         capture is taken on this container rather than the token, so it
         survives whatever happens to the token underneath. */
      view.marks.addEventListener('pointerdown', function (event) {
        beginTokenDrag(event, index);
      });
      view.marks.addEventListener('pointermove', moveTokenDrag);
      view.marks.addEventListener('pointerup', endTokenDrag);
      view.marks.addEventListener('pointercancel', cancelTokenDrag);

      view.tray.addEventListener('click', function (event) {
        var button = event.target.closest('button');
        if (!button) return;
        if (button.dataset.trayClose) {
          closeTrays();
          return;
        }
        if (button.dataset.trayOut) {
          setOut(index, button.dataset.trayOut);
          return;
        }
        if (button.dataset.trayWinner) {
          declareWinner(index);
          return;
        }
        if (button.dataset.trayUndo) {
          undoLastDamage(index);
          return;
        }
        if (button.dataset.trayClearImage) {
          clearSeatImage(index);
          return;
        }
        if (button.dataset.trayClearPortrait) {
          setSeatPortrait(index, null);
          return;
        }
        if (button.dataset.traySwatch) {
          setSeatColor(index, button.dataset.traySwatch);
          return;
        }
        if (button.dataset.trayReframe) {
          reframeSeatImage(index);
          return;
        }
        if (button.dataset.trayToggle) {
          toggleTrayPanel(index, button.dataset.trayToggle);
          return;
        }
        if (button.dataset.trayPanelClose) {
          toggleTrayPanel(index, null);
          return;
        }
        if (button.dataset.traySetup) {
          closeTrays();
          openSeatSetup(index);
          return;
        }
        if (button.dataset.trayPick) {
          closeTrays();
          openSeatPicker(index);
          return;
        }
        if (button.dataset.designation) {
          setDesignation(index, button.dataset.designation);
          return;
        }
        if (button.dataset.emblemAdd) {
          addEmblem(index, button.dataset.emblemAdd);
          return;
        }
        if (button.dataset.emblemRemove) {
          removeEmblem(index, button.dataset.emblemRemove);
          return;
        }
        if (button.dataset.counter) {
          changeCounter(index, button.dataset.counter, Number(button.dataset.source), Number(button.dataset.amount));
        }
      });

      view.tray.addEventListener('input', function (event) {
        if (event.target.dataset.trayColor) setSeatColor(index, event.target.value);
        if (event.target.dataset.emblemSearch) renderEmblemPicker(index);
        if (event.target.dataset.trayBrightness) previewBackgroundBrightness(index, event.target.value);
      });

      view.tray.addEventListener('change', function (event) {
        if (event.target.dataset.trayBrightness) {
          setBackgroundBrightness(index, event.target.value);
          return;
        }
        if (event.target.dataset.trayPortrait) {
          var picture = event.target.files && event.target.files[0];
          event.target.value = '';
          if (!picture || picture.type.slice(0, 6) !== 'image/') return;
          readImage(picture, function (image) {
            if (image) setSeatPortrait(index, encodePortrait(image));
            else gameAlert('That file could not be read as a picture.');
          });
          return;
        }
        if (event.target.dataset.trayImage) {
          var file = event.target.files && event.target.files[0];
          // Cleared so picking the same file again still counts as a change.
          event.target.value = '';
          if (!file || file.type.slice(0, 6) !== 'image/') return;
          readImage(file, function (image) {
            if (image) openImageCrop(index, image, { file: file });
            else gameAlert('That file could not be read as a picture.');
          });
        }
      });

      bindImageDrop(view, index);
      bindCommanderDrop(view, index);
      view.secondCommander = view.commander.cloneNode(true);
      view.secondCommander.classList.add('commander-card--second');
      view.commander.parentNode.appendChild(view.secondCommander);
      view.secondCommander.addEventListener('click', function (event) {
        event.stopPropagation();
        animateCommander(index, true);
      });
      bindCommanderDrop({ commander: view.secondCommander, el: view.el }, index, true);

      seatViews.push(view);
      table.appendChild(node);
    });
  }

  function bindName(view) {
    view.name.addEventListener('blur', function () {
      var text = view.name.textContent.replace(/\s+/g, ' ').trim().slice(0, 18);
      if (!text) text = SEAT_DEFAULTS[view.index].name;
      state.seats[view.index].name = text;
      view.name.textContent = text;
      saveState();
      pushPlayerNames();
    });

    view.name.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        view.name.blur();
      }
    });
  }

  /* Press-and-hold repeats, accelerating from 4/s to ~14/s, so dropping a
     player from 40 to 0 does not need forty taps. */
  function bindHold(button, seatIndex, amount) {
    var timer = null;
    var holding = false;

    function stop() {
      holding = false;
      window.clearTimeout(timer);
      timer = null;
      button.classList.remove('is-held');
    }

    function repeat(interval) {
      timer = window.setTimeout(function () {
        if (!holding) return;
        rippleButton(button);
        var playerIsAlive = changeLife(seatIndex, amount,
          amount < 0 ? { damage: true, dealer: state.currentPlayer } : null);
        if (!playerIsAlive) {
          stop();
          return;
        }
        // A life change can open an elimination/winner prompt, which cancels
        // every active hold before the blocking system dialog appears.
        if (holding) repeat(Math.max(70, interval - 20));
      }, interval);
    }

    button.addEventListener('pointerdown', function (event) {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      stop();
      holding = true;
      button.setPointerCapture(event.pointerId);
      rippleButton(button);
      var playerIsAlive = changeLife(seatIndex, amount,
        amount < 0 ? { damage: true, dealer: state.currentPlayer } : null);

      // Elimination is also a hard stop in its own right. Relying only on the
      // confirmation dialog to call stop() left an eliminated seat's repeat
      // alive in paths where no prompt was shown (for example, an already-out
      // player), and a swallowed pointer-up then let it run indefinitely.
      if (!playerIsAlive) {
        stop();
        return;
      }
      if (!holding) return;
      timer = window.setTimeout(function () {
        if (!holding) return;
        button.classList.add('is-held');
        repeat(240);
      }, 420);
    });

    ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(function (type) {
      button.addEventListener(type, stop);
    });
    lifeHoldStops.push(stop);
  }

  function stopAllLifeHolds() {
    lifeHoldStops.forEach(function (stop) { stop(); });
  }

  /* A ring of the button's own colour (red for loss, green for gain) spreading
     out from under the finger, once per step — so a held button visibly
     repeats. */
  function rippleButton(button) {
    play(button, [
      { opacity: 0.9, scale: '0.5' },
      { opacity: 0, scale: '1.4' }
    ], { duration: 420, easing: 'ease-out', pseudoElement: '::after' });
  }

  /* The table's own yes/no and notice window, in place of the browser's
     confirm() and alert(): those take Chrome out of fullscreen, which on the
     table screen and a phone means the whole layout jumps mid-game. Each asks
     and answers through a promise; several in a row are shown one at a time.
     Escape, or a later tap outside the window, is "no". The backdrop uses
     pointerdown rather than click: on touch Chrome the click produced by the
     same release that opened a window can otherwise land on its new backdrop
     and dismiss it straight away.

     options: { yes: 'Eliminate', no: 'Keep them in', danger: true } */
  var askQueue = [];
  var askSeq = 0;

  function gameConfirm(message, options) {
    // A held life button must not keep counting behind the question.
    stopAllLifeHolds();
    return new Promise(function (resolve) {
      var ask = { id: ++askSeq, message: message, options: options || {}, resolve: resolve, notice: false };
      // A question a phone can answer too keeps hold of its place in the queue.
      if (ask.options.handle) ask.options.handle.ask = ask;
      askQueue.push(ask);
      if (askQueue.length === 1) showNextAsk();
    });
  }

  /* A question answered somewhere else (a player's phone): it goes from the
     table as if tapped here, and the next one, if any, takes its place. */
  function answerAskElsewhere(ask, value) {
    var at = askQueue.indexOf(ask);
    if (at === -1) return;
    if (at === 0) {
      answerAsk(value);
      return;
    }
    askQueue.splice(at, 1);
    ask.resolve(value);
    scheduleRemoteSnapshot();
  }

  function gameAlert(message) {
    stopAllLifeHolds();
    return new Promise(function (resolve) {
      askQueue.push({ id: ++askSeq, message: message, options: {}, resolve: resolve, notice: true });
      if (askQueue.length === 1) showNextAsk();
    });
  }

  function showNextAsk() {
    var ask = askQueue[0];
    var dialog = document.getElementById('table-ask');
    if (!ask) return;
    if (!dialog || !dialog.showModal) {
      // A page without the window (an old cached copy): answer the safe way.
      askQueue.shift();
      ask.resolve(false);
      showNextAsk();
      return;
    }
    var paragraphs = String(ask.message).split(/\n\s*\n/);
    document.getElementById('table-ask-title').textContent = paragraphs[0];
    document.getElementById('table-ask-text').innerHTML = paragraphs.slice(1).map(function (text) {
      return '<p>' + escapeHtml(text) + '</p>';
    }).join('');
    var yes = document.getElementById('table-ask-yes');
    var no = document.getElementById('table-ask-no');
    yes.textContent = ask.notice ? 'OK' : (ask.options.yes || 'Yes');
    no.textContent = ask.options.no || 'Cancel';
    no.hidden = ask.notice;
    yes.classList.toggle('is-danger', !!ask.options.danger);
    if (!dialog.open) dialog.showModal();
    yes.focus();
    scheduleRemoteSnapshot();
  }

  function answerAsk(value) {
    var ask = askQueue.shift();
    var dialog = document.getElementById('table-ask');
    if (dialog && dialog.open && !askQueue.length) dialog.close();
    if (ask) ask.resolve(ask.notice ? true : value);
    if (askQueue.length) showNextAsk();
    // The table remote shows the question while it is up.
    scheduleRemoteSnapshot();
  }

  function bindAskDialog() {
    var dialog = document.getElementById('table-ask');
    if (!dialog) return;
    document.getElementById('table-ask-yes').addEventListener('click', function () { answerAsk(true); });
    document.getElementById('table-ask-no').addEventListener('click', function () { answerAsk(false); });
    // Escape closes a modal dialog by itself: count it as "no".
    dialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      answerAsk(false);
    });
    // Do not use `click` here. A dialog opened while handling a touch can be
    // installed below that touch before its synthetic click is dispatched;
    // treating that click as a backdrop press made the dialog flash and close
    // immediately on Android Chrome. A subsequent pointerdown is unambiguously
    // a new, intentional tap outside the window.
    dialog.addEventListener('pointerdown', function (event) {
      if (event.target === dialog) answerAsk(false);
    });
  }

  /* ---------------------------------------------------------- screen tint -- */

  /* A whole-display flash for the two commonest actions, so a player watching
     their own corner still catches that something landed somewhere else — and,
     since it spreads from the seat it happened to, where. Red for damage, green
     for healing; the colours live in css/style.css.

     The flash rises, holds and fades on CSS transitions. Another press of the
     same kind while it is still up renews the hold instead of starting over,
     so a held +/- keeps the table tinted for as long as it is held (the same
     as the room lights do) rather than strobing at the repeat rate. */
  function flashScreen(kind, seatIndex) {
    var tint = document.getElementById('screen-tint');
    if (!tint) return;
    var now = window.performance.now();
    // A held button is marked before its first repeat lands, so the tint holds
    // from that repeat on; a quick burst of taps is caught by the timing.
    var sustained = !!document.querySelector('.seat__step.is-held') ||
      (kind === flashScreen.kind && now - flashScreen.at < SCREEN_TINT_SUSTAIN_MS);
    flashScreen.kind = kind;
    flashScreen.at = now;

    // Each colour keeps its own origin, so the one fading out stays where it
    // was while the other rises from its own seat.
    var layer = kind === 'heal' ? 'heal' : 'damage';
    var origin = SEAT_ORIGIN[seatIndex] || [50, 50];
    tint.style.setProperty('--' + layer + '-x', origin[0] + '%');
    tint.style.setProperty('--' + layer + '-y', origin[1] + '%');
    tint.style.setProperty('--tint-attack', SCREEN_TINT_ATTACK_MS + 'ms');
    tint.style.setProperty('--tint-fade',
      Math.max(0, SCREEN_TINT_MS - SCREEN_TINT_ATTACK_MS - SCREEN_TINT_HOLD_MS) + 'ms');
    // Dropping the other colour fades it out as this one fades in.
    tint.classList.remove(layer === 'heal' ? 'is-damage' : 'is-heal');
    tint.classList.add('is-' + layer);
    window.clearTimeout(flashScreen.timer);
    flashScreen.timer = window.setTimeout(function () {
      tint.classList.remove('is-damage', 'is-heal');
    }, SCREEN_TINT_ATTACK_MS + (sustained ? SCREEN_TINT_SUSTAIN_MS : SCREEN_TINT_HOLD_MS));
  }

  /* --------------------------------------------------------------- actions -- */

  /* ---------------------------------------------------------------- stats -- */

  /* What each player did this game. Damage has no source on this table — the
     buttons are on the panel that takes it — so it is credited to whoever's
     turn it is: life an opponent loses on your turn is damage you dealt, and
     life lost on your own turn (paid life, a blocker's damage) is only damage
     taken. Commander damage has a real source and is read straight off the
     counters. */
  function freshSeatStats() {
    return {
      turns: 0,
      turnMs: 0,
      longestTurnMs: 0,
      damageDealt: 0,
      damageTaken: 0,
      lifeGained: 0,
      poisonDealt: 0,
      // The largest single burst of damage dealt to one opponent.
      biggestHit: 0,
      // null until the total first settles below where it started.
      lowestLife: null,
      // The seat that took this player out, or null.
      killedBy: null
    };
  }

  /* A new game's clock waits, held at zero, until play begins: the first
     player picked (after the entrance announcements, when they are on), the
     first pass of the turn, or the first life change. */
  function freshStats() {
    var now = Date.now();
    return {
      startedAt: now,
      // Set when the game ends, which stops the clocks and the counting.
      endedAt: null,
      // Set while the clock is stopped: every timer reads as of this moment.
      pausedAt: now,
      // Stopped because the game has not begun yet, rather than by hand.
      waiting: true,
      // The last turn counted, so a pass undone with Backspace can reopen it.
      lastTurn: null,
      seats: [0, 1, 2, 3].map(freshSeatStats),
      // This game's id in game_history.json and the Drive inbox, made here so
      // a game sent twice, or saved here and sent too, is still one game.
      gameId: newGameId(),
      // What happened when, for the saved game: a 'turn' at the end of every
      // counted turn with everyone's life and poison, an 'out' at every
      // elimination. Seats by index; names are filled in when it is saved.
      timeline: [],
      // The id and contents of the result last saved, sent or downloaded. A
      // different result for the same game gets a new id that replaces it.
      handedOut: null
    };
  }

  function newGameId() {
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.prototype.map.call(bytes, function (byte) {
      return (byte < 16 ? '0' : '') + byte.toString(16);
    }).join('');
  }

  /* Seconds of game time, the same clock as the game's duration. */
  function gameSeconds() {
    return Math.max(0, Math.round((clockNow() - state.stats.startedAt) / 1000));
  }

  function recordTimeline(event) {
    event.t = gameSeconds();
    state.stats.timeline.push(event);
  }

  function loadStats(saved) {
    var base = freshStats();
    if (!saved || typeof saved !== 'object') return base;
    var now = Date.now();
    if (Number.isFinite(saved.startedAt) && saved.startedAt <= now) base.startedAt = saved.startedAt;
    if (Number.isFinite(saved.endedAt) && saved.endedAt >= base.startedAt && saved.endedAt <= now) {
      base.endedAt = saved.endedAt;
    }
    // An older save without these was a running clock.
    base.pausedAt = Number.isFinite(saved.pausedAt) && saved.pausedAt >= base.startedAt && saved.pausedAt <= now
      ? saved.pausedAt : null;
    base.waiting = base.pausedAt !== null && saved.waiting === true;
    var last = saved.lastTurn;
    if (last && TABLE_RING.indexOf(last.seat) !== -1 && Number.isFinite(last.startedAt) &&
        Number.isFinite(last.ms) && Number.isFinite(last.longestBefore)) {
      base.lastTurn = { seat: last.seat, startedAt: last.startedAt, ms: last.ms, longestBefore: last.longestBefore };
    }
    if (typeof saved.gameId === 'string' && /^[0-9a-f]{32}$/.test(saved.gameId)) base.gameId = saved.gameId;
    if (Array.isArray(saved.timeline)) {
      base.timeline = saved.timeline.filter(function (event) {
        return event && typeof event === 'object' && typeof event.type === 'string' &&
          Number.isFinite(event.t) && TABLE_RING.indexOf(event.seat) !== -1;
      });
    }
    var handed = saved.handedOut;
    if (handed && typeof handed.id === 'string' && typeof handed.fingerprint === 'string') {
      base.handedOut = { id: handed.id, fingerprint: handed.fingerprint };
    }
    if (Array.isArray(saved.seats)) {
      base.seats.forEach(function (seat, index) {
        var from = saved.seats[index];
        if (!from || typeof from !== 'object') return;
        Object.keys(seat).forEach(function (key) {
          if (key === 'lowestLife') {
            if (Number.isFinite(from.lowestLife)) seat.lowestLife = from.lowestLife;
          } else if (key === 'killedBy') {
            if (TABLE_RING.indexOf(from.killedBy) !== -1 && from.killedBy !== index) seat.killedBy = from.killedBy;
          } else if (Number.isFinite(from[key])) {
            seat[key] = Math.max(0, from[key]);
          }
        });
      });
    }
    return base;
  }

  /* Life changes arrive one press at a time. Each seat's run of presses is
     netted as it goes, so the statistics stay current without counting a
     correction twice. */
  function recordLifeChange(seatIndex, amount, dealer) {
    var stats = state.stats;
    if (stats.endedAt) return null;
    // A life total moving means the game is under way.
    if (stats.waiting) startGameClock();
    var batch = statBatches[seatIndex];
    // A new damage source starts its own burst, so commander damage is
    // credited to its commander rather than whoever damaged this seat first.
    if (batch && dealer !== undefined && batch.dealer !== dealer) {
      closeStatBatch(seatIndex);
      batch = null;
    }
    if (!batch) batch = statBatches[seatIndex] = {
      net: 0, dealer: dealer === undefined ? state.currentPlayer : dealer, timer: null
    };
    var before = batch.net;
    var after = before + amount;
    batch.net = after;
    var lost = Math.max(0, -after) - Math.max(0, -before);
    var gained = Math.max(0, after) - Math.max(0, before);
    stats.seats[seatIndex].damageTaken += lost;
    stats.seats[seatIndex].lifeGained += gained;
    if (batch.dealer !== seatIndex) stats.seats[batch.dealer].damageDealt += lost;
    window.clearTimeout(batch.timer);
    batch.timer = window.setTimeout(function () {
      closeStatBatch(seatIndex);
      saveState();
    }, STAT_BATCH_MS);
    return batch;
  }

  function closeStatBatch(seatIndex) {
    var batch = statBatches[seatIndex];
    if (!batch) return;
    window.clearTimeout(batch.timer);
    statBatches[seatIndex] = null;
    var stats = state.stats;
    if (batch.net < 0 && batch.dealer !== seatIndex) {
      var dealer = stats.seats[batch.dealer];
      dealer.biggestHit = Math.max(dealer.biggestHit, -batch.net);
    }
    var life = state.seats[seatIndex].life;
    var mine = stats.seats[seatIndex];
    if (life < state.startingLife && (mine.lowestLife === null || life < mine.lowestLife)) mine.lowestLife = life;
  }

  function closeStatBatches() {
    TABLE_RING.forEach(closeStatBatch);
  }

  /* Poison has no source either; `applied` is the change after clamping. */
  function recordPoison(seatIndex, applied) {
    var dealer = state.currentPlayer;
    if (state.stats.endedAt || dealer === seatIndex || !applied) return;
    var stats = state.stats.seats[dealer];
    stats.poisonDealt = Math.max(0, stats.poisonDealt + applied);
  }

  /* The turn that is up is over: add it to that player's time. */
  function closeTurn() {
    closeStatBatches();
    var stats = state.stats;
    if (stats.endedAt) return;
    var ms = clockNow() - state.turnStartedAt;
    if (ms < STAT_TURN_MIN_MS) return;
    var seat = stats.seats[state.currentPlayer];
    stats.lastTurn = {
      seat: state.currentPlayer, startedAt: state.turnStartedAt, ms: ms, longestBefore: seat.longestTurnMs
    };
    seat.turns += 1;
    seat.turnMs += ms;
    seat.longestTurnMs = Math.max(seat.longestTurnMs, ms);
    recordTimeline({
      type: 'turn',
      turn: stats.timeline.filter(function (event) { return event.type === 'turn'; }).length + 1,
      seat: state.currentPlayer,
      seconds: Math.round(ms / 1000),
      life: state.seats.map(function (each) { return each.life; }),
      poison: state.seats.map(function (each) { return each.poison; })
    });
  }

  /* Going back to the player whose turn was just counted means the pass was a
     mistake: take that turn back off their record and let its clock carry on
     from where it started, the slip included. */
  function reopenTurn(index) {
    var stats = state.stats;
    var last = stats.lastTurn;
    if (!last || last.seat !== index || stats.endedAt) return false;
    closeStatBatches();
    var seat = stats.seats[index];
    seat.turns = Math.max(0, seat.turns - 1);
    seat.turnMs = Math.max(0, seat.turnMs - last.ms);
    seat.longestTurnMs = last.longestBefore;
    state.turnStartedAt = last.startedAt;
    stats.lastTurn = null;
    for (var i = stats.timeline.length - 1; i >= 0; i--) {
      var event = stats.timeline[i];
      if (event.type !== 'turn') continue;
      if (event.seat === index) stats.timeline.splice(i, 1);
      break;
    }
    return true;
  }

  /* Picking the first player is when play really begins. Until a turn has
     been counted, anything before it was setting up. */
  function markGameStart() {
    var played = state.stats.seats.some(function (seat) { return seat.turns > 0; });
    if (!played) state.stats = freshStats();
    startGameClock();
  }

  /* --------------------------------------------------------------- clock -- */

  /* "Now" for every game timer: the moment the clock stopped, while it is
     stopped, so the turn badge, turn times and game time all stand still. */
  function clockNow() {
    return state.stats.pausedAt || Date.now();
  }

  function isClockStopped() {
    return state.stats.pausedAt !== null && !state.stats.endedAt;
  }

  function pauseClock() {
    var stats = state.stats;
    if (stats.pausedAt !== null || stats.endedAt) return;
    stats.pausedAt = Date.now();
  }

  /* Start again from where it stopped: every running start time moves on by
     the length of the stop, so none of it is counted. */
  function resumeClock() {
    var stats = state.stats;
    stats.waiting = false;
    if (stats.pausedAt === null) return;
    var gap = Math.max(0, Date.now() - stats.pausedAt);
    stats.pausedAt = null;
    state.turnStartedAt += gap;
    stats.startedAt += gap;
    if (stats.lastTurn) stats.lastTurn.startedAt += gap;
  }

  function startGameClock() {
    if (state.stats.waiting) resumeClock();
  }

  /* Hold the clock until play begins, as a new game does: for the entrance
     covers going back over the players. A game already under way keeps its
     numbers and just stops. */
  function waitForGameStart() {
    var played = state.stats.seats.some(function (seat) { return seat.turns > 0; });
    if (!played) {
      state.stats = freshStats();
      state.turnStartedAt = state.stats.startedAt;
    } else {
      pauseClock();
      state.stats.waiting = true;
    }
  }

  /* Back to 0:00 for the game and every player's turn times, keeping the
     damage and the rest. A stopped clock stays stopped, now at zero. */
  function resetClock() {
    var stats = state.stats;
    var now = Date.now();
    closeStatBatches();
    stats.seats.forEach(function (seat) {
      seat.turns = 0;
      seat.turnMs = 0;
      seat.longestTurnMs = 0;
    });
    stats.lastTurn = null;
    // The turns go with the turn times; what else happened stays, at 0:00.
    stats.timeline = stats.timeline.filter(function (event) { return event.type !== 'turn'; });
    stats.timeline.forEach(function (event) { event.t = 0; });
    stats.startedAt = now;
    state.turnStartedAt = now;
    if (stats.pausedAt !== null) stats.pausedAt = now;
    if (stats.endedAt) stats.endedAt = now;
  }

  function endGameStats() {
    if (state.stats.endedAt) return;
    closeTurn();
    state.stats.endedAt = clockNow();
    state.stats.pausedAt = null;
    state.stats.waiting = false;
    state.stats.lastTurn = null;
  }

  /* The game turned out not to be over: carry on, with a fresh turn for
     whoever is up, so the celebration is not counted as play. */
  function resumeGameStats() {
    if (!state.stats.endedAt) return;
    state.stats.endedAt = null;
    state.turnStartedAt = Date.now();
    lastRecap = null;
    hideGameRecap();
  }

  /* Who gets the kill: the commander that dealt 21, or else whoever's turn it
     was. A concession, or going out on your own turn, is nobody's. */
  function killerOf(seatIndex, activeIndex) {
    var seat = state.seats[seatIndex];
    if (seat.out && seat.outReason === 'conceded') return null;
    for (var slot = 0; slot < seat.commander.length; slot++) {
      if (slot % 4 !== seatIndex && seat.commander[slot] >= COMMANDER_LETHAL) return slot % 4;
    }
    return activeIndex !== seatIndex && TABLE_RING.indexOf(activeIndex) !== -1 ? activeIndex : null;
  }

  function commanderDealtBy(dealer) {
    return state.seats.reduce(function (sum, victim, index) {
      return index === dealer ? sum : sum + victim.commander[dealer] + victim.commander[dealer + 4];
    }, 0);
  }

  /* One player's numbers as of now, the turn in progress included. */
  function seatStats(index) {
    var stats = state.stats;
    var mine = stats.seats[index];
    var live = !stats.endedAt && index === state.currentPlayer
      ? Math.max(0, clockNow() - state.turnStartedAt) : 0;
    var counting = live >= STAT_TURN_MIN_MS;
    var turns = mine.turns + (counting ? 1 : 0);
    var playMs = mine.turnMs + (counting ? live : 0);
    var life = state.seats[index].life;
    var lowest = mine.lowestLife === null ? state.startingLife : mine.lowestLife;
    return {
      playMs: playMs,
      turns: turns,
      avgTurnMs: turns ? playMs / turns : 0,
      longestTurnMs: Math.max(mine.longestTurnMs, counting ? live : 0),
      damageDealt: mine.damageDealt,
      commanderDealt: commanderDealtBy(index),
      poisonDealt: mine.poisonDealt,
      biggestHit: mine.biggestHit,
      lifeGained: mine.lifeGained,
      damageTaken: mine.damageTaken,
      lowestLife: Math.min(lowest, life),
      kills: stats.seats.filter(function (seat) { return seat.killedBy === index; }).length,
      killedBy: mine.killedBy
    };
  }

  function gameDurationMs() {
    var stats = state.stats;
    return Math.max(0, (stats.endedAt || clockNow()) - stats.startedAt);
  }

  /* The rows of the stats table, in reading order. `lead` marks the highest
     value in the row; `optional` rows are left out while nobody has any. */
  var STAT_ROWS = [
    { key: 'playMs', label: 'Play time', clock: true, lead: true },
    { key: 'turns', label: 'Turns' },
    { key: 'avgTurnMs', label: 'Avg turn', clock: true, lead: true },
    { key: 'longestTurnMs', label: 'Longest turn', clock: true, lead: true },
    { key: 'damageDealt', label: 'Damage dealt', lead: true },
    { key: 'commanderDealt', label: 'Commander damage', lead: true },
    { key: 'biggestHit', label: 'Biggest hit', lead: true },
    { key: 'poisonDealt', label: 'Poison given', lead: true, optional: true },
    { key: 'lifeGained', label: 'Life gained', lead: true },
    { key: 'damageTaken', label: 'Damage taken' },
    { key: 'lowestLife', label: 'Lowest life' },
    { key: 'kills', label: 'Eliminations', lead: true }
  ];

  function statText(row, value) {
    return row.clock ? formatClock(value) : String(value);
  }

  function gameSummaryText() {
    var turns = TABLE_RING.reduce(function (sum, index) { return sum + seatStats(index).turns; }, 0);
    var stats = state.stats;
    var status = stats.endedAt ? '' : stats.waiting ? ' · clock waiting for the game to start'
      : stats.pausedAt !== null ? ' so far · clock stopped' : ' so far';
    return 'Game time ' + formatClock(gameDurationMs()) + ' · ' + turns + (turns === 1 ? ' turn' : ' turns') + status;
  }

  /* Every player side by side, columns in `order` (seat indexes). */
  function statsTableHtml(order) {
    var all = order.map(seatStats);
    var head = '<tr><th scope="col"></th>' + order.map(function (index) {
      return '<th scope="col" style="--player-color:' + seatColor(index) + '">' + escapeHtml(state.seats[index].name) + '</th>';
    }).join('') + '</tr>';
    var body = STAT_ROWS.filter(function (row) {
      return !row.optional || all.some(function (stats) { return stats[row.key] > 0; });
    }).map(function (row) {
      var top = Math.max.apply(null, all.map(function (stats) { return stats[row.key]; }));
      return '<tr><th scope="row">' + escapeHtml(row.label) + '</th>' + all.map(function (stats) {
        var lead = row.lead && top > 0 && stats[row.key] === top;
        return '<td' + (lead ? ' class="is-lead"' : '') + '>' + statText(row, stats[row.key]) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var outBy = '<tr><th scope="row">Taken out by</th>' + all.map(function (stats) {
      var by = stats.killedBy;
      return '<td>' + (by === null ? '—' : '<span style="color:' + seatColor(by) + '">' +
        escapeHtml(state.seats[by].name) + '</span>') + '</td>';
    }).join('') + '</tr>';
    return '<table class="stats-table"><thead>' + head + '</thead><tbody>' + body + outBy + '</tbody></table>';
  }

  /* The tray's one-line version, for the player it belongs to. */
  var TRAY_STATS = [
    { key: 'playMs', label: 'Time', clock: true },
    { key: 'turns', label: 'Turns' },
    { key: 'avgTurnMs', label: 'Avg turn', clock: true },
    { key: 'damageDealt', label: 'Dealt' },
    { key: 'lifeGained', label: 'Gained' },
    { key: 'kills', label: 'Kills' }
  ];

  function renderTrayStats(seatIndex) {
    var view = seatViews[seatIndex];
    var box = view && !view.tray.hidden && view.tray.querySelector('[data-tray-stats]');
    if (!box) return;
    var stats = seatStats(seatIndex);
    if (box.closest('[data-tray-panel]').hidden) return;
    var html = TRAY_STATS.map(function (row) {
      return '<span class="tray__stat"><strong>' + statText(row, stats[row.key]) + '</strong>' +
        '<small>' + escapeHtml(row.label) + '</small></span>';
    }).join('');
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  function renderStatsDialog() {
    var dialog = document.getElementById('stats-dialog');
    if (!dialog || !dialog.open) return;
    document.getElementById('stats-summary').textContent = gameSummaryText();
    document.getElementById('stats-table').innerHTML = statsTableHtml(TABLE_RING);
  }

  function openStatsDialog() {
    var dialog = document.getElementById('stats-dialog');
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    renderStatsDialog();
  }

  /* Once a second: the clocks in whatever is showing statistics. */
  function refreshLiveStats() {
    TABLE_RING.forEach(renderTrayStats);
    renderStatsDialog();
  }

  /* ---------------------------------------------------------- game recap -- */

  /* Shown between the celebration and the result form. The awards are the
     shared ones in js/game-stats.js, so the leaderboard and the public site
     give the same ones for this game once it is saved. */

  /* A seat's numbers in the shape js/game-stats.js works with. */
  function sharedSeatStats(index) {
    var s = seatStats(index);
    return {
      seat: index,
      name: state.seats[index].name,
      alive: isAlive(state.seats[index]),
      turns: s.turns,
      playSeconds: s.playMs / 1000,
      avgTurnSeconds: s.avgTurnMs / 1000,
      longestTurnSeconds: s.longestTurnMs / 1000,
      damageDealt: s.damageDealt,
      commanderDealt: s.commanderDealt,
      poisonDealt: s.poisonDealt,
      biggestHit: s.biggestHit,
      lifeGained: s.lifeGained,
      damageTaken: s.damageTaken,
      lowestLife: s.lowestLife,
      eliminations: s.kills,
      eliminatedBy: s.killedBy === null ? null : state.seats[s.killedBy].name
    };
  }

  function recapAwards() {
    if (!window.GameStats) return [];
    return window.GameStats.awards(TABLE_RING.map(sharedSeatStats), { startingLife: state.startingLife });
  }

  var RECAP_COLUMNS = [
    { key: 'playMs', label: 'Time', clock: true, lead: true },
    { key: 'turns', label: 'Turns' },
    { key: 'avgTurnMs', label: 'Avg turn', clock: true, lead: true },
    { key: 'longestTurnMs', label: 'Longest', clock: true, lead: true },
    { key: 'damageDealt', label: 'Dealt', lead: true },
    { key: 'commanderDealt', label: 'Cmdr', lead: true },
    { key: 'lifeGained', label: 'Gained', lead: true },
    { key: 'damageTaken', label: 'Taken' },
    { key: 'lowestLife', label: 'Lowest' },
    { key: 'kills', label: 'Kills', lead: true }
  ];

  function recapTableHtml(ranking) {
    var rows = ranking.map(function (result) { return { rank: result.rank, index: result.index, stats: seatStats(result.index) }; });
    var tops = {};
    RECAP_COLUMNS.forEach(function (col) {
      tops[col.key] = Math.max.apply(null, rows.map(function (row) { return row.stats[col.key]; }));
    });
    return '<table class="recap-table"><thead><tr><th scope="col">#</th><th scope="col">Player</th>' +
      RECAP_COLUMNS.map(function (col) { return '<th scope="col">' + col.label + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (row) {
        var by = row.stats.killedBy;
        return '<tr style="--player-color:' + seatColor(row.index) + '">' +
          '<td class="recap-table__rank">' + row.rank + '</td>' +
          '<th scope="row" class="recap-table__name">' + escapeHtml(state.seats[row.index].name) +
          (by === null ? '' : '<small>out to ' + escapeHtml(state.seats[by].name) + '</small>') + '</th>' +
          RECAP_COLUMNS.map(function (col) {
            var value = row.stats[col.key];
            var lead = col.lead && tops[col.key] > 0 && value === tops[col.key];
            return '<td' + (lead ? ' class="is-lead"' : '') + '>' + statText(col, value) + '</td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
  }

  function recapHtml(recap) {
    var isDraw = recap.outcome === 'draw';
    var winner = recap.ranking[0].index;
    var survivors = recap.ranking.filter(function (result) { return result.rank === 1; });
    var eliminations = state.stats.seats.filter(function (seat) { return seat.killedBy !== null; }).length;
    var turns = TABLE_RING.reduce(function (sum, index) { return sum + seatStats(index).turns; }, 0);
    var headline = isDraw
      ? '<strong class="game-recap__name">Draw</strong><span class="game-recap__between">' +
        survivors.map(function (result) {
          return '<span style="color:' + seatColor(result.index) + '">' + escapeHtml(state.seats[result.index].name) + '</span>';
        }).join(' · ') + '</span>'
      : '<strong class="game-recap__name" style="color:' + seatColor(winner) + '">' +
        escapeHtml(state.seats[winner].name) + '</strong><span class="game-recap__between">wins the game</span>';
    var facts = [
      ['Game time', formatClock(gameDurationMs())],
      ['Turns', String(turns)],
      ['Eliminated', String(eliminations)]
    ];
    var awards = recapAwards();
    return '<div class="game-recap__lead">' +
      '<span class="game-recap__eyebrow">' + (isDraw ? 'Game over · draw' : 'Game over') + '</span>' +
      headline +
      '<dl class="game-recap__facts">' + facts.map(function (fact) {
        return '<div><dt>' + fact[0] + '</dt><dd>' + fact[1] + '</dd></div>';
      }).join('') + '</dl>' +
      '<div class="game-recap__actions">' +
      '<button class="game-recap__continue" type="button" data-recap-continue="1">' +
      (recap.onContinue ? 'Register the game →' : 'Close') + '</button>' +
      (recap.onContinue ? '<button class="game-recap__later" type="button" data-recap-later="1">Not now</button>' : '') +
      '</div>' +
      '</div>' +
      '<div class="game-recap__body">' +
      (awards.length ? '<ol class="game-recap__awards">' + awards.map(function (entry, position) {
        var lead = entry.winners[0];
        return '<li class="recap-award" style="--player-color:' + seatColor(lead.seat) + ';--order:' + position + '">' +
          window.GameStats.icon(entry.award.icon, 'recap-award__icon') +
          '<span class="recap-award__title">' + escapeHtml(entry.award.title) + '</span>' +
          '<span class="recap-award__who">' + entry.winners.map(function (s) {
            return '<span style="color:' + seatColor(s.seat) + '">' + escapeHtml(s.name) + '</span>';
          }).join(' &amp; ') + '</span>' +
          '<span class="recap-award__value">' + escapeHtml(entry.value) + '</span>' +
          '<span class="recap-award__note">' + escapeHtml(entry.detail) + '</span>' +
          '</li>';
      }).join('') + '</ol>' : '') +
      recapTableHtml(recap.ranking) +
      '</div>';
  }

  var gameRecap = null;

  /* outcome is 'win' or 'draw'; ranking is what the result form will be
     prefilled with. onContinue runs when either side taps through, or is
     null for a second look from the hub, which only closes it. */
  function showGameRecap(outcome, ranking, onContinue) {
    var overlay = document.getElementById('game-recap');
    if (!overlay) {
      if (onContinue) onContinue();
      return;
    }
    closeStatBatches();
    gameRecap = { outcome: outcome, ranking: ranking, onContinue: onContinue || null };
    lastRecap = { outcome: outcome, ranking: ranking };
    var html = recapHtml(gameRecap);
    var accent = outcome === 'draw' ? '#7044cf' : seatColor(ranking[0].index);
    overlay.style.setProperty('--recap-accent', accent);
    overlay.querySelectorAll('[data-recap-half]').forEach(function (half) { half.innerHTML = html; });
    overlay.hidden = false;
    overlay.classList.remove('is-active');
    void overlay.offsetWidth;
    overlay.classList.add('is-active');
  }

  function hideGameRecap() {
    var overlay = document.getElementById('game-recap');
    gameRecap = null;
    if (!overlay) return;
    overlay.hidden = true;
    overlay.classList.remove('is-active');
  }

  function isRecapShowing() {
    return !!gameRecap;
  }

  /* The last game's recap, for another look from the hub after the result
     form is done with. Not saved: after a refresh the hub shows the table. */
  var lastRecap = null;

  function bindGameRecap() {
    var overlay = document.getElementById('game-recap');
    if (!overlay) return;
    overlay.addEventListener('click', function (event) {
      if (!gameRecap) return;
      if (event.target.closest('[data-recap-later]')) {
        hideGameRecap();
        return;
      }
      if (!event.target.closest('[data-recap-continue]')) return;
      var next = gameRecap.onContinue;
      hideGameRecap();
      if (next) next();
    });
  }

  /* What is saved with the result on the leaderboard. */
  function statsPayload(index) {
    var stats = seatStats(index);
    return {
      turns: stats.turns,
      play_seconds: Math.round(stats.playMs / 1000),
      longest_turn_seconds: Math.round(stats.longestTurnMs / 1000),
      damage_dealt: stats.damageDealt,
      commander_damage_dealt: stats.commanderDealt,
      poison_dealt: stats.poisonDealt,
      biggest_hit: stats.biggestHit,
      life_gained: stats.lifeGained,
      damage_taken: stats.damageTaken,
      lowest_life: stats.lowestLife,
      eliminations: stats.kills,
      eliminated_by: stats.killedBy === null ? null : state.seats[stats.killedBy].name
    };
  }

  function rememberDamage(seatIndex, amount, dealer, batch, commanderSource) {
    if (!batch || amount <= 0) return;
    damageHistory[seatIndex].push({
      amount: amount, dealer: dealer, batch: batch, commanderSource: commanderSource
    });
    updateTray(seatIndex);
  }

  function undoLastDamage(seatIndex) {
    var history = damageHistory[seatIndex];
    var action = history && history.pop();
    if (!action) return;

    var seat = state.seats[seatIndex];
    var wasAlive = isAlive(seat);
    if (action.commanderSource !== undefined) {
      seat.commander[action.commanderSource] = Math.max(0,
        seat.commander[action.commanderSource] - action.amount);
    }

    /* If the original tap is still in its statistics burst, feeding its
       inverse through that burst preserves the existing biggest-hit logic.
       Later corrections directly reverse damage totals instead of recording
       a positive life change as healing. */
    if (statBatches[seatIndex] === action.batch) {
      changeLife(seatIndex, action.amount, { undoDamage: true });
      return;
    }

    seat.life += action.amount;
    var mine = state.stats.seats[seatIndex];
    mine.damageTaken = Math.max(0, mine.damageTaken - action.amount);
    if (action.dealer !== seatIndex) {
      var dealer = state.stats.seats[action.dealer];
      dealer.damageDealt = Math.max(0, dealer.damageDealt - action.amount);
    }
    playSound('click');
    showDelta(seatViews[seatIndex], action.amount);
    renderSeat(seatIndex);
    updateTray(seatIndex);
    updateGameOutcome(seatIndex, wasAlive);
    saveState();
  }

  function changeLife(seatIndex, amount, options) {
    var seat = state.seats[seatIndex];
    var wasAlive = isAlive(seat);
    seat.life += amount;
    var settings = options || {};
    var batch = recordLifeChange(seatIndex, amount, settings.dealer);
    if (settings.damage && amount < 0) {
      rememberDamage(seatIndex, -amount, settings.dealer, batch, settings.commanderSource);
    }
    playSound(amount > 0 ? 'heal' : 'thud');
    flashScreen(amount > 0 ? 'heal' : 'damage', seatIndex);
    flashLights(amount > 0 ? 'heal' : 'damage');
    showDelta(seatViews[seatIndex], amount);
    renderSeat(seatIndex);
    // After the render, so the punch settles on the total's new danger colour.
    punchLife(seatViews[seatIndex], amount);
    updateGameOutcome(seatIndex, wasAlive);
    saveState();
    return isAlive(seat);
  }

  /* The total answers every press with a quick punch, lit in the colour of the
     change, before settling back to its own. */
  function punchLife(view, amount) {
    play(view.number, [
      { offset: 0, scale: '1.12', color: amount > 0 ? '#b8f7d0' : '#ff9ba7' },
      { offset: 1, scale: '1' }
    ], { duration: 340, easing: 'cubic-bezier(.2, .7, .3, 1)' });
  }

  /* Low or critical, from the life total alone. A player who is out is
     neither: their panel already says so. */
  function lifeDanger(seat) {
    if (!isAlive(seat)) return null;
    if (seat.life <= Math.round(state.startingLife * LIFE_CRITICAL_FRACTION)) return 'critical';
    if (seat.life <= Math.round(state.startingLife * LIFE_LOW_FRACTION)) return 'low';
    return null;
  }

  /* How long one beat of a total in danger takes: slow at the low mark, and
     quicker with every point lost after it. */
  function lifePulseSeconds(seat) {
    var low = Math.max(1, Math.round(state.startingLife * LIFE_LOW_FRACTION));
    var left = Math.max(0, Math.min(1, seat.life / low));
    return LIFE_PULSE_FAST_S + (LIFE_PULSE_SLOW_S - LIFE_PULSE_FAST_S) * left;
  }

  /* ------------------------------------------------------------- counters -- */

  function worstCommander(seat) {
    return Math.max.apply(null, seat.commander);
  }

  /* What the numbers say, ignoring whether the table has agreed to it. */
  function lethalReason(seat) {
    if (seat.poison >= POISON_LETHAL) return 'ten poison counters';
    if (worstCommander(seat) >= COMMANDER_LETHAL) return '21 commander damage';
    if (seat.life <= 0) return 'no life left';
    return null;
  }

  /* A player is out by hand, on life, 21 from one commander, or 10 poison.

     `spared` is the table having said an effect keeps them in despite the
     numbers — Platinum Angel, Phyrexian Unlife, a Gideon emblem. It suppresses
     only the automatic reasons; being eliminated by hand still counts. */
  function deathReason(seat) {
    if (seat.out) return seat.outReason === 'conceded' ? 'Conceded' : 'Out';
    if (seat.spared) return null;
    if (seat.poison >= POISON_LETHAL) return 'Poisoned';
    if (worstCommander(seat) >= COMMANDER_LETHAL) return 'Commander';
    if (seat.life <= 0) return 'Eliminated';
    return null;
  }

  function isAlive(seat) {
    return deathReason(seat) === null;
  }

  /* How a player went out, in the saved game's words (drive/README.md). */
  function outCause(seat) {
    if (isAlive(seat)) return null;
    if (seat.out && seat.outReason === 'conceded') return 'conceded';
    // Confirming a lethal total also marks the seat out, so the numbers first.
    if (seat.poison >= POISON_LETHAL) return 'poison';
    if (worstCommander(seat) >= COMMANDER_LETHAL) return 'commander';
    if (seat.life <= 0) return 'life';
    return 'removed';
  }

  /* Keep the order players leave the game so the final result can be filled in
     without asking the table to remember it: first out is fourth, last out is
     second. A player brought back into the game is removed from that order. */
  function updateGameOutcome(changedIndex, wasAlive, activeIndex) {
    var seat = state.seats[changedIndex];
    // Whose turn it was when this happened, before an elimination moves it on.
    var active = activeIndex === undefined ? state.currentPlayer : activeIndex;
    if (drawSequence) {
      cancelDrawSequence();
      state.gameResultPrompted = false;
    }

    /* The numbers say this player is gone, but plenty of cards say otherwise —
       Platinum Angel, Phyrexian Unlife, a Gideon emblem. Ask before taking them
       out, because the cost of guessing wrong is the table watching a win
       celebration for a game that is still going. Only on the crossing, and
       only for the automatic reasons: eliminating by hand is already a
       deliberate act and asks nothing. */
    if (wasAlive && !seat.out && !seat.spared && lethalReason(seat)) {
      // The rest waits for the answer: the table window does not block. The
      // player's phone is asked too; the first answer counts.
      var deathAsk = offerDeathAsk(changedIndex, lethalReason(seat));
      gameConfirm(
        seat.name + ' has ' + lethalReason(seat) + '. Eliminate them?\n\n' +
        'Keep them in if an effect keeps them in the game.',
        { yes: 'Eliminate', no: 'Keep them in', danger: true, handle: deathAsk.handle }).then(function (confirmedOut) {
        settleDeathAsk(changedIndex, deathAsk);
        if (confirmedOut) {
          // Match the tray's own Eliminate button exactly, not just the numbers:
          // isAlive() already treated this seat as gone, but without `out` set
          // the panel never actually faded to the out-of-game look, and a later
          // render() would just recompute is-dead and leave it looking alive.
          seat.out = true;
          seat.outReason = 'out';
          if (state.currentPlayer === changedIndex) advanceTurn(1);
        } else {
          seat.spared = true;
        }
        renderSeat(changedIndex);
        updateTray(changedIndex);
        settleGameOutcome(changedIndex, wasAlive, active);
        saveState();
      });
      return;
    }
    settleGameOutcome(changedIndex, wasAlive, active);
  }

  /* The rest of updateGameOutcome, once any question about the numbers has
     been answered. */
  function settleGameOutcome(changedIndex, wasAlive, active) {
    var seat = state.seats[changedIndex];
    /* Back out of danger, so the reprieve ends: if it happens again the table
       gets asked again rather than silently surviving a second time. */
    if (seat.spared && !lethalReason(seat)) seat.spared = false;

    var aliveNow = isAlive(seat);
    var at = state.eliminationOrder.indexOf(changedIndex);
    if (wasAlive && !aliveNow && at === -1) state.eliminationOrder.push(changedIndex);
    if (!wasAlive && aliveNow && at !== -1) state.eliminationOrder.splice(at, 1);
    if (wasAlive && !aliveNow) announceDeath(changedIndex);
    if (!wasAlive && aliveNow) withdrawDeathAnnouncement(changedIndex);
    if (wasAlive && !aliveNow && !state.stats.endedAt) {
      state.stats.seats[changedIndex].killedBy = killerOf(changedIndex, active);
    }
    if (!wasAlive && aliveNow) state.stats.seats[changedIndex].killedBy = null;
    if (wasAlive && !aliveNow) {
      var killer = killerOf(changedIndex, active);
      recordTimeline({ type: 'out', seat: changedIndex, cause: outCause(seat), by: killer });
    }
    if (!wasAlive && aliveNow) {
      // Back in: the elimination did not happen, as with the finishing order.
      for (var e = state.stats.timeline.length - 1; e >= 0; e--) {
        var event = state.stats.timeline[e];
        if (event.type === 'out' && event.seat === changedIndex) {
          state.stats.timeline.splice(e, 1);
          break;
        }
      }
    }

    var survivors = state.seats.map(function (seat, index) {
      return isAlive(seat) ? index : null;
    }).filter(function (index) { return index !== null; });

    if (survivors.length > 1) {
      resumeGameStats();
      state.gameResultPrompted = false;
      cancelWinnerCelebration();
      var openDialog = document.getElementById('game-result-dialog');
      if (openDialog && openDialog.open) openDialog.close();
      return;
    }
    if (survivors.length !== 1 || state.gameResultPrompted) return;

    /* The same doubt one level up. Marking it prompted before asking means a
       declined win does not re-ask on every later tap; it is cleared again the
       moment two players are alive, so a genuine second ending still fires. */
    state.gameResultPrompted = true;
    gameConfirm(state.seats[survivors[0]].name + ' is the last player standing.\n\n' +
        'Declare them the winner and end the game?',
        { yes: 'Declare winner', no: 'Not yet' }).then(function (yes) {
      if (yes) runWinnerSequence(survivors[0], true);
      else saveState();
    });
  }

  function changeCounter(seatIndex, kind, source, amount) {
    var seat = state.seats[seatIndex];
    var wasAlive = isAlive(seat);
    var sound = 'click';
    if (kind === 'poison') {
      var poisonBefore = seat.poison;
      seat.poison = Math.max(0, seat.poison + amount);
      recordPoison(seatIndex, seat.poison - poisonBefore);
      if (amount > 0) sound = 'poison';
    } else if (kind === 'energy') {
      seat.energy = Math.max(0, seat.energy + amount);
    } else if (kind === 'experience') {
      seat.experience = Math.max(0, seat.experience + amount);
    } else if (kind === 'tax') {
      if (source === 1) {
        seat.secondTax = Math.max(0, seat.secondTax + amount * TAX_STEP);
      } else {
        seat.tax = Math.max(0, seat.tax + amount * TAX_STEP);
      }
    } else {
      var commanderBefore = seat.commander[source];
      seat.commander[source] = Math.max(0, commanderBefore + amount);
      var commanderApplied = seat.commander[source] - commanderBefore;
      // Commander damage is ordinary combat damage as well: its life loss is
      // attributed to the commander owner, and can be undone as one action.
      if (commanderApplied > 0) {
        changeLife(seatIndex, -commanderApplied, {
          damage: true, dealer: source % 4, commanderSource: source
        });
        updateTray(seatIndex);
        return;
      }
    }
    playSound(sound, undefined, 0, 'counters');
    renderSeat(seatIndex);
    updateTray(seatIndex);
    updateGameOutcome(seatIndex, wasAlive);
    saveState();
  }

  /* mode is 'out', 'conceded', or 'back'. */
  function setOut(seatIndex, mode) {
    var seat = state.seats[seatIndex];
    var wasAlive = isAlive(seat);
    seat.out = mode !== 'back';
    if (seat.out) seat.outReason = mode;
    /* Putting someone back in is the table saying so out loud, so it carries
       them past numbers that still read as lethal — otherwise the seat would
       come back and drop straight out again without being asked. */
    if (!seat.out) seat.spared = !!lethalReason(seat);

    var active = state.currentPlayer;
    // Handing the turn on is the point of removing someone mid-rotation.
    if (seat.out && state.currentPlayer === seatIndex) advanceTurn(1);
    render();
    updateTray(seatIndex);
    updateGameOutcome(seatIndex, wasAlive, active);
    saveState();
  }

  /* Some cards win outright without eliminating the rest of the table. Keep
     those players in their current state for an accurate result form, but run
     the exact same end-of-game presentation as a last-player-standing win. */
  function declareWinner(seatIndex) {
    var seat = state.seats[seatIndex];
    if (!isAlive(seat)) return;
    gameConfirm('Declare ' + seat.name + ' the winner and end the game?',
      { yes: 'Declare winner', no: 'Cancel' }).then(function (yes) {
      // Still a game to win: nothing moved on while the question was up.
      if (!yes || !isAlive(seat) || state.stats.endedAt) return;
      state.gameResultPrompted = true;
      runWinnerSequence(seatIndex, false);
    });
  }

  function runWinnerSequence(winnerIndex, requireLastStanding) {
    closeTrays();
    endGameStats();
    saveState();
    // The last elimination's line is still being spoken: the drum roll follows it.
    afterDeathAnnouncements(function () {
      startWinnerSequence(winnerIndex, requireLastStanding);
    });
  }

  function startWinnerSequence(winnerIndex, requireLastStanding) {
    // Something changed while the elimination line played: a player brought
    // back, a new game.
    if (!state.gameResultPrompted || !isAlive(state.seats[winnerIndex])) return;
    if (requireLastStanding && aliveSeatIndexes().length !== 1) return;
    cancelDrawSequence();
    function afterCelebration() {
      if (requireLastStanding) {
        var stillAlive = state.seats.map(function (seat, index) {
          return isAlive(seat) ? index : null;
        }).filter(function (index) { return index !== null; });
        if (stillAlive.length !== 1 || stillAlive[0] !== winnerIndex) return;
      }
      // Both sides of the table see how the game went before the form.
      showGameRecap('win', finalRanking(winnerIndex, !requireLastStanding), function () {
        openGameResultDialog(winnerIndex, !requireLastStanding);
      });
    }
    // Quiet: no drum roll, no takeover, straight to how the game went.
    if (quietMode()) {
      afterCelebration();
      return;
    }
    // Drum roll, reveal and the way home to the house lights: see cues.winner.
    winnerLightsOut = true;
    sendLightCue('winner', { seat: winnerIndex, reveal_in: winnerSoundSettings.reveal_at });
    celebrateWinner(winnerIndex, afterCelebration);
  }

  function aliveSeatIndexes() {
    return TABLE_RING.filter(function (index) { return isAlive(state.seats[index]); });
  }

  function cancelDrawSequence() {
    drawSequence = null;
    stopAnnouncer();
    stopAudioLayers(drawLayeredAudio);
    hideAllSeatsCovered();
    renderHub();
  }

  /* A draw is announced over the same lifted covers as a win. Once the fixed
     Draw cue ends, the crowd boos underneath each surviving player's configured
     announcer callout, played one at a time in physical table order. */
  function runDrawSequence(survivors) {
    if (quietMode()) {
      drawSequence = null;
      showGameRecap('draw', drawRanking(survivors), function () {
        openDrawResultDialog(survivors);
      });
      return;
    }
    var token = {};
    drawSequence = token;
    showAllSeatsCovered();
    renderHub();

    function guarded(step) {
      return function () {
        if (drawSequence === token) step();
      };
    }

    function finishSequence() {
      if (drawSequence !== token) return;
      drawSequence = null;
      stopAnnouncer();
      stopAudioLayers(drawLayeredAudio);
      hideAllSeatsCovered();
      renderHub();
      showGameRecap('draw', drawRanking(survivors), function () {
        openDrawResultDialog(survivors);
      });
    }

    playBaseAnnouncer('Draw.mp3', guarded(function () {
      var pending = 2;
      function phaseFinished() {
        pending--;
        if (pending === 0) finishSequence();
      }

      playLayeredAudio(drawLayeredAudio, 'sound/Announcer/Base/boos.wav', false,
        guarded(phaseFinished));

      function announceSurvivor(position) {
        if (drawSequence !== token) return;
        if (position >= survivors.length) {
          phaseFinished();
          return;
        }
        playAnnouncer(survivors[position],
          guarded(function () { announceSurvivor(position + 1); }));
      }
      announceSurvivor(0);
    }));
  }

  function declareDraw() {
    if (drawSequence) {
      cancelDrawSequence();
      state.gameResultPrompted = false;
      resumeGameStats();
      saveState();
      return;
    }

    var survivors = aliveSeatIndexes();
    if (survivors.length < 2) {
      gameAlert('A draw needs at least two players still alive.');
      return;
    }
    var names = survivors.map(function (index) { return state.seats[index].name; });
    gameConfirm('Declare a draw between ' + names.join(', ') + ' and end the game?',
      { yes: 'Declare draw', no: 'Cancel' }).then(function (yes) {
      if (yes && !drawSequence) startDraw(survivors);
    });
  }

  function startDraw(survivors) {
    cancelEntranceSequence();
    cancelWinnerCelebration();
    closeTrays();
    var dialog = document.getElementById('game-result-dialog');
    if (dialog && dialog.open) dialog.close();
    state.gameResultPrompted = true;
    endGameStats();
    saveState();
    enableHouseLights();
    runDrawSequence(survivors);
  }

  /* The stylesheet animates each piece from its own custom properties but sets
     no colour, size or position of its own, so every piece is dealt those here.
     The table's four seat colours plus the winner's keep the burst in palette.

     Delays are negative: each piece starts part-way through its fall, so the
     screen is full the instant the takeover appears instead of raining into an
     empty frame for the first second. */
  function buildConfetti(accent) {
    var box = document.getElementById('winner-confetti');
    if (!box) return;
    var colors = SEAT_DEFAULTS.map(function (seat) { return seat.accent; });
    colors.push(accent, '#ffffff');

    var pieces = '';
    for (var i = 0; i < CONFETTI_COUNT; i++) {
      var size = 0.8 + Math.random() * 1.4;
      pieces += '<i class="' + (Math.random() < 0.3 ? 'is-round' : '') + '" style="' +
        '--confetti-x:' + (Math.random() * 100).toFixed(2) + '%;' +
        '--confetti-size:' + size.toFixed(2) + 'vmin;' +
        '--confetti-duration:' + (2.6 + Math.random() * 2.8).toFixed(2) + 's;' +
        '--confetti-delay:' + (-Math.random() * 4).toFixed(2) + 's;' +
        '--confetti-drift:' + (Math.random() * 30 - 15).toFixed(1) + 'vw;' +
        '--confetti-spin:' + Math.round(360 + Math.random() * 1080) + 'deg;' +
        'background:' + colors[i % colors.length] + ';' +
        '"></i>';
    }
    box.innerHTML = pieces;
  }

  /* Dropping the pieces stops 70 infinite animations that would otherwise keep
     running behind a hidden overlay for the rest of the game. */
  function clearConfetti() {
    var box = document.getElementById('winner-confetti');
    if (box) box.innerHTML = '';
  }

  function cancelWinnerCelebration() {
    window.clearTimeout(winnerCelebrationTimer);
    winnerCelebrationTimer = null;
    cancelWinnerAnnouncement();
    if (winnerLightsOut) {
      winnerLightsOut = false;
      sendLightCue('release', { group: 'winner', restore: true });
    }
    clearConfetti();
    hideAllSeatsCovered();
    hideGameRecap();
    var overlay = document.getElementById('winner-takeover');
    if (!overlay) return;
    overlay.classList.remove('is-active', 'is-shaking', 'is-leaving');
    overlay.hidden = true;
  }

  /* The suspense beat for the whole announcer sequence covers every seat with
     its regular player-entrance cover (same as hiding a player before their
     reveal), all four boards at once. */
  function showAllSeatsCovered() {
    seatViews.forEach(function (view) { view.el.classList.add('is-winner-hiding'); });
  }

  function hideAllSeatsCovered() {
    seatViews.forEach(function (view) { view.el.classList.remove('is-winner-hiding'); });
  }

  /* The victory sequence holds every cover over the shared call and drum roll.
     At `reveal_at` the wallpaper and commander sound land, with the name
     announced over it; the fanfare and confetti follow once the name is done.
     cancelWinnerCelebration() can fire mid-sequence (a life change putting a
     second player back in the game), so each timed step is guarded behind the
     same token as the announcement itself. */
  function celebrateWinner(winnerIndex, finished) {
    var overlay = document.getElementById('winner-takeover');
    if (!overlay) {
      if (finished) finished();
      return;
    }

    window.clearTimeout(winnerCelebrationTimer);
    winnerCelebrationTimer = null;
    showAllSeatsCovered();
    announceWinner(winnerIndex, function () {
      hideAllSeatsCovered();
      showWinnerBackground(winnerIndex);
    }, function () {
      triggerWinnerFanfare(winnerIndex, finished);
    });
  }

  function showWinnerBackground(winnerIndex) {
    var overlay = document.getElementById('winner-takeover');
    var seat = state.seats[winnerIndex];
    if (!overlay) return;

    document.getElementById('winner-takeover-name').textContent = seat.name;
    overlay.style.setProperty('--winner-accent', seatColor(winnerIndex));
    overlay.style.setProperty('--winner-image', seat.image ? 'url("' + seat.image + '")' : 'none');
    overlay.style.setProperty('--winner-brightness', displayBrightness[winnerIndex].background / 100);
    overlay.style.setProperty('--winner-rot', seat.rotation + 'deg');
    overlay.classList.toggle('is-sideways', seat.rotation % 180 !== 0);
    overlay.classList.toggle('is-proxy', isProxyPlayer(seat));
    overlay.hidden = false;
    overlay.classList.remove('is-active', 'is-shaking', 'is-leaving');
    void overlay.offsetWidth;
    overlay.classList.add('is-active');
  }

  function triggerWinnerFanfare(winnerIndex, finished) {
    var overlay = document.getElementById('winner-takeover');
    if (!overlay) {
      if (finished) finished();
      return;
    }

    buildConfetti(seatColor(winnerIndex));
    /* This uses the effect pool instead of announcerVoice so the fanfare and
       a commander recording still playing can overlap. */
    playSound('win', winnerSoundSettings.fanfare_volume / 100, winFanfareSkip);

    window.setTimeout(function () {
      if (!overlay.hidden) overlay.classList.add('is-shaking');
    }, 1100);
    winnerCelebrationTimer = window.setTimeout(function () {
      overlay.classList.remove('is-shaking');
      overlay.classList.add('is-leaving');
      winnerCelebrationTimer = window.setTimeout(function () {
        overlay.hidden = true;
        overlay.classList.remove('is-active', 'is-leaving');
        clearConfetti();
        winnerCelebrationTimer = null;
        if (finished) finished();
      }, 750);
    }, winnerSoundSettings.celebration_hold * 1000);
  }

  function localGameDate() {
    var now = new Date();
    var local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function finalRanking(winnerIndex, simultaneousLoss) {
    var ranked = [{ index: winnerIndex, rank: 1 }];
    var used = [winnerIndex];
    var nextRank = 2;

    /* An alternate win condition ends the game for every remaining opponent
       at once. Prefill those players as tied for second, while anyone already
       eliminated keeps the lower place earned by their elimination order. */
    if (simultaneousLoss) {
      TABLE_RING.forEach(function (index) {
        if (index === winnerIndex || !isAlive(state.seats[index])) return;
        ranked.push({ index: index, rank: 2 });
        used.push(index);
        nextRank++;
      });
    }

    state.eliminationOrder.slice().reverse().forEach(function (index) {
      if (index === winnerIndex || used.indexOf(index) !== -1) return;
      ranked.push({ index: index, rank: nextRank++ });
      used.push(index);
    });
    TABLE_RING.forEach(function (index) {
      if (used.indexOf(index) !== -1) return;
      ranked.push({ index: index, rank: nextRank++ });
    });
    return ranked.sort(function (a, b) { return a.rank - b.rank; });
  }

  function drawRanking(survivors) {
    var ranked = survivors.map(function (index) { return { index: index, rank: 1 }; });
    var used = survivors.slice();
    var nextRank = survivors.length + 1;

    state.eliminationOrder.slice().reverse().forEach(function (index) {
      if (used.indexOf(index) !== -1) return;
      ranked.push({ index: index, rank: nextRank++ });
      used.push(index);
    });
    TABLE_RING.forEach(function (index) {
      if (used.indexOf(index) !== -1) return;
      ranked.push({ index: index, rank: nextRank++ });
    });
    return ranked.sort(function (a, b) { return a.rank - b.rank; });
  }

  function openGameResultDialog(winnerIndex, simultaneousLoss) {
    openResultDialog(finalRanking(winnerIndex, simultaneousLoss), 'win');
  }

  function openDrawResultDialog(survivors) {
    openResultDialog(drawRanking(survivors), 'draw');
  }

  function openResultDialog(ranking, outcome) {
    var dialog = document.getElementById('game-result-dialog');
    var form = document.getElementById('game-result-form');
    var rows = document.getElementById('game-result-rows');
    if (!dialog || !form || !rows) return;

    var isDraw = outcome === 'draw';
    var title = document.getElementById('game-result-title');
    var icon = dialog.querySelector('.result-dialog__winner');
    var eyebrow = dialog.querySelector('.result-dialog__eyebrow');
    title.textContent = isDraw ? 'Game ended in a draw' : state.seats[ranking[0].index].name + ' wins!';
    if (icon) icon.textContent = isDraw ? '\u224b' : '\u2655';
    if (eyebrow) eyebrow.textContent = isDraw ? 'DRAW' : 'GAME OVER';
    form.dataset.outcome = isDraw ? 'draw' : 'win';
    document.getElementById('result-game-date').value = localGameDate();
    document.getElementById('game-result-status').textContent = '';
    document.getElementById('game-result-status').classList.remove('is-error');
    // Without the local server there is no leaderboard here: Drive leads.
    var saveButton = form.querySelector('.result-dialog__save');
    var sendButton = document.getElementById('game-result-send');
    if (saveButton) saveButton.hidden = !serverAvailable;
    if (sendButton) sendButton.classList.toggle('result-dialog__primary', !serverAvailable);
    rows.innerHTML = ranking.map(function (result) {
      var seat = state.seats[result.index];
      // A native <select> pops its option list in the browser's own UA
      // colours, which no amount of page CSS can override — on this screen's
      // near-black theme that popup reads as a glaring flash. Four fixed
      // ranks fit a button group just as well and stay in our own palette.
      var buttons = [1, 2, 3, 4].map(function (rank) {
        return '<button type="button" class="result-dialog__rank-btn' + (rank === result.rank ? ' is-selected' : '') +
          '" data-rank-value="' + rank + '" aria-pressed="' + (rank === result.rank) + '">#' + rank + '</button>';
      }).join('');
      return '<div class="result-dialog__row" data-result-seat="' + result.index + '" data-rank="' + result.rank + '">' +
        '<div class="result-dialog__rank" role="radiogroup" aria-label="Ranking for ' + escapeHtml(seat.name) + '">' + buttons + '</div>' +
        '<span class="result-dialog__player" style="--player-color:' + seatColor(result.index) + '">' + escapeHtml(seat.name) + '</span>' +
        '<input class="result-dialog__deck" maxlength="80" placeholder="Deck name" aria-label="Deck for ' + escapeHtml(seat.name) + '" value="' + escapeHtml(seat.deck || '') + '" required>' +
        '</div>';
    }).join('');

    var statsBox = document.getElementById('game-result-stats');
    if (statsBox) {
      statsBox.innerHTML = '<p class="stats-summary">' + escapeHtml(gameSummaryText()) + '</p>' +
        statsTableHtml(ranking.map(function (result) { return result.index; }));
    }

    if (!dialog.open) dialog.showModal();
    var firstDeck = rows.querySelector('.result-dialog__deck');
    if (firstDeck) firstDeck.focus();
  }

  function bindGameResultDialog() {
    var dialog = document.getElementById('game-result-dialog');
    var form = document.getElementById('game-result-form');
    var later = document.getElementById('game-result-later');
    if (!dialog || !form || !later) return;

    later.addEventListener('click', function () { dialog.close(); });
    form.addEventListener('click', function (event) {
      var button = event.target.closest('.result-dialog__rank-btn');
      if (!button) return;
      var row = button.closest('.result-dialog__row');
      row.dataset.rank = button.dataset.rankValue;
      row.querySelectorAll('.result-dialog__rank-btn').forEach(function (candidate) {
        var isSelected = candidate === button;
        candidate.classList.toggle('is-selected', isSelected);
        candidate.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      });
    });
    var status = document.getElementById('game-result-status');
    function setStatus(message, isError) {
      status.textContent = message;
      status.classList.toggle('is-error', !!isError);
    }

    /* Saving to this table's leaderboard needs the local server; the Drive
       inbox and the download work anywhere. */
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      // Enter in a deck box submits even with Save hidden: send instead.
      if (!serverAvailable) {
        if (sendButton) sendButton.click();
        return;
      }
      var saveButton = form.querySelector('.result-dialog__save');
      var submission = resultSubmission(form);

      saveButton.disabled = true;
      saveButton.textContent = 'Saving…';
      setStatus('');
      window.fetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({}, submission.game, { replaces: submission.source.replaces || null }))
      }).then(function (response) {
        return response.json().then(function (result) {
          if (!response.ok || !result.ok) throw new Error(result.message || 'Could not save the result');
          return result;
        });
      }).then(function (result) {
        setStatus(result.duplicate ? 'Already on the leaderboard.' : 'Game saved to the leaderboard.');
        window.setTimeout(function () { dialog.close(); }, 900);
      }).catch(function (error) {
        setStatus(error.message, true);
      }).finally(function () {
        saveButton.disabled = false;
        saveButton.textContent = 'Save result';
      });
    });

    var sendButton = document.getElementById('game-result-send');
    var downloadButton = document.getElementById('game-result-download');
    var shareButton = document.getElementById('game-result-share');

    if (sendButton) {
      sendButton.addEventListener('click', function () {
        if (!form.reportValidity()) return;
        var inbox = window.MtgGameInbox;
        if (!inbox) { setStatus('Sending is not available on this page.', true); return; }
        var submission = resultSubmission(form);
        sendButton.disabled = true;
        sendButton.textContent = 'Sending…';
        setStatus('');
        inbox.send(submission).then(function (result) {
          if (result.ok) {
            setStatus(result.duplicate ? 'Already in the Drive inbox.' : 'Sent to the Drive inbox.');
          } else if (result.queued) {
            setStatus(result.error + ' — kept on this device; it will send itself once it can.', true);
          } else {
            setStatus('The inbox refused it: ' + result.error + '. Download it instead.', true);
          }
        }).finally(function () {
          sendButton.disabled = false;
          sendButton.textContent = 'Send to Drive';
        });
      });
    }

    if (downloadButton) {
      downloadButton.addEventListener('click', function () {
        if (!form.reportValidity() || !window.MtgGameInbox) return;
        window.MtgGameInbox.download(resultSubmission(form));
        setStatus('Downloaded.');
      });
    }

    if (shareButton) {
      shareButton.hidden = !(window.MtgGameInbox && window.MtgGameInbox.canShareFile());
      shareButton.addEventListener('click', function () {
        if (!form.reportValidity()) return;
        var sharing = window.MtgGameInbox && window.MtgGameInbox.share(resultSubmission(form));
        if (!sharing) { setStatus('This browser cannot share files — use Download.', true); return; }
        sharing.catch(function (error) {
          if (error && error.name !== 'AbortError') setStatus('Could not share: ' + error.message, true);
        });
      });
    }
  }

  /* --------------------------------------------- player & deck (phone) -- */

  /* On the phone there is no lights page to dress a seat, so the tracker
     does it itself: tracker/catalog.json (written by build_site.py) lists the
     leaderboard's players and decks, each deck with the preset the table
     server would hand over — pictures, commander names and sounds, card
     animations, and its owner's entrance announcement. A pick goes through
     the same syncAnnouncerSounds the server's status does, so a seat looks
     and sounds the same either way. New players and decks are allowed: a new
     deck is a name and, if Scryfall finds it, its commander's art. */

  var CUSTOM_KEY = 'mtg-table-custom-v1';
  var SEAT_NAME_MAX = 18;
  var CUSTOM_REMEMBER_MAX = 30;
  var catalog = { players: [], decks: [], sounds: {} };
  var catalogLoaded = false;

  function trimmed(value, max) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  }

  function nameKey(name) {
    return String(name || '').toLowerCase().replace(/[^0-9a-z]+/g, '');
  }

  function cleanCustomDeck(value) {
    if (!value || typeof value !== 'object') return null;
    var name = trimmed(value.name, 80);
    if (!name) return null;
    return {
      name: name,
      commander: trimmed(value.commander, 120),
      owner: trimmed(value.owner, 40),
      scryfall_id: trimmed(value.scryfall_id, 64),
      color_identity: Array.isArray(value.color_identity)
        ? value.color_identity.filter(function (color) { return /^[WUBRGC]$/.test(color); }) : [],
      art_url: SCRYFALL_IMAGE.test(value.art_url || '') ? value.art_url : '',
      card_url: SCRYFALL_IMAGE.test(value.card_url || '') ? value.card_url : ''
    };
  }

  function cleanPick(value) {
    if (!value || typeof value !== 'object') return null;
    var custom = cleanCustomDeck(value.custom);
    var pick = {
      player: trimmed(value.player, SEAT_NAME_MAX),
      deck: custom ? custom.name : trimmed(value.deck, 80),
      custom: custom,
      at: trimmed(value.at, 32) || '0'
    };
    return pick.player || pick.deck ? pick : null;
  }

  function catalogDeck(name) {
    var key = nameKey(name);
    return key ? catalog.decks.filter(function (deck) { return nameKey(deck.name) === key; })[0] || null : null;
  }

  function catalogPlayer(name) {
    var key = (name || '').toLowerCase();
    return catalog.players.filter(function (player) { return player.name.toLowerCase() === key; })[0] || null;
  }

  function shortCommander(name) {
    return String(name || '').split(',')[0].trim().slice(0, 40);
  }

  /* One seat as the server would describe it, from its pick. */
  function seatPreset(index) {
    var pick = state.seats[index].pick;
    if (!pick) return {};
    var preset;
    if (pick.custom) {
      var custom = pick.custom;
      preset = {
        deck: custom.name,
        deck_owner: custom.owner,
        two_commanders: false,
        commander_name: shortCommander(custom.commander),
        second_commander_name: '',
        commander_sound: '',
        second_commander_sound: '',
        background_image: custom.art_url,
        background_focus: '',
        commander_image: custom.card_url,
        second_commander_image: '',
        // Scryfall's pictures are another site's, which the card animations
        // cannot draw from; a new deck's card just turns over.
        commander_fx: { effect: 'none', focus: '', glow: '', area: 'art' },
        announcer_sound: ''
      };
    } else {
      var deck = catalogDeck(pick.deck);
      preset = deck ? Object.assign({ deck_owner: deck.owner || '' }, deck.preset) : { deck: pick.deck };
      // The entrance announcement is a recording of one player with one deck;
      // anyone else is announced from the split clips (announcerUrl).
      preset.announcer_sound = (deck && deck.announcers && deck.announcers[pick.player.toLowerCase()]) || '';
    }
    preset.preset_load = pick.at;
    return preset;
  }

  function applyStaticPresets() {
    var sounds = catalog.sounds || {};
    syncAnnouncerSounds({
      players: state.seats.map(function (_, index) { return seatPreset(index); }),
      crowd_sounds: sounds.crowd_sounds,
      coin_sounds: sounds.coin_sounds,
      announcer_death: sounds.announcer_death,
      announcer_parts: sounds.announcer_parts
    });
  }

  /* Without the catalogue (offline on first open) the seats keep what they
     had: applying picks to an empty list would strip their pictures. */
  function loadCatalog() {
    if (!window.fetch) return;
    window.fetch('catalog.json', { cache: 'no-cache' }).then(function (response) {
      if (!response.ok) throw new Error('No catalogue');
      return response.json();
    }).then(function (data) {
      catalog = {
        players: Array.isArray(data.players) ? data.players.filter(function (player) { return player && player.name; }) : [],
        decks: Array.isArray(data.decks) ? data.decks.filter(function (deck) { return deck && deck.name && deck.preset; }) : [],
        sounds: data.sounds || {}
      };
      catalogLoaded = true;
      applyStaticPresets();
      // A table nobody has sat down at yet: start by asking who is playing.
      var picked = state.seats.some(function (seat) { return seat.pick; });
      var started = state.stats.timeline.length > 0;
      if (!picked && !started && !document.querySelector('dialog[open]')) openSeatSetup(0, true);
    }).catch(function () {
      /* Offline: the seats stay dressed as they were saved. */
    });
  }

  /* New players and decks typed on this device, offered again next time. */
  function readCustom() {
    try {
      var saved = JSON.parse(window.localStorage.getItem(CUSTOM_KEY) || '{}');
      return {
        players: (Array.isArray(saved.players) ? saved.players : [])
          .map(function (name) { return trimmed(name, SEAT_NAME_MAX); }).filter(Boolean),
        decks: (Array.isArray(saved.decks) ? saved.decks : []).map(cleanCustomDeck).filter(Boolean)
      };
    } catch (error) {
      return { players: [], decks: [] };
    }
  }

  function rememberCustom(player, deck) {
    var custom = readCustom();
    if (player && !catalogPlayer(player)) {
      custom.players = [player].concat(custom.players.filter(function (name) {
        return name.toLowerCase() !== player.toLowerCase();
      })).slice(0, CUSTOM_REMEMBER_MAX);
    }
    if (deck) {
      custom.decks = [deck].concat(custom.decks.filter(function (saved) {
        return nameKey(saved.name) !== nameKey(deck.name);
      })).slice(0, CUSTOM_REMEMBER_MAX);
    }
    try {
      window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom));
    } catch (error) {
      /* Not remembered; this game still has them. */
    }
  }

  /* ---- pictures kept on this device ----
     The phone tracker has no server to upload to, so a player's profile
     picture and background stay on the device, in IndexedDB (room for many
     pictures, unlike the few megabytes of localStorage the game lives in).
     They belong to the name on the seat and come back whenever that player
     sits down again, over the deck's own art. Without IndexedDB (some
     private windows) they last until the page closes. */
  var PICTURE_DB = 'mtg-table-pictures';
  var PICTURE_STORE = 'players';
  var PORTRAIT_EDGE = 320;
  var devicePictures = {};
  var pictureDb = null;

  function devicePictureKey(name) {
    return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function devicePicturesFor(name) {
    return devicePictures[devicePictureKey(name)] || null;
  }

  function openPictureDb() {
    if (pictureDb) return pictureDb;
    pictureDb = new Promise(function (resolve) {
      try {
        if (!window.indexedDB) { resolve(null); return; }
        var request = window.indexedDB.open(PICTURE_DB, 1);
        request.onupgradeneeded = function () { request.result.createObjectStore(PICTURE_STORE); };
        request.onsuccess = function () { resolve(request.result); };
        request.onerror = request.onblocked = function () { resolve(null); };
      } catch (error) {
        resolve(null);
      }
    });
    return pictureDb;
  }

  function loadDevicePictures() {
    return openPictureDb().then(function (db) {
      if (!db) return;
      return new Promise(function (resolve) {
        try {
          var request = db.transaction(PICTURE_STORE, 'readonly').objectStore(PICTURE_STORE).openCursor();
          request.onsuccess = function () {
            var cursor = request.result;
            if (!cursor) { resolve(); return; }
            if (cursor.value && typeof cursor.value === 'object') devicePictures[cursor.key] = cursor.value;
            cursor.continue();
          };
          request.onerror = function () { resolve(); };
        } catch (error) {
          resolve();
        }
      });
    });
  }

  /* Merge changes into a player's pictures; null removes a field. Resolves
     false when the device could not keep them (they still last this visit). */
  function saveDevicePictures(name, changes) {
    var key = devicePictureKey(name);
    if (!key) return Promise.resolve(false);
    var entry = Object.assign({}, devicePictures[key], changes);
    Object.keys(entry).forEach(function (field) {
      if (entry[field] === null || entry[field] === undefined || entry[field] === '') delete entry[field];
    });
    var empty = !entry.portrait && !entry.background;
    if (empty) delete devicePictures[key];
    else devicePictures[key] = entry;
    return openPictureDb().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(PICTURE_STORE, 'readwrite');
          var store = tx.objectStore(PICTURE_STORE);
          if (empty) store.delete(key);
          else store.put(entry, key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = tx.onabort = function () { resolve(false); };
        } catch (error) {
          resolve(false);
        }
      });
    });
  }

  /* The picture by the seat's name: this device's, else the roster's. */
  function seatPortrait(index) {
    if (!STATIC_SITE) return '';
    var name = state.seats[index].name;
    var own = devicePicturesFor(name);
    if (own && own.portrait) return own.portrait;
    var known = catalogPlayer(name);
    return known && known.portrait ? known.portrait : '';
  }

  /* Whether the seat shows the background its player keeps on this device. */
  function showsDeviceBackground(index) {
    var own = devicePicturesFor(state.seats[index].name);
    return STATIC_SITE && !!own && !!own.background && own.background === state.seats[index].image;
  }

  function rememberSeatBackground(index) {
    var seat = state.seats[index];
    saveDevicePictures(seat.name, {
      background: seat.image, focus: seat.imageFocus, zoom: seat.imageZoom, brightness: seat.backgroundBrightness
    });
  }

  /* A player sitting down brings their own background, if they have one here. */
  function applyDeviceBackground(index) {
    var own = devicePicturesFor(state.seats[index].name);
    if (!STATIC_SITE || !own || !own.background || showsDeviceBackground(index)) return;
    setSeatImage(index, own.background, own.focus, own.zoom);
  }

  /* Clearing a background a player keeps here forgets it and goes back to
     the deck's art; clearing that leaves the seat bare. */
  function clearSeatImage(index) {
    var seat = state.seats[index];
    if (showsDeviceBackground(index)) {
      saveDevicePictures(seat.name, { background: null, focus: null, zoom: null, brightness: null });
      var deckArt = seat.tablePictures.background_image;
      if (STATIC_SITE && deckArt) {
        seat.backgroundBrightness = null;
        setSeatImage(index, pictureUrl(deckArt), seat.tablePictures.background_focus || '', seat.tablePictures.background_zoom);
        applyStaticPresets();
        return;
      }
    }
    setSeatImage(index, null);
  }

  /* A square from the middle of the picture, small: it is shown as a dot. */
  function encodePortrait(image) {
    var side = Math.min(image.naturalWidth, image.naturalHeight);
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.min(PORTRAIT_EDGE, side);
    canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  function setSeatPortrait(index, portrait) {
    saveDevicePictures(state.seats[index].name, { portrait: portrait }).then(function (kept) {
      if (!kept && portrait) gameAlert('This device would not keep the picture; it lasts until the page is closed.');
    });
    render();
    updateTray(index);
    if (setup) renderSetup();
  }

  /* ---- the Player & deck window ---- */

  var setup = null;

  function openSeatSetup(index, autoAdvance) {
    var dialog = document.getElementById('seat-setup-dialog');
    if (!dialog) return;
    startSetupFor(index, autoAdvance);
    if (!dialog.open) dialog.showModal();
  }

  /* What the window shows for one seat, starting from that seat's pick. */
  function startSetupFor(index, autoAdvance) {
    var seat = state.seats[index];
    var pick = seat.pick;
    var player = pick && pick.player ? pick.player : seat.name;
    var known = catalogPlayer(player) || readCustom().players.some(function (name) {
      return name.toLowerCase() === player.toLowerCase();
    });
    setup = {
      seat: index,
      player: known || (pick && pick.player) ? player : '',
      newPlayer: false,
      deck: pick && !pick.custom ? pick.deck : '',
      custom: pick && pick.custom ? Object.assign({}, pick.custom) : null,
      newDeck: !!(pick && pick.custom && !readCustom().decks.some(function (deck) {
        return nameKey(deck.name) === nameKey(pick.custom.name);
      })),
      // A fresh public-tracker seating run moves on as soon as this seat has
      // both choices. Editing one seat later remains deliberate.
      autoAdvance: !!autoAdvance,
      results: [],
      searchSeq: 0
    };
    if (!setup.player && !/^Player \d$/.test(seat.name)) {
      // A name typed on the panel that is in no list: keep it, as a new player.
      setup.newPlayer = true;
      setup.player = seat.name;
    }
    document.getElementById('seat-setup-player-name').value = setup.newPlayer ? setup.player : '';
    document.getElementById('seat-setup-deck-name').value = setup.newDeck && setup.custom ? setup.custom.name : '';
    document.getElementById('seat-setup-commander').value = setup.newDeck && setup.custom ? setup.custom.commander : '';
    document.getElementById('seat-setup-deck-owner').value = setup.newDeck && setup.custom &&
      setup.custom.owner.toLowerCase() !== setup.player.toLowerCase() ? setup.custom.owner : '';
    setSetupStatus('');
    renderSetup();
  }

  function advanceSetupWhenReady() {
    if (!setup || !setup.autoAdvance || setup.newDeck) return;
    var player = setup.newPlayer
      ? trimmed(document.getElementById('seat-setup-player-name').value, SEAT_NAME_MAX)
      : setup.player;
    if (player && (setup.deck || setup.custom)) saveSetup();
  }

  function setSetupStatus(message, isError) {
    var status = document.getElementById('seat-setup-status');
    status.textContent = message;
    status.classList.toggle('is-error', !!isError);
  }

  function takenBy(name, except) {
    var key = (name || '').toLowerCase();
    for (var i = 0; i < state.seats.length; i++) {
      if (i !== except && state.seats[i].name.toLowerCase() === key) return i;
    }
    return -1;
  }

  /* "Borgo's deck" when it is someone else's than the player choosing, with
     its commander. */
  function deckTileSub(deck, player) {
    var borrowed = deck.owner && deck.owner.toLowerCase() !== String(player || '').toLowerCase();
    var commander = deck.commander && nameKey(deck.commander) !== nameKey(deck.name) ? deck.commander : '';
    return [borrowed ? deck.owner + '’s deck' : '', commander].filter(Boolean).join(' · ');
  }

  function tileHtml(attrs, label, sub, picture, selected, extraClass) {
    return '<button type="button" class="seat-setup__tile' + (selected ? ' is-selected' : '') + (extraClass ? ' ' + extraClass : '') + '"' +
      attrs + ' aria-pressed="' + (selected ? 'true' : 'false') + '">' +
      (picture ? '<span class="seat-setup__pic" style="background-image:url(\'' + escapeHtml(picture) + '\')"></span>'
        : '<span class="seat-setup__pic seat-setup__pic--blank">' + escapeHtml((label || '?').charAt(0).toUpperCase()) + '</span>') +
      '<span class="seat-setup__label">' + escapeHtml(label) + '</span>' +
      (sub ? '<span class="seat-setup__sub">' + escapeHtml(sub) + '</span>' : '') +
      '</button>';
  }

  function renderSetup() {
    if (!setup) return;
    var index = setup.seat;

    document.getElementById('seat-setup-seats').innerHTML = state.seats.map(function (seat, seatIndex) {
      return '<button type="button" class="seat-setup__seat' + (seatIndex === index ? ' is-active' : '') + '"' +
        ' data-setup-seat="' + seatIndex + '" style="--seat-color:' + seatColor(seatIndex) + '">' +
        '<span class="seat-setup__seat-dot"></span>' + escapeHtml(seat.name) +
        (seat.pick && seat.pick.deck ? '<small>' + escapeHtml(seat.pick.deck) + '</small>' : '') + '</button>';
    }).join('');

    // Players: the catalogue, then new ones from this device.
    var custom = readCustom();
    var ownPortrait = function (name) { return (devicePicturesFor(name) || {}).portrait || ''; };
    var players = catalog.players.map(function (player) {
      return { name: player.name, portrait: ownPortrait(player.name) || player.portrait };
    });
    custom.players.forEach(function (name) {
      if (!catalogPlayer(name)) players.push({ name: name, portrait: ownPortrait(name), custom: true });
    });
    document.getElementById('seat-setup-players').innerHTML = players.map(function (player) {
      var at = takenBy(player.name, index);
      var selected = !setup.newPlayer && setup.player.toLowerCase() === player.name.toLowerCase();
      return tileHtml(' data-setup-player="' + escapeHtml(player.name) + '"' + (at !== -1 ? ' disabled' : ''),
        player.name, at !== -1 ? 'Seat ' + (at + 1) : (player.custom ? 'This device' : ''),
        player.portrait, selected, at !== -1 ? 'is-taken' : '');
    }).join('') + tileHtml(' data-setup-new-player="1"', '+ New player', '', '', setup.newPlayer, 'seat-setup__tile--new');
    document.getElementById('seat-setup-new-player').hidden = !setup.newPlayer;

    // Decks: theirs first, then the rest, then retired ones and this device's.
    var who = setup.newPlayer ? null : catalogPlayer(setup.player);
    var theirs = who ? who.decks.map(catalogDeck).filter(Boolean) : [];
    var others = catalog.decks.filter(function (deck) { return theirs.indexOf(deck) === -1 && !deck.discontinued; });
    var retired = catalog.decks.filter(function (deck) { return theirs.indexOf(deck) === -1 && deck.discontinued; });
    var deckTile = function (deck) {
      var selected = !setup.newDeck && !setup.custom && nameKey(setup.deck) === nameKey(deck.name);
      return tileHtml(' data-setup-deck="' + escapeHtml(deck.name) + '"', deck.name,
        deckTileSub(deck, setup.player), deck.thumb, selected, deck.discontinued ? 'is-retired' : '');
    };
    var group = function (title, tiles) {
      return tiles ? '<h4 class="seat-setup__group">' + escapeHtml(title) + '</h4><div class="seat-setup__grid">' + tiles + '</div>' : '';
    };
    var customTiles = custom.decks.map(function (deck, deckIndex) {
      var selected = !setup.newDeck && setup.custom && nameKey(setup.custom.name) === nameKey(deck.name);
      return tileHtml(' data-setup-custom-deck="' + deckIndex + '"', deck.name, deckTileSub(deck, setup.player) || 'No preset',
        deck.art_url, selected, 'is-custom');
    }).join('');
    document.getElementById('seat-setup-decks').innerHTML =
      group(who ? who.name + '’s decks' : '', theirs.map(deckTile).join('')) +
      group(theirs.length ? 'Other decks' : 'Decks', others.map(deckTile).join('')) +
      group('Retired', retired.map(deckTile).join('')) +
      group('New decks on this device', customTiles) +
      '<div class="seat-setup__grid">' +
      tileHtml(' data-setup-new-deck="1"', '+ New deck', 'No preset sounds or art', '', setup.newDeck, 'seat-setup__tile--new') +
      '</div>';
    document.getElementById('seat-setup-new-deck').hidden = !setup.newDeck;
    document.getElementById('seat-setup-owner-names').innerHTML = players.map(function (player) {
      return '<option value="' + escapeHtml(player.name) + '"></option>';
    }).join('');

    document.getElementById('seat-setup-results').innerHTML = setup.results.map(function (card, cardIndex) {
      var selected = setup.custom && setup.custom.scryfall_id === card.scryfall_id;
      return '<button type="button" class="seat-setup__card' + (selected ? ' is-selected' : '') + '" data-setup-card="' + cardIndex + '"' +
        ' title="' + escapeHtml(card.name) + '"><img src="' + escapeHtml(card.card_url) + '" alt="' + escapeHtml(card.name) + '" loading="lazy"></button>';
    }).join('');

    var title = document.getElementById('seat-setup-title');
    title.textContent = 'Seat ' + (index + 1);
    title.style.setProperty('--seat-color', seatColor(index));
  }

  /* Scryfall's commanders matching what was typed, most played first. */
  var scryfallTimer = null;

  function searchCommander(text) {
    window.clearTimeout(scryfallTimer);
    var query = text.trim();
    if (query.length < 2) {
      setup.results = [];
      renderSetup();
      return;
    }
    scryfallTimer = window.setTimeout(function () {
      var seq = ++setup.searchSeq;
      setSetupStatus('Searching Scryfall…');
      window.fetch('https://api.scryfall.com/cards/search?order=edhrec&q=' +
        encodeURIComponent(query + ' is:commander')).then(function (response) {
        if (response.status === 404) return { data: [] };
        if (!response.ok) throw new Error('Scryfall answered ' + response.status);
        return response.json();
      }).then(function (data) {
        if (!setup || seq !== setup.searchSeq) return;
        setup.results = (data.data || []).map(scryfallCard).filter(Boolean).slice(0, 12);
        setSetupStatus(setup.results.length ? 'Tap the commander.' : 'No commander called that — the deck can go without.');
        renderSetup();
      }).catch(function () {
        if (!setup || seq !== setup.searchSeq) return;
        setSetupStatus('Scryfall cannot be reached — the deck can go without art.', true);
      });
    }, 350);
  }

  function scryfallCard(card) {
    var face = card.image_uris ? card : (card.card_faces && card.card_faces[0]);
    var images = face && face.image_uris;
    if (!images || !images.normal) return null;
    return {
      name: card.name,
      scryfall_id: card.id,
      color_identity: card.color_identity || [],
      art_url: images.art_crop || '',
      card_url: images.normal
    };
  }

  /* Seat the choice, then move on to the next seat nobody has picked yet. */
  function saveSetup() {
    var index = setup.seat;
    var player = setup.newPlayer
      ? trimmed(document.getElementById('seat-setup-player-name').value, SEAT_NAME_MAX)
      : setup.player;
    if (!player) { setSetupStatus('Choose a player, or type a new one.', true); return; }
    var at = takenBy(player, index);
    if (at !== -1) { setSetupStatus(player + ' is already at seat ' + (at + 1) + '.', true); return; }

    var custom = null;
    var deck = setup.deck;
    if (setup.newDeck) {
      var deckName = trimmed(document.getElementById('seat-setup-deck-name').value, 80);
      var commander = trimmed(document.getElementById('seat-setup-commander').value, 120);
      if (!deckName && setup.custom && setup.custom.commander) deckName = shortCommander(setup.custom.commander);
      if (!deckName) deckName = shortCommander(commander);
      if (!deckName) { setSetupStatus('Give the new deck a name.', true); return; }
      if (catalogDeck(deckName)) {
        setSetupStatus('There is already a deck called ' + catalogDeck(deckName).name + ' — pick it from the list.', true);
        return;
      }
      var card = setup.custom || {};
      custom = cleanCustomDeck({
        name: deckName,
        commander: card.commander || commander,
        owner: document.getElementById('seat-setup-deck-owner').value.trim() || player,
        scryfall_id: card.scryfall_id,
        color_identity: card.color_identity,
        art_url: card.art_url,
        card_url: card.card_url
      });
      deck = custom.name;
    } else if (setup.custom) {
      custom = setup.custom;
      deck = custom.name;
    }
    if (!deck) { setSetupStatus('Choose a deck, or make a new one.', true); return; }

    var seat = state.seats[index];
    seat.name = player;
    seat.deck = deck;
    seat.pick = { player: player, deck: deck, custom: custom, at: Date.now().toString(36) };
    // A new deck brings new art, shown as its preset says until dimmed again,
    // unless the player keeps their own background on this device.
    var own = devicePicturesFor(player);
    seat.backgroundBrightness = own && own.background && own.brightness ? own.brightness : null;
    rememberCustom(setup.newPlayer ? player : null, custom);
    applyStaticPresets();
    applyDeviceBackground(index);
    render();
    saveState();

    var next = -1;
    for (var step = 1; step < state.seats.length; step++) {
      var candidate = (index + step) % state.seats.length;
      if (!state.seats[candidate].pick) { next = candidate; break; }
    }
    if (next === -1) {
      document.getElementById('seat-setup-dialog').close();
    } else {
      startSetupFor(next, setup.autoAdvance);
      setSetupStatus(player + ' is at seat ' + (index + 1) + '.');
    }
  }

  function bindSeatSetup() {
    var dialog = document.getElementById('seat-setup-dialog');
    if (!dialog) return;
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) { dialog.close(); return; }
      var button = event.target.closest('button');
      if (!button || !setup) return;
      var data = button.dataset;
      if (data.setupSeat !== undefined) {
        startSetupFor(Number(data.setupSeat), setup.autoAdvance);
      } else if (data.setupPlayer !== undefined) {
        setup.player = data.setupPlayer;
        setup.newPlayer = false;
        // Their usual deck, unless one is already chosen.
        var who = catalogPlayer(setup.player);
        if (!setup.autoAdvance && !setup.deck && !setup.custom && !setup.newDeck && who && who.decks.length) {
          setup.deck = who.decks[0];
        }
        renderSetup();
        advanceSetupWhenReady();
      } else if (data.setupNewPlayer) {
        setup.newPlayer = true;
        renderSetup();
        document.getElementById('seat-setup-player-name').focus();
      } else if (data.setupDeck !== undefined) {
        setup.deck = data.setupDeck;
        setup.custom = null;
        setup.newDeck = false;
        renderSetup();
        advanceSetupWhenReady();
      } else if (data.setupCustomDeck !== undefined) {
        setup.custom = readCustom().decks[Number(data.setupCustomDeck)] || null;
        setup.deck = '';
        setup.newDeck = false;
        renderSetup();
        advanceSetupWhenReady();
      } else if (data.setupNewDeck) {
        setup.newDeck = true;
        setup.deck = '';
        setup.custom = null;
        renderSetup();
        document.getElementById('seat-setup-deck-name').focus();
      } else if (data.setupCard !== undefined) {
        var card = setup.results[Number(data.setupCard)];
        if (!card) return;
        setup.custom = {
          name: '', commander: card.name, owner: '', scryfall_id: card.scryfall_id,
          color_identity: card.color_identity, art_url: card.art_url, card_url: card.card_url
        };
        var nameInput = document.getElementById('seat-setup-deck-name');
        if (!nameInput.value.trim()) nameInput.value = shortCommander(card.name);
        setSetupStatus(card.name + ' — the deck will use its art.');
        renderSetup();
      } else if (button.id === 'seat-setup-save') {
        saveSetup();
      } else if (button.id === 'seat-setup-close') {
        dialog.close();
      }
    });
    document.getElementById('seat-setup-commander').addEventListener('input', function (event) {
      // A different commander typed: the card picked for the old one goes.
      if (setup.custom && setup.custom.commander !== event.target.value) setup.custom = null;
      searchCommander(event.target.value);
    });
    dialog.addEventListener('close', function () { setup = null; });
  }

  /* ------------------------------------------------------- saved game -- */

  var APP_VERSION = '2026-11-09';

  function localTimestamp(date) {
    var offset = -date.getTimezoneOffset();
    var sign = offset >= 0 ? '+' : '-';
    var pad = function (value) { return (value < 10 ? '0' : '') + value; };
    var local = new Date(date.getTime() + offset * 60000).toISOString().slice(0, 19);
    return local + sign + pad(Math.floor(Math.abs(offset) / 60)) + ':' + pad(Math.abs(offset) % 60);
  }

  function seatName(index) {
    return TABLE_RING.indexOf(index) === -1 ? null : state.seats[index].name;
  }

  /* The whole game as the result window has it, in the format of
     drive/README.md: the game_history.json entry, the final table, and the
     timeline. Saving, sending and downloading all hand out this. */
  function resultSubmission(form) {
    var rows = Array.prototype.slice.call(form.querySelectorAll('[data-result-seat]'));
    var deckBySeat = {};
    var players = rows.map(function (row) {
      var index = Number(row.dataset.resultSeat);
      var deck = row.querySelector('.result-dialog__deck').value.trim();
      deckBySeat[index] = deck;
      return { name: state.seats[index].name, deck: deck, rank: Number(row.dataset.rank), stats: statsPayload(index) };
    });
    var outcome = form.dataset.outcome || 'win';
    var date = document.getElementById('result-game-date').value;

    /* A result handed out once and then changed (a deck renamed, a rank
       moved) is a correction: it gets a new id and names the one it replaces,
       because the inbox never overwrites. The same result again keeps its id,
       so resending it is harmless. */
    var stats = state.stats;
    var fingerprint = JSON.stringify([date, outcome, players.map(function (player) {
      return [player.name, player.deck, player.rank];
    })]);
    var replaces = null;
    if (stats.handedOut && stats.handedOut.fingerprint !== fingerprint) {
      replaces = stats.handedOut.id;
      stats.gameId = newGameId();
    }
    stats.handedOut = { id: stats.gameId, fingerprint: fingerprint };
    saveState();

    var duration = Math.round(gameDurationMs() / 1000);
    var game = {
      id: stats.gameId,
      date: date,
      created_at: localTimestamp(new Date()),
      outcome: outcome,
      duration_seconds: duration,
      starting_life: state.startingLife,
      players: players
    };

    var turns = stats.timeline.filter(function (event) { return event.type === 'turn'; });
    var firstPlayer = seatName(turns.length ? turns[0].seat : state.currentPlayer);
    var survivors = aliveSeatIndexes();

    var table = {
      direction: state.direction,
      first_player: firstPlayer,
      ended_by: outcome === 'draw' ? 'draw' : (survivors.length <= 1 ? 'elimination' : 'declared'),
      elimination_order: state.eliminationOrder.map(seatName),
      monarch: seatName(state.monarch),
      initiative: seatName(state.initiative),
      daytime: state.daytime,
      seats: state.seats.map(function (seat, index) {
        var taken = {};
        state.seats.forEach(function (other, dealer) {
          if (dealer !== index) taken[other.name] = [seat.commander[dealer], seat.commander[dealer + 4]];
        });
        return {
          seat: index,
          name: seat.name,
          deck: deckBySeat[index] || seat.deck || '',
          deck_source: seat.pick ? (seat.pick.custom ? 'blank' : 'preset') : (seat.deck ? 'preset' : 'blank'),
          commander_names: seat.twoCommanders ? seat.commanderNames.slice() : [seat.commanderNames[0] || ''],
          color: seatColor(index),
          life: seat.life,
          poison: seat.poison,
          energy: seat.energy,
          experience: seat.experience,
          commander_damage_taken: taken,
          tax: seat.tax,
          second_tax: seat.secondTax,
          emblems: seat.emblems.slice(),
          blessing: seat.blessing,
          out: !isAlive(seat),
          out_cause: outCause(seat)
        };
      })
    };

    var timeline = [{ t: 0, type: 'start', first_player: firstPlayer }];
    stats.timeline.forEach(function (event) {
      if (event.type === 'turn') {
        timeline.push({ t: event.t, type: 'turn', turn: event.turn, player: seatName(event.seat),
          seconds: event.seconds, life: event.life, poison: event.poison });
      } else if (event.type === 'out') {
        timeline.push({ t: event.t, type: 'out', player: seatName(event.seat), cause: event.cause, by: seatName(event.by) });
      }
    });
    timeline.push({
      t: duration, type: 'end', outcome: outcome,
      winners: players.filter(function (player) { return player.rank === 1; }).map(function (player) { return player.name; })
    });

    var source = { app: serverAvailable ? 'table' : 'phone-tracker', app_version: APP_VERSION };
    if (replaces) source.replaces = replaces;

    return {
      format: 'mtg-table-game',
      version: 1,
      source: source,
      game: game,
      table: table,
      timeline: timeline,
      new_decks: state.seats.map(function (seat, index) {
        var custom = seat.pick && seat.pick.custom;
        if (!custom) return null;
        return {
          name: deckBySeat[index] || custom.name,
          commander: custom.commander,
          owner: custom.owner,
          scryfall_id: custom.scryfall_id,
          color_identity: custom.color_identity,
          art_url: custom.art_url,
          card_url: custom.card_url,
          color: seatColor(index),
          player: seat.name
        };
      }).filter(Boolean)
    };
  }

  /* Playing a deck that is someone else's: their art is stamped PROXY PLAYER
     on the seat, the title cards and the win screen. Not when the deck has no
     owner set, or nobody has said who is at the seat. */
  function isProxyPlayer(seat) {
    var name = trimmed(seat.name, SEAT_NAME_MAX).toLowerCase();
    var owner = trimmed(seat.deckOwner, SEAT_NAME_MAX).toLowerCase();
    return !!(seat.deck && owner && name && !/^player \d$/.test(name) && owner !== name);
  }

  /* A seat's picture, framed: positioned like a cropped background, then
     zoomed about that same point, which is exactly what the crop window
     previews — and it stays right whatever size the panel becomes. */
  function paintBackground(art, seat, focus, zoom) {
    if (!art) return;
    var image = seat && seat.image;
    focus = image ? (focus !== undefined ? focus : seat.imageFocus) || '50% 50%' : '';
    zoom = image ? clampBackgroundZoom(zoom !== undefined ? zoom : seat.imageZoom) : 1;
    art.style.backgroundImage = image ? 'url("' + image + '")' : '';
    art.style.backgroundPosition = focus;
    art.style.transformOrigin = focus;
    art.style.transform = zoom > 1 ? 'scale(' + zoom + ')' : '';
  }

  function setSeatColor(seatIndex, color) {
    state.seats[seatIndex].color = color;
    render();
    saveState();
    // Both pickers (the header's dot and the settings' Custom), and which
    // swatch is lit, follow whichever was used.
    var tray = seatViews[seatIndex] && seatViews[seatIndex].tray;
    if (!tray) return;
    tray.querySelectorAll('[data-tray-color]').forEach(function (input) {
      if (input.value.toLowerCase() !== color.toLowerCase()) input.value = color;
    });
    tray.querySelectorAll('[data-tray-swatch]').forEach(function (swatch) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.traySwatch.toLowerCase() === color.toLowerCase()));
    });
  }

  /* Puts a picture and its framing on the seat. False, with the seat put
     back as it was, when there was no room left to keep it. */
  function setSeatImage(seatIndex, image, focus, zoom) {
    var seat = state.seats[seatIndex];
    var previous = { image: seat.image, imageFocus: seat.imageFocus, imageZoom: seat.imageZoom };
    seat.image = image;
    seat.imageFocus = image ? focus || '' : '';
    seat.imageZoom = image ? clampBackgroundZoom(zoom) : 1;
    render();
    updateTray(seatIndex);
    if (saveState()) return true;
    // Too big to keep: rather than an image that vanishes on the next reload.
    Object.assign(seat, previous);
    render();
    updateTray(seatIndex);
    return false;
  }

  /* While the tray's slider moves, only the seat repaints. */
  function previewBackgroundBrightness(seatIndex, value) {
    var percent = clampBackgroundBrightness(value);
    displayBrightness[seatIndex].background = percent;
    var view = seatViews[seatIndex];
    view.el.style.setProperty('--background-brightness', percent / 100);
    var output = view.tray.querySelector('[data-tray-brightness-value]');
    if (output) output.textContent = percent + '%';
    var preview = view.tray.querySelector('[data-tray-bg-preview]');
    if (preview) preview.style.setProperty('--background-brightness', percent / 100);
    return percent;
  }

  /* On release it is kept: by the server when it is there, so the lights
     page's slider agrees, or else on this device over the deck's preset. */
  function setBackgroundBrightness(seatIndex, value) {
    var percent = previewBackgroundBrightness(seatIndex, value);
    if (STATIC_SITE) {
      state.seats[seatIndex].backgroundBrightness = percent;
      saveState();
      if (showsDeviceBackground(seatIndex)) saveDevicePictures(state.seats[seatIndex].name, { brightness: percent });
    } else {
      backgroundBrightnessHeld[seatIndex] = Date.now() + 8000;
      postJSON('/api/players/' + seatIndex + '/display', { background_brightness: percent });
    }
  }

  function setCommanderImage(seatIndex, dataUrl, second) {
    var seat = second ? state.seats[seatIndex].secondCommander : state.seats[seatIndex];
    var previousImage = seat.commanderImage;
    var previousRevealed = seat.commanderRevealed;
    seat.commanderImage = dataUrl;
    seat.commanderRevealed = false;
    renderSeat(seatIndex);

    if (!saveState()) {
      seat.commanderImage = previousImage;
      seat.commanderRevealed = previousRevealed;
      renderSeat(seatIndex);
      gameAlert('That commander image is too large to store. Try a smaller one.');
    }
  }

  /* The card is its own drop target, so commander art never replaces the
     full player-panel background underneath it. */
  function bindCommanderDrop(view, seatIndex, second) {
    ['dragenter', 'dragover'].forEach(function (type) {
      view.commander.addEventListener(type, function (event) {
        if (!event.dataTransfer || Array.prototype.indexOf.call(event.dataTransfer.types, 'Files') === -1) return;
        event.preventDefault();
        event.stopPropagation();
        view.el.classList.remove('is-dropping');
        view.commander.classList.add('is-dropping');
      });
    });
    view.commander.addEventListener('dragleave', function (event) {
      event.stopPropagation();
      view.commander.classList.remove('is-dropping');
    });
    view.commander.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      view.el.classList.remove('is-dropping');
      view.commander.classList.remove('is-dropping');
      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file || file.type.slice(0, 6) !== 'image/') return;
      readImage(file, function (image) {
        if (!image) return;
        var scale = Math.min(1, COMMANDER_IMAGE_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
        var output = document.createElement('canvas');
        output.width = Math.max(1, Math.round(image.naturalWidth * scale));
        output.height = Math.max(1, Math.round(image.naturalHeight * scale));
        var context = output.getContext('2d');
        context.fillStyle = '#07090d';
        context.fillRect(0, 0, output.width, output.height);
        context.drawImage(image, 0, 0, output.width, output.height);
        setCommanderImage(seatIndex, output.toDataURL('image/jpeg', 0.94), second);
      });
    });
  }

  /* `nearEnd` runs once, COMMANDER_RETURN_LEAD_SECONDS before the clip ends
     (or as soon as it ends, fails or is missing) — the sound plays on. */
  function playCommanderSound(file, nearEnd) {
    playOneShot(file ? 'sound/Commander/' + encodeURIComponent(file) : '', null,
      undefined, COMMANDER_RETURN_LEAD_SECONDS, function () { nearEnd(); }, 'commander');
  }

  function animateCommanderPhase(element, keyframes, duration, easing, done) {
    var complete = false;
    function finish() {
      if (complete) return;
      complete = true;
      done();
    }
    var animation = element.animate(keyframes, {
      duration: duration,
      easing: easing,
      fill: 'forwards'
    });
    animation.onfinish = finish;
    /* A hidden display can occasionally lose an animation finish event. */
    window.setTimeout(finish, duration + 120);
  }

  function setCommanderDim(active) {
    var dim = document.getElementById('commander-dim');
    if (dim) dim.classList.toggle('is-active', active);
  }

  /* Calls done once, after it has itself been called `count` times. */
  function afterAll(count, done) {
    return function () {
      count--;
      if (count === 0) done();
    };
  }

  /* One card of the flying pair. Card B sits in a container turned 180° so it
     reads from the far side of the table; its flipper starts with a matching
     rotateZ(180deg) so, face down and stacked under A, its back still looks
     identical to A's. */
  function commanderFlightCardHtml(side, burning) {
    return '<span class="commander-flight__card commander-flight__card--' + side + '">' +
      '<span class="commander-card__flipper">' +
      '<span class="commander-card__face commander-card__face--back"></span>' +
      '<span class="commander-card__face commander-card__face--front"></span></span>' +
      (burning ? '<video class="commander-fire-video" src="Backgrounds/Animations/Fire_trasparent.webm" muted playsinline preload="auto"></video>' : '') +
      '</span>';
  }

  /* Each card of the pair is clipped to its own side of the seam, so the
     seam reads as a real cut through the screen: the stacked card is sliced
     along the diagonal and each copy only becomes whole once it has slid
     clear of it. The seam is fixed in the seat's frame at x = -y·tan(tilt)
     (through the centre); in a card's own box, slid out by tx, that is
     x = w/2 - (y - h/2)·tan(tilt) - tx. Thanks to the pair's point symmetry
     the same polygon works for card B inside its 180°-turned container. */
  function commanderSplitClip(geom, tx) {
    function edgeX(y) { return geom.w / 2 - (y - geom.h / 2) * geom.tan - tx; }
    var top = -geom.h;
    var bottom = 2 * geom.h;
    var far = 10 * geom.w;
    return 'polygon(' + edgeX(top) + 'px ' + top + 'px, ' + far + 'px ' + top + 'px, ' +
      far + 'px ' + bottom + 'px, ' + edgeX(bottom) + 'px ' + bottom + 'px)';
  }

  /* Slides the pair between stacked (0) and split (±half) in the seat's own
     frame. The flight is already rotated to the seat, so translateX here is
     "sideways" from that player's chair on every seat. B is always held to
     its side of the seam; A is too unless clipA is false — on the way home A
     slides back whole over the seam while B is swallowed by it. */
  function moveCommanderPair(flight, geom, fromHalf, toHalf, duration, easing, clipA, done) {
    var finished = afterAll(2, done);
    var a = [
      { transform: 'translateX(' + fromHalf + 'px)' },
      { transform: 'translateX(' + toHalf + 'px)' }
    ];
    if (clipA) {
      a[0].clipPath = commanderSplitClip(geom, fromHalf);
      a[1].clipPath = commanderSplitClip(geom, toHalf);
    }
    animateCommanderPhase(flight.querySelector('.commander-flight__card--a'), a, duration, easing, finished);
    animateCommanderPhase(flight.querySelector('.commander-flight__card--b'), [
      { transform: 'translateX(' + -fromHalf + 'px) rotate(180deg)', clipPath: commanderSplitClip(geom, fromHalf) },
      { transform: 'translateX(' + -toHalf + 'px) rotate(180deg)', clipPath: commanderSplitClip(geom, toHalf) }
    ], duration, easing, finished);
  }

  /* The diagonal split screen, in two layers around the flying pair: the
     tinted halves sit under the cards, while the seam and its light sit on
     top of them, so the line visibly cuts through the card. */
  function openCommanderSplit(rotationDeg, accent, duration) {
    function layer(className, inner) {
      var el = document.createElement('div');
      el.className = className;
      el.style.setProperty('--split-angle', (rotationDeg + COMMANDER_SPLIT_TILT) + 'deg');
      el.style.setProperty('--split-accent', accent);
      el.style.setProperty('--split-ms', duration + 'ms');
      el.innerHTML = '<span class="commander-split__plane">' + inner + '</span>';
      document.body.appendChild(el);
      return el;
    }
    var layers = [
      layer('commander-split',
        '<span class="commander-split__half commander-split__half--a"></span>' +
        '<span class="commander-split__half commander-split__half--b"></span>'),
      layer('commander-split commander-split--light',
        '<span class="commander-split__light">' +
        '<span class="commander-split__bloom"></span>' +
        '<span class="commander-split__flare"></span>' +
        '<span class="commander-split__streak"></span>' +
        '<span class="commander-split__seam"></span>' +
        '<span class="commander-split__glint"></span></span>')
    ];
    void layers[0].offsetWidth;
    layers.forEach(function (el) { el.classList.add('is-open'); });
    return layers;
  }

  function closeCommanderSplit(layers, duration) {
    if (!layers) return;
    layers.forEach(function (el) {
      el.style.setProperty('--split-ms', duration + 'ms');
      el.classList.remove('is-open');
    });
  }

  /* A body-level copy can cross rotated seat boundaries without being clipped.
     The real card is hidden for the flight and updated only as it lands. */
  function animateCommander(seatIndex, second) {
    var seat = second ? state.seats[seatIndex].secondCommander : state.seats[seatIndex];
    var view = second ? Object.assign({}, seatViews[seatIndex], { commander: seatViews[seatIndex].secondCommander }) : seatViews[seatIndex];
    if (commanderAnimating[seatIndex]) return;
    if (!seat.commanderImage) {
      view.commander.classList.remove('needs-image');
      void view.commander.offsetWidth;
      view.commander.classList.add('needs-image');
      return;
    }

    if (quietMode()) {
      seat.commanderRevealed = !seat.commanderRevealed;
      saveState();
      renderSeat(seatIndex);
      if (!seat.commanderRevealed) offerTaxRaise(seatIndex, !!second);
      return;
    }

    commanderAnimating[seatIndex] = true;
    var revealing = !seat.commanderRevealed;
    var rect = view.commander.getBoundingClientRect();
    var rotationDeg = state.seats[seatIndex].rotation;
    var flight = document.createElement('div');
    flight.className = 'commander-flight' + (revealing ? '' : ' is-face-up');
    // The player panel is the reveal's bounding box. Preserve the card's 5:7
    // ratio and use the largest undistorted size that fits that panel — then
    // shrink if needed so the split pair, side by side in the seat's frame,
    // still fits the screen. The gap clears the leaning seam at the cards'
    // corners (h/2 · tan(tilt)) plus a small margin.
    var panelWidth = view.inner.clientWidth;
    var panelHeight = view.inner.clientHeight;
    var sideways = ((rotationDeg % 180) + 180) % 180 === 90;
    var spanX = sideways ? window.innerHeight : window.innerWidth;
    var spanY = sideways ? window.innerWidth : window.innerHeight;
    var gapRatio = 0.7 * Math.tan(COMMANDER_SPLIT_TILT * Math.PI / 180) + 0.06;
    var revealWidth = Math.min(
      Math.min(panelWidth, panelHeight * 5 / 7) * COMMANDER_REVEAL_SCALE,
      spanX * 0.94 / (2 + 2 * gapRatio),
      spanY * 0.9 * 5 / 7);
    var revealHeight = revealWidth * 7 / 5;
    var half = revealWidth * (0.5 + gapRatio);
    var splitGeom = { w: revealWidth, h: revealHeight, tan: Math.tan(COMMANDER_SPLIT_TILT * Math.PI / 180) };
    // offsetWidth stays in the card's own coordinate system; rect.width swaps
    // with height on the 90°/270° seats and would make those flights jump size.
    var edgeScale = view.commander.offsetWidth / revealWidth;
    flight.style.width = revealWidth + 'px';
    flight.style.height = revealHeight + 'px';
    flight.style.setProperty('--commander-brightness', displayBrightness[seatIndex].commander / 100);
    flight.style.setProperty('--commander-image', 'url("' + seat.commanderImage + '")');
    if (state.seats[seatIndex].twoCommanders) flight.style.setProperty('--commander-slot', second ? '"2"' : '"1"');
    // B first so A — the copy facing the player who owns it — is on top while
    // the two are stacked and look like one card.
    flight.innerHTML = commanderFlightCardHtml('b', !revealing) + commanderFlightCardHtml('a', !revealing);
    document.body.appendChild(flight);
    // Both copies animate, on one clock, so the mirrored pair stays in step.
    // The reveal always animates; Settings only decides about the seat card.
    var commanderFxShown = commanderFxFor(seatIndex, second);
    var flightFx = [];
    if (window.CommanderFx && commanderFxShown.effect !== 'none' && commanderFxSettings.strength > 0) {
      Array.prototype.forEach.call(flight.querySelectorAll('.commander-card__face--front'), function (face) {
        var handle = window.CommanderFx.attach(face, commanderFxOptions(commanderFxShown, seat.commanderImage, 60));
        if (handle) flightFx.push(handle);
      });
    }
    view.commander.style.visibility = 'hidden';
    // The flying card is meant to be the only thing worth looking at — dim
    // the whole board for as long as it's in the air, on both the reveal
    // and the cover/burn.
    setCommanderDim(true);

    var dx = rect.left + rect.width / 2 - window.innerWidth / 2;
    var dy = rect.top + rect.height / 2 - window.innerHeight / 2;
    var rotation = rotationDeg + 'deg';
    var edge = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px)) rotate(' + rotation + ') scale(' + edgeScale + ')';
    var center = 'translate(-50%, -50%) rotate(' + rotation + ') scale(1)';
    var accent = seatColor(seatIndex);
    var split = null;
    function finishFlight(revealed) {
      seat.commanderRevealed = revealed;
      saveState();
      renderSeat(seatIndex);
      view.commander.style.visibility = '';
      setCommanderDim(false);
      flightFx.forEach(function (handle) { handle.destroy(); });
      flight.remove();
      if (split) split.forEach(function (el) { el.remove(); });
      commanderAnimating[seatIndex] = false;
      if (!revealed) offerTaxRaise(seatIndex, !!second);
    }
    if (revealing) {
      sendLightCue('commander_reveal', { seat: seatIndex });
      /* One face-down card flies in. Just before it lands it comes apart into
         two: A flips over its vertical axis toward its owner, B over its
         horizontal axis toward the far side — which leaves B's face turned
         180° from A's, readable from across the table — while the seam opens
         between them. Going home waits on the landing, the split and the
         sound's last second, so a long clip keeps the pair parked until it
         is nearly over and its tail plays under the return. */
      var revealPartFinished = afterAll(3, function () {
        // The room comes back up as the card lands home.
        sendLightCue('release', { group: 'commander', in: (COMMANDER_MERGE_MS + COMMANDER_MOVE_MS) / 1000 });
        closeCommanderSplit(split, COMMANDER_MERGE_MS);
        moveCommanderPair(flight, splitGeom, half, 0, COMMANDER_MERGE_MS, 'cubic-bezier(.5,0,.3,1)', false, function () {
          animateCommanderPhase(flight, [
            { transform: center },
            { transform: edge }
          ], COMMANDER_MOVE_MS, 'cubic-bezier(.55,.05,.35,1)', function () {
            finishFlight(true);
          });
        });
      });
      animateCommanderPhase(flight, [
        { transform: edge },
        { transform: center }
      ], COMMANDER_MOVE_MS, 'cubic-bezier(.22,.7,.25,1)', revealPartFinished);
      window.setTimeout(function () {
        var splitFinished = afterAll(3, revealPartFinished);
        split = openCommanderSplit(rotationDeg, accent, COMMANDER_SPLIT_MS);
        moveCommanderPair(flight, splitGeom, 0, half, COMMANDER_SPLIT_MS, 'cubic-bezier(.34,1.2,.44,1)', true, splitFinished);
        animateCommanderPhase(flight.querySelector('.commander-flight__card--a .commander-card__flipper'), [
          { transform: 'rotateY(0deg)' },
          { transform: 'rotateY(180deg)' }
        ], COMMANDER_FLIP_MS, 'ease-in-out', splitFinished);
        animateCommanderPhase(flight.querySelector('.commander-flight__card--b .commander-card__flipper'), [
          { transform: 'rotateX(0deg) rotateZ(180deg)' },
          { transform: 'rotateX(180deg) rotateZ(180deg)' }
        ], COMMANDER_FLIP_MS, 'ease-in-out', splitFinished);
        playCommanderSound(second ? state.seats[seatIndex].secondCommanderSound : commanderSounds[seatIndex], revealPartFinished);
      }, Math.max(0, COMMANDER_MOVE_MS - COMMANDER_SPLIT_LEAD_MS));
    } else {
      /* A revealed commander does not fly home. It reaches the middle face up,
         comes apart into the same mirrored pair, both burn away there, and
         the face-down mini card reappears only at the end. */
      var arriveMs = Math.round(COMMANDER_BURN_MS * COMMANDER_BURN_ARRIVE);
      sendLightCue('commander_burn', {
        seat: seatIndex,
        fire_at: COMMANDER_BURN_MS * COMMANDER_BURN_ARRIVE / 1000,
        fire_seconds: COMMANDER_BURN_VANISH_MS / 1000,
        end: COMMANDER_BURN_MS / 1000
      });
      flight.animate([
        { transform: edge, opacity: 1, offset: 0 },
        { transform: center, opacity: 1, offset: COMMANDER_BURN_ARRIVE },
        { transform: center, opacity: 1, offset: 0.93 },
        { transform: center, opacity: 0, offset: 1 }
      ], { duration: COMMANDER_BURN_MS, easing: 'cubic-bezier(.22,.7,.25,1)', fill: 'forwards' });
      window.setTimeout(function () {
        split = openCommanderSplit(rotationDeg, accent, COMMANDER_BURN_SPLIT_MS);
        moveCommanderPair(flight, splitGeom, 0, half, COMMANDER_BURN_SPLIT_MS, 'cubic-bezier(.34,1.2,.44,1)', true, function () {});
      }, Math.max(0, arriveMs - COMMANDER_SPLIT_LEAD_MS));
      window.setTimeout(function () {
        playOneShot('sound/Commander/Fire.mp3', null, COMMANDER_FIRE_VOLUME, undefined, undefined, 'commander');
        flight.classList.add('is-burning');
        Array.prototype.forEach.call(flight.querySelectorAll('.commander-fire-video'), function (fireVideo) {
          function startFireVideo() {
            /* Sped up to finish alongside the (shorter, delayed) sink-and-burn
               instead of the old flat five-second burn window. */
            if (Number.isFinite(fireVideo.duration) && fireVideo.duration > 0) {
              fireVideo.playbackRate = Math.max(0.25, Math.min(4, fireVideo.duration / (COMMANDER_BURN_VANISH_MS / 1000)));
            }
            fireVideo.currentTime = 0;
            var playing = fireVideo.play();
            if (playing && playing.catch) playing.catch(function () {});
          }
          if (fireVideo.readyState >= 1) startFireVideo();
          else fireVideo.addEventListener('loadedmetadata', startFireVideo, { once: true });
        });
      }, arriveMs);
      // The seam fades with the ashes rather than outliving the cards.
      window.setTimeout(function () {
        closeCommanderSplit(split, Math.round(COMMANDER_BURN_MS * 0.1));
      }, Math.round(COMMANDER_BURN_MS * 0.9));
      window.setTimeout(function () {
        finishFlight(false);
      }, COMMANDER_BURN_MS + 30);
    }
  }

  /* Dropped files are re-encoded small enough to survive in localStorage. */
  function bindImageDrop(view, seatIndex) {
    ['dragenter', 'dragover'].forEach(function (type) {
      view.el.addEventListener(type, function (event) {
        if (event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types, 'Files') !== -1) {
          event.preventDefault();
          view.el.classList.add('is-dropping');
        }
      });
    });

    ['dragleave', 'dragend'].forEach(function (type) {
      view.el.addEventListener(type, function (event) {
        if (event.target === view.el || type === 'dragend') view.el.classList.remove('is-dropping');
      });
    });

    view.el.addEventListener('drop', function (event) {
      event.preventDefault();
      view.el.classList.remove('is-dropping');

      var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (!file || file.type.slice(0, 6) !== 'image/') return;
      readImage(file, function (image) {
        if (image) openImageCrop(seatIndex, image, { file: file });
      });
    });
  }

  function readImage(file, done) {
    var reader = new FileReader();
    reader.onload = function () {
      var image = new Image();
      image.onload = function () { done(image); };
      image.onerror = function () { done(null); };
      image.src = reader.result;
    };
    reader.onerror = function () { done(null); };
    reader.readAsDataURL(file);
  }

  function cropGeometry(image, width, height, x, y, zoom) {
    var scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * zoom;
    var drawnWidth = image.naturalWidth * scale;
    var drawnHeight = image.naturalHeight * scale;
    return {
      width: drawnWidth,
      height: drawnHeight,
      left: -(drawnWidth - width) * (x / 100),
      top: -(drawnHeight - height) * (y / 100)
    };
  }

  function drawImageCrop(canvas, image, x, y, zoom) {
    var geometry = cropGeometry(image, canvas.width, canvas.height, x, y, zoom);
    var context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, geometry.left, geometry.top, geometry.width, geometry.height);
  }

  function renderImageCrop() {
    if (!imageCrop) return;
    var x = Number(document.getElementById('image-crop-x').value);
    var y = Number(document.getElementById('image-crop-y').value);
    var zoom = Number(document.getElementById('image-crop-zoom').value) / 100;
    drawImageCrop(document.getElementById('image-crop-preview'), imageCrop.image, x, y, zoom);
  }

  /* The crop window frames a picture for a seat without cutting it: what is
     kept is the whole picture and where it was framed, so the framing can be
     changed again from the seat's settings. `file` is a newly chosen picture;
     without one, it reframes the picture the seat already shows. */
  function openImageCrop(seatIndex, image, options) {
    options = options || {};
    var dialog = document.getElementById('image-crop-dialog');
    var preview = document.getElementById('image-crop-preview');
    // clientWidth/clientHeight describe the panel before its reading-angle
    // rotation, which is also the coordinate space its background paints in.
    var panelWidth = seatViews[seatIndex].inner.clientWidth;
    var panelHeight = seatViews[seatIndex].inner.clientHeight;
    var previewWidth = Math.min(900, Math.max(320, Math.round(panelWidth)));
    var previewHeight = Math.max(1, Math.round(previewWidth * panelHeight / panelWidth));
    var focus = parseFocus(options.focus);

    preview.width = previewWidth;
    preview.height = previewHeight;
    document.getElementById('image-crop-x').value = focus.x;
    document.getElementById('image-crop-y').value = focus.y;
    document.getElementById('image-crop-zoom').value = Math.round(clampBackgroundZoom(options.zoom) * 100);
    document.getElementById('image-crop-apply').textContent = options.file ? 'Use background' : 'Save framing';
    imageCrop = { seatIndex: seatIndex, image: image, file: options.file || null };
    renderImageCrop();
    if (!dialog.open) dialog.showModal();
  }

  /* Reframe what the seat shows now, from where it is framed now. */
  function reframeSeatImage(seatIndex) {
    var seat = state.seats[seatIndex];
    if (!seat.image) return;
    var image = new Image();
    image.onload = function () {
      openImageCrop(seatIndex, image, { focus: seat.imageFocus, zoom: seat.imageZoom });
    };
    image.onerror = function () { gameAlert('This background could not be loaded to reframe it.'); };
    image.src = seat.image;
  }

  /* The whole picture, small enough to keep on this device. */
  function encodeSeatImage(image, maxEdge) {
    var scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', IMAGE_QUALITY);
  }

  function keepImageOnDevice(seatIndex, image, focus, zoom) {
    var kept = IMAGE_MAX_EDGES.some(function (edge) {
      return setSeatImage(seatIndex, encodeSeatImage(image, edge), focus, zoom);
    });
    if (!kept) gameAlert('That image is too large to store. Try a smaller one.');
    // On the phone tracker it is the player's background from now on.
    else if (STATIC_SITE) rememberSeatBackground(seatIndex);
  }

  /* With the server behind the table, a new picture is uploaded into
     Backgrounds/Players and the seat names that file, with its framing, as
     the lights page does; the lights page can then reframe it too. */
  function uploadSeatImage(seatIndex, file, focus, zoom, done) {
    var form = new FormData();
    form.append('picture', file);
    form.append('folder', 'players');
    window.fetch('/api/public/pictures', { method: 'POST', body: form }).then(function (response) {
      return response.json();
    }).then(function (result) {
      if (!result || !result.ok || !result.path) throw new Error((result && result.message) || 'Upload failed');
      saveServerFraming(seatIndex, focus, zoom, result.path);
      done(true);
    }).catch(function (error) {
      done(false, error);
    });
  }

  /* Tells the server how the seat's picture is framed (and which picture,
     when it is a new one), and shows the same here straight away. */
  function saveServerFraming(seatIndex, focus, zoom, path) {
    var seat = state.seats[seatIndex];
    var body = { background_focus: focus, background_zoom: zoom };
    if (path) {
      body.background_image = path;
      seat.tablePictures.background_image = path;
    }
    // Noted as already seen, so the next poll does not count it as news.
    seat.tablePictures.background_focus = focus;
    seat.tablePictures.background_zoom = zoom;
    postJSON('/api/players/' + seatIndex + '/deck', body);
    setSeatImage(seatIndex, path ? pictureUrl(path) : seat.image, focus, zoom);
  }

  /* Whether the seat shows the picture the server has for it. */
  function showsServerPicture(seat) {
    return !STATIC_SITE && !!seat.tablePictures.background_image &&
      seat.image === pictureUrl(seat.tablePictures.background_image);
  }

  function applyImageCrop() {
    if (!imageCrop) return;
    var crop = imageCrop;
    var seatIndex = crop.seatIndex;
    var x = Number(document.getElementById('image-crop-x').value);
    var y = Number(document.getElementById('image-crop-y').value);
    var focus = x + '% ' + y + '%';
    var zoom = clampBackgroundZoom(Number(document.getElementById('image-crop-zoom').value) / 100);
    closeImageCrop();

    if (!crop.file) {
      if (showsServerPicture(state.seats[seatIndex])) saveServerFraming(seatIndex, focus, zoom);
      else if (!setSeatImage(seatIndex, state.seats[seatIndex].image, focus, zoom)) {
        gameAlert('The new framing could not be saved on this device.');
      } else if (showsDeviceBackground(seatIndex)) {
        rememberSeatBackground(seatIndex);
      }
      return;
    }
    if (STATIC_SITE || !window.fetch) {
      keepImageOnDevice(seatIndex, crop.image, focus, zoom);
      return;
    }
    uploadSeatImage(seatIndex, crop.file, focus, zoom, function (uploaded, error) {
      if (uploaded) return;
      // No server to keep it on: this device keeps it instead.
      keepImageOnDevice(seatIndex, crop.image, focus, zoom);
      if (error && window.console) window.console.warn('Background upload failed; kept on this device.', error);
    });
  }

  function closeImageCrop() {
    document.getElementById('image-crop-dialog').close();
    imageCrop = null;
  }

  function bindImageCropDialog() {
    ['image-crop-x', 'image-crop-y', 'image-crop-zoom'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', renderImageCrop);
    });
    document.getElementById('image-crop-cancel').addEventListener('click', closeImageCrop);
    document.getElementById('image-crop-apply').addEventListener('click', applyImageCrop);
    document.getElementById('image-crop-dialog').addEventListener('cancel', function () {
      imageCrop = null;
    });
  }

  function openTray(seatIndex) {
    seatViews.forEach(function (view, index) {
      view.tray.hidden = index !== seatIndex;
    });
    buildTray(seatIndex);
    updateTray(seatIndex);
    renderEmblemPicker(seatIndex);
  }

  function closeTrays() {
    seatViews.forEach(function (view) { view.tray.hidden = true; });
  }

  function anyTrayOpen() {
    return seatViews.some(function (view) { return !view.tray.hidden; });
  }

  /* Eat the click that follows a dismissing tap. The timer matters: a pointer
     press that never becomes a click must not leave this armed. */
  function swallowNextClick() {
    var timer = null;

    function swallow(event) {
      event.stopPropagation();
      event.preventDefault();
      cancel();
    }

    function cancel() {
      window.clearTimeout(timer);
      document.removeEventListener('click', swallow, true);
    }

    document.addEventListener('click', swallow, true);
    timer = window.setTimeout(cancel, 700);
  }

  function seatColor(index) {
    return state.seats[index].color || SEAT_DEFAULTS[index].accent;
  }

  /* The counters a seat shows: one per opponent, then poison, then tax. */
  function counterModel(seatIndex) {
    var seat = state.seats[seatIndex];
    var rows = state.seats.map(function (other, source) {
      if (source === seatIndex) return null;
      var commanderName = other.commanderNames[0] || other.name;
      return {
        kind: 'commander',
        source: source,
        icon: COMMANDER_ICON,
        label: commanderName,
        color: seatColor(source),
        value: seat.commander[source],
        max: COMMANDER_LETHAL,
        lethal: seat.commander[source] >= COMMANDER_LETHAL,
        title: 'Commander damage from ' + commanderName + ' (' + other.name + ')'
      };
    }).filter(Boolean);

    state.seats.forEach(function (other, source) {
      if (source === seatIndex || !other.twoCommanders) return;
      var first = rows.find(function (row) { return row.source === source; });
      var firstName = other.commanderNames[0] || (other.name + ' #1');
      var secondName = other.commanderNames[1] || (other.name + ' #2');
      first.label = firstName;
      first.slot = 1;
      first.title = 'Commander damage from ' + firstName + ' (' + other.name + ')';
      rows.push({ kind: 'commander', slot: 2, source: source + 4, icon: COMMANDER_ICON,
        label: secondName, color: seatColor(source), max: COMMANDER_LETHAL,
        value: seat.commander[source + 4], lethal: seat.commander[source + 4] >= COMMANDER_LETHAL,
        title: 'Commander damage from ' + secondName + ' (' + other.name + ')' });
    });
    // Each partner pair side by side, rather than the second ones trailing
    // after everybody else.
    rows.sort(function (a, b) { return (a.source % 4) - (b.source % 4) || a.source - b.source; });

    rows.push({
      kind: 'poison',
      source: -1,
      icon: POISON_ICON,
      label: 'Poison',
      color: POISON_COLOR,
      value: seat.poison,
      max: POISON_LETHAL,
      lethal: seat.poison >= POISON_LETHAL,
      title: 'Poison counters'
    });

    rows.push({
      kind: 'energy',
      source: -1,
      icon: ENERGY_ICON,
      label: 'Energy',
      color: ENERGY_COLOR,
      value: seat.energy,
      lethal: false,
      title: 'Energy counters'
    });

    rows.push({
      kind: 'experience',
      source: -1,
      icon: EXPERIENCE_ICON,
      label: 'Experience',
      color: EXPERIENCE_COLOR,
      value: seat.experience,
      lethal: false,
      title: 'Experience counters'
    });

    var firstTaxName = seat.commanderNames[0] || (seat.twoCommanders ? 'Commander 1' : 'Commander');
    rows.push({
      kind: 'tax',
      source: seat.twoCommanders ? 0 : -1,
      icon: TAX_ICON,
      label: firstTaxName + ' tax',
      color: seatColor(seatIndex),
      value: seat.tax,
      display: '+' + seat.tax,
      lethal: false,
      title: firstTaxName + ' tax: +' + seat.tax + ' to cast'
    });
    if (seat.twoCommanders) {
      var secondTaxName = seat.commanderNames[1] || 'Commander 2';
      rows.push({
        kind: 'tax',
        source: 1,
        icon: TAX_ICON,
        label: secondTaxName + ' tax',
        color: seatColor(seatIndex),
        value: seat.secondTax,
        display: '+' + seat.secondTax,
        lethal: false,
        title: secondTaxName + ' tax: +' + seat.secondTax + ' to cast'
      });
    }
    return rows;
  }

  function trayRow(row) {
    var label = escapeHtml(row.label);
    return '<div class="tray__row" data-row="' + row.kind + ':' + row.source + '" style="--chip:' + row.color + '">' +
      '<span class="tray__label" title="' + escapeHtml(row.title) + '">' + iconMarkup(row) +
      '<span class="tray__label-text">' + label + '</span></span>' +
      '<button class="tray__btn tray__btn--minus" type="button" data-counter="' + row.kind + '" data-source="' + row.source +
      '" data-amount="-1" aria-label="Decrease ' + label + '">&minus;</button>' +
      '<span class="tray__value">' + escapeHtml(row.display || String(row.value)) + '</span>' +
      '<button class="tray__btn tray__btn--plus" type="button" data-counter="' + row.kind + '" data-source="' + row.source +
      '" data-amount="1" aria-label="Increase ' + label + '">+</button>' +
      (row.max ? '<span class="tray__meter" aria-hidden="true"></span>' : '') +
      '</div>';
  }

  /* Built once per opening. Rebuilding on every press would tear the button
     out from under the finger that is tapping it. */
  function buildTray(seatIndex) {
    var view = seatViews[seatIndex];
    var rows = counterModel(seatIndex);
    var damage = rows.filter(function (row) { return row.kind === 'commander'; });
    var own = rows.filter(function (row) { return row.kind !== 'commander'; });

    view.tray.innerHTML =
      '<div class="tray__head">' +
      '<input class="tray__color" type="color" data-tray-color="1" value="' + seatColor(seatIndex) + '"' +
      ' title="Seat colour — tap to change" aria-label="Seat colour">' +
      '<div class="tray__identity">' +
      '<span class="tray__title">' + escapeHtml(state.seats[seatIndex].name) + '</span>' +
      '<button class="tray__done tray__undo" type="button" data-tray-undo="1"' +
      (damageHistory[seatIndex].length ? '' : ' disabled') + '>Undo last damage</button>' +
      '</div>' +
      (STATIC_SITE ? '<button class="tray__btn tray__btn--wide tray__btn--setup" type="button" data-tray-setup="1"' +
        ' title="Choose who sits here and which deck they play">Player &amp; deck</button>'
        : '<button class="tray__btn tray__btn--wide tray__btn--setup" type="button" data-tray-pick="1"' +
          ' title="Change who sits here or which deck they play">Player &amp; deck</button>') +
      // Out of the way of play: this game's numbers, and the seat's settings.
      '<button class="tray__icon" type="button" data-tray-toggle="stats" aria-pressed="false"' +
      ' title="This game\'s statistics" aria-label="This game\'s statistics">' + TRAY_ICONS.stats + '</button>' +
      '<button class="tray__icon" type="button" data-tray-toggle="settings" aria-pressed="false"' +
      ' title="Seat settings: background" aria-label="Seat settings">' + TRAY_ICONS.settings + '</button>' +
      '<button class="tray__close" type="button" data-tray-close="1" title="Close" aria-label="Close">&times;</button>' +
      '</div>' +
      // More than four damage rows means partner commanders: two abreast.
      '<section class="tray__group' + (damage.length > 4 ? ' is-wide' : '') + '">' +
      '<h3 class="tray__heading">Commander damage</h3>' + damage.map(trayRow).join('') +
      '</section>' +
      '<section class="tray__group">' +
      '<h3 class="tray__heading">Counters</h3>' + own.map(trayRow).join('') +
      '</section>' +
      '<div class="tray__row tray__row--marks">' +
      '<span class="tray__heading">Designations</span>' +
      '<div class="tray__marks">' + designationButtons() + '</div>' +
      '</div>' +
      '<div class="tray__emblems">' +
      '<div class="tray__emblems-head">' +
      '<span class="tray__heading">Emblems</span>' +
      '<div class="tray__chips" data-emblem-chips="1"></div>' +
      '</div>' +
      '<input class="tray__search" type="search" data-emblem-search="1" autocomplete="off"' +
      ' placeholder="Search ' + emblemList().length + ' emblems…" aria-label="Search emblems">' +
      '<div class="tray__results" data-emblem-results="1"></div>' +
      '</div>' +
      '<div class="tray__actions">' +
      '<button class="tray__out" type="button" data-tray-out="out">Eliminate</button>' +
      '<button class="tray__out" type="button" data-tray-out="conceded">Concede</button>' +
      '<button class="tray__winner" type="button" data-tray-winner="1">Declare Winner</button>' +
      '<button class="tray__out tray__out--back" type="button" data-tray-out="back">Back in the game</button>' +
      '<button class="tray__done" type="button" data-tray-close="1">Done</button>' +
      '</div>' +
      trayPanelsHtml(seatIndex);
  }

  /* The colours offered in a seat's settings: the four seat defaults among
     others spread round the wheel, all bright enough to read on the dark
     panels. Anything else is one tap away through Custom. */
  var SEAT_PALETTE = ['#d94f4f', '#e07a3a', '#c9a13f', '#e6d35a', '#57b86a', '#3fb8a6',
                      '#4fb3d9', '#4f8fd9', '#7a6cf0', '#b05fd9', '#e05fa8', '#e4e4ec'];

  /* Small line icons for the tray's header, drawn in the text colour. */
  var TRAY_ICONS = {
    stats: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16M7 16v-5M12 16V6M17 16v-8"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/>' +
      '<path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.85 1.85M16.65 16.65l1.85 1.85' +
      'M5.5 18.5l1.85-1.85M16.65 7.35l1.85-1.85"/><circle cx="12" cy="12" r="6.6"/></svg>'
  };

  /* The overlays the header's icons open, over the tray and see-through to
     it: settings that are not for the middle of a game, and the numbers. */
  function trayPanelsHtml(seatIndex) {
    var brightness = displayBrightness[seatIndex].background;
    var color = seatColor(seatIndex);
    return '<section class="tray__panel" data-tray-panel="settings" hidden aria-label="Seat settings">' +
      '<div class="tray__panel-head"><span class="tray__heading">Seat settings</span>' +
      '<button class="tray__close" type="button" data-tray-panel-close="1" title="Back" aria-label="Back">&times;</button></div>' +
      // The seat's colour: its accents, its turn glow and its life total.
      '<div class="tray__colors" role="group" aria-label="Seat colour">' +
      '<span class="tray__heading">Colour</span>' +
      SEAT_PALETTE.map(function (swatch) {
        return '<button class="tray__swatch" type="button" data-tray-swatch="' + swatch + '" style="--swatch:' + swatch + '"' +
          ' aria-pressed="' + (swatch.toLowerCase() === color.toLowerCase()) + '" aria-label="Colour ' + swatch + '"></button>';
      }).join('') +
      '<label class="tray__btn tray__btn--wide tray__btn--file tray__custom-color" title="Any colour">Custom' +
      '<input type="color" data-tray-color="1" value="' + color + '"></label>' +
      '</div>' +
      // The phone tracker's players bring their own pictures, kept here.
      (STATIC_SITE ? '<div class="tray__portrait">' +
        '<span class="tray__heading">Profile picture</span>' +
        '<span class="tray__portrait-pic" data-tray-portrait-preview="1"></span>' +
        '<label class="tray__btn tray__btn--wide tray__btn--file" title="A picture of this player, kept on this device">' +
        'Change<input type="file" accept="image/*" data-tray-portrait="1" hidden></label>' +
        '<button class="tray__btn tray__btn--wide" type="button" data-tray-clear-portrait="1"' +
        ' title="Forget this device\'s picture of this player">Clear</button>' +
        '</div>' : '') +
      '<span class="tray__heading tray__bg-heading">Background</span>' +
      '<div class="tray__bg">' +
      // The seat's own shape and framing, in miniature.
      '<div class="tray__bg-preview" data-tray-bg-preview="1"><span class="tray__bg-art"></span>' +
      '<span class="tray__bg-empty">No picture</span></div>' +
      '<div class="tray__bg-controls">' +
      '<div class="tray__bg-buttons">' +
      '<label class="tray__btn tray__btn--wide tray__btn--file" title="Choose a picture, then frame it">' +
      'Change picture<input type="file" accept="image/*" data-tray-image="1" hidden></label>' +
      '<button class="tray__btn tray__btn--wide" type="button" data-tray-reframe="1"' +
      ' title="Move and zoom the picture this seat shows">Adjust framing</button>' +
      '<button class="tray__btn tray__btn--wide" type="button" data-tray-clear-image="1"' +
      ' title="Remove this seat\'s picture">Clear</button>' +
      '</div>' +
      '<label class="tray__bg-brightness"><span class="tray__heading">Brightness</span>' +
      '<input class="tray__brightness" type="range" min="' + BACKGROUND_BRIGHTNESS_MIN + '" max="' +
      BACKGROUND_BRIGHTNESS_MAX + '" step="5" value="' + brightness + '"' +
      ' data-tray-brightness="1" aria-label="Background brightness">' +
      '<output class="tray__brightness-value" data-tray-brightness-value="1">' + brightness + '%</output></label>' +
      '</div></div>' +
      (STATIC_SITE ? '' : '<p class="tray__hint">The picture goes into Backgrounds/Players; the lights page can reframe it too.</p>') +
      '</section>' +
      '<section class="tray__panel tray__panel--stats" data-tray-panel="stats" hidden aria-label="This game">' +
      '<div class="tray__panel-head"><span class="tray__heading">This game</span>' +
      '<button class="tray__close" type="button" data-tray-panel-close="1" title="Back" aria-label="Back">&times;</button></div>' +
      '<div class="tray__stats" data-tray-stats="1"></div>' +
      '</section>';
  }

  /* One overlay at a time; the same icon again, or its ×, puts it away. */
  function toggleTrayPanel(seatIndex, name) {
    var tray = seatViews[seatIndex].tray;
    var head = tray.querySelector('.tray__head');
    tray.querySelectorAll('[data-tray-panel]').forEach(function (panel) {
      panel.hidden = panel.dataset.trayPanel !== name || !panel.hidden;
      // Below the header, so its icons still switch between the two.
      if (head) panel.style.top = (head.offsetTop + head.offsetHeight) + 'px';
    });
    tray.querySelectorAll('[data-tray-toggle]').forEach(function (button) {
      var panel = tray.querySelector('[data-tray-panel="' + button.dataset.trayToggle + '"]');
      button.setAttribute('aria-pressed', String(!!panel && !panel.hidden));
    });
    updateTray(seatIndex);
    renderTrayStats(seatIndex);
  }

  function designationButtons() {
    return EXCLUSIVE_MARKS.concat([BLESSING_MARK]).map(function (mark) {
      return '<button class="tray__mark" type="button" data-designation="' + mark.key + '">' +
        '<span class="counter-icon" style="--chip:' + mark.color + '" aria-hidden="true">' + mark.icon + '</span>' +
        escapeHtml(mark.label) + '</button>';
    }).join('');
  }

  function hasMark(seatIndex, key) {
    if (key === BLESSING_MARK.key) return !!state.seats[seatIndex].blessing;
    return state[key] === seatIndex;
  }

  /* The monarch and the initiative move rather than accumulate: handing one to
     a seat takes it off whoever had it. Tapping the current holder drops it, so
     "nobody has it" stays reachable. */
  function setDesignation(seatIndex, key) {
    if (key === BLESSING_MARK.key) {
      state.seats[seatIndex].blessing = !state.seats[seatIndex].blessing;
    } else {
      var previous = state[key];
      state[key] = previous === seatIndex ? null : seatIndex;
      if (previous !== null) renderSeat(previous);
    }
    renderSeat(seatIndex);
    // The losing seat's tray may also be open behind this one.
    seatViews.forEach(function (view) { updateTray(view.index); });
    saveState();
  }

  function addEmblem(seatIndex, id) {
    var seat = state.seats[seatIndex];
    if (!emblemById(id)) return;
    // Capped only to keep the badge a single digit. Nothing in the rules stops
    // a player collecting more, but nine of one emblem is not a real game.
    if (emblemTally(seat).counts[id] >= EMBLEM_STACK_MAX) return;
    seat.emblems.push(id);
    renderSeat(seatIndex);
    renderEmblemPicker(seatIndex);
    saveState();
  }

  function removeEmblem(seatIndex, id) {
    var seat = state.seats[seatIndex];
    var at = seat.emblems.indexOf(id);
    if (at === -1) return;
    seat.emblems.splice(at, 1);
    renderSeat(seatIndex);
    renderEmblemPicker(seatIndex);
    saveState();
  }

  /* Held emblems as removable chips, plus search results. Results only appear
     once something is typed — 88 of them unfiltered is not a list anyone reads
     on a table screen. */
  function renderEmblemPicker(seatIndex) {
    var view = seatViews[seatIndex];
    var chips = view.tray.querySelector('[data-emblem-chips]');
    var results = view.tray.querySelector('[data-emblem-results]');
    var search = view.tray.querySelector('[data-emblem-search]');
    if (!chips || !results || !search) return;

    var tally = emblemTally(state.seats[seatIndex]);
    chips.innerHTML = tally.order.length ? tally.order.map(function (id) {
      var emblem = emblemById(id);
      var count = tally.counts[id];
      return '<button class="tray__chip" type="button" data-emblem-remove="' + escapeHtml(id) + '"' +
        ' title="Remove one — ' + escapeHtml(emblem.text) + '">' +
        escapeHtml(emblem.symbol || EMBLEM_ICON) + ' ' + escapeHtml(emblem.name) +
        (count > 1 ? ' ×' + count : '') +
        '<span class="tray__chip-x" aria-hidden="true">×</span></button>';
    }).join('') : '<span class="tray__none">None</span>';

    var query = search.value.trim().toLowerCase();
    if (!query) {
      results.innerHTML = '';
      return;
    }

    /* Emblems already held stay in the results, because picking one again is
       how a second copy is added. */
    var matches = emblemList().filter(function (emblem) {
      return emblem.name.toLowerCase().indexOf(query) !== -1 ||
        emblem.text.toLowerCase().indexOf(query) !== -1;
    });
    if (!matches.length) {
      results.innerHTML = '<span class="tray__none">Nothing matches that.</span>';
      return;
    }
    results.innerHTML = matches.slice(0, EMBLEM_RESULT_LIMIT).map(function (emblem) {
      var have = tally.counts[emblem.id] || 0;
      var full = have >= EMBLEM_STACK_MAX;
      return '<button class="tray__result" type="button"' + (full ? ' disabled' : '') +
        ' data-emblem-add="' + escapeHtml(emblem.id) + '">' +
        '<strong>' + escapeHtml(emblem.symbol || EMBLEM_ICON) + ' ' + escapeHtml(emblem.name) +
        (have ? '<span class="tray__have">' + have + ' held</span>' : '') + '</strong>' +
        '<small>' + escapeHtml(emblem.text) + '</small></button>';
    }).join('') + (matches.length > EMBLEM_RESULT_LIMIT
      ? '<span class="tray__none">' + (matches.length - EMBLEM_RESULT_LIMIT) + ' more — keep typing.</span>'
      : '');
  }

  function updateTray(seatIndex) {
    var view = seatViews[seatIndex];
    if (view.tray.hidden) return;

    view.tray.querySelectorAll('[data-designation]').forEach(function (button) {
      button.classList.toggle('is-on', hasMark(seatIndex, button.dataset.designation));
    });

    counterModel(seatIndex).forEach(function (row) {
      var rowEl = view.tray.querySelector('[data-row="' + row.kind + ':' + row.source + '"]');
      if (!rowEl) return;
      var valueEl = rowEl.querySelector('.tray__value');
      var text = row.display || String(row.value);
      if (valueEl.textContent !== text) {
        valueEl.textContent = text;
        play(valueEl, [
          { offset: 0, scale: '1.4' },
          { offset: 1, scale: '1' }
        ], { duration: 300, easing: 'cubic-bezier(.2, .8, .3, 1.2)' });
      }
      rowEl.style.setProperty('--chip', row.color);
      rowEl.classList.toggle('is-lethal', row.lethal);
      var progress = lethalProgress(row);
      if (progress) {
        rowEl.style.setProperty('--fill', progress.fill.toFixed(3));
        rowEl.classList.toggle('is-warn', progress.warn);
      }
    });

    // Out of play, the two exits collapse into one way back in.
    var isOut = !!state.seats[seatIndex].out;
    view.tray.querySelectorAll('[data-tray-out]').forEach(function (button) {
      var back = button.dataset.trayOut === 'back';
      button.hidden = back !== isOut;
    });
    var winner = view.tray.querySelector('[data-tray-winner]');
    if (winner) winner.hidden = isOut;
    var undo = view.tray.querySelector('[data-tray-undo]');
    if (undo) undo.disabled = !damageHistory[seatIndex].length;

    var seat = state.seats[seatIndex];
    var clear = view.tray.querySelector('[data-tray-clear-image]');
    if (clear) clear.disabled = !seat.image;
    var reframe = view.tray.querySelector('[data-tray-reframe]');
    if (reframe) reframe.disabled = !seat.image;
    var portraitPreview = view.tray.querySelector('[data-tray-portrait-preview]');
    if (portraitPreview) {
      var portrait = seatPortrait(seatIndex);
      portraitPreview.style.backgroundImage = portrait ? 'url("' + portrait + '")' : '';
      portraitPreview.textContent = portrait ? '' : (seat.name || '?').charAt(0).toUpperCase();
      var ownPicture = devicePicturesFor(seat.name);
      view.tray.querySelector('[data-tray-clear-portrait]').disabled = !(ownPicture && ownPicture.portrait);
    }
    var preview = view.tray.querySelector('[data-tray-bg-preview]');
    if (preview) {
      // The panel's shape before its reading-angle turn, as the seat paints it.
      var width = view.inner.clientWidth;
      var height = view.inner.clientHeight;
      if (width && height) preview.style.aspectRatio = width + ' / ' + height;
      preview.classList.toggle('is-empty', !seat.image);
      preview.style.setProperty('--background-brightness', displayBrightness[seatIndex].background / 100);
      paintBackground(preview.querySelector('.tray__bg-art'), seat);
    }
    // Follows the lights page too, unless a finger is on it.
    var brightness = view.tray.querySelector('[data-tray-brightness]');
    if (brightness && document.activeElement !== brightness) {
      brightness.value = displayBrightness[seatIndex].background;
      var brightnessValue = view.tray.querySelector('[data-tray-brightness-value]');
      if (brightnessValue) brightnessValue.textContent = displayBrightness[seatIndex].background + '%';
    }
    renderTrayStats(seatIndex);
  }

  /* Colour is what separates emblems that share a symbol — every Chandra is a
     flame, and there are five of them. So it is assigned rather than hashed:
     hashing 88 emblems into 360 degrees put same-looking tokens within a degree
     of each other.

     Group by symbol, then split the wheel evenly inside each group, so the
     tokens that read alike are the ones pushed furthest apart. Groups are
     spaced by the golden angle. */
  var emblemHues = null;

  function emblemHue(id) {
    if (!emblemHues) {
      emblemHues = {};
      var groups = {};
      emblemList().forEach(function (emblem) {
        var key = emblem.symbol || EMBLEM_ICON;
        if (!groups[key]) groups[key] = [];
        groups[key].push(emblem.id);
      });
      Object.keys(groups).sort().forEach(function (key, slot) {
        var ids = groups[key];
        ids.forEach(function (each, position) {
          emblemHues[each] = Math.round(slot * 137.508 + position * (360 / ids.length)) % 360;
        });
      });
    }
    return emblemHues[id] || 0;
  }

  function markToken(mark, draggable) {
    return '<button class="token" type="button"' +
      (draggable ? ' data-drag="mark:' + mark.key + '"' : '') +
      ' style="--token:' + mark.color + '" title="' + escapeHtml(mark.label) +
      (draggable ? ' — drag to another seat' : '') + '">' +
      '<span class="token__glyph">' + mark.icon + '</span></button>';
  }

  /* Emblems stack: a second Chandra emblem is a second trigger, not a repeat of
     the first. The seat list keeps one entry per copy; the panel collapses them
     into a single token wearing a count. */
  function emblemTally(seat) {
    var counts = {};
    var order = [];
    seat.emblems.forEach(function (id) {
      if (counts[id] === undefined) {
        counts[id] = 0;
        order.push(id);
      }
      counts[id] += 1;
    });
    return { counts: counts, order: order };
  }

  function emblemToken(emblem, count) {
    return '<button class="token token--emblem" type="button"' +
      ' data-drag="emblem:' + escapeHtml(emblem.id) + '"' +
      ' style="--token:hsl(' + emblemHue(emblem.id) + ' 72% 62%)"' +
      ' title="' + escapeHtml(emblem.name + (count > 1 ? ' ×' + count : '') + ' — ' + emblem.text) + '">' +
      '<span class="token__glyph">' + escapeHtml(emblem.symbol || EMBLEM_ICON) + '</span>' +
      (count > 1 ? '<span class="token__count">' + count + '</span>' : '') +
      '</button>';
  }

  /* What a seat shows without its tray open. The monarch and the initiative
     drag between seats because that is how they move in play; the city's
     blessing does not, because it never leaves the player who earned it. */
  function renderMarks(seatIndex) {
    var view = seatViews[seatIndex];
    if (!view.marks) return;
    var seat = state.seats[seatIndex];

    var parts = EXCLUSIVE_MARKS.filter(function (mark) {
      return state[mark.key] === seatIndex;
    }).map(function (mark) {
      return markToken(mark, true);
    });
    if (seat.blessing) parts.push(markToken(BLESSING_MARK, false));

    var tally = emblemTally(seat);
    tally.order.forEach(function (id) {
      var emblem = emblemById(id);
      if (emblem) parts.push(emblemToken(emblem, tally.counts[id]));
    });

    view.marks.innerHTML = parts.join('');
  }

  /* ---------------------------------------------------------------- tokens -- */

  /* Tokens are dragged with pointer events, not HTML5 drag-and-drop, which
     never fires on a touch screen — and the table is one. A ghost follows the
     finger outside the rotated panels, so it stays the right way up whichever
     seat it started from, and the seat under it at release takes the token. */
  var tokenDrag = null;

  function beginTokenDrag(event, seatIndex) {
    var token = event.target.closest ? event.target.closest('.token') : null;
    if (!token || tokenDrag || (event.button != null && event.button > 0)) return;

    var spec = (token.dataset.drag || '').split(':');
    tokenDrag = {
      kind: spec[0] || null,
      id: spec.slice(1).join(':'),
      from: seatIndex,
      token: token,
      ghost: null,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      target: null
    };

    if (tokenDrag.kind) {
      var ghost = token.cloneNode(true);
      ghost.className = token.className + ' token--ghost';
      document.body.appendChild(ghost);
      tokenDrag.ghost = ghost;
      positionGhost(event);
      seatViews[seatIndex].marks.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
  }

  function positionGhost(event) {
    tokenDrag.ghost.style.left = event.clientX + 'px';
    tokenDrag.ghost.style.top = event.clientY + 'px';
  }

  /* The ghost sits under the finger, so it has to be taken out of the way
     before asking what is beneath. */
  function seatUnderPointer(event) {
    tokenDrag.ghost.style.visibility = 'hidden';
    var under = document.elementFromPoint(event.clientX, event.clientY);
    tokenDrag.ghost.style.visibility = '';
    var seatEl = under && under.closest ? under.closest('.seat') : null;
    return seatEl ? Number(seatEl.dataset.seat) : null;
  }

  function moveTokenDrag(event) {
    if (!tokenDrag || !tokenDrag.ghost) return;
    // A few pixels of slop, so a tap with a shaky finger is still a tap.
    if (!tokenDrag.moved &&
        Math.abs(event.clientX - tokenDrag.startX) + Math.abs(event.clientY - tokenDrag.startY) < 6) return;

    tokenDrag.moved = true;
    tokenDrag.token.classList.add('is-lifted');
    positionGhost(event);

    var target = seatUnderPointer(event);
    if (target === tokenDrag.target) return;
    tokenDrag.target = target;
    seatViews.forEach(function (view, index) {
      view.el.classList.toggle('is-drop-target', index === target && index !== tokenDrag.from);
    });
  }

  function endTokenDrag(event) {
    if (!tokenDrag) return;
    var drag = tokenDrag;
    // A release can arrive without a final move event, particularly on touch
    // screens. Resolve the destination from the actual release coordinates.
    if (drag.moved && event) drag.target = seatUnderPointer(event);
    tokenDrag = null;

    if (drag.ghost) drag.ghost.remove();
    drag.token.classList.remove('is-lifted');
    seatViews.forEach(function (view) { view.el.classList.remove('is-drop-target'); });

    // A tap that never moved opens the tray, the same as tapping a counter.
    if (!drag.moved) {
      openTray(drag.from);
      return;
    }
    if (drag.target === null || drag.target === drag.from) return;
    if (drag.kind === 'emblem') moveEmblem(drag.from, drag.target, drag.id);
    else if (drag.kind === 'mark') setDesignation(drag.target, drag.id);
  }

  function cancelTokenDrag() {
    if (!tokenDrag) return;
    var drag = tokenDrag;
    tokenDrag = null;
    if (drag.ghost) drag.ghost.remove();
    drag.token.classList.remove('is-lifted');
    seatViews.forEach(function (view) { view.el.classList.remove('is-drop-target'); });
  }

  function moveEmblem(fromSeat, toSeat, id) {
    var from = state.seats[fromSeat];
    var destination = state.seats[toSeat];
    var at = from.emblems.indexOf(id);
    if (at === -1) return;
    // One copy moves, not the stack, so a seat can hand over a single Chandra.
    // Check first so a full destination can never make the transferred copy
    // disappear from its original player.
    if (emblemTally(destination).counts[id] >= EMBLEM_STACK_MAX) return;
    from.emblems.splice(at, 1);
    destination.emblems.push(id);
    renderSeat(fromSeat);
    renderSeat(toSeat);
    seatViews.forEach(function (view) { updateTray(view.index); });
    saveState();
  }

  function iconMarkup(row) {
    return '<span class="counter-icon" style="--chip:' + row.color + '" aria-hidden="true">' + row.icon + '</span>';
  }

  /* How far a counter with a lethal limit (commander damage, poison) has got
     towards it, 0 to 1, and whether that is far enough to warn about. */
  function lethalProgress(row) {
    if (!row.max) return null;
    var fill = Math.min(1, row.value / row.max);
    return { fill: fill, warn: !row.lethal && fill >= LETHAL_WARN_FRACTION };
  }

  /* An empty counter shows only its icon; one with something on it shows the
     number, and a meter if it can knock the player out. The row is rebuilt on
     every render, so a chip is marked as changed only when its own number
     moved since the last one. */
  function renderCounters(seatIndex) {
    var view = seatViews[seatIndex];
    var previous = view.chipValues;
    var current = {};

    view.counters.innerHTML = counterModel(seatIndex).map(function (row) {
      var key = row.kind + ':' + row.source;
      var changed = previous && previous[key] !== undefined && previous[key] !== row.value;
      var progress = lethalProgress(row);
      var shown = row.display || String(row.value);
      current[key] = row.value;
      return '<button class="counter-chip' +
        (row.value > 0 ? ' has-value' : '') +
        (row.lethal ? ' is-lethal' : '') +
        (progress && progress.warn ? ' is-warn' : '') +
        (changed ? ' is-changed' : '') +
        '" type="button" style="--chip:' + row.color +
        (progress ? ';--fill:' + progress.fill.toFixed(3) : '') +
        '" title="' + escapeHtml(row.title) + '" aria-label="' + escapeHtml(row.title + ': ' + shown) + '">' +
        iconMarkup(row) +
        // "#2", so a partner's number is never read as damage on an empty chip.
        (row.slot ? '<small>#' + row.slot + '</small>' : '') +
        (row.value > 0 ? '<span class="counter-chip__value">' + escapeHtml(shown) + '</span>' : '') +
        (progress && row.value > 0 ? '<span class="counter-chip__meter" aria-hidden="true"></span>' : '') +
        '</button>';
    }).join('');
    view.chipValues = current;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  /* ----------------------------------------------------------- turn order -- */

  function ringStep(fromIndex, step) {
    var length = TABLE_RING.length;
    var position = TABLE_RING.indexOf(fromIndex);
    var offset = (state.direction === 'cw' ? 1 : -1) * step;
    return TABLE_RING[((position + offset) % length + length) % length];
  }

  /* The seat `step` turns away that is still in the game — skipping anyone
     already eliminated, but never looping forever if everyone is. */
  function nextAliveSeat(step) {
    var candidate = state.currentPlayer;
    for (var hop = 0; hop < TABLE_RING.length; hop++) {
      candidate = ringStep(candidate, step);
      if (isAlive(state.seats[candidate])) break;
    }
    return candidate;
  }

  function advanceTurn(step) {
    // Which way round the screen the turn went, so the compass follows it.
    compass.motion = (state.direction === 'cw' ? 1 : -1) * (step < 0 ? -1 : 1);
    setCurrentPlayer(nextAliveSeat(step), step < 0);
  }

  function setCurrentPlayer(index, back) {
    // Landing back on the seat that is already up — everyone else being out —
    // is not a turn change, so it stays silent and the clock keeps running; the
    // lights still refresh below.
    if (index !== state.currentPlayer) {
      playSound('turn');
      // Passing back undoes the pass that was just made, clock and all.
      if (state.stats.waiting) startGameClock();
      if (!(back && reopenTurn(index))) {
        closeTurn();
        state.turnStartedAt = clockNow();
      }
    }
    state.currentPlayer = index;
    render();
    saveState();
    pushTurn(index);
  }

  var FIRST_PICK_TICKS = 22;
  var FIRST_PICK_MIN_DELAY = 55;
  var FIRST_PICK_MAX_DELAY = 260;
  var FIRST_PICK_HOLD_MS = 1400;
  var firstPickTimer = null;

  /* The wait before tick `step`. The first half speeds up (delay shrinks),
     the second eases back down to a stop (delay grows, gently at first then
     more steeply). */
  function firstPickDelay(step) {
    var progress = step / FIRST_PICK_TICKS;
    var span = FIRST_PICK_MAX_DELAY - FIRST_PICK_MIN_DELAY;
    return progress < 0.5
      ? FIRST_PICK_MAX_DELAY - span * (progress / 0.5)
      : FIRST_PICK_MIN_DELAY + span * Math.pow((progress - 0.5) / 0.5, 2);
  }

  /* A slot-machine-style spin through the names still in the game: ticks
     speed up for the first half, then ease back down to a stop on a random
     winner, each tick sharing the ordinary click sound. Lands by handing that
     seat the turn exactly like any other pass. */
  function pickRandomFirstPlayer() {
    var eligible = state.seats.map(function (_, index) { return index; })
      .filter(function (index) { return isAlive(state.seats[index]); });
    if (eligible.length === 0) return;

    var overlay = document.getElementById('first-player-reveal');
    if (!overlay) return;
    var nameEls = overlay.querySelectorAll('.first-player-reveal__name');
    var reelEls = overlay.querySelectorAll('.first-player-reveal__reel');

    window.clearTimeout(firstPickTimer);
    var winner = eligible[Math.floor(Math.random() * eligible.length)];
    var order = [];
    for (var t = 0; t < FIRST_PICK_TICKS; t++) {
      order.push(eligible[Math.floor(Math.random() * eligible.length)]);
    }
    order[FIRST_PICK_TICKS - 1] = winner;

    /* The whole spin is decided up front — who shows on each tick, and when —
       so the lights get all of it at once and can time the landing ahead. */
    var times = [0];
    for (var k = 1; k < FIRST_PICK_TICKS; k++) times.push(times[k - 1] + firstPickDelay(k));
    sendLightCue('spin', {
      ticks: order.map(function (seat, index) { return { at: times[index] / 1000, seat: seat }; })
    });

    overlay.classList.remove('is-landed');
    overlay.style.removeProperty('--accent');
    // Every quadrant is the same shape, so the reel window takes the winner's.
    var seatBox = seatViews[winner] && seatViews[winner].el.getBoundingClientRect();
    if (seatBox && seatBox.width && seatBox.height) {
      overlay.style.setProperty('--reel-aspect', seatBox.width + ' / ' + seatBox.height);
    }
    reelEls.forEach(function (reel) { reel.textContent = ''; });
    overlay.hidden = false;
    overlay.classList.remove('is-active');
    void overlay.offsetWidth;
    overlay.classList.add('is-active');

    var step = 0;
    function tick() {
      var name = state.seats[order[step]].name;
      // Each name rolls into the window in its own colour, finishing just
      // before the next one arrives however fast the spin is going by then.
      var gap = step + 1 < FIRST_PICK_TICKS ? times[step + 1] - times[step] : 160;
      overlay.style.setProperty('--tick', seatColor(order[step]));
      nameEls.forEach(function (el) {
        el.innerHTML = '<span class="first-player-reveal__roll">' + escapeHtml(name) + '</span>';
        play(el.firstChild, [
          { translate: '0 -60%', opacity: 0.2 },
          { translate: '0 0', opacity: 1 }
        ], { duration: Math.max(40, Math.min(160, gap * 0.8)), easing: 'cubic-bezier(.2, .7, .3, 1)' });
      });
      reelEls.forEach(function (reel) {
        rollReelFrame(reel, order[step], Math.max(50, Math.min(220, gap * 0.9)));
      });
      playSound('click');
      step++;
      if (step >= FIRST_PICK_TICKS) {
        overlay.classList.add('is-landed');
        overlay.style.setProperty('--accent', seatColor(winner));
        // The first turn of the game starts now, even if the pick landed on
        // whoever the tracker already had as current, and so does the game.
        markGameStart();
        state.turnStartedAt = clockNow();
        setCurrentPlayer(winner);
        // setCurrentPlayer's own pushTurn only reaches the server when
        // "lights follow turn" is on — the reveal itself should always show
        // the winner's lighting, so push it directly and drop house lights
        // (if they were up) regardless of that setting.
        postJSON('/api/turn', { player: winner });
        postJSON('/api/lights/house', { on: false }, function (result) {
          if (result && typeof result.house_lights === 'boolean') setHouseLights(result.house_lights);
        });
        firstPickTimer = window.setTimeout(function () {
          overlay.classList.remove('is-active');
          firstPickTimer = window.setTimeout(function () {
            overlay.hidden = true;
            firstPickTimer = null;
          }, 300);
        }, FIRST_PICK_HOLD_MS);
        return;
      }
      // Timed from the start rather than tick to tick, so small timer delays
      // do not add up and the landing stays where the lights expect it.
      firstPickTimer = window.setTimeout(tick, Math.max(0, startedAt + times[step] - window.performance.now()));
    }
    var startedAt = window.performance.now();
    tick();
  }

  /* One tick of the background reel: the seat's background rolls down into
     the window while whatever was showing drops out below it. A seat with no
     background shows its colour instead. */
  function rollReelFrame(reel, seatIndex, duration) {
    var seat = state.seats[seatIndex];
    var frame = document.createElement('span');
    frame.className = 'first-player-reveal__frame';
    frame.style.setProperty('--frame-color', seatColor(seatIndex));
    frame.style.setProperty('--frame-brightness',
      displayBrightness[seatIndex] ? displayBrightness[seatIndex].background / 100 : 1);
    if (seat.image) frame.style.backgroundImage = 'url("' + seat.image + '")';

    // Frames still on their way out from the tick before are done with.
    Array.prototype.forEach.call(reel.querySelectorAll('.is-leaving'), function (old) {
      old.remove();
    });
    var outgoing = Array.prototype.slice.call(reel.children);
    reel.appendChild(frame);

    var easing = 'cubic-bezier(.25, .6, .35, 1)';
    play(frame, [
      { translate: '0 -100%', filter: 'brightness(' + frame.style.getPropertyValue('--frame-brightness') + ') blur(.4vmin)' },
      { translate: '0 0', filter: 'brightness(' + frame.style.getPropertyValue('--frame-brightness') + ') blur(0)' }
    ], { duration: duration, easing: easing });
    outgoing.forEach(function (old) {
      old.classList.add('is-leaving');
      var leaving = play(old, [{ translate: '0 0' }, { translate: '0 100%' }],
        { duration: duration, easing: easing, fill: 'forwards' });
      if (leaving) leaving.onfinish = function () { old.remove(); };
      else old.remove();
    });
  }

  /* The coin toss is simulated rather than played back: only the throw is
     random, and where the coin goes, how it bounces and which side it settles
     on all follow from that. Lengths are in vmin, so it plays the same on any
     screen. */
  var COIN_GRAVITY = 270;
  var COIN_REST_SPEED = 26;    // a bounce slower than this stays on the table
  var COIN_TIP = 700;          // how hard a tilted coin on the table falls flat
  var COIN_RING_TILT = 0.7;    // leaning less than this it rings down instead
  var COIN_STEP = 1 / 240;
  var COIN_MAX_SECONDS = 9;
  var COIN_EDGE_LAYERS = 11;
  /* Towards the light: above the table, off to the top left of the screen. */
  var COIN_LIGHT = [-0.42, -0.52, 0.74];
  /* A struck disc rings at these multiples of its lowest note, not at whole
     ones, which is what makes it sound like metal. */
  var COIN_PARTIALS = [1, 1.52, 2.41, 3.37];
  var coinToss = {
    dom: null, frame: null, timer: null, whooshes: [],
    landed: false, calling: false,
    coin: null,          // the last coin thrown, lying where it stopped
    heads: 0, tails: 0,  // the tally since the coin was brought out
    /* Flipping until a flip is lost, for cards that say so: `runArmed` while
       Until lost is pressed in the call, then `run` holds the one call made
       and the wins so far until the losing flip ends it. */
    runArmed: false, run: null,
    /* Two coins at once, for cards where another player flips too: `other`
       is the grey coin, standing for them, and `duel` counts the rounds
       while both are on the table. */
    other: null, duel: null
  };
  // How long a won flip of a run stays on show before the next throw.
  var COIN_RUN_PAUSE = 1300;
  var coinNoise = null;
  var coinSoundFiles = [];
  var coinClips = [];
  var coinClipsFor = null;
  /* How the toss behaves, set on the lights page's Settings tab, which usually
     runs on another device: these are the defaults until the status poll
     brings the saved ones (cues.py, "coin"). Percentages, and seconds for
     `hold`. */
  var coinSettings = {
    height: 100, spin: 100, bounce: 45, size: 100,
    hold: 6, stay: false, volume: 100, effects: true, call: false
  };

  /* --- Coin sounds ---
     A knock on the table plays one of the recordings in sound/ named
     coin_NUMBER, as loud as the knock was hard. With none there it is made on
     the spot instead, which is thinner but needs no files. The rush of air is
     always made here, since it has to flutter with a spin that is different
     every time. */
  function coinAudio() {
    // Quiet: no rush of air, and the landing knocks are the click.
    if (quietMode()) return null;
    return audioContext && audioContext.state !== 'closed' ? audioContext : null;
  }

  /* A coin setting as the number the toss works in. */
  function coinOption(name) {
    // The height of a throw goes with the square of how hard it is thrown.
    if (name === 'height') return Math.sqrt(coinSettings.height / 100);
    if (name === 'size') return 11 * coinSettings.size / 100;       // radius, vmin
    if (name === 'hold') return coinSettings.stay ? 0 : coinSettings.hold * 1000;
    if (name === 'sound') return coinSettings.volume / 100 * soundLevel('coin');
    return coinSettings[name] / 100;                                // spin, bounce
  }

  function syncCoinSettings(status) {
    var saved = status && status.moment_settings && status.moment_settings.coin;
    if (!saved) return;
    Object.keys(coinSettings).forEach(function (key) {
      if (typeof saved[key] === typeof coinSettings[key]) coinSettings[key] = saved[key];
    });
  }

  function loadCoinClips() {
    var context = coinAudio();
    var wanted = coinSoundFiles.join('|');
    if (!context || coinClipsFor === wanted) return;
    coinClipsFor = wanted;
    coinClips = [];
    coinSoundFiles.forEach(function (file) {
      window.fetch('sound/' + encodeURIComponent(file))
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.arrayBuffer();
        })
        .then(function (data) { return context.decodeAudioData(data); })
        .then(function (clip) {
          if (coinClipsFor === wanted) coinClips.push(clip);
        })
        .catch(function () {
          /* A file that will not load or decode is just left out. */
        });
    });
  }

  function coinNoiseBuffer(context) {
    if (!coinNoise) {
      coinNoise = context.createBuffer(1, context.sampleRate, context.sampleRate);
      var samples = coinNoise.getChannelData(0);
      for (var i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    return coinNoise;
  }

  function coinClink(strength) {
    var level = coinOption('sound');
    var context = coinAudio();
    if (!level) return;
    if (!context) {
      playSound('click', strength * coinSettings.volume / 100, 0, 'coin');
      return;
    }
    try {
      var now = context.currentTime;
      var out = context.createGain();
      var master = context.createGain();
      master.gain.value = level;
      out.connect(master);
      master.connect(context.destination);

      if (coinClips.length) {
        // Never quite the same twice: a different take, at a slightly
        // different pitch, and a light tap rings a little higher.
        var clip = context.createBufferSource();
        clip.buffer = coinClips[Math.floor(Math.random() * coinClips.length)];
        clip.playbackRate.value = 0.92 + Math.random() * 0.2 + (1 - strength) * 0.15;
        out.gain.value = Math.min(1, 0.12 + strength);
        clip.connect(out);
        clip.start(now);
        return;
      }

      var ring = 0.12 + 0.4 * strength;
      var pitch = 3600 + Math.random() * 900;
      out.gain.value = 0.1 + 0.3 * strength;
      COIN_PARTIALS.forEach(function (ratio, index) {
        var oscillator = context.createOscillator();
        var gain = context.createGain();
        oscillator.frequency.value = pitch * ratio;
        gain.gain.setValueAtTime(1 / (index + 1), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + ring / (1 + index * 0.4));
        oscillator.connect(gain);
        gain.connect(out);
        oscillator.start(now);
        oscillator.stop(now + ring);
      });
      // The tick of metal meeting the table, under the ring.
      var tick = context.createBufferSource();
      var edge = context.createBiquadFilter();
      var tickGain = context.createGain();
      tick.buffer = coinNoiseBuffer(context);
      edge.type = 'highpass';
      edge.frequency.value = 2500;
      tickGain.gain.setValueAtTime(0.6, now);
      tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      tick.connect(edge);
      edge.connect(tickGain);
      tickGain.connect(out);
      tick.start(now);
      tick.stop(now + 0.04);
      // And on a hard landing, the table itself answering.
      if (strength > 0.3) {
        var thock = context.createOscillator();
        var thockGain = context.createGain();
        thock.frequency.setValueAtTime(190, now);
        thock.frequency.exponentialRampToValueAtTime(80, now + 0.07);
        thockGain.gain.setValueAtTime(1.6 * strength, now);
        thockGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        thock.connect(thockGain);
        thockGain.connect(out);
        thock.start(now);
        thock.stop(now + 0.09);
      }
    } catch (err) {
      /* No usable audio output: the toss carries on silently. */
    }
  }

  function startCoinWhoosh() {
    var context = coinAudio();
    if (!context) return null;
    try {
      var source = context.createBufferSource();
      var filter = context.createBiquadFilter();
      var gain = context.createGain();
      source.buffer = coinNoiseBuffer(context);
      source.loop = true;
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.value = 600;
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(context.destination);
      source.start();
      return { source: source, filter: filter, gain: gain };
    } catch (err) {
      return null;
    }
  }

  /* Louder each time a face sweeps round, which is the whup-whup of a coin in
     the air, and higher the faster it spins. Silent once it is down. */
  function tuneCoinWhoosh(whoosh, coin) {
    if (!whoosh) return;
    var spin = Math.abs(coin.tiltSpeed);
    var level = coin.grounded ? 0
      : 0.22 * coinOption('sound') * Math.min(1, spin / 35) * (0.3 + 0.7 * Math.abs(Math.cos(coin.tilt)));
    var now = audioContext.currentTime;
    whoosh.gain.gain.setTargetAtTime(level, now, 0.015);
    whoosh.filter.frequency.setTargetAtTime(500 + spin * 30 + Math.abs(coin.vz) * 3, now, 0.03);
  }

  /* Every coin in the air has its own rush, so two coins flutter apart. */
  function stopCoinWhoosh() {
    var whooshes = coinToss.whooshes;
    coinToss.whooshes = [];
    whooshes.forEach(function (whoosh) {
      if (!whoosh) return;
      try {
        var now = audioContext.currentTime;
        whoosh.gain.gain.setTargetAtTime(0, now, 0.03);
        whoosh.source.stop(now + 0.3);
      } catch (err) {
        /* Already stopped. */
      }
    });
  }

  /* --- Coin physics --- */

  /* A coin lying flat at `from`, not yet thrown. `z` is how far its lowest
     point is off the table; `tilt` is the flip itself, about a line across the
     table that lies along `axis`, and `turn` spins the coin about its own
     centre. `lying` is a coin already on the table to pick up as it is;
     without one, either face may start on top. */
  function placeCoin(from, lying) {
    return {
      x: from.x, y: from.y, z: 0,
      vx: 0, vy: 0, vz: 0,
      tilt: lying ? lying.tilt : (Math.random() < 0.5 ? 0 : Math.PI),
      tiltSpeed: 0,
      axis: lying ? lying.axis : Math.random() * Math.PI * 2,
      axisSpeed: 0,
      turn: lying ? lying.turn : 0,
      turnSpeed: 0,
      grounded: true,
      ringing: false,
      resting: true,
      time: 0,
      impact: 0,     // how hard it knocked the table this step, 0 to 1
      landing: 0     // the same, but only for coming down out of the air
    };
  }

  /* Flicks it up: towards the middle of the table from wherever it lies, give
     or take, and anywhere at all from the middle. `target` aims it somewhere
     else instead, which keeps two coins to their own sides. */
  function throwCoin(coin, target) {
    var to = target || { x: 0, y: 0 };
    var dx = to.x - coin.x;
    var dy = to.y - coin.y;
    var away = Math.sqrt(dx * dx + dy * dy);
    var heading = away > 4
      ? Math.atan2(dy, dx) + (Math.random() - 0.5) * (target ? 0.6 : 1.2)
      : Math.random() * Math.PI * 2;
    var speed = Math.max(22, away / 1.6) * (0.7 + Math.random() * 0.6);
    coin.vx = Math.cos(heading) * speed;
    coin.vy = Math.sin(heading) * speed;
    coin.vz = (135 + Math.random() * 30) * coinOption('height');
    coin.tiltSpeed = (Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 16) * coinOption('spin');
    coin.restitution = coinOption('bounce');
    coin.axisSpeed = (Math.random() - 0.5) * 3;
    coin.turnSpeed = (Math.random() - 0.5) * 6;
    coin.grounded = coin.ringing = coin.resting = false;
    coin.time = 0;
  }

  function restCoin(coin) {
    coin.tilt = Math.round(coin.tilt / Math.PI) * Math.PI;
    coin.vx = coin.vy = coin.tiltSpeed = coin.axisSpeed = coin.turnSpeed = 0;
    coin.resting = true;
  }

  /* Moves the coin on by `dt` seconds. */
  function stepCoin(coin, dt, bounds) {
    coin.time += dt;
    coin.impact = 0;
    coin.landing = 0;

    coin.x += coin.vx * dt;
    coin.y += coin.vy * dt;
    if (Math.abs(coin.x) > bounds.x) {
      coin.x = bounds.x * (coin.x < 0 ? -1 : 1);
      coin.vx *= -0.6;
    }
    if (Math.abs(coin.y) > bounds.y) {
      coin.y = bounds.y * (coin.y < 0 ? -1 : 1);
      coin.vy *= -0.6;
    }
    coin.axis += coin.axisSpeed * dt;
    coin.turn += coin.turnSpeed * dt;

    if (!coin.grounded) {
      coin.vz -= COIN_GRAVITY * dt;
      coin.z += coin.vz * dt;
      coin.tilt += coin.tiltSpeed * dt;
      if (coin.z > 0 || coin.vz >= 0) return;

      // It comes down on its rim at whatever angle it had, so every bounce
      // throws it somewhere new and changes how it is tumbling.
      var hit = -coin.vz;
      var kick = Math.random() * Math.PI * 2;
      coin.z = 0;
      coin.impact = coin.landing = Math.min(1, hit / 150);
      coin.vx = coin.vx * 0.6 + Math.cos(kick) * hit * 0.12;
      coin.vy = coin.vy * 0.6 + Math.sin(kick) * hit * 0.12;
      coin.tiltSpeed = coin.tiltSpeed * (0.45 + Math.random() * 0.3) + (Math.random() - 0.5) * 14;
      coin.axisSpeed = (Math.random() - 0.5) * 8;
      coin.turnSpeed = coin.turnSpeed * 0.6 + (Math.random() - 0.5) * 8;
      if (hit * coin.restitution < COIN_REST_SPEED) {
        coin.grounded = true;
        coin.vz = 0;
      } else {
        coin.vz = hit * coin.restitution * (0.85 + Math.random() * 0.3);
      }
      return;
    }

    var slide = Math.exp(-3 * dt);
    coin.vx *= slide;
    coin.vy *= slide;
    if (coin.ringing) {
      ringCoin(coin, dt);
      return;
    }

    /* On the table its own weight pulls it flat onto whichever face is nearer,
       unless it still has the spin to roll over its edge onto the other. It
       rocks from rim to rim on the way, knocking the table each time it passes
       through flat, and that knock is where most of the rocking goes. */
    var side = Math.sin(coin.tilt) < 0;
    var was = coin.tiltSpeed;
    coin.tiltSpeed -= COIN_TIP * Math.sin(2 * coin.tilt) * dt;
    coin.tiltSpeed *= Math.exp(-4 * dt);
    coin.tilt += coin.tiltSpeed * dt;
    coin.axisSpeed *= slide;
    coin.turnSpeed *= slide;
    if ((Math.sin(coin.tilt) < 0) !== side && Math.abs(Math.cos(coin.tilt)) > 0.5) {
      coin.impact = Math.min(0.5, Math.abs(coin.tiltSpeed) / 40);
      coin.tiltSpeed *= 0.7;
    }

    // At the top of a rock, leaning too little to go over any more, the
    // rocking turns into the roll round its own rim that a coin ends on.
    var flat = Math.round(coin.tilt / Math.PI) * Math.PI;
    var lean = coin.tilt - flat;
    if (was * coin.tiltSpeed <= 0 && Math.abs(lean) < COIN_RING_TILT) {
      coin.ringing = true;
      coin.flat = flat;
      coin.lean = Math.abs(lean);
      coin.leanSide = lean < 0 ? -1 : 1;
      // Chosen so the lean runs out in a second or two, the longer the more
      // it was leaning to begin with.
      coin.ringLoss = Math.pow(coin.lean, 3) / (3 * (0.5 + 1.4 * coin.lean));
      coin.ringWay = coin.axisSpeed < 0 ? -1 : 1;
      coin.ringTurn = 0;
    }
    if (coin.time > COIN_MAX_SECONDS) restCoin(coin);
  }

  /* The ring-down: the coin rolls round on its rim, leaning less and less and
     going round faster and faster as it does, until it stops dead. The lean
     falls away slowly at first and all at once at the end. */
  function ringCoin(coin, dt) {
    coin.lean -= coin.ringLoss / (coin.lean * coin.lean) * dt;
    if (!(coin.lean > 0.025) || coin.time > COIN_MAX_SECONDS) {
      coin.impact = 0.3;
      restCoin(coin);
      return;
    }
    var rate = Math.min(100, 16 / Math.sqrt(Math.sin(coin.lean)));
    coin.tilt = coin.flat + coin.leanSide * coin.lean;
    coin.axisSpeed += (coin.ringWay * rate - coin.axisSpeed) * Math.min(1, dt * 14);
    // Rolling, not sliding: the face barely turns while the lean goes round.
    coin.turnSpeed = -coin.axisSpeed * Math.cos(coin.tilt);
    // The rim taps the table twice a turn, which is the rattle speeding up.
    coin.ringTurn += Math.abs(coin.axisSpeed) * dt;
    if (coin.ringTurn >= Math.PI) {
      coin.ringTurn -= Math.PI;
      coin.impact = Math.min(0.3, 0.06 + coin.lean * 0.6);
    }
  }

  /* Two coins on the table knock into each other rather than overlap. In the
     air one simply passes over the other. A coin already at rest stays put
     and the moving one glances off it. Returns how hard they met, 0 to 0.5. */
  function knockCoins(a, b, radius) {
    if (a.z > radius * 0.5 || b.z > radius * 0.5) return 0;
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var gap = Math.sqrt(dx * dx + dy * dy);
    var reach = radius * 2;
    if (gap >= reach) return 0;
    var nx = 1, ny = 0;
    if (gap > 0.001) {
      nx = dx / gap;
      ny = dy / gap;
    }
    // Both coming to rest in the same step, overlapping, they share the push.
    var pushA = a.resting && !b.resting ? 0 : 1;
    var pushB = b.resting && !a.resting ? 0 : 1;
    var overlap = reach - gap;
    a.x -= nx * overlap * pushA / (pushA + pushB);
    a.y -= ny * overlap * pushA / (pushA + pushB);
    b.x += nx * overlap * pushB / (pushA + pushB);
    b.y += ny * overlap * pushB / (pushA + pushB);
    var closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (closing >= 0) return 0;
    var share = -1.6 * closing / (pushA + pushB);
    a.vx -= nx * share * pushA;
    a.vy -= ny * share * pushA;
    b.vx += nx * share * pushB;
    b.vy += ny * share * pushB;
    return Math.min(0.5, -closing / 60);
  }

  /* --- Coin on screen --- */

  /* The overlay, and one view per coin: the player's first, the grey one
     second. */
  function coinDom() {
    if (coinToss.dom) return coinToss.dom;
    var overlay = document.getElementById('coin-toss');
    if (!overlay) return null;
    var views = [];
    overlay.querySelectorAll('.coin').forEach(function (coinEl, index) {
      for (var layer = 1; layer <= COIN_EDGE_LAYERS; layer++) {
        var edge = document.createElement('span');
        edge.className = 'coin__edge';
        edge.style.transform = 'translateZ(calc(var(--coin-depth) * ' +
          (layer / (COIN_EDGE_LAYERS + 1) - 0.5) + '))';
        coinEl.appendChild(edge);
      }
      views.push({
        coin: coinEl,
        heads: coinEl.querySelector('.coin__face--heads'),
        tails: coinEl.querySelector('.coin__face--tails'),
        shadow: overlay.querySelectorAll('.coin-toss__shadow')[index],
        // Marks the landing effects of the grey coin, so they are grey too.
        tone: coinEl.classList.contains('coin--other') ? ' is-other' : ''
      });
    });
    coinToss.dom = {
      overlay: overlay,
      views: views,
      fx: overlay.querySelector('.coin-toss__fx'),
      results: overlay.querySelectorAll('.coin-toss__result'),
      notes: overlay.querySelectorAll('.coin-toss__note')
    };
    return coinToss.dom;
  }

  /* The size of a vmin in pixels, the coin's radius, and how far from the
     middle it may go: it stays on the screen and out of the way of the result,
     which is written between it and each long side. */
  function coinTable() {
    var unit = Math.min(window.innerWidth, window.innerHeight) / 100;
    var radius = coinOption('size');
    return {
      unit: unit,
      radius: radius,
      bounds: {
        x: window.innerWidth / unit / 2 - radius - 3,
        y: Math.min(window.innerHeight / unit / 2 - radius - 3, 32 - radius)
      }
    };
  }

  /* Where the coin is thrown from: out towards whoever's turn it is, so it is
     plain whose flip this is. */
  function coinStart(table) {
    var view = seatViews[state.currentPlayer];
    if (!view) return { x: 0, y: 0 };
    var box = view.el.getBoundingClientRect();
    var x = (box.left + box.width / 2 - window.innerWidth / 2) / table.unit * 0.6;
    var y = (box.top + box.height / 2 - window.innerHeight / 2) / table.unit * 0.6;
    return {
      x: Math.max(-table.bounds.x, Math.min(table.bounds.x, x)),
      y: Math.max(-table.bounds.y, Math.min(table.bounds.y, y))
    };
  }

  /* Where the grey coin comes in from: the far side of the table from the
     player's own, since it stands for somebody else. */
  function coinOtherStart(table) {
    var mine = coinStart(table);
    var far = Math.sqrt(mine.x * mine.x + mine.y * mine.y);
    if (far < 4) return { x: table.bounds.x * 0.8, y: 0 };
    return { x: -mine.x, y: -mine.y };
  }

  /* `dom` is one coin's view: the coin, its two faces and its shadow. */
  function poseCoin(dom, coin, table) {
    var unit = table.unit;
    // Tilted on the table it stands on its rim, so its centre is that much
    // higher than its lowest point.
    var lift = coin.z + table.radius * Math.abs(Math.sin(coin.tilt));
    var x = (coin.x * unit).toFixed(1) + 'px';
    var y = (coin.y * unit).toFixed(1) + 'px';
    dom.coin.style.transform = 'translate3d(' + x + ', ' + y + ', ' + (lift * unit).toFixed(1) + 'px)' +
      ' rotateZ(' + coin.axis.toFixed(3) + 'rad) rotateX(' + coin.tilt.toFixed(3) + 'rad)' +
      ' rotateZ(' + coin.turn.toFixed(3) + 'rad)';
    dom.shadow.style.transform = 'translate(' + x + ', ' + y + ') scale(' + (1 + lift / 70).toFixed(3) + ')';
    dom.shadow.style.opacity = Math.max(0.15, 0.6 - lift / 100).toFixed(2);

    /* The light stays where it is while the coin turns under it. Seen from the
       coin that is the light going round instead, so it is turned back through
       the coin's three rotations: what is left is where on the face the shine
       sits, and how squarely the face is turned to the light. */
    var ca = Math.cos(coin.axis), sa = Math.sin(coin.axis);
    var ct = Math.cos(coin.tilt), st = Math.sin(coin.tilt);
    var cu = Math.cos(coin.turn), su = Math.sin(coin.turn);
    var ax = COIN_LIGHT[0] * ca + COIN_LIGHT[1] * sa;
    var ay = -COIN_LIGHT[0] * sa + COIN_LIGHT[1] * ca;
    var by = ay * ct + COIN_LIGHT[2] * st;
    var facing = -ay * st + COIN_LIGHT[2] * ct;
    var lx = ax * cu + by * su;
    var ly = -ax * su + by * cu;
    // Only the face that is towards the viewer; the other is the same light
    // seen from behind.
    var face = ct >= 0 ? dom.heads : dom.tails;
    if (ct < 0) {
      ly = -ly;
      facing = -facing;
    }
    face.style.setProperty('--shine-x', (50 + 45 * lx).toFixed(1) + '%');
    face.style.setProperty('--shine-y', (50 + 45 * ly).toFixed(1) + '%');
    face.style.setProperty('--glint', Math.max(0, Math.min(0.85, (facing - 0.7) * 3)).toFixed(2));
    face.style.setProperty('--shade', Math.max(0, Math.min(0.62, (COIN_LIGHT[2] - facing) * 0.65)).toFixed(2));
  }

  /* A short-lived piece of the landing, drawn where the coin is and removed
     when it has played. With reduced motion it is simply never shown. */
  function coinEffect(dom, className, keyframes, duration) {
    var piece = document.createElement('span');
    piece.className = className;
    dom.fx.appendChild(piece);
    var animation = play(piece, keyframes, { duration: duration, easing: 'cubic-bezier(.1, .7, .3, 1)', fill: 'both' });
    if (!animation) {
      piece.remove();
      return;
    }
    animation.onfinish = animation.oncancel = function () { piece.remove(); };
  }

  /* Coming down: a ring of dust thrown out along the table, and for the first
     and hardest landing the table itself jumping under it. */
  function coinLanding(dom, coin, unit, first, tone) {
    var at = 'translate(' + (coin.x * unit).toFixed(1) + 'px, ' + (coin.y * unit).toFixed(1) + 'px) ';
    coinEffect(dom, 'coin-toss__ring' + (tone || ''), [
      { transform: at + 'scale(.8)', opacity: 0.25 + 0.55 * coin.landing },
      { transform: at + 'scale(' + (1.5 + 1.3 * coin.landing).toFixed(2) + ')', opacity: 0 }
    ], 300 + 300 * coin.landing);
    if (!first) return;
    var jolt = coin.landing * 0.9 * unit;
    play(document.getElementById('table'), [
      { translate: '0 0' },
      { translate: (jolt * 0.6).toFixed(1) + 'px ' + jolt.toFixed(1) + 'px' },
      { translate: (-jolt * 0.5).toFixed(1) + 'px ' + (-jolt * 0.6).toFixed(1) + 'px' },
      { translate: (jolt * 0.2).toFixed(1) + 'px ' + (jolt * 0.3).toFixed(1) + 'px' },
      { translate: '0 0' }
    ], { duration: 260, easing: 'ease-out' });
  }

  /* Lying still at last: a few sparks off the rim. */
  function coinSparks(dom, coin, table, tone) {
    var unit = table.unit;
    var x = coin.x * unit;
    var y = coin.y * unit;
    for (var index = 0; index < 14; index++) {
      var way = Math.random() * Math.PI * 2;
      var near = table.radius * unit * 0.9;
      var far = near + (5 + Math.random() * 9) * unit;
      coinEffect(dom, 'coin-toss__spark' + (tone || ''), [
        { transform: 'translate(' + (x + Math.cos(way) * near).toFixed(1) + 'px, ' +
            (y + Math.sin(way) * near).toFixed(1) + 'px) scale(1)', opacity: 1 },
        { transform: 'translate(' + (x + Math.cos(way) * far).toFixed(1) + 'px, ' +
            (y + Math.sin(way) * far).toFixed(1) + 'px) scale(.2)', opacity: 0 }
      ], 380 + Math.random() * 380);
    }
  }

  /* --- The toss itself --- */

  /* The coin button: brings the coin out by whoever's turn it is, struck in
     their colour, and throws it, or waits to be told heads or tails first when
     the Settings tab says the coin is called. `two` throws the grey coin for
     another player alongside it straight away, which is never called. */
  function openCoinToss(two) {
    var dom = coinDom();
    if (!dom) return;
    var table = coinTable();

    window.cancelAnimationFrame(coinToss.frame);
    window.clearTimeout(coinToss.timer);
    stopCoinWhoosh();
    loadCoinClips();
    coinToss.heads = coinToss.tails = 0;
    coinToss.coin = placeCoin(coinStart(table), null);
    coinToss.landed = coinToss.calling = false;
    coinToss.run = null;
    coinToss.duel = null;

    dom.overlay.style.setProperty('--coin-accent', seatColor(state.currentPlayer));
    dom.overlay.style.setProperty('--coin-size', table.radius * 2 + 'vmin');
    dom.overlay.classList.remove('is-landed', 'is-calling', 'is-won', 'is-lost', 'is-running', 'is-duel');
    dom.overlay.hidden = false;
    dom.overlay.classList.remove('is-active');
    poseCoin(dom.views[0], coinToss.coin, table);
    void dom.overlay.offsetWidth;
    dom.overlay.classList.add('is-active');

    if (two === true) startCoinDuel();
    else if (coinSettings.call) askCoinCall();
    else tossCoin(null);
  }

  /* Heads or tails, asked towards both long sides; the coin waits where it
     lies until one of them is tapped. `run` arms Until lost from the start. */
  function askCoinCall(run) {
    var dom = coinDom();
    window.clearTimeout(coinToss.timer);
    coinToss.landed = false;
    coinToss.calling = true;
    coinToss.run = null;
    armCoinRun(!!run);
    dom.overlay.classList.remove('is-landed', 'is-won', 'is-lost', 'is-running');
    dom.overlay.classList.add('is-calling');
  }

  /* Until lost is one choice shown on both sides, so both buttons follow it. */
  function armCoinRun(armed) {
    coinToss.runArmed = armed;
    coinDom().overlay.querySelectorAll('[data-run]').forEach(function (button) {
      button.setAttribute('aria-pressed', armed ? 'true' : 'false');
    });
  }

  /* Two coins: the player's, thrown from where it lies, and a grey one for
     another player, thrown in from across the table. */
  function startCoinDuel() {
    var dom = coinDom();
    var table = coinTable();
    coinToss.run = null;
    coinToss.duel = { rounds: 0 };
    coinToss.other = placeCoin(coinOtherStart(table), null);
    poseCoin(dom.views[1], coinToss.other, table);
    dom.overlay.classList.remove('is-running');
    dom.overlay.classList.add('is-duel');
    tossCoin(null);
  }

  /* Back to the player's coin alone; the grey one leaves the table. */
  function leaveCoinDuel() {
    coinToss.duel = null;
    coinDom().overlay.classList.remove('is-duel');
  }

  function coinFace(coin) {
    return Math.round(coin.tilt / Math.PI) % 2 === 0 ? 'heads' : 'tails';
  }

  /* Both results, written towards each long side in the order that side sees
     the coins lying, each in its coin's colour. Under them, whether the two
     came up the same, and which round this is. */
  function showCoinDuel(dom, mine, theirs) {
    var duel = coinToss.duel;
    var faces = { mine: coinFace(mine), theirs: coinFace(theirs) };
    var notes = [];
    duel.rounds++;
    if (faces.mine === faces.theirs) notes.push('Both ' + faces.mine);
    if (duel.rounds > 1) notes.push('Round ' + duel.rounds);
    var mineLeft = mine.x <= theirs.x;
    dom.results.forEach(function (label) {
      // The top half is turned round, so its left is the screen's right.
      var turned = !!label.closest('.coin-toss__half--top');
      var order = mineLeft !== turned ? ['mine', 'theirs'] : ['theirs', 'mine'];
      label.textContent = '';
      order.forEach(function (whose) {
        var word = document.createElement('span');
        word.className = 'coin-toss__word coin-toss__word--' + whose;
        word.textContent = faces[whose] === 'heads' ? 'Heads' : 'Tails';
        label.appendChild(word);
      });
    });
    dom.notes.forEach(function (note) { note.textContent = notes.join(' · '); });
  }

  /* Throws the coin from where it lies and follows it until it is still, and
     the grey coin with it while there are two. `call` is 'heads' or 'tails'
     when somebody called it, and null otherwise. */
  function tossCoin(call) {
    var dom = coinDom();
    var table = coinTable();
    var duel = coinToss.duel;
    var coin = coinToss.coin = placeCoin(coinToss.coin, coinToss.coin);
    var coins = [coin];
    if (duel) coins.push(coinToss.other = placeCoin(coinToss.other, coinToss.other));
    var settled = coins.map(function () { return false; });
    var landings = 0;

    window.cancelAnimationFrame(coinToss.frame);
    window.clearTimeout(coinToss.timer);
    stopCoinWhoosh();
    coinToss.landed = coinToss.calling = false;
    dom.overlay.classList.remove('is-landed', 'is-calling', 'is-won', 'is-lost');
    dom.results.forEach(function (label) { label.textContent = ''; });
    dom.notes.forEach(function (note) { note.textContent = ''; });

    function still() {
      return coins.every(function (one) { return one.resting; });
    }

    /* One step for every coin still moving, then the two kept apart. */
    function advance(marks) {
      coins.forEach(function (one, index) {
        if (one.resting) return;
        stepCoin(one, COIN_STEP, table.bounds);
        marks.knock = Math.max(marks.knock, one.impact);
        marks.landing[index] = Math.max(marks.landing[index], one.landing);
      });
      if (coins.length > 1) marks.knock = Math.max(marks.knock, knockCoins(coins[0], coins[1], table.radius));
    }

    function freshMarks() {
      return { knock: 0, landing: coins.map(function () { return 0; }) };
    }

    function land() {
      coinToss.frame = null;
      coinToss.landed = true;
      stopCoinWhoosh();
      if (duel) {
        showCoinDuel(dom, coin, coins[1]);
        dom.overlay.classList.add('is-landed');
        if (coinOption('hold')) coinToss.timer = window.setTimeout(closeCoinToss, coinOption('hold'));
        return;
      }
      var heads = coinFace(coin) === 'heads';
      var notes = [];
      coinToss[heads ? 'heads' : 'tails']++;
      var run = coinToss.run;
      var won = !!call && call === (heads ? 'heads' : 'tails');
      if (run) {
        // A run counts its wins in place of the tally, and goes again by
        // itself until the first loss.
        if (won) run.wins++;
        notes.push('Called ' + call + ' · ' + (won
          ? 'won ' + run.wins + (run.wins > 1 ? ' in a row' : '')
          : (run.wins ? 'won ' + run.wins + ', then lost' : 'lost the first flip')));
        dom.overlay.classList.add(won ? 'is-won' : 'is-lost');
        if (!won) {
          coinToss.run = null;
          dom.overlay.classList.remove('is-running');
        }
      } else {
        if (call) {
          notes.push('Called ' + call + ', ' + (won ? 'won' : 'lost'));
          dom.overlay.classList.add(won ? 'is-won' : 'is-lost');
        }
        // Worth keeping count once there is more than one: Krark's Thumb,
        // best of three.
        if (coinToss.heads + coinToss.tails > 1) {
          notes.push('Heads ' + coinToss.heads + ' · Tails ' + coinToss.tails);
        }
      }
      dom.results.forEach(function (label) { label.textContent = heads ? 'Heads' : 'Tails'; });
      dom.notes.forEach(function (note) { note.textContent = notes.join(' · '); });
      dom.overlay.classList.add('is-landed');
      if (coinToss.run) {
        coinToss.timer = window.setTimeout(function () { tossCoin(call); }, COIN_RUN_PAUSE);
        return;
      }
      // Set to stay, it is left out until it is tapped away.
      if (coinOption('hold')) coinToss.timer = window.setTimeout(closeCoinToss, coinOption('hold'));
    }

    if (duel) {
      // Each to its own side of the middle, so they come to lie side by side:
      // the player's coin to whichever side it is already on.
      var apart = Math.min(table.bounds.x, table.radius * 1.6);
      var side = coin.x <= coins[1].x ? -1 : 1;
      throwCoin(coin, { x: side * apart, y: 0 });
      throwCoin(coins[1], { x: -side * apart, y: 0 });
    } else {
      throwCoin(coin);
    }
    // The ring of the flick that sends it up.
    coinClink(0.7);

    if (prefersReducedMotion()) {
      // The same toss, just not shown: only where it ends up.
      while (!still()) advance(freshMarks());
      coins.forEach(function (one, index) { poseCoin(dom.views[index], one, table); });
      land();
      return;
    }

    coinToss.whooshes = coins.map(function () { return startCoinWhoosh(); });
    var last = window.performance.now();
    var owed = 0;
    function frame(now) {
      // Fixed steps, so the toss does not depend on the frame rate; a stalled
      // tab picks up where it was rather than leaping ahead.
      owed += Math.min(0.05, Math.max(0, now - last) / 1000);
      last = now;
      var marks = freshMarks();
      while (owed >= COIN_STEP && !still()) {
        advance(marks);
        owed -= COIN_STEP;
      }
      if (marks.knock > 0.04) coinClink(marks.knock);
      coins.forEach(function (one, index) {
        var view = dom.views[index];
        if (marks.landing[index] > 0.2 && coinSettings.effects) {
          one.landing = marks.landing[index];
          coinLanding(dom, one, table.unit, ++landings === 1, view.tone);
        }
        tuneCoinWhoosh(coinToss.whooshes[index], one);
        poseCoin(view, one, table);
        if (one.resting && !settled[index]) {
          settled[index] = true;
          if (coinSettings.effects) coinSparks(dom, one, table, view.tone);
        }
      });
      if (still()) {
        land();
        return;
      }
      coinToss.frame = window.requestAnimationFrame(frame);
    }
    coinToss.frame = window.requestAnimationFrame(frame);
  }

  /* Which coin a tap is on, if any: 0 for the player's, 1 for the grey one.
     Where their boxes overlap, the nearer centre wins. */
  function coinTapped(dom, event) {
    var count = coinToss.duel ? 2 : 1;
    var best = -1;
    var bestDistance = Infinity;
    for (var index = 0; index < count; index++) {
      var box = dom.views[index].coin.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) continue;
      var dx = event.clientX - (box.left + box.width / 2);
      var dy = event.clientY - (box.top + box.height / 2);
      var distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
    return best;
  }

  /* A tap on the landed coin throws it again; anywhere else puts it away.
     With two coins down, the grey one throws both again and the player's own
     goes back to flipping it alone. */
  function tapCoinToss(event) {
    var dom = coinDom();
    if (event.target.closest('[data-start-duel]')) {
      startCoinDuel();
      return;
    }
    if (event.target.closest('[data-run]')) {
      armCoinRun(!coinToss.runArmed);
      return;
    }
    if (event.target.closest('[data-start-run]')) {
      askCoinCall(true);
      return;
    }
    var pick = event.target.closest('[data-call]');
    if (pick) {
      if (coinToss.runArmed) {
        coinToss.run = { call: pick.dataset.call, wins: 0 };
        dom.overlay.classList.add('is-running');
      }
      armCoinRun(false);
      tossCoin(pick.dataset.call);
      return;
    }
    if (coinToss.calling) {
      closeCoinToss();
      return;
    }
    if (!coinToss.landed) return;
    var tapped = coinTapped(dom, event);
    if (tapped < 0) {
      closeCoinToss();
      return;
    }
    if (tapped === 1) {
      tossCoin(null);
      return;
    }
    if (coinToss.duel) leaveCoinDuel();
    // Mid-run, the coin goes again on its own; a tap only skips the wait.
    if (coinToss.run) tossCoin(coinToss.run.call);
    else if (coinSettings.call) askCoinCall();
    else tossCoin(null);
  }

  function closeCoinToss() {
    var dom = coinDom();
    window.clearTimeout(coinToss.timer);
    coinToss.landed = coinToss.calling = false;
    coinToss.run = null;
    coinToss.duel = null;
    dom.overlay.classList.remove('is-running');
    dom.overlay.classList.remove('is-active');
    coinToss.timer = window.setTimeout(function () {
      dom.overlay.hidden = true;
      // The grey coin stays on show while the overlay fades.
      dom.overlay.classList.remove('is-landed', 'is-calling', 'is-won', 'is-lost', 'is-duel');
      coinToss.timer = null;
    }, 300);
  }

  /* The lights live behind the same server; a table with no bulbs configured
     simply gets a harmless no-op, so failures here stay silent. */
  function pushTurn(index) {
    if (!state.lightsFollowTurn) return;
    postJSON('/api/turn', { player: index });
  }

  function pushPlayerNames() {
    postJSON('/api/players/names', {
      names: state.seats.map(function (seat) { return seat.name; })
    });
  }

  /* Moments the room lights react to beyond whose turn it is. This side only
     says what happened; the server decides what each light does (cues.py),
     plays it in its own time and hands every light back to the plan. */
  function sendLightCue(kind, details) {
    var body = Object.assign({ kind: kind, follow: state.lightsFollowTurn }, details || {});
    postJSON('/api/cue', body, function (result) {
      // The entrance and the spin take the room from the house lights.
      if (result && typeof result.house_lights === 'boolean' && result.house_lights !== houseLights) {
        setHouseLights(result.house_lights);
      }
    });
  }

  /* A held +/- repeats up to fourteen times a second, but the room needs one
     flash that lasts as long as the hold. Repeats of the same kind only renew
     the server's flash, and a switch between loss and gain goes out at once. */
  var lastLightFlash = { kind: null, at: 0 };

  function flashLights(kind) {
    if (!state.lightsFollowTurn) return;
    var now = window.performance.now();
    if (kind === lastLightFlash.kind && now - lastLightFlash.at < LIGHT_FLASH_RENEW_MS) return;
    lastLightFlash = { kind: kind, at: now };
    sendLightCue(kind);
  }

  function postJSON(path, body, onResult) {
    if (STATIC_SITE) {
      if (onResult) window.setTimeout(function () { onResult(null); }, 0);
      return;
    }
    if (!window.fetch) return;
    window.fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (response) {
      return onResult ? response.json() : null;
    }).then(function (result) {
      if (onResult) onResult(result);
    }).catch(function () {
      /* Offline or lights not set up: the tracker carries on regardless, but a
         caller waiting on an answer still needs to hear that there is none. */
      if (onResult) onResult(null);
    });
  }

  /* --- House lights ---
     Plain white on every bulb, the strip off, nothing animating — for packing
     up, reading a card, or anything that is not the game. This one belongs to
     the server rather than to the tracker: the lights themselves are shared, so
     the button follows what the server says rather than guessing. */
  var houseLights = false;

  function setHouseLights(enabled) {
    houseLights = !!enabled;
    renderHub();
    scheduleRemoteSnapshot();
  }

  function toggleHouseLights() {
    // Let the server flip its own switch and report back, so a tracker left
    // open on a stale state cannot drive the room the wrong way.
    postJSON('/api/lights/house', {}, function (result) {
      if (result && typeof result.house_lights === 'boolean') setHouseLights(result.house_lights);
    });
  }

  /* House lights on, whatever they were: the end of a game (a draw) hands the
     room back to plain light, as a reset does. Nothing on the phone tracker. */
  function enableHouseLights() {
    postJSON('/api/lights/house', { on: true }, function (result) {
      if (result && typeof result.house_lights === 'boolean') setHouseLights(result.house_lights);
    });
  }

  /* For when a light has drifted: puts the current state back on every one of
     them. The reply carries the house-lights state, so the button stays honest
     if something else changed it. */
  function resendLights() {
    var button = document.getElementById('resend-lights');
    var quickButton = document.getElementById('quick-resend-lights');
    if (button) button.textContent = 'Resending…';
    if (button) button.disabled = true;
    if (quickButton) {
      quickButton.textContent = '⟳';
      quickButton.disabled = true;
      quickButton.classList.remove('is-success', 'is-error');
      quickButton.classList.add('is-busy');
    }
    postJSON('/api/lights/resend', {}, function (result) {
      // The strip may need reconnecting, so this one can take a few seconds and
      // is worth reporting on rather than leaving the room to speak for itself.
      if (result && typeof result.house_lights === 'boolean') houseLights = result.house_lights;
      if (button) button.textContent = !result ? 'Resend lights — no answer'
        : result.ok ? 'Resent ✓' : 'Resend lights — failed';
      if (button) button.disabled = false;
      if (quickButton) {
        quickButton.disabled = false;
        quickButton.classList.remove('is-busy');
        quickButton.classList.add(result && result.ok ? 'is-success' : 'is-error');
        quickButton.textContent = result && result.ok ? '✓' : '!';
        quickButton.title = result && result.ok ? 'Lighting resent' : 'Could not resend lighting';
      }
      renderHub();
      window.setTimeout(function () {
        if (button) button.textContent = 'Resend lights';
        if (quickButton) {
          quickButton.textContent = '⟳';
          quickButton.title = 'Resend the current lighting';
          quickButton.classList.remove('is-success', 'is-error');
        }
      }, 2500);
    });
  }

  /* --- Shut the server down ---
     For the usual way this ends: the terminal on the table PC gets closed, the
     server keeps running behind it, and the only other way to stop it is the
     Task Manager. The server answers before it goes, so the button can report
     the shutdown rather than the failed request that follows it. */
  function shutdownServer() {
    var button = document.getElementById('shutdown');
    if (button) button.textContent = 'Shutting down…';
    postJSON('/api/shutdown', {}, function (result) {
      if (!button) return;
      // No reply is the one failure worth spelling out: either the server was
      // already gone, or it is still up and did not hear this.
      button.textContent = result && result.ok ? 'Local server stopped' : 'Turn off — no answer';
      button.classList.toggle('is-stopped', !!(result && result.ok));
      if (!result || !result.ok) {
        window.setTimeout(function () { button.textContent = 'Turn off local server'; }, 2500);
      }
    });
  }

  /* --- Restart the server ---
     Off and straight back on: the server starts a fresh copy of itself and
     goes. This page stays as it is and keeps its game; the button waits for
     the new server to answer, so it can say when it is back. */
  function restartServer() {
    var button = document.getElementById('restart-server');
    if (!button || button.disabled) return;
    var reset = function (text) {
      button.textContent = text;
      window.setTimeout(function () {
        button.textContent = 'Restart local server';
        button.disabled = false;
      }, 3000);
    };
    button.disabled = true;
    button.textContent = 'Restarting…';
    postJSON('/api/restart', {}, function (result) {
      if (!result || !result.ok) { reset('Restart — no answer'); return; }
      var tries = 0;
      // The old server answers for half a second more, so give it time to go.
      var check = function () {
        tries += 1;
        window.fetch('/api/status', { cache: 'no-store' }).then(function (response) {
          if (!response.ok) throw new Error('not yet');
          reset('Local server restarted');
          syncHouseLights();
        }).catch(function () {
          if (tries < 30) window.setTimeout(check, 1000);
          else reset('Not back yet — check the PC');
        });
      };
      window.setTimeout(check, 2000);
    });
  }

  /* Whether the table's local server is behind this page. On a static host
     (the phone tracker) it never is, so the result goes to Drive or a file. */
  var serverAvailable = false;

  function syncHouseLights() {
    if (STATIC_SITE || !window.fetch) return Promise.resolve();
    return window.fetch('/api/status', { cache: 'no-store' }).then(function (response) {
      return response.json();
    }).then(function (status) {
      serverAvailable = !!(status && status.ok);
      setHouseLights(status && status.house_lights);
      // Before the seats re-render below, so they draw with these settings.
      syncCommanderFxSettings(status);
      syncSeatNames(status);
      syncAnnouncerSounds(status);
      syncCoinSettings(status);
    }).catch(function () {
      /* No lights server: the button stays off and does nothing. */
    });
  }

  /* Entrance sounds and the winner's own recording are chosen on the lights
     page, which usually runs on a different device (a phone) from this
     screen, so they only arrive here through the same status poll that keeps
     the house-lights button honest. */
  /* A deck preset loaded on the lights page dresses the seat with its
     pictures. Only a change on the server replaces what is shown, so art
     dropped onto a panel here stays until the next preset; a picture the
     server stops naming goes only if the seat is still showing it. Loading
     a preset again counts as a change, so cleared art comes back with it. */
  function syncSeatPictures(seat, player) {
    var slots = {
      background_image: { holder: seat, key: 'image' },
      commander_image: { holder: seat, key: 'commanderImage' },
      second_commander_image: { holder: seat.secondCommander, key: 'commanderImage' }
    };
    var changed = false;
    var pictureChanged = false;
    var load = typeof player.preset_load === 'string' ? player.preset_load : '';
    // A blank token is a server that has loaded nothing since it started.
    var reloaded = !!load && load !== seat.tablePictures.preset_load;
    if (reloaded) {
      seat.tablePictures.preset_load = load;
      changed = true;
    }
    Object.keys(slots).forEach(function (field) {
      var wanted = typeof player[field] === 'string' ? player[field] : '';
      var before = seat.tablePictures[field];
      if (wanted === before && !(reloaded && wanted)) return;
      var slot = slots[field];
      var showing = slot.holder[slot.key];
      if (wanted) slot.holder[slot.key] = pictureUrl(wanted);
      else if (showing === pictureUrl(before)) slot.holder[slot.key] = null;
      if (slot.holder[slot.key] !== showing && slot.key === 'commanderImage') slot.holder.commanderRevealed = false;
      if (field === 'background_image') pictureChanged = true;
      seat.tablePictures[field] = wanted;
      changed = true;
    });
    // The framing is taken when the server's changes (the lights page, or
    // another table), not on every poll, so a picture reframed here on the
    // phone keeps its framing until a deck is picked again.
    var focus = typeof player.background_focus === 'string' ? player.background_focus : '';
    var zoom = clampBackgroundZoom(player.background_zoom);
    if (reloaded || pictureChanged || focus !== seat.tablePictures.background_focus ||
        zoom !== seat.tablePictures.background_zoom) {
      seat.tablePictures.background_focus = focus;
      seat.tablePictures.background_zoom = zoom;
      if (seat.image === pictureUrl(seat.tablePictures.background_image) &&
          (seat.imageFocus !== focus || seat.imageZoom !== zoom)) {
        seat.imageFocus = focus;
        seat.imageZoom = zoom;
      }
      changed = true;
    }
    return changed;
  }

  function syncCommanderFxSettings(status) {
    var saved = status && status.moment_settings && status.moment_settings.commander_fx;
    if (!saved) return;
    if (typeof saved.always === 'boolean') commanderFxSettings.always = saved.always;
    if (Number.isFinite(saved.strength)) commanderFxSettings.strength = saved.strength;
  }

  /* One commander card's animation, as the lights page set it. A table with
     no lights server still gets the default foil shimmer. */
  function commanderFxFor(seatIndex, second) {
    if (quietMode()) return { effect: 'none', focus: '', glow: '', area: 'art' };
    var fx = commanderFx[seatIndex] && commanderFx[seatIndex][second ? 1 : 0];
    return fx || { effect: 'foil', focus: '', glow: '', area: 'art' };
  }

  function commanderFxOptions(fx, image, fps) {
    return {
      image: image,
      effect: fx.effect,
      focus: fx.focus,
      glow: fx.glow,
      area: fx.area,
      strength: commanderFxSettings.strength / 100,
      fps: fps
    };
  }

  /* The small card at the seat animates only when Settings says so, and only
     face up — face down its art is not showing anyway. */
  function syncParkedCommanderFx(card, seat, index, second) {
    var fx = commanderFxFor(index, second);
    var wanted = window.CommanderFx && commanderFxSettings.always && commanderFxSettings.strength > 0 &&
      seat.commanderRevealed && seat.commanderImage && fx.effect !== 'none' && !card.hidden;
    if (!wanted) {
      if (card.commanderFx) card.commanderFx.destroy();
      card.commanderFx = null;
      return;
    }
    var options = commanderFxOptions(fx, seat.commanderImage, COMMANDER_FX_PARKED_FPS);
    if (card.commanderFx) card.commanderFx.update(options);
    else card.commanderFx = window.CommanderFx.attach(card.querySelector('.commander-card__face--front'), options);
  }

  /* The seats' names belong to this page, but the lights page can rename one.
     Its renames move names_revision; the first poll only notes where it is,
     because this page has just pushed its own names. */
  var seenNamesRevision = null;

  function syncSeatNames(status) {
    if (!status || typeof status.names_revision !== 'number' || !Array.isArray(status.players)) return;
    var revision = status.names_revision;
    if (seenNamesRevision === null || revision === seenNamesRevision) {
      seenNamesRevision = revision;
      return;
    }
    seenNamesRevision = revision;
    var changed = false;
    state.seats.forEach(function (seat, index) {
      var player = status.players[index];
      var name = player && typeof player.name === 'string' ? player.name.trim().slice(0, 18) : '';
      var view = seatViews[index];
      // A name being typed at the table wins; it is pushed when it is left.
      if (!name || name === seat.name || (view && document.activeElement === view.name)) return;
      seat.name = name;
      changed = true;
    });
    if (!changed) return;
    saveState();
    render();
  }

  function applySoundLevels(levels) {
    if (!levels) return;
    Object.keys(soundLevels).forEach(function (key) {
      if (Number.isFinite(levels[key])) soundLevels[key] = levels[key];
    });
  }

  /* --- Sound levels' Test buttons ---
     Each fader on the lights page's Sound & timing tab has a Test button,
     which asks the server for a sample of that kind of sound; this screen
     checks every second and plays it, so it is judged on the table's own
     speakers. The first answer after loading is only noted, and a request
     more than a few seconds old (this screen was asleep) is skipped. Like
     every sound here, it needs a tap on this screen since it was loaded. */
  var SOUND_TEST_POLL_MS = 1000;
  var SOUND_TEST_MAX_AGE = 5;
  var SOUND_TEST_CUT_MS = 6000;
  var soundTestSeen = null;

  function pollSoundTest() {
    window.fetch('/api/sound-test', { cache: 'no-store' }).then(function (response) {
      return response.json();
    }).then(function (test) {
      if (!test || !test.ok) return;
      applySoundLevels(test.levels);
      var first = soundTestSeen === null;
      if (test.id === soundTestSeen) return;
      soundTestSeen = test.id;
      if (!first && test.group && typeof test.age === 'number' && test.age <= SOUND_TEST_MAX_AGE) {
        playSoundTest(test.group);
      }
    }).catch(function () {
      /* An older server without tests, or none at all: nothing to play. */
    });
  }

  /* A long clip is cut after a few seconds: enough to judge its level. */
  function cutSoundTest(audio) {
    window.setTimeout(function () {
      if (announcerVoice === audio) stopAnnouncer();
    }, SOUND_TEST_CUT_MS);
  }

  function playSoundTest(group) {
    var seat = state.currentPlayer;
    if (group === 'life') {
      playSound('thud');
      window.setTimeout(function () { playSound('heal'); }, 500);
    } else if (group === 'counters') {
      playSound('poison', undefined, 0, 'counters');
    } else if (group === 'clicks') {
      [0, 150, 300].forEach(function (wait) { window.setTimeout(function () { playSound('click'); }, wait); });
    } else if (group === 'commander') {
      // The current player's own commander sound, or the burn's fire.
      var file = commanderSounds[seat];
      playOneShot(file ? 'sound/Commander/' + encodeURIComponent(file) : 'sound/Commander/Fire.mp3', null,
        file ? undefined : COMMANDER_FIRE_VOLUME, undefined, undefined, 'commander');
      cutSoundTest(announcerVoice);
    } else if (group === 'announcer') {
      // The current player's introduction, or the entrance's opening line.
      playOneShot(announcerUrl(seat) || 'sound/Announcer/Base/Intro.mp3');
      cutSoundTest(announcerVoice);
    } else if (group === 'sequences') {
      playSound('win', winnerSoundSettings.fanfare_volume / 100);
      var fanfare = soundPools.win && soundPools.win.pool[0];
      window.setTimeout(function () { if (fanfare) fanfare.pause(); }, SOUND_TEST_CUT_MS);
    } else if (group === 'coin') {
      coinClink(1);
      window.setTimeout(function () { coinClink(0.45); }, 260);
    } else {
      // All sounds: the turn chime, which every fader's level sits under.
      playSound('turn');
    }
  }

  function syncAnnouncerSounds(status) {
    if (!status) return;
    var saved = status.moment_settings && status.moment_settings.winner_sound;
    if (saved) {
      Object.keys(winnerSoundSettings).forEach(function (key) {
        if (Number.isFinite(saved[key])) winnerSoundSettings[key] = saved[key];
      });
    }
    var death = status.moment_settings && status.moment_settings.death_sound;
    if (death) {
      Object.keys(deathSoundSettings).forEach(function (key) {
        if (typeof death[key] === typeof deathSoundSettings[key]) deathSoundSettings[key] = death[key];
      });
    }
    applySoundLevels(status.moment_settings && status.moment_settings.sound_levels);
    var join = status.moment_settings && status.moment_settings.announcer_join;
    if (join && Number.isFinite(join.gap)) announcerJoinSettings.gap = join.gap;
    if (status.announcer_parts) {
      ['names', 'decks'].forEach(function (key) {
        var files = status.announcer_parts[key];
        if (Array.isArray(files)) {
          announcerParts[key] = files.filter(function (file) { return typeof file === 'string'; });
        }
      });
    }
    if (status.announcer_death) {
      ['intros', 'players'].forEach(function (key) {
        var files = status.announcer_death[key];
        if (Array.isArray(files)) {
          deathSounds[key] = files.filter(function (file) { return typeof file === 'string'; });
        }
      });
    }
    if (Array.isArray(status.players)) {
      announcerSounds = state.seats.map(function (_, index) {
        var player = status.players[index];
        return (player && typeof player.announcer_sound === 'string') ? player.announcer_sound : '';
      });
      commanderSounds = state.seats.map(function (_, index) {
        var player = status.players[index];
        return (player && typeof player.commander_sound === 'string') ? player.commander_sound : '';
      });
      var commanderLayoutChanged = false;
      var picturesChanged = false;
      state.seats.forEach(function (seat, index) {
        var player = status.players[index] || {};
        var names = [player.commander_name || '', player.second_commander_name || ''];
        if (seat.twoCommanders !== (player.two_commanders === true) ||
            seat.commanderNames[0] !== names[0] || seat.commanderNames[1] !== names[1]) {
          commanderLayoutChanged = true;
        }
        seat.twoCommanders = player.two_commanders === true;
        seat.commanderNames = names;
        seat.secondCommanderSound = player.second_commander_sound || '';
        commanderFx[index] = [player.commander_fx || null, player.second_commander_fx || null];
        if (typeof player.deck === 'string') seat.deck = player.deck;
        seat.deckOwner = typeof player.deck_owner === 'string' ? player.deck_owner : '';
        if (syncSeatPictures(seat, player)) picturesChanged = true;
      });
      // Asking for a seat's announcement joins its clips ahead of the show.
      state.seats.forEach(function (_, index) { announcerUrl(index); });
      if (picturesChanged) saveState();
      displayBrightness = state.seats.map(function (seat, index) {
        var player = status.players[index] || {};
        var background = Number.isFinite(player.background_brightness) ? player.background_brightness : 100;
        if (STATIC_SITE && Number.isFinite(seat.backgroundBrightness)) background = seat.backgroundBrightness;
        else if (Date.now() < backgroundBrightnessHeld[index]) background = displayBrightness[index].background;
        return {
          background: background,
          commander: Number.isFinite(player.commander_brightness) ? player.commander_brightness : 70
        };
      });
      seatViews.forEach(function (view, index) {
        if (!view) return;
        view.el.style.setProperty('--background-brightness', displayBrightness[index].background / 100);
        view.commander.style.setProperty('--commander-brightness', displayBrightness[index].commander / 100);
        renderSeat(index);
        if (commanderLayoutChanged && !view.tray.hidden) buildTray(index);
        updateTray(index);
      });
    }
    if (Array.isArray(status.crowd_sounds)) {
      crowdSounds = status.crowd_sounds.filter(function (file) { return typeof file === 'string'; });
    }
    if (Array.isArray(status.coin_sounds)) {
      coinSoundFiles = status.coin_sounds.filter(function (file) { return typeof file === 'string'; });
    }
  }

  function rotateSeat(seatIndex) {
    var seat = state.seats[seatIndex];
    seat.rotation = (seat.rotation + 90) % 360;
    renderSeat(seatIndex);
    saveState();
  }

  function shuffledCrowdSounds() {
    var shuffled = crowdSounds.slice();
    for (var index = shuffled.length - 1; index > 0; index--) {
      var other = Math.floor(Math.random() * (index + 1));
      var held = shuffled[index];
      shuffled[index] = shuffled[other];
      shuffled[other] = held;
    }
    return shuffled.slice(0, TABLE_RING.length);
  }

  function playCrowdSound(file, beforeEnd, done, fadeSeconds) {
    if (!file) {
      if (beforeEnd) beforeEnd();
      if (done) done();
      return;
    }
    var cardLeadSeconds = (ENTRANCE_DROP_MS + ENTRANCE_OVERLAP_MS) / 1000;
    var audio = playEntranceLayer('sound/' + encodeURIComponent(file), false, done,
      CROWD_VOLUME, cardLeadSeconds, beforeEnd);
    if (fadeSeconds > 0) fadeInLayer(audio, audio._level, fadeSeconds * 1000);
  }

  /* Ramps a layer from silence up to `target`. Stops on its own once the
     layer has been stopped or has finished. */
  function fadeInLayer(audio, target, durationMs) {
    var level = Math.max(0, Math.min(1, target));
    var started = window.performance.now();
    audio.volume = 0;
    var timer = window.setInterval(function () {
      if (entranceLayeredAudio.indexOf(audio) === -1) {
        window.clearInterval(timer);
        return;
      }
      var progress = Math.min(1, (window.performance.now() - started) / durationMs);
      audio.volume = level * progress;
      if (progress >= 1) window.clearInterval(timer);
    }, 40);
  }

  /* Ctrl+click (Cmd+click on a Mac) on a cover skips the entrance: every
     plaque still down drops at once, with no drum roll, announcements or light
     show, and the first player is picked as usual. Mid-sequence it cuts the
     rest of it short. */
  function skipEntrance() {
    if (!state.entranceMode) return;
    if (state.lobby && !lobbyReady()) {
      gameConfirm('Start without waiting?\n\nSeats nobody has claimed keep their default name and no deck.',
        { yes: 'Start now' }).then(function (yes) {
        if (!yes) return;
        closeLobby(true);
        skipEntrance();
      });
      return;
    }
    if (state.lobby) closeLobby(true);
    var covered = TABLE_RING.filter(function (index) { return !state.entranceRevealed[index]; });
    if (!covered.length) {
      // Every plaque is down and the last call is still going: cut it short
      // and get on with the game.
      if (!entranceSequence) return;
      cancelEntranceSequence();
      render();
      pickRandomFirstPlayer();
      return;
    }
    cancelEntranceSequence();
    covered.forEach(function (index) {
      var view = seatViews[index];
      state.entranceRevealed[index] = true;
      view.entrance.disabled = true;
      view.el.classList.add('is-entrance-revealing');
    });
    saveState();
    playSound('thud', undefined, 0, 'sequences');
    var token = {};
    entranceSkip = token;
    window.setTimeout(function () {
      if (entranceSkip !== token) return;
      entranceSkip = null;
      covered.forEach(function (index) {
        var view = seatViews[index];
        view.el.classList.remove('is-entrance-covered', 'is-entrance-revealing');
        view.entrance.setAttribute('aria-hidden', 'true');
      });
      syncEntranceStage();
      render();
      pickRandomFirstPlayer();
    }, ENTRANCE_DROP_MS);
  }

  function revealEntrance(seatIndex) {
    if (!state.entranceMode || state.entranceRevealed[seatIndex] || entranceSequence) return;
    // Joining from phones: nothing starts until every seat is claimed, and
    // then a tap on the table starts the introductions.
    if (state.lobby) {
      if (!lobbyReady()) return;
      closeLobby(true);
    }

    var token = {
      current: seatIndex,
      remaining: TABLE_RING.length,
      timers: [],
      crowds: shuffledCrowdSounds(),
      crowdIndex: 0
    };
    entranceSequence = token;
    syncEntranceStage();
    sendLightCue('entrance_start');

    playEntranceLayer('sound/drumroll.wav', false, null);
    playEntranceLayer('sound/Announcer/Base/Intro.mp3', false, null, undefined, undefined, undefined, 'announcer');
    scheduleEntranceStep(token, function () {
      revealEntrancePlayer(token, seatIndex);
    }, ENTRANCE_INTRO_MS);
  }

  function scheduleEntranceStep(token, step, delay) {
    var timer = window.setTimeout(function () {
      var index = token.timers.indexOf(timer);
      if (index !== -1) token.timers.splice(index, 1);
      if (entranceSequence === token) step();
    }, delay);
    token.timers.push(timer);
  }

  function clockwiseSeat(seatIndex) {
    var position = TABLE_RING.indexOf(seatIndex);
    return TABLE_RING[(position + 1) % TABLE_RING.length];
  }

  function revealEntrancePlayer(token, seatIndex) {
    if (entranceSequence !== token) return;

    var view = seatViews[seatIndex];
    token.current = seatIndex;
    token.remaining--;
    state.entranceRevealed[seatIndex] = true;
    saveState();
    view.entrance.disabled = true;
    view.el.classList.add('is-entrance-revealing');
    playSound('thud', undefined, 0, 'sequences');
    // The room dips while the plaque drops, and this player's own lighting
    // takes it as the plaque lands.
    sendLightCue('entrance_player', { seat: seatIndex, reveal_in: ENTRANCE_DROP_MS / 1000 });

    window.clearTimeout(view.entranceTimer);
    view.entranceTimer = window.setTimeout(function () {
      if (entranceSequence !== token) return;
      view.el.classList.remove('is-entrance-covered', 'is-entrance-revealing');
      view.entrance.setAttribute('aria-hidden', 'true');
      syncEntranceStage();

      function startCrowdReaction(announcementLeft) {
        if (entranceSequence !== token) return;
        var crowd = token.crowds[token.crowdIndex++] || '';
        var lastPlayer = token.remaining === 0;
        var nextSeat = clockwiseSeat(seatIndex);

        playCrowdSound(crowd, lastPlayer ? null : function () {
          if (entranceSequence !== token) return;
          revealEntrancePlayer(token, nextSeat);
        }, function () {
          if (entranceSequence !== token) return;
          if (lastPlayer) {
            stopEntranceLayers();
            sendLightCue('entrance_fight');
            playBaseAnnouncer('Fight.mp3', function () {
              if (entranceSequence !== token) return;
              entranceSequence = null;
              syncEntranceStage();
              pickRandomFirstPlayer();
            });
          }
        }, announcementLeft);
      }

      var card = showBoardReveal(seatIndex, null);
      playAnnouncer(seatIndex, function () {
        if (entranceSequence === token) card.release();
      }, ENTRANCE_CROWD_LEAD_MS / 1000, startCrowdReaction);
    }, ENTRANCE_DROP_MS);
  }

  /* A framed title card that sweeps in, holds for at least BOARD_REVEAL_MS
     and until the returned handle's release() (the end of the player's
     announcement), then sweeps out. The top copy is rotated by CSS, so the
     shared left-to-right animation reads correctly from both table sides. */
  function showBoardReveal(seatIndex, done) {
    var overlay = document.getElementById('board-reveal');
    var seat = state.seats[seatIndex];
    var handle = { release: function () {} };
    if (!overlay || !seat.image) {
      if (done) done();
      return handle;
    }

    window.clearTimeout(boardRevealTimer);
    // A newer card owns the overlay: an older card's late release is ignored.
    var showing = ++boardRevealShown;
    var released = false;
    var minimumHeld = false;
    var leaving = false;
    function leave() {
      if (showing !== boardRevealShown) return;
      if (leaving || !released || !minimumHeld) return;
      leaving = true;
      overlay.classList.add('is-leaving');
      boardRevealTimer = window.setTimeout(function () {
        overlay.classList.remove('is-active', 'is-leaving');
        boardRevealTimer = window.setTimeout(function () {
          overlay.hidden = true;
          boardRevealTimer = null;
          if (done) done();
        }, 160);
      }, BOARD_REVEAL_EXIT_MS);
    }
    handle.release = function () {
      released = true;
      leave();
    };
    var image = 'url("' + seat.image + '")';
    var playerWindow = seatViews[seatIndex].el.getBoundingClientRect();
    overlay.style.setProperty('--board-reveal-accent', seatColor(seatIndex));
    overlay.style.setProperty('--board-reveal-aspect', playerWindow.width + ' / ' + playerWindow.height);
    overlay.style.setProperty('--board-reveal-brightness', displayBrightness[seatIndex].background / 100);
    overlay.querySelectorAll('.board-reveal__art').forEach(function (art) {
      art.style.backgroundImage = image;
      art.style.backgroundPosition = seat.imageFocus || '';
    });
    overlay.querySelectorAll('.board-reveal__name').forEach(function (name) {
      name.textContent = seat.name;
    });
    overlay.classList.toggle('is-proxy', isProxyPlayer(seat));
    overlay.hidden = false;
    overlay.classList.remove('is-active', 'is-leaving');
    void overlay.offsetWidth;
    overlay.classList.add('is-active');

    boardRevealTimer = window.setTimeout(function () {
      boardRevealTimer = null;
      minimumHeld = true;
      leave();
    }, Math.max(0, BOARD_REVEAL_MS - BOARD_REVEAL_EXIT_MS));
    return handle;
  }

  function cancelEntranceSequence() {
    var token = entranceSequence;
    entranceSequence = null;
    entranceSkip = null;
    if (token) token.timers.forEach(function (timer) { window.clearTimeout(timer); });
    // A show cut short puts the current player's lighting back.
    if (token) sendLightCue('release', { group: 'show', restore: true });
    seatViews.forEach(function (view) {
      window.clearTimeout(view.entranceTimer);
      view.entranceTimer = null;
      view.el.classList.remove('is-entrance-revealing');
    });
    stopEntranceLayers();
    stopAnnouncer();
    window.clearTimeout(boardRevealTimer);
    boardRevealTimer = null;
    boardRevealShown++;

    var overlay = document.getElementById('board-reveal');
    if (overlay) {
      overlay.classList.remove('is-active', 'is-leaving');
      overlay.hidden = true;
    }
    syncEntranceStage();
  }

  /* While covers are up or the introductions run, the hub steps aside and the
     skip button takes the middle of the table. */
  function syncEntranceStage() {
    var hasCovers = state.entranceMode && state.entranceRevealed.some(function (revealed) {
      return !revealed;
    });
    var showing = hasCovers || (state.entranceMode && !!entranceSequence);
    document.body.classList.toggle('is-entrance-active', showing);
    var skip = document.getElementById('entrance-skip');
    if (skip) skip.hidden = !showing;
  }

  function setQuietMode(enabled) {
    state.quietMode = !!enabled;
    // The covers are an announced moment too.
    if (quietMode() && state.entranceMode) setEntranceMode(false);
    applyQuietMode();
    render();
    renderHub();
    saveState();
  }

  /* The stylesheet's half: every animation and transition stopped. */
  function applyQuietMode() {
    document.documentElement.classList.toggle('is-quiet', quietMode());
  }

  function setEntranceMode(enabled) {
    if (quietMode()) enabled = false;
    if (!enabled) closeLobby(true);
    cancelEntranceSequence();
    state.entranceMode = !!enabled;
    if (enabled) {
      state.entranceRevealed = state.entranceRevealed.map(function () { return false; });
      // Nobody is playing while the players are being announced: the clock
      // waits for the first player to be picked once the last one is in.
      waitForGameStart();
    }
    seatViews.forEach(function (view) {
      window.clearTimeout(view.entranceTimer);
      view.el.classList.remove('is-entrance-revealing');
    });
    closeTrays();
    render();
    saveState();
  }

  /* --- New game: players take their seats on the table screen (local table only) ---
     Every seat is cleared and covered with barren.png. A tap on a cover opens
     that seat's picker (openSeatPicker, below): who is playing and with what
     deck (/join/<seat>, see web.py). The server dresses the seat and this
     page, polling, swaps the cover for the player's name plaque. Once every
     seat is claimed, a tap on any plaque runs the usual entrance. The hosted
     tracker keeps its own seat picker and never shows any of this. */
  var LOBBY_POLL_MS = 1000;
  var lobbySeats = [false, false, false, false];
  var lobbyRevision = null;
  var lobbyTimer = null;

  function lobbyReady() {
    return lobbySeats.every(Boolean);
  }

  function syncLobbyStage() {
    document.body.classList.toggle('is-lobby-ready', !!state.lobby && lobbyReady());
    scheduleRemoteSnapshot();
  }

  function startNewGame() {
    // The seat keys are about to change.
    closeSeatPicker();
    resetGame();
    lobbySeats = [false, false, false, false];
    lobbyRevision = null;
    state.lobby = true;
    state.lobbyGame = '';
    setEntranceMode(true);
    syncLobbyStage();
    postJSON('/api/lobby/start', {}, function (result) {
      if (!state.lobby) return;
      if (!result || !result.ok) {
        closeLobby(false);
        gameAlert('Could not start a new game\n\n' + ((result && result.message) || 'The table server did not answer.'));
        return;
      }
      state.lobbyGame = String(result.lobby.revision);
      // What the last game left on the seats goes; the server, which has just
      // cleared them too, sends the default names and empty decks.
      state.seats.forEach(function (seat, index) {
        seat.name = SEAT_DEFAULTS[index].name;
        seat.deck = '';
        seat.image = null;
        seat.imageFocus = '';
        seat.imageZoom = 1;
        seat.commanderImage = null;
        seat.secondCommander.commanderImage = null;
        seat.commanderNames = ['', ''];
        seat.twoCommanders = false;
      });
      render();
      saveState();
      syncHouseLights();
      startLobbyPolling();
    });
    // Between games the room goes to plain working light.
    enableHouseLights();
  }

  function startLobbyPolling() {
    window.clearTimeout(lobbyTimer);
    lobbyTimer = null;
    if (STATIC_SITE || !state.lobby) return;
    pollLobby();
  }

  function pollLobby() {
    lobbyTimer = null;
    if (!state.lobby || !window.fetch) return;
    window.fetch('/api/lobby', { cache: 'no-store' }).then(function (response) {
      return response.json();
    }).then(function (lobby) {
      if (!state.lobby || !lobby || !lobby.ok || lobby.revision === lobbyRevision) return null;
      lobbyRevision = lobby.revision;
      if (!lobby.active) {
        closeLobby(false);
        return null;
      }
      var claimed = lobby.seats.map(function (seat) { return seat.claimed === true; });
      // The seat's name, deck and pictures first, so a plaque never shows
      // "Player 2" on its way to the player's name.
      return syncHouseLights().then(function () {
        if (!state.lobby) return;
        lobbySeats = claimed;
        syncLobbyStage();
        render();
      });
    }).catch(function () {
      /* The server is restarting: try again on the next tick. */
    }).then(function () {
      if (state.lobby && !lobbyTimer) lobbyTimer = window.setTimeout(pollLobby, LOBBY_POLL_MS);
    });
  }

  /* A seat's player and deck picker, on the table screen over the seat itself
     and turned to its player: from the seat's New game cover, or the tray's
     "Player & deck" mid-game. It is the seat's join page (/join/<seat>/here,
     see web.py), so the server dresses the seat with the deck's preset,
     lights, sounds and art. It closes once the pick is saved: the page says
     so at once, and during New game the lobby's own check catches it too.
     Every seat has its own, so the whole table can choose at the same time. */
  var seatPickers = [false, false, false, false];

  function openSeatPicker(index) {
    closeSeatPicker(index);
    var view = seatViews[index];
    if (STATIC_SITE || !view || !view.seatPick) return;
    view.seatPick.querySelector('.seat__pick-frame').src = '/join/' + (index + 1) + '/here';
    view.seatPick.hidden = false;
    seatPickers[index] = true;
  }

  /* One seat's picker, or every one when no seat is given. */
  function closeSeatPicker(index) {
    if (index === undefined) {
      seatPickers.forEach(function (open, each) { closeSeatPicker(each); });
      return;
    }
    if (!seatPickers[index]) return;
    var view = seatViews[index];
    seatPickers[index] = false;
    if (!view || !view.seatPick) return;
    view.seatPick.hidden = true;
    view.seatPick.querySelector('.seat__pick-frame').src = 'about:blank';
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== window.location.origin || !event.data || event.data.type !== 'mtg-seat-claimed') return;
    var seatIndex = Number(event.data.seat) - 1;
    if (seatPickers[seatIndex]) closeSeatPicker(seatIndex);
    // Dress the seat now rather than on the lobby's next check; mid-game
    // there is no lobby, so the seat is fetched once.
    if (state.lobby) startLobbyPolling();
    else syncHouseLights();
  });

  /* The screen remote shows only this page, not the browser around it: the
     server crops its picture of the window to the size reported here. */
  var mirrorPageTimer = null;

  function reportPageSize() {
    if (STATIC_SITE) return;
    window.clearTimeout(mirrorPageTimer);
    mirrorPageTimer = window.setTimeout(function () {
      var ratio = window.devicePixelRatio || 1;
      postJSON('/api/mirror/page', {
        width: Math.round(window.innerWidth * ratio),
        height: Math.round(window.innerHeight * ratio)
      });
    }, 300);
  }

  if (!STATIC_SITE) {
    window.addEventListener('resize', reportPageSize);
    document.addEventListener('fullscreenchange', reportPageSize);
    reportPageSize();
  }

  /* --- Remote control: each player's phone drives their own seat ---
     The phone page (/join/<seat>, after the seat is claimed) queues taps on
     the server; this page takes them with a long poll and applies them
     through the same functions as its own buttons, so the sounds, effects,
     statistics and eliminations all follow. After every change it posts a
     snapshot of the game for the phones to show. Nothing is taken while the
     covers are up or the introductions run, nor once the game is over. */
  var REMOTE_RETRY_MS = 2000;
  var REMOTE_SNAPSHOT_MS = 120;
  var remoteAfter = -1;
  var remoteSnapshotTimer = null;
  var remoteSnapshotSent = '';

  function listenRemote() {
    if (STATIC_SITE || !window.fetch) return;
    var answered = false;
    window.fetch('/api/remote/actions?after=' + remoteAfter, { cache: 'no-store' }).then(function (response) {
      return response.json();
    }).then(function (result) {
      if (!result || !result.ok) return;
      answered = true;
      // A restarted server counts from zero again: start over from where it is.
      if (result.last < remoteAfter) {
        remoteAfter = result.last;
        return;
      }
      result.actions.forEach(function (action) {
        try {
          applyRemoteAction(action);
        } catch (error) {
          /* One bad action must not stop the ones after it. */
        }
      });
      remoteAfter = result.last;
    }).catch(function () {
      /* The server is restarting. */
    }).then(function () {
      window.setTimeout(listenRemote, answered ? 0 : REMOTE_RETRY_MS);
    });
  }

  function remoteSeatLocked(index) {
    return state.lobby || !!entranceSequence || !!state.stats.endedAt ||
      (state.entranceMode && !state.entranceRevealed[index]);
  }

  function applyRemoteAction(action) {
    // Closing what the table shows works for any phone, even with the game over.
    if (action.action === 'overlay') {
      applyOverlayAction(action.do);
      return;
    }
    if (action.host) {
      applyHostAction(action);
      return;
    }
    var index = action.seat;
    var seat = state.seats[index];
    if (!seat || remoteSeatLocked(index)) return;
    if (action.action === 'life') {
      if (action.amount) changeLife(index, action.amount);
    } else if (action.action === 'counter') {
      var source = action.source;
      if (action.kind === 'commander') {
        // Another seat's commander, or its partner's (+4) when it has one.
        var from = source % 4;
        if (source < 0 || from === index || (source > 3 && !state.seats[from].twoCommanders)) return;
      } else if (action.kind === 'tax') {
        source = seat.twoCommanders && source === 1 ? 1 : (seat.twoCommanders ? 0 : -1);
      } else {
        source = -1;
      }
      changeCounter(index, action.kind, source, action.amount < 0 ? -1 : 1);
    } else if (action.action === 'emblem_add') {
      addEmblem(index, action.emblem);
    } else if (action.action === 'emblem_remove') {
      removeEmblem(index, action.emblem);
    } else if (action.action === 'end_turn') {
      if (state.currentPlayer === index && isAlive(seat)) advanceTurn(1);
    } else if (action.action === 'commander') {
      var second = action.slot === 1 && seat.twoCommanders;
      var holder = second ? seat.secondCommander : seat;
      if (!!holder.commanderRevealed === !!action.play) return;
      if (holder.commanderImage) {
        animateCommander(index, second);
      } else {
        // No card picture to fly: the card just turns.
        holder.commanderRevealed = !!action.play;
        renderSeat(index);
        saveState();
        if (!action.play) offerTaxRaise(index, second);
      }
    } else if (action.action === 'designation') {
      if (action.key === 'blessing') {
        setDesignation(index, 'blessing');
      } else if (action.key === 'monarch' || action.key === 'initiative') {
        // Anyone can take it; only whoever holds it hands it on or drops it.
        var to = action.to >= 0 && action.to < state.seats.length ? action.to : null;
        if (to !== index && state[action.key] !== index) return;
        setDesignationHolder(action.key, to);
      }
    } else if (action.action === 'out') {
      // Conceded or eliminated from the phone (it asked first), or back in.
      if (action.mode === 'back' ? !seat.out : seat.out) return;
      setOut(index, action.mode);
    } else if (action.action === 'coin') {
      // The table's own toss: one coin (called heads or tails when the table
      // asks for a call), or the two-coin duel.
      openCoinToss(!!action.double);
      if (!action.double && coinToss.calling && (action.call === 'heads' || action.call === 'tails')) {
        armCoinRun(false);
        tossCoin(action.call);
      }
    } else if (action.action === 'tax_answer') {
      // `id` is the queue's own number; the question's is id_asked.
      answerTaxRaise(index, action.id_asked, !!action.raise_tax);
    } else if (action.action === 'death_answer') {
      answerDeathAsk(index, action.id_asked, !!action.out);
    }
  }

  /* A seat's picture as the phone can load it: a path on this server (not
     this page's own localhost address) or Scryfall's. A picture dropped onto
     the table lives only in this browser, so the phone goes without. */
  function remotePicture(picture) {
    var image = picture || '';
    if (!image || image.indexOf('data:') === 0 || image.indexOf('blob:') === 0) return '';
    var origin = window.location.origin + '/';
    return image.indexOf(origin) === 0 ? '/' + image.slice(origin.length) : image;
  }

  /* The table remote (/host): what the hub does, from a phone. It asked
     first for anything that ends or resets a game, so the table does not ask
     again; questions the table asks by itself show on the remote too. */
  function applyHostAction(action) {
    var name = action.action;
    if (name === 'ask_answer') {
      var ask = askQueue[0];
      if (ask && ask.id === action.ask_id) answerAskElsewhere(ask, !!action.yes);
      return;
    }
    if (name === 'turn_next' || name === 'turn_back') {
      if (!state.lobby && !entranceSequence) advanceTurn(name === 'turn_next' ? 1 : -1);
    } else if (name === 'first_player') {
      pickRandomFirstPlayer();
    } else if (name === 'start_entrance') {
      var first = TABLE_RING.filter(function (seat) { return !state.entranceRevealed[seat]; })[0];
      if (state.entranceMode && first !== undefined) revealEntrance(first);
    } else if (name === 'skip_entrance') {
      skipEntrance();
    } else if (name === 'entrance_mode') {
      setEntranceMode(!state.entranceMode);
    } else if (name === 'cover_again') {
      setEntranceMode(true);
    } else if (name === 'new_game') {
      startNewGame();
    } else if (name === 'reset') {
      resetGame();
      enableHouseLights();
    } else if (name === 'draw') {
      declareDraw();
    } else if (name === 'coin') {
      openCoinToss(!!action.double);
      if (!action.double && coinToss.calling && (action.call === 'heads' || action.call === 'tails')) {
        armCoinRun(false);
        tossCoin(action.call);
      }
    } else if (name === 'daytime') {
      setDaytime(action.value);
    } else if (name === 'clock_stop') {
      setClockStopped(!isClockStopped());
    } else if (name === 'clock_reset') {
      resetClockToZero();
    } else if (name === 'turn_timer') {
      setTurnClock(!state.turnClock);
    } else if (name === 'house_lights') {
      toggleHouseLights();
    } else if (name === 'lights_follow') {
      setLightsFollowTurn(!state.lightsFollowTurn);
    } else if (name === 'resend_lights') {
      resendLights();
    } else if (name === 'starting_life') {
      if (START_CHOICES.indexOf(action.value) !== -1) setStartingLife(action.value);
    } else if (name === 'direction') {
      if (action.value === 'cw' || action.value === 'ccw') setDirection(action.value);
    } else if (name === 'stats') {
      if (lastRecap && state.stats.endedAt) showGameRecap(lastRecap.outcome, lastRecap.ranking, null);
      else openStatsDialog();
    }
    scheduleRemoteSnapshot();
  }

  /* What the table is showing that only a tap on it would close: the
     statistics, the coin, the recap and the result form. The phones show a
     bar for it with the same buttons, so nothing a phone opens strands the
     table waiting for someone to walk over. */
  function tableOverlay() {
    var result = document.getElementById('game-result-dialog');
    var stats = document.getElementById('stats-dialog');
    var coin = coinDom();
    if (result && result.open) {
      var status = document.getElementById('game-result-status');
      return {
        kind: 'result',
        title: document.getElementById('game-result-title').textContent,
        status: status ? status.textContent : '',
        canSave: serverAvailable
      };
    }
    if (gameRecap) return { kind: 'recap' };
    if (stats && stats.open) return { kind: 'stats' };
    if (coin && !coin.overlay.hidden && coin.overlay.classList.contains('is-active')) {
      return { kind: 'coin', calling: !!coinToss.calling, landed: !!coinToss.landed, duel: !!coinToss.duel };
    }
    return null;
  }

  function applyOverlayAction(what) {
    var overlay = tableOverlay();
    if (!overlay) return;
    if (overlay.kind === 'stats' && what === 'close') {
      document.getElementById('stats-dialog').close();
    } else if (overlay.kind === 'recap' && what === 'continue') {
      var next = gameRecap.onContinue;
      hideGameRecap();
      if (next) next();
    } else if (overlay.kind === 'result') {
      var form = document.getElementById('game-result-form');
      // As the form's own buttons: Save checks the deck names first.
      if (what === 'save' && overlay.canSave && form.requestSubmit) form.requestSubmit();
      else if (what === 'later') document.getElementById('game-result-dialog').close();
    } else if (overlay.kind === 'coin') {
      if (what === 'close') {
        closeCoinToss();
      } else if ((what === 'heads' || what === 'tails') && coinToss.calling) {
        armCoinRun(false);
        tossCoin(what);
      } else if (what === 'again' && coinToss.landed) {
        // As a tap on the coin: both again in a duel, else the usual next toss.
        if (coinToss.duel) tossCoin(null);
        else if (coinToss.run) tossCoin(coinToss.run.call);
        else if (coinSettings.call) askCoinCall();
        else tossCoin(null);
      }
    }
    scheduleRemoteSnapshot();
  }

  /* Those open and close in many ways (a tap, a timer, the end of a game), so
     the phones hear about it by watching rather than by every one of them. */
  var overlaySent = 'null';
  if (!STATIC_SITE) {
    window.setInterval(function () {
      var now = JSON.stringify(tableOverlay());
      if (now === overlaySent) return;
      overlaySent = now;
      scheduleRemoteSnapshot();
    }, 400);
  }

  function setDesignationHolder(key, to) {
    var previous = state[key];
    if (previous === to) return;
    state[key] = to;
    if (previous !== null) renderSeat(previous);
    if (to !== null) renderSeat(to);
    seatViews.forEach(function (view) { updateTray(view.index); });
    saveState();
  }

  /* --- A commander has died: raise its tax? ---
     Asked on the seat and on its player's phone at once; whichever answers
     first settles it, and the other's question goes. Local table only. */
  var taxAsks = [null, null, null, null];

  function offerTaxRaise(index, second) {
    if (STATIC_SITE) return;
    var seat = state.seats[index];
    second = !!second && seat.twoCommanders;
    var name = seat.commanderNames[second ? 1 : 0] || (second ? 'Commander 2' : 'Your commander');
    taxAsks[index] = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      second: second,
      name: name,
      next: (second ? seat.secondTax : seat.tax) + TAX_STEP
    };
    renderTaxAsk(index);
    scheduleRemoteSnapshot();
  }

  function answerTaxRaise(index, id, raise) {
    var ask = taxAsks[index];
    if (!ask || (id && ask.id !== id)) return;
    taxAsks[index] = null;
    renderTaxAsk(index);
    if (raise) changeCounter(index, 'tax', state.seats[index].twoCommanders ? (ask.second ? 1 : 0) : -1, 1);
    scheduleRemoteSnapshot();
  }

  /* --- Lethal numbers: is this player out? ---
     The table's own window asks, and so does the player's phone; whichever
     answers first settles it and the other's question goes. */
  var deathAsks = [null, null, null, null];

  function offerDeathAsk(index, reason) {
    var ask = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      reason: reason,
      handle: {}
    };
    if (!STATIC_SITE) {
      deathAsks[index] = ask;
      scheduleRemoteSnapshot();
    }
    return ask;
  }

  function settleDeathAsk(index, ask) {
    if (deathAsks[index] !== ask) return;
    deathAsks[index] = null;
    scheduleRemoteSnapshot();
  }

  function answerDeathAsk(index, id, out) {
    var ask = deathAsks[index];
    if (!ask || ask.id !== id || !ask.handle.ask) return;
    answerAskElsewhere(ask.handle.ask, out);
  }

  function clearTaxAsks() {
    taxAsks.forEach(function (_, index) {
      taxAsks[index] = null;
      renderTaxAsk(index);
    });
  }

  function renderTaxAsk(index) {
    var view = seatViews[index];
    if (!view || !view.taxAsk) return;
    var ask = taxAsks[index];
    view.taxAsk.hidden = !ask;
    if (ask) {
      view.taxAsk.querySelector('.seat__ask-text').textContent =
        ask.name + ' died. Raise its commander tax to +' + ask.next + '?';
    }
  }

  /* Called by saveState: the phones hear about a change a moment after it. */
  function scheduleRemoteSnapshot() {
    if (STATIC_SITE || remoteSnapshotTimer) return;
    remoteSnapshotTimer = window.setTimeout(function () {
      remoteSnapshotTimer = null;
      sendRemoteSnapshot(false);
    }, REMOTE_SNAPSHOT_MS);
  }

  function sendRemoteSnapshot(force) {
    if (STATIC_SITE || !window.fetch) return;
    var snapshot = JSON.stringify({
      // The last phone tap this page has taken, so a phone knows which of its
      // own taps the numbers already include.
      applied: remoteAfter,
      current: state.currentPlayer,
      table: {
        lobby: !!state.lobby,
        joined: lobbySeats.filter(Boolean).length,
        lobbyReady: !!state.lobby && lobbyReady(),
        entranceMode: !!state.entranceMode,
        covered: !!state.entranceMode && state.entranceRevealed.some(function (revealed) { return !revealed; }),
        entranceRunning: !!entranceSequence,
        clockStopped: isClockStopped(),
        turnClock: !!state.turnClock,
        daytime: state.daytime || 'none',
        lightsFollow: !!state.lightsFollowTurn,
        houseLights: !!houseLights,
        startingLife: state.startingLife,
        startChoices: START_CHOICES,
        direction: state.direction
      },
      ask: askQueue[0] ? {
        id: askQueue[0].id,
        message: String(askQueue[0].message),
        yes: askQueue[0].notice ? 'OK' : (askQueue[0].options.yes || 'Yes'),
        no: askQueue[0].notice ? '' : (askQueue[0].options.no || 'Cancel'),
        danger: !!askQueue[0].options.danger
      } : null,
      overlay: tableOverlay(),
      monarch: state.monarch,
      initiative: state.initiative,
      started: !state.stats.waiting,
      ended: !!state.stats.endedAt,
      seats: state.seats.map(function (seat, index) {
        return {
          name: seat.name,
          deck: seat.deck || '',
          proxy: isProxyPlayer(seat),
          color: seatColor(index),
          life: seat.life,
          poison: seat.poison,
          energy: seat.energy,
          experience: seat.experience,
          tax: seat.tax,
          secondTax: seat.secondTax,
          twoCommanders: !!seat.twoCommanders,
          commanderNames: seat.commanderNames.slice(),
          commander: seat.commander.slice(),
          emblems: seat.emblems.slice(),
          commanders: [seat].concat(seat.twoCommanders ? [seat.secondCommander] : []).map(function (holder, slot) {
            return {
              name: seat.commanderNames[slot] || (slot ? 'Commander 2' : 'Commander'),
              revealed: !!holder.commanderRevealed,
              // The card and its animation, so the phone's copy looks the same.
              image: remotePicture(holder.commanderImage),
              fx: commanderFxFor(index, slot === 1),
              strength: commanderFxSettings.strength
            };
          }),
          blessing: !!seat.blessing,
          // The seat's wallpaper and its counter chips, as the table shows them.
          banner: remotePicture(seat.image),
          bannerFocus: seat.imageFocus || '',
          brightness: displayBrightness[index] ? displayBrightness[index].background : 100,
          chips: counterModel(index).map(function (row) {
            var progress = lethalProgress(row);
            return {
              icon: row.icon, color: row.color, value: row.value, display: row.display || String(row.value),
              slot: row.slot || 0, max: row.max || 0, lethal: !!row.lethal, title: row.title,
              warn: !!(progress && progress.warn)
            };
          }),
          out: !!seat.out,
          outReason: seat.outReason,
          taxAsk: taxAsks[index] ? { id: taxAsks[index].id, name: taxAsks[index].name, next: taxAsks[index].next } : null,
          deathAsk: deathAsks[index] ? { id: deathAsks[index].id, reason: deathAsks[index].reason } : null,
          alive: isAlive(seat),
          locked: remoteSeatLocked(index)
        };
      })
    });
    if (!force && snapshot === remoteSnapshotSent) return;
    remoteSnapshotSent = snapshot;
    window.fetch('/api/remote/state', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: snapshot
    }).catch(function () {
      // Not delivered: the next change, or the next status tick, sends it again.
      remoteSnapshotSent = '';
    });
  }

  function closeLobby(tellServer) {
    window.clearTimeout(lobbyTimer);
    lobbyTimer = null;
    if (!state.lobby) return;
    state.lobby = false;
    if (tellServer) postJSON('/api/lobby/end', {});
    syncLobbyStage();
    render();
    saveState();
  }

  /* A new game at the same table: life and counters back to the start, the
     clock at 0:00 and stopped until the first player is picked. Seat colours,
     art, sounds — whatever deck preset each seat has on — all stay. */
  function clearStaticSeatAssignments() {
    state.seats.forEach(function (seat, index) {
      var defaults = SEAT_DEFAULTS[index];
      seat.name = defaults.name;
      seat.deck = '';
      seat.pick = null;
      seat.image = null;
      seat.imageFocus = '';
      seat.backgroundBrightness = null;
      seat.commanderImage = null;
      seat.commanderRevealed = false;
      seat.commanderNames = ['', ''];
      seat.twoCommanders = false;
      seat.secondCommander.commanderImage = null;
      seat.secondCommander.commanderRevealed = false;
      seat.imageZoom = 1;
      seat.tablePictures = {
        background_image: '', commander_image: '', second_commander_image: '', preset_load: '',
        background_focus: null, background_zoom: null
      };
    });
    applyStaticPresets();
  }

  function resetGame() {
    clearTaxAsks();
    cancelDeathAnnouncements();
    cancelEntranceSequence();
    cancelDrawSequence();
    state.eliminationOrder = [];
    state.gameResultPrompted = false;
    // Designations and emblems belong to the game that just ended, not to the
    // seats, so a new game starts with the crown on nobody.
    state.monarch = null;
    state.initiative = null;
    state.daytime = null;
    if (state.entranceMode) {
      state.entranceRevealed = state.entranceRevealed.map(function () { return false; });
    }
    cancelWinnerCelebration();
    var resultDialog = document.getElementById('game-result-dialog');
    if (resultDialog && resultDialog.open) resultDialog.close();
    state.seats.forEach(function (seat, index) {
      seat.life = state.startingLife;
      seat.commander = [0, 0, 0, 0, 0, 0, 0, 0];
      seat.secondCommander.commanderRevealed = false;
      seat.poison = 0;
      seat.energy = 0;
      seat.experience = 0;
      seat.tax = 0;
      seat.secondTax = 0;
      seat.out = false;
      seat.outReason = 'out';
      seat.blessing = false;
      seat.emblems = [];
      seat.spared = false;
      seat.commanderRevealed = false;
    });
    // The GitHub Pages tracker is passed between games and devices, so reset
    // its seats as well. The local table intentionally keeps its presets.
    if (STATIC_SITE) clearStaticSeatAssignments();
    statBatches.forEach(function (batch) { if (batch) window.clearTimeout(batch.timer); });
    statBatches = [null, null, null, null];
    // Fresh stats come stopped at 0:00, waiting for the first player.
    state.stats = freshStats();
    state.turnStartedAt = state.stats.startedAt;
    lastRecap = null;
    hideGameRecap();
    closeTrays();
    seatViews.forEach(function (view) {
      view.pending = 0;
      window.clearTimeout(view.pendingTimer);
      view.delta.classList.remove('is-visible', 'is-leaving');
      // A fresh game's counters all dropping to zero is not news.
      view.chipValues = null;
    });
    render();
    saveState();
    if (STATIC_SITE) openSeatSetup(0, true);
  }

  function setStartingLife(life) {
    state.startingLife = life;
    resetGame();
  }

  function setDirection(direction) {
    state.direction = direction;
    render();
    saveState();
  }

  function setLightsFollowTurn(enabled) {
    state.lightsFollowTurn = enabled;
    render();
    saveState();
  }

  /* The hub's Stop clock switch. Starting it again also starts a clock that
     was waiting for the game to begin. */
  function setClockStopped(stopped) {
    if (stopped) pauseClock();
    else resumeClock();
    renderTurnClock();
    refreshLiveStats();
    renderHub();
    saveState();
  }

  function resetClockToZero() {
    resetClock();
    renderTurnClock();
    refreshLiveStats();
    renderHub();
    saveState();
  }

  function setTurnClock(enabled) {
    state.turnClock = !!enabled;
    render();
    saveState();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      document.documentElement.requestFullscreen().catch(function () {
        /* Browsers reject this outside a user gesture; nothing to recover. */
      });
    }
  }

  /* --------------------------------------------------------------- render -- */

  /* Every tap in a burst adds to one running "-7" that bumps as it grows, and
     floats off once the burst has been quiet for DELTA_BATCH_MS. */
  function showDelta(view, amount) {
    view.pending += amount;
    var sign = view.pending > 0 ? '+' : '';

    view.delta.textContent = view.pending === 0 ? '' : sign + view.pending;
    view.delta.classList.remove('is-leaving');
    view.delta.classList.toggle('is-visible', view.pending !== 0);
    view.delta.classList.toggle('is-gain', view.pending > 0);
    view.delta.classList.toggle('is-loss', view.pending < 0);
    if (view.pending !== 0) {
      play(view.delta, [
        { scale: '1.32' },
        { scale: '1' }
      ], { duration: 260, easing: 'cubic-bezier(.2, .8, .3, 1.25)' });
    }

    window.clearTimeout(view.pendingTimer);
    view.pendingTimer = window.setTimeout(function () {
      view.pending = 0;
      view.delta.classList.add('is-leaving');
      view.delta.classList.remove('is-visible');
      view.pendingTimer = window.setTimeout(function () {
        view.delta.classList.remove('is-leaving');
      }, DELTA_LEAVE_MS);
    }, DELTA_BATCH_MS);
  }

  function renderCommanderCard(card, seat, index, name, slot) {
    card.style.setProperty('--commander-brightness', displayBrightness[index].commander / 100);
    card.style.setProperty('--commander-image', seat.commanderImage ? 'url("' + seat.commanderImage + '")' : 'none');
    card.style.setProperty('--commander-slot', slot ? '"' + slot + '"' : 'none');
    card.classList.toggle('is-face-up', !!seat.commanderRevealed);
    card.classList.toggle('has-image', !!seat.commanderImage);
    card.setAttribute('aria-label', seat.commanderImage
      ? (seat.commanderRevealed ? 'Activate ' : 'Reveal ') + name + "'s commander"
      : 'Drop an image here to choose ' + name + "'s commander");
    card.title = seat.commanderImage
      ? (seat.commanderRevealed ? 'Activate commander' : 'Reveal commander') + ' — drop an image to replace it'
      : 'Drop an image here to choose the commander';
    if (slot) {
      card.setAttribute('aria-label', card.getAttribute('aria-label') + ' ' + slot);
      card.title += ' (commander ' + slot + ')';
    }
    syncParkedCommanderFx(card, seat, index, slot === 2);
  }

  function renderSeat(index) {
    var seat = state.seats[index];
    var view = seatViews[index];
    var upright = seat.rotation % 180 === 0;
    var reason = deathReason(seat);
    var active = state.currentPlayer === index;
    var danger = lifeDanger(seat);

    view.number.textContent = String(seat.life);
    view.name.textContent = seat.name;
    view.entranceName.textContent = seat.name;
    view.el.classList.toggle('is-dead', reason !== null);
    view.el.classList.toggle('is-out', !!seat.out);
    view.el.classList.toggle('is-conceded', !!seat.out && seat.outReason === 'conceded');
    view.el.classList.toggle('is-active', active);
    view.el.classList.toggle('is-low', danger === 'low');
    view.el.classList.toggle('is-critical', danger === 'critical');
    if (danger) view.el.style.setProperty('--pulse-duration', lifePulseSeconds(seat).toFixed(2) + 's');
    if (reason) renderStamp(view, seat);
    if (active) renderTurnClock();
    var entranceCovered = state.entranceMode && !state.entranceRevealed[index];
    view.el.classList.toggle('is-entrance-covered', entranceCovered);
    if (!view.el.classList.contains('is-entrance-revealing')) {
      view.entrance.disabled = !entranceCovered;
      view.entrance.setAttribute('aria-hidden', String(!entranceCovered));
    }
    view.entrance.setAttribute('aria-label', 'Reveal ' + seat.name + "'s player panel");
    var lobbyOpen = !STATIC_SITE && state.lobby && !lobbySeats[index];
    view.el.classList.toggle('is-lobby-open', lobbyOpen);
    if (lobbyOpen) {
      view.entrance.setAttribute('aria-label', 'Seat ' + (index + 1) + ': tap to choose player and deck');
      if (view.lobbySeat) view.lobbySeat.textContent = 'Seat ' + (index + 1);
    }
    view.el.style.setProperty('--accent', seatColor(index));
    view.el.style.setProperty('--background-brightness', displayBrightness[index].background / 100);
    paintBackground(view.bgArt, seat);
    view.el.classList.toggle('is-proxy', isProxyPlayer(seat));
    // The player's picture in place of the colour dot. Set only on a change:
    // it can be a long data URL and this runs on every life tap.
    var portrait = seatPortrait(index);
    if (view.avatar && view.avatarSrc !== portrait) {
      view.avatarSrc = portrait;
      view.avatar.style.backgroundImage = portrait ? 'url("' + portrait + '")' : '';
      view.el.classList.toggle('has-portrait', !!portrait);
    }
    renderCommanderCard(view.commander, seat, index,
      seat.commanderNames[0] || seat.name, seat.twoCommanders ? 1 : null);
    view.el.classList.toggle('has-partner', !!seat.twoCommanders);
    if (view.secondCommander) {
      view.secondCommander.hidden = !seat.twoCommanders;
      renderCommanderCard(view.secondCommander, seat.secondCommander, index,
        seat.commanderNames[1] || seat.name, 2);
    }
    renderCounters(index);
    renderMarks(index);
    view.el.dataset.upright = String(upright);
    view.inner.style.setProperty('--rot', seat.rotation + 'deg');
    // A seat going out, or changing colour, changes the compass and who is next.
    renderTurnButton();
  }

  /* The stamp across a player who is out: how they went, when the numbers
     say. Eliminated by hand with the numbers still fine, it just says so. */
  function renderStamp(view, seat) {
    var conceded = seat.out && seat.outReason === 'conceded';
    var why = conceded ? null : lethalReason(seat);
    view.stampTitle.textContent = conceded ? 'Conceded' : 'Eliminated';
    view.stampDetail.textContent = why ? why.charAt(0).toUpperCase() + why.slice(1) : '';
  }

  /* "1:07", or "1:02:09" for a turn that has somehow run past the hour. */
  function formatClock(ms) {
    var total = Math.max(0, Math.floor(ms / 1000));
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor(total / 60) % 60;
    var seconds = String(total % 60).padStart(2, '0');
    return hours
      ? hours + ':' + String(minutes).padStart(2, '0') + ':' + seconds
      : minutes + ':' + seconds;
  }

  /* The active seat's badge counts up from when its turn began. Only that one
     seat's text changes, once a second; an empty clock hides itself. */
  /* The hourglass beside the lightbulb: the same switch as the hub's Stop
     clock, always in reach. */
  function renderClockButton() {
    var button = document.getElementById('quick-clock');
    if (!button) return;
    var ended = !!state.stats.endedAt;
    var waiting = !ended && !!state.stats.waiting;
    var stopped = !ended && !waiting && isClockStopped();
    button.disabled = ended;
    button.classList.toggle('is-stopped', stopped);
    button.classList.toggle('is-waiting', waiting);
    button.setAttribute('aria-pressed', String(stopped || waiting));
    button.title = ended ? 'The game is over: the clock has stopped'
      : waiting ? 'The clock is waiting for the game to start. Tap to start it now'
      : stopped ? 'The clock is stopped. Tap to start it again'
      : 'Stop the clock';
    button.setAttribute('aria-label', button.title);
  }

  function renderTurnClock() {
    renderClockButton();
    var view = seatViews[state.currentPlayer];
    if (!view) return;
    var stopped = isClockStopped();
    view.timer.textContent = state.turnClock
      ? (stopped ? '❚❚ ' : '') + formatClock(clockNow() - state.turnStartedAt) : '';
    view.timer.classList.toggle('is-stopped', stopped);
    view.timer.title = state.stats.waiting ? 'The clock starts when the game does'
      : stopped ? 'Clock stopped' : 'Time on this turn';
  }

  function render() {
    state.seats.forEach(function (_, index) { renderSeat(index); });
    syncEntranceStage();
    renderTurnButton();
    renderHub();
  }

  function renderTurnButton() {
    var hub = document.getElementById('hub');
    var button = document.getElementById('turn-next');
    var glyph = document.getElementById('turn-glyph');
    if (!hub || !button) return;

    // The button, and the comet round it, wear the colour of whoever's turn it
    // is. Set on the hub so the compass inherits it too.
    hub.style.setProperty('--turn-accent', seatColor(state.currentPlayer));
    glyph.innerHTML = state.direction === 'cw' ? '&#8635;' : '&#8634;';
    button.title = 'Next player: ' + state.seats[nextAliveSeat(1)].name;
    renderCompass(glyph);
  }

  /* The ring of seat arcs round the turn button, drawn once. Each arc is
     centred on its seat's direction; the comet is the same arc drawn pointing
     straight up, and is turned into place. */
  function buildCompass() {
    var box = document.getElementById('turn-compass');
    if (!box) return;

    function point(degrees) {
      var radians = degrees * Math.PI / 180;
      return (COMPASS_RADIUS * Math.sin(radians)).toFixed(2) + ' ' +
        (-COMPASS_RADIUS * Math.cos(radians)).toFixed(2);
    }
    function arc(angle) {
      return 'M ' + point(angle - COMPASS_ARC_SPAN) + ' A ' + COMPASS_RADIUS + ' ' + COMPASS_RADIUS +
        ' 0 0 1 ' + point(angle + COMPASS_ARC_SPAN);
    }

    box.innerHTML = '<svg viewBox="-100 -100 200 200" focusable="false">' +
      SEAT_ANGLE.map(function (angle, seat) {
        return '<path class="hub__arc" data-arc="' + seat + '" d="' + arc(angle) + '"/>';
      }).join('') +
      '</svg>' +
      '<div class="hub__comet"><svg viewBox="-100 -100 200 200" focusable="false">' +
      '<path class="hub__comet-arc" d="' + arc(0) + '"/></svg></div>';
  }

  /* Colours the arcs (dim for players who are out, brighter for whoever is
     next) and sends the comet round to the current player: the way play went
     when the turn was passed, the short way for a jump like the first-player
     pick. The glyph spins with it. */
  function renderCompass(glyph) {
    var box = document.getElementById('turn-compass');
    if (!box) return;
    var current = state.currentPlayer;
    var next = nextAliveSeat(1);

    Array.prototype.forEach.call(box.querySelectorAll('.hub__arc'), function (arc) {
      var seat = Number(arc.dataset.arc);
      arc.style.setProperty('--arc', seatColor(seat));
      arc.classList.toggle('is-next', seat === next && seat !== current);
      arc.classList.toggle('is-out', !isAlive(state.seats[seat]));
    });

    var target = SEAT_ANGLE[current];
    if (compass.angle === null) {
      compass.angle = target;
      // No transition for the first placement, only for moves after it.
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () { box.classList.add('is-ready'); });
      });
    } else if (compass.seat !== current) {
      var clockwise = ((target - compass.angle) % 360 + 360) % 360;
      var delta;
      if (compass.motion > 0) delta = clockwise;
      else if (compass.motion < 0) delta = clockwise - 360;
      else delta = clockwise < 180 || (clockwise === 180 && state.direction === 'cw') ? clockwise : clockwise - 360;
      compass.angle += delta;
      play(glyph, [
        { rotate: '0deg' },
        { rotate: (delta > 0 ? 360 : -360) + 'deg' }
      ], { duration: 650, easing: 'cubic-bezier(.45, .05, .2, 1)' });
    }
    compass.seat = current;
    compass.motion = 0;
    box.style.setProperty('--compass-angle', compass.angle + 'deg');
  }

  /* ------------------------------------------------------------------ hub -- */

  function buildHub() {
    var hub = document.getElementById('hub');
    var toggle = document.getElementById('hub-toggle');
    var panel = document.getElementById('hub-panel');

    buildCompass();

    function setHubOpen(open) {
      panel.hidden = !open;
      hub.classList.toggle('is-open', open);
    }

    toggle.addEventListener('click', function (event) {
      event.stopPropagation();
      setHubOpen(panel.hidden);
    });

    /* Tapping the table dismisses whatever is open. A dismissing tap does only
       that: it is swallowed in the capture phase, and the click it would turn
       into is swallowed too, so it never also nudges a control underneath. */
    document.addEventListener('pointerdown', function (event) {
      var dismissed = false;
      if (event.target.closest && event.target.closest('dialog[open]')) return;

      if (!panel.hidden && !panel.contains(event.target) && !toggle.contains(event.target)) {
        setHubOpen(false);
        dismissed = true;
      } else if (anyTrayOpen() && !event.target.closest('.seat__tray, .counter-chip')) {
        closeTrays();
        dismissed = true;
      }

      if (dismissed) {
        event.stopPropagation();
        event.preventDefault();
        swallowNextClick();
      }
    }, true);

    buildPicker(document.getElementById('start-picker'), START_CHOICES, String, setStartingLife);

    buildPicker(
      document.getElementById('direction-picker'),
      DIRECTION_CHOICES.map(function (choice) { return choice.value; }),
      function (value) {
        return DIRECTION_CHOICES.filter(function (choice) { return choice.value === value; })[0].label;
      },
      setDirection
    );

    document.getElementById('turn-next').addEventListener('click', function () {
      advanceTurn(1);
    });
    document.getElementById('day-night-toggle').addEventListener('click', function () {
      setDaytime(state.daytime === 'day' ? 'night' : 'day');
    });
    document.getElementById('quick-resend-lights').addEventListener('click', resendLights);
    document.getElementById('quick-house-lights').addEventListener('click', toggleHouseLights);
    document.getElementById('quick-clock').addEventListener('click', function () {
      if (!state.stats.endedAt) setClockStopped(!isClockStopped());
    });
    document.getElementById('quick-show').addEventListener('click', function () {
      setQuietMode(!state.quietMode);
    });
    document.getElementById('entrance-skip').addEventListener('click', function (event) {
      event.stopPropagation();
      skipEntrance();
    });

    panel.addEventListener('click', function (event) {
      // The switches have their label and track as children, so the tap can
      // land on either: look for the control that owns it.
      var control = event.target.closest('[data-action]');
      var action = control ? control.dataset.action : null;
      if (action === 'close') setHubOpen(false);
      if (action === 'fullscreen') toggleFullscreen();
      if (action === 'lights-follow') setLightsFollowTurn(!state.lightsFollowTurn);
      if (action === 'turn-timer') setTurnClock(!state.turnClock);
      if (action === 'clock-stop') setClockStopped(!isClockStopped());
      if (action === 'clock-reset') {
        gameConfirm('Reset the game clock to 0:00?\n\nEvery player’s play time, turn count and turn times go back to zero. Damage, life and the rest are kept.',
          { yes: 'Reset clock' }).then(function (yes) { if (yes) resetClockToZero(); });
      }
      if (action === 'entrance-mode') {
        setEntranceMode(!state.entranceMode);
        setHubOpen(false);
      }
      if (action === 'quiet-mode') setQuietMode(!state.quietMode);
      if (action === 'entrance-reset') {
        setEntranceMode(true);
        setHubOpen(false);
      }
      if (action === 'set-daytime') setDaytime(control.dataset.daytime);
      if (action === 'random-first') {
        setHubOpen(false);
        pickRandomFirstPlayer();
      }
      if (action === 'game-stats') {
        setHubOpen(false);
        // After a game, the recap again; during one, the live table.
        if (lastRecap && state.stats.endedAt) showGameRecap(lastRecap.outcome, lastRecap.ranking, null);
        else openStatsDialog();
      }
      if (action === 'declare-draw') {
        setHubOpen(false);
        declareDraw();
      }
      if (action === 'outbox-retry' && window.MtgGameInbox) {
        control.disabled = true;
        control.textContent = 'Sending…';
        window.MtgGameInbox.retry().then(function (result) {
          control.textContent = result.left ? 'Still unsent — try again' : 'All sent';
        }).finally(function () {
          control.disabled = false;
          window.setTimeout(renderOutbox, 2500);
        });
      }
      if (action === 'seat-setup') {
        setHubOpen(false);
        openSeatSetup(state.currentPlayer);
      }
      if (action === 'outbox-download' && window.MtgGameInbox) {
        window.MtgGameInbox.pending().forEach(function (submission, index) {
          // Browsers drop a burst of downloads; space them out.
          window.setTimeout(function () { window.MtgGameInbox.download(submission); }, index * 400);
        });
      }
      if (action === 'house-lights') toggleHouseLights();
      if (action === 'resend-lights') resendLights();
      if (action === 'shutdown') {
        gameConfirm('Turn off the local table server?\n\nEvery page — this one, the lights, and the leaderboard — will go offline until you start it again on the PC.',
          { yes: 'Turn off', danger: true }).then(function (yes) { if (yes) shutdownServer(); });
      }
      if (action === 'restart-server') {
        gameConfirm('Restart the local table server?\n\nEvery page goes offline for a few seconds while it turns off and back on. This game is saved first.',
          { yes: 'Restart' }).then(function (yes) { if (yes) restartServer(); });
      }
      if (action === 'new-game' && !STATIC_SITE) {
        gameConfirm('Start a new game?\n\nEvery seat is cleared. Each player taps their seat to say who they are and pick their deck. When everyone is in, tap the table to start the introductions.',
          { yes: 'New game', danger: true }).then(function (yes) {
          if (!yes) return;
          setHubOpen(false);
          startNewGame();
        });
      }
      if (action === 'reset') {
        gameConfirm('Reset the game?\n\nAll life totals go back to ' + state.startingLife + ', the clock to 0:00' +
          (STATIC_SITE
            ? '. Players and decks will be cleared so you can choose everyone again.'
            : ', and the house lights come on. Each seat keeps its player and deck.'),
          { yes: 'Reset game', danger: true }).then(function (yes) {
          if (!yes) return;
          resetGame();
          // Between games the room goes to plain working light; the server says
          // which way it went, so the button stays honest.
          enableHouseLights();
        });
      }
    });

    var statsDialog = document.getElementById('stats-dialog');
    if (statsDialog) {
      document.getElementById('stats-close').addEventListener('click', function () { statsDialog.close(); });
      // A tap on the dimmed table around it closes it too.
      statsDialog.addEventListener('click', function (event) {
        if (event.target === statsDialog) statsDialog.close();
      });
    }

    document.getElementById('coin-flip').addEventListener('click', function () { openCoinToss(false); });
    document.getElementById('coin-flip-two').addEventListener('click', function () { openCoinToss(true); });
    document.getElementById('coin-toss').addEventListener('click', tapCoinToss);

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (!panel.hidden) setHubOpen(false);
      else closeTrays();
    });
  }

  function buildPicker(container, choices, label, onPick) {
    choices.forEach(function (value) {
      var button = document.createElement('button');
      button.className = 'hub__step';
      button.type = 'button';
      button.dataset.value = String(value);
      button.textContent = label(value);
      button.addEventListener('click', function () { onPick(value); });
      container.appendChild(button);
    });
  }

  function setDaytime(value) {
    state.daytime = value === 'day' || value === 'night' ? value : null;
    renderHub();
    saveState();
  }

  /* Games that have not reached the Drive inbox yet: a row in the hub and a
     dot on its button, until the inbox has them all. */
  var unsentGames = 0;

  function renderOutbox() {
    var row = document.getElementById('outbox-row');
    var retry = document.getElementById('outbox-retry');
    var toggle = document.getElementById('hub-toggle');
    if (row) row.hidden = unsentGames === 0;
    if (retry && !retry.disabled) {
      retry.textContent = 'Send ' + unsentGames + ' unsent game' + (unsentGames === 1 ? '' : 's');
    }
    if (toggle) toggle.classList.toggle('has-unsent', unsentGames > 0);
  }

  function bindOutbox() {
    if (!window.MtgGameInbox) return;
    window.MtgGameInbox.onChange(function (count) {
      unsentGames = count;
      renderOutbox();
    });
  }

  function renderHub() {
    var daytimePicker = document.getElementById('daytime-picker');
    var quickDaytime = document.getElementById('day-night-toggle');
    var atmosphere = document.getElementById('daytime-atmosphere');
    if (daytimePicker) {
      Array.prototype.forEach.call(daytimePicker.querySelectorAll('[data-daytime]'), function (button) {
        button.classList.toggle('is-active', button.dataset.daytime === (state.daytime || 'none'));
        button.setAttribute('aria-checked', String(button.dataset.daytime === (state.daytime || 'none')));
      });
    }
    if (atmosphere) {
      atmosphere.classList.toggle('is-day', state.daytime === 'day');
      atmosphere.classList.toggle('is-night', state.daytime === 'night');
    }
    if (quickDaytime) {
      quickDaytime.hidden = state.daytime === null;
      quickDaytime.textContent = state.daytime === 'day' ? '☾' : '☀';
      quickDaytime.title = state.daytime === 'day' ? 'Switch to Night' : 'Switch to Day';
      quickDaytime.setAttribute('aria-label', quickDaytime.title);
      quickDaytime.classList.toggle('is-day', state.daytime === 'day');
      quickDaytime.classList.toggle('is-night', state.daytime === 'night');
    }

    markActive(document.getElementById('start-picker'), state.startingLife);
    markActive(document.getElementById('direction-picker'), state.direction);

    setSwitch(document.getElementById('lights-follow'), state.lightsFollowTurn);
    setSwitch(document.getElementById('entrance-mode'), state.entranceMode);
    setSwitch(document.getElementById('quiet-mode'), quietMode());
    var showButton = document.getElementById('quick-show');
    if (showButton) {
      showButton.classList.toggle('is-on', !quietMode());
      showButton.setAttribute('aria-pressed', String(!quietMode()));
      showButton.title = quietMode()
        ? 'Quiet mode: only the click, no announcements or effects. Tap to bring the show back'
        : 'The show is on: music, announcements and effects. Tap for quiet mode';
    }
    ['entrance-mode', 'entrance-reset'].forEach(function (id) {
      var button = document.getElementById(id);
      if (button) button.disabled = quietMode();
    });
    setSwitch(document.getElementById('turn-timer'), state.turnClock);
    var clockStop = document.getElementById('clock-stop');
    if (clockStop) {
      var stopped = isClockStopped();
      setSwitch(clockStop, stopped);
      clockStop.disabled = !!state.stats.endedAt;
      // The label says what a tap will do: a waiting clock starts, a stopped
      // one resumes. "Clock waiting" read as a stop button that did nothing.
      clockStop.querySelector('.hub__action-text').textContent =
        state.stats.endedAt ? 'Game over' : state.stats.waiting ? 'Start clock' : stopped ? 'Resume clock' : 'Stop clock';
      clockStop.title = state.stats.waiting
        ? 'The clock starts when the first player is picked, the turn passes, or a life total changes. Switch off to start it now.'
        : 'Stop every game timer — the turn badge, turn times and game time — until you switch it off again';
    }

    var draw = document.getElementById('declare-draw');
    if (draw) {
      draw.textContent = drawSequence ? 'Cancel draw call' : 'Declare draw';
      draw.classList.toggle('is-active', !!drawSequence);
      draw.setAttribute('aria-pressed', String(!!drawSequence));
    }

    renderClockButton();

    setSwitch(document.getElementById('house-lights'), houseLights);
    var quickHouse = document.getElementById('quick-house-lights');
    if (quickHouse) {
      quickHouse.classList.toggle('is-active', houseLights);
      quickHouse.setAttribute('aria-pressed', String(houseLights));
      quickHouse.title = houseLights ? 'Turn house lights off' : 'Turn house lights on';
      quickHouse.setAttribute('aria-label', quickHouse.title);
    }
  }

  /* An on/off setting in the hub: the switch track shows the state, and
     aria-pressed says it. */
  function setSwitch(button, on) {
    if (!button) return;
    button.classList.toggle('is-active', !!on);
    button.setAttribute('aria-pressed', String(!!on));
  }

  /* Pickers carry numbers (step, starting life) and strings (turn direction),
     and dataset values are always strings, so compare as strings. */
  function markActive(container, value) {
    Array.prototype.forEach.call(container.children, function (button) {
      button.classList.toggle('is-active', button.dataset.value === String(value));
    });
  }

  /* ------------------------------------------------------------- keyboard -- */

  /* Operator shortcuts: one column of keys per seat, gain above loss. */
  var KEY_MAP = {
    q: [0,  1], a: [0, -1],
    w: [1,  1], s: [1, -1],
    e: [2,  1], d: [2, -1],
    r: [3,  1], f: [3, -1]
  };

  /* Any field that swallows text — seat names, and the lights page's inputs —
     must keep its keystrokes instead of nudging a life total. */
  function isTypingTarget(el) {
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }

  function bindKeyboard() {
    document.addEventListener('keydown', function (event) {
      if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.body.classList.contains('is-entrance-active')) return;
      // A window over the table (stats, the result, a crop) owns the keys.
      if (document.querySelector('dialog[open]') || isRecapShowing()) return;

      if (event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        advanceTurn(1);
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        advanceTurn(-1);
        return;
      }

      var binding = KEY_MAP[event.key.toLowerCase()];
      if (binding) {
        event.preventDefault();
        changeLife(binding[0], binding[1],
          binding[1] < 0 ? { damage: true, dealer: state.currentPlayer } : null);
      }
    });
  }

  /* ------------------------------------------------------------------ init -- */

  buildSounds();
  buildSeats();
  // A system dialog, app switch, or screen lock can prevent pointerup from
  // reaching the captured button. Never let a life hold survive lost focus.
  window.addEventListener('blur', stopAllLifeHolds);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopAllLifeHolds();
  });
  buildHub();
  bindImageCropDialog();
  bindGameResultDialog();
  bindAskDialog();
  bindSeatSetup();
  bindOutbox();
  bindGameRecap();
  bindKeyboard();
  render();

  // Tell the server who is up and what the seats are called, so the lights page
  // shows the right names and highlight. Lights are left alone on a reload.
  if (STATIC_SITE) {
    document.documentElement.classList.add('is-static');
    Array.prototype.forEach.call(document.querySelectorAll('[data-static-href]'), function (link) {
      link.setAttribute('href', link.dataset.staticHref);
    });
    applyQuietMode();
    loadCatalog();
    loadDevicePictures().then(function () {
      render();
      if (setup) renderSetup();
    });
  } else {
    pushPlayerNames();
    postJSON('/api/turn', { player: state.currentPlayer, apply_lights: false });
    syncHouseLights();
    window.setInterval(syncHouseLights, 5000);
    pollSoundTest();
    window.setInterval(pollSoundTest, SOUND_TEST_POLL_MS);
    syncLobbyStage();
    startLobbyPolling();
    listenRemote();
    sendRemoteSnapshot(true);
    // A server restarted mid-game has no snapshot until something changes.
    window.setInterval(function () { sendRemoteSnapshot(true); }, 15000);
  }
  window.setInterval(renderTurnClock, 1000);
  window.setInterval(refreshLiveStats, 1000);
})();
