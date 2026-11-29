// iOS normally treats Web Audio as ambient sound, which follows the ringer switch.
export class PlaybackSession {
  request() {
    try {
      const session = navigator.audioSession;
      if (session) {
        session.type = 'playback';
        if (session.type === 'playback') {
          this.session = session;
          return;
        }
      }
    } catch {
      // Some embedded browsers expose the property but reject the category.
    }
    const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!appleMobile) return;

    // Older iOS selects its media channel while an unmuted audio element is playing.
    // This one-second AAC contains only silence. The band still plays through its mixer.
    if (!this.media) {
      this.media = new Audio();
      this.media.loop = true;
      this.media.setAttribute('playsinline', '');
      this.media.src = new URL('./media-session.m4a', import.meta.url).href;
    }
    return this.media.play();
  }

  release() {
    this.media?.pause();
    if (this.session?.type === 'playback') {
      try { this.session.type = 'auto'; } catch { /* The browser owns audio focus. */ }
    }
    this.session = null;
  }
}

// Start a silent frame inside the tap handler. Its end event confirms the graph
// is actually rendering, even on browsers that report "running" with a frozen clock.
export async function startAudioClock(ctx) {
  const frame = ctx.createBufferSource();
  frame.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
  frame.connect(ctx.destination);
  let timer;
  const rendered = new Promise((resolve, reject) => {
    frame.onended = resolve;
    timer = setTimeout(() => reject(new Error('The audio clock did not start.')), 5000);
  });
  try {
    frame.start();
    await Promise.all([ctx.resume(), rendered]);
  } finally {
    clearTimeout(timer);
    frame.onended = null;
    frame.disconnect();
  }
}
