// One soft bell, made of four sine waves that fade at their own pace, so
// there is no sound file to ship. A browser lets a page make sound only once
// someone has pressed something, so each press on the timer wakes it.

let audio: AudioContext | null = null;

export function wakeSound(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    // No sound here; the words still say the time is up.
  }
}

// Frequency, loudness and seconds to fade.
const PARTIALS = [
  [330, 0.16, 5],
  [662, 0.08, 3.6],
  [995, 0.035, 2.4],
  [1388, 0.016, 1.5],
] as const;

export function chime(): void {
  wakeSound();
  if (!audio) return;
  const at = audio.currentTime + 0.02;
  for (const [frequency, loudness, seconds] of PARTIALS) {
    const wave = audio.createOscillator();
    const volume = audio.createGain();
    wave.frequency.value = frequency;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(loudness, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    wave.connect(volume).connect(audio.destination);
    wave.start(at);
    wave.stop(at + seconds);
  }
}
