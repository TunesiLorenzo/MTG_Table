/* Un unico contesto per la base in loop e gli effetti delle singole schede. */
const WrappedAudio = (() => {
  "use strict";
  const Context = window.AudioContext || window.webkitAudioContext;
  const buffers = new Map();
  const channels = {};
  let context, active = false;

  function stop(channel) {
    channel.request++;
    if (channel.source) {
      channel.source.stop();
      channel.source = null;
    }
  }

  async function play(channel, name, loop = false, volume = 0.58) {
    if (!active || !context || !channel.enabled || document.hidden) return;
    if (loop && channel.source) return;
    stop(channel);
    const request = channel.request;
    try {
      if (!buffers.has(name)) {
        const decoded = fetch(name)
          .then(r => r.arrayBuffer()).then(bytes => context.decodeAudioData(bytes));
        buffers.set(name, decoded);
      }
      const buffer = await buffers.get(name);
      // Un cambio di scheda o la disattivazione dell'audio annulla il suono in attesa.
      if (request !== channel.request || document.hidden) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      const gain = context.createGain();
      gain.gain.value = loop ? 0.32 : volume;
      source.connect(gain).connect(context.destination);
      source.start();
      channel.source = source;
    } catch {
      buffers.delete(name);
    }
  }

  // Su telefono va chiamato dal gesto che avvia o fa avanzare la presentazione.
  function unlock() {
    if (!Context || !active) return;
    try {
      context ||= new Context();
      if (context.state !== "running") context.resume().catch(() => {});
      play(channels.music, "wrapped-ancora-una.mp3", true);
    } catch { /* La presentazione funziona anche senza audio. */ }
  }

  for (const id of ["music", "effects"]) {
    const button = document.getElementById(id);
    button.hidden = !Context;
    const channel = channels[id] = { request: 0, enabled: true };
    const storageKey = "wrapped-" + id;
    try { channel.enabled = localStorage.getItem(storageKey) !== "off"; } catch {}
    button.setAttribute("aria-pressed", channel.enabled);
    button.onclick = () => {
      channel.enabled = !channel.enabled;
      button.setAttribute("aria-pressed", channel.enabled);
      try { localStorage.setItem(storageKey, channel.enabled ? "on" : "off"); } catch {}
      if (!channel.enabled) stop(channel);
      else {
        unlock();
        if (id === "effects") play(channel, "wrapped-carta.mp3");
      }
    };
  }
  document.addEventListener("visibilitychange", () => {
    if (!context) return;
    if (document.hidden) {
      stop(channels.effects);
      context.suspend().catch(() => {});
    } else if (active) unlock();
  });
  return {
    start(gesture) { active = true; if (gesture) unlock(); },
    unlock,
    cue(name, deckSound, volume) {
      const level = Number.isFinite(Number(volume)) && Number(volume) > 0 ? Math.min(Number(volume), 100) / 100 : 0.8;
      play(channels.effects, deckSound || "wrapped-" + name + ".mp3", false, deckSound ? level : 0.58);
    },
    close() {
      active = false;
      stop(channels.music);
      stop(channels.effects);
    },
  };
})();
