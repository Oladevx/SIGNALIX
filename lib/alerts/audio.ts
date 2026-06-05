// ─── Web Audio API Alert Synthesizer ──────────────────────────────────────────
// Generates trade signal chimes and manual alert beeps dynamically.
// No static audio asset files required.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Plays a 3-tone chime for signals using sine waves.
 * - BUY: ascending chime (low -> mid -> high)
 * - SELL: descending chime (high -> mid -> low)
 */
export function playSignalChime(type: 'BUY' | 'SELL', volume: number, isMuted: boolean) {
  if (isMuted || volume <= 0) return;

  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    
    // Resume context if suspended due to autoplay policy
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const gainNode = ctx.createGain();
    // Keep volume low and safe
    gainNode.gain.setValueAtTime(volume * 0.1, ctx.currentTime);
    gainNode.connect(ctx.destination);

    const now = ctx.currentTime;
    // Ascending: C4 (261.63Hz) -> E4 (329.63Hz) -> G4 (392.00Hz)
    // Descending: G4 (392.00Hz) -> E4 (329.63Hz) -> C4 (261.63Hz)
    const tones = type === 'BUY' 
      ? [261.63, 329.63, 392.00] 
      : [392.00, 329.63, 261.63];

    const noteDuration = 0.12; // Duration of each note (120ms)
    const noteGap = 0.04;      // Delay between notes (40ms)

    tones.forEach((freq, idx) => {
      const startTime = now + idx * (noteDuration + noteGap);
      const osc = ctx.createOscillator();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime);

      // Smooth envelope to prevent audio clicks
      gainNode.gain.setValueAtTime(0, startTime);
      gainNode.gain.linearRampToValueAtTime(volume * 0.12, startTime + 0.02);
      gainNode.gain.setValueAtTime(volume * 0.12, startTime + noteDuration - 0.02);
      gainNode.gain.linearRampToValueAtTime(0, startTime + noteDuration);

      osc.connect(gainNode);
      osc.start(startTime);
      osc.stop(startTime + noteDuration);
    });

  } catch (err) {
    console.error('[Audio Chime API] Failed to play signal chime:', err);
  }
}

/**
 * Plays a double high-pitched beep for manual price alerts.
 */
export function playAlertChime(volume: number, isMuted: boolean) {
  if (isMuted || volume <= 0) return;

  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(volume * 0.15, ctx.currentTime);
    gainNode.connect(ctx.destination);

    const now = ctx.currentTime;
    // Two short beeps at C5 (523.25Hz)
    const tones = [523.25, 523.25];
    const duration = 0.08;
    const gap = 0.08;

    tones.forEach((freq, idx) => {
      const startTime = now + idx * (duration + gap);
      const osc = ctx.createOscillator();
      
      osc.type = 'triangle'; // Gives a slightly sharper, warning tone
      osc.frequency.setValueAtTime(freq, startTime);

      gainNode.gain.setValueAtTime(0, startTime);
      gainNode.gain.linearRampToValueAtTime(volume * 0.15, startTime + 0.01);
      gainNode.gain.setValueAtTime(volume * 0.15, startTime + duration - 0.01);
      gainNode.gain.linearRampToValueAtTime(0, startTime + duration);

      osc.connect(gainNode);
      osc.start(startTime);
      osc.stop(startTime + duration);
    });

  } catch (err) {
    console.error('[Audio Chime API] Failed to play alert chime:', err);
  }
}
