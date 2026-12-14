/* Joins the announcer's split clips ("BORGO!" and "with LUMRA!") into one
   recording, and measures recordings. Shared by the life tracker, which plays
   the result, and the lights page, which tests it.

   The arena echo of these voices never falls silent between words. So "with"
   comes in as the name's last syllable drops away, over an echo left to ring
   out beneath it, and at the name's loudness. */
(function () {
  'use strict';

  var JOIN_BLOCK_SECONDS = 0.01;
  /* The name counts as said once it is this far (20 dB) below its peak. */
  var JOIN_NAME_END_SHARE = 0.1;
  /* Kept ahead of each clip's first sound, for a soft first consonant. */
  var JOIN_PREROLL_SECONDS = 0.03;
  /* Enough to not click where a clip was cut mid-sound. */
  var JOIN_FADE_IN_SECONDS = 0.01;
  var JOIN_FADE_OUT_SECONDS = 0.04;
  /* The deck clip is brought to the name's loudness by at most this much. */
  var JOIN_MAX_GAIN = 2;

  /* The decoded recording; rejects when it cannot be fetched or decoded. */
  function decodeClip(url) {
    var Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Offline || !window.fetch) return Promise.reject(new Error('unsupported'));
    return window.fetch(url).then(function (response) {
      if (!response.ok) throw new Error('missing');
      return response.arrayBuffer();
    }).then(function (data) {
      // An offline context decodes without the gesture a live one waits for.
      return new Promise(function (resolve, reject) {
        var decoding = new Offline(1, 1, 44100).decodeAudioData(data, resolve, reject);
        if (decoding && decoding.then) decoding.then(resolve, reject);
      });
    });
  }

  function measureClip(buffer, blockSeconds) {
    var size = Math.max(1, Math.round(buffer.sampleRate * blockSeconds));
    var channels = [];
    for (var c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    var count = Math.ceil(buffer.length / size);
    var blocks = new Float32Array(count);
    var peak = 0;
    for (var b = 0; b < count; b++) {
      var from = b * size;
      var to = Math.min(buffer.length, from + size);
      var sum = 0;
      channels.forEach(function (data) {
        for (var i = from; i < to; i++) sum += data[i] * data[i];
      });
      blocks[b] = Math.sqrt(sum / Math.max(1, (to - from) * channels.length));
      if (blocks[b] > peak) peak = blocks[b];
    }
    // Audible means within ~26 dB of the clip's loudest moment, so a breath
    // or a reverb tail after the last word counts as the silence after it.
    var floor = Math.max(0.002, peak * 0.05);
    var first = -1;
    var last = -1;
    for (var k = 0; k < count; k++) {
      if (blocks[k] < floor) continue;
      if (first < 0) first = k;
      last = k;
    }
    return {
      duration: buffer.duration,
      start: first < 0 ? 0 : first * blockSeconds,
      end: last < 0 ? buffer.duration : Math.min(buffer.duration, (last + 1) * blockSeconds),
      blockSeconds: blockSeconds,
      peak: peak,
      floor: floor,
      blocks: blocks
    };
  }

  /* The clip's loudness (RMS of its audible blocks) between two points of its
     own timeline; 0 when nothing in that stretch is audible. */
  function clipLoudness(profile, fromSeconds, toSeconds) {
    var first = Math.max(0, Math.floor(fromSeconds / profile.blockSeconds));
    var last = Math.min(profile.blocks.length, Math.ceil(toSeconds / profile.blockSeconds));
    var sum = 0;
    var counted = 0;
    for (var b = first; b < last; b++) {
      if (profile.blocks[b] < profile.floor) continue;
      sum += profile.blocks[b] * profile.blocks[b];
      counted++;
    }
    return counted ? Math.sqrt(sum / counted) : 0;
  }

  /* Two decoded clips (decodeClip gives both the same sample rate) as one:
     { sampleRate, channels }. `gap` moves the deck later, or earlier when
     negative. */
  function joinClips(name, deck, gap) {
    var rate = name.sampleRate;
    var said = measureClip(name, JOIN_BLOCK_SECONDS);
    var follow = measureClip(deck, JOIN_BLOCK_SECONDS);
    var lastBlock = said.blocks.length - 1;
    while (lastBlock > 0 && said.blocks[lastBlock] < said.peak * JOIN_NAME_END_SHARE) lastBlock--;
    var nameEnd = Math.min(name.duration, (lastBlock + 1) * JOIN_BLOCK_SECONDS);

    var nameFrom = Math.max(0, said.start - JOIN_PREROLL_SECONDS);
    var deckFrom = Math.max(0, follow.start - JOIN_PREROLL_SECONDS);
    // A name cut off with no echo to ring out is crossfaded into the deck.
    var overlap = Math.max(0, JOIN_FADE_OUT_SECONDS - (name.duration - nameEnd));
    var deckAt = Math.max(0, (nameEnd - nameFrom) + gap - (follow.start - deckFrom) - overlap);

    var nameLoudness = clipLoudness(said, said.start, nameEnd);
    var deckLoudness = clipLoudness(follow, follow.start, follow.end);
    var gain = nameLoudness && deckLoudness
      ? Math.max(1 / JOIN_MAX_GAIN, Math.min(JOIN_MAX_GAIN, nameLoudness / deckLoudness)) : 1;

    var deckOffset = Math.round(deckAt * rate);
    var length = Math.max(name.length - Math.round(nameFrom * rate),
      deckOffset + deck.length - Math.round(deckFrom * rate));
    var channels = [];
    var peak = 0;

    function mix(out, buffer, channel, from, offset, level, fadeInSeconds) {
      var data = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
      var first = Math.round(from * rate);
      var count = data.length - first;
      var fadeIn = fadeInSeconds * rate;
      var fadeOut = JOIN_FADE_OUT_SECONDS * rate;
      for (var i = 0; i < count; i++) {
        out[offset + i] += data[first + i] * level * Math.min(1, i / fadeIn, (count - 1 - i) / fadeOut);
      }
    }

    for (var c = 0; c < Math.max(name.numberOfChannels, deck.numberOfChannels); c++) {
      var out = new Float32Array(length);
      mix(out, name, c, nameFrom, 0, 1, JOIN_FADE_IN_SECONDS);
      mix(out, deck, c, deckFrom, deckOffset, gain, Math.max(JOIN_FADE_IN_SECONDS, overlap));
      for (var i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]));
      channels.push(out);
    }
    // Both at once can pass full scale: turned down together, not clipped.
    if (peak > 0.98) {
      channels.forEach(function (data) {
        for (var i = 0; i < length; i++) data[i] *= 0.98 / peak;
      });
    }
    return { sampleRate: rate, channels: channels };
  }

  /* 16-bit WAV, which every browser's <audio> plays. */
  function wavBlob(clip) {
    var count = clip.channels.length;
    var frames = clip.channels[0].length;
    var bytes = frames * count * 2;
    var view = new DataView(new ArrayBuffer(44 + bytes));
    function text(at, value) {
      for (var i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
    }
    text(0, 'RIFF');
    view.setUint32(4, 36 + bytes, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, count, true);
    view.setUint32(24, clip.sampleRate, true);
    view.setUint32(28, clip.sampleRate * count * 2, true);
    view.setUint16(32, count * 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, bytes, true);
    for (var i = 0, at = 44; i < frames; i++) {
      for (var c = 0; c < count; c++, at += 2) {
        view.setInt16(at, Math.max(-1, Math.min(1, clip.channels[c][i])) * 32767, true);
      }
    }
    return new Blob([view.buffer], { type: 'audio/wav' });
  }

  function clipKey(name) {
    return String(name || '').toLowerCase().replace(/^\s*the\s+/, '').replace(/[^a-z0-9]/g, '');
  }

  /* The clip named after a player or a deck, or ''. Case, punctuation and a
     leading "The" are ignored; failing that, the one clip whose name is a
     longer or shorter form of it will do (Danielo.mp3 for Dani). */
  function findClip(files, name) {
    var key = clipKey(name);
    if (!key) return '';
    var keys = files.map(function (file) { return clipKey(file.replace(/\.[^.]+$/, '')); });
    if (keys.indexOf(key) !== -1) return files[keys.indexOf(key)];
    var near = files.filter(function (file, index) {
      return Math.min(key.length, keys[index].length) >= 4 &&
        (key.indexOf(keys[index]) === 0 || keys[index].indexOf(key) === 0);
    });
    return near.length === 1 ? near[0] : '';
  }

  /* The two recordings joined, as a WAV blob. */
  function join(nameUrl, deckUrl, gap) {
    return Promise.all([decodeClip(nameUrl), decodeClip(deckUrl)]).then(function (buffers) {
      return wavBlob(joinClips(buffers[0], buffers[1], gap));
    });
  }

  window.AnnouncerJoin = {
    decodeClip: decodeClip, measureClip: measureClip, clipLoudness: clipLoudness,
    joinClips: joinClips, wavBlob: wavBlob, join: join, findClip: findClip
  };
})();
