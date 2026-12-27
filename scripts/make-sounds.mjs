/**
 * Makes the app's own notification sounds: plain tones, computed here. Nothing is recorded or
 * taken from another product. Run `node scripts/make-sounds.mjs` after a change and commit the
 * files it writes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 44_100;
const PEAK = 0.55;

/** One struck note: a short rise, then it dies away. `glide` bends the pitch while it sounds. */
const note = ({ at = 0, hz, seconds, decay, glide = 1, partials = [[1, 1]] }) => {
    const samples = new Float64Array(Math.round((at + seconds) * RATE));
    const first = Math.round(at * RATE);
    const length = samples.length - first;
    const phases = partials.map(() => 0);
    for (let i = 0; i < length; i++) {
        const t = i / RATE;
        const rise = Math.min(1, t / 0.004);
        // The last 20 ms go to nothing, so the end does not click.
        const fall = Math.min(1, (seconds - t) / 0.02);
        const loudness = rise * fall * Math.exp(-t / decay);
        const bend = glide ** Math.min(1, t / (seconds / 3));
        partials.forEach(([ratio, level], index) => {
            phases[index] += (2 * Math.PI * hz * ratio * bend) / RATE;
            samples[first + i] += Math.sin(phases[index]) * level * loudness;
        });
    }
    return samples;
};

const mix = (...notes) => {
    const out = new Float64Array(Math.max(...notes.map((each) => each.length)));
    for (const each of notes) each.forEach((value, i) => (out[i] += value));
    const loudest = out.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
    return out.map((value) => (value / loudest) * PEAK);
};

/** A WAV file: 16 bit, one channel. */
const wav = (samples) => {
    const file = Buffer.alloc(44 + samples.length * 2);
    file.write("RIFF", 0);
    file.writeUInt32LE(file.length - 8, 4);
    file.write("WAVEfmt ", 8);
    file.writeUInt32LE(16, 16);
    file.writeUInt16LE(1, 20); // PCM
    file.writeUInt16LE(1, 22); // channels
    file.writeUInt32LE(RATE, 24);
    file.writeUInt32LE(RATE * 2, 28);
    file.writeUInt16LE(2, 32);
    file.writeUInt16LE(16, 34);
    file.write("data", 36);
    file.writeUInt32LE(samples.length * 2, 40);
    samples.forEach((value, i) => file.writeInt16LE(Math.round(value * 32_767), 44 + i * 2));
    return file;
};

const bell = [
    [1, 1],
    [2, 0.25],
    [3, 0.08],
];

const SOUNDS = {
    // Two notes going up.
    chime: mix(
        note({ hz: 659.25, seconds: 0.55, decay: 0.16, partials: bell }),
        note({ at: 0.13, hz: 987.77, seconds: 0.6, decay: 0.2, partials: bell })
    ),
    // One short note that falls.
    drop: mix(note({ hz: 1180, seconds: 0.3, decay: 0.09, glide: 0.5 })),
    // Two low, soft taps.
    knock: mix(
        note({ hz: 220, seconds: 0.16, decay: 0.035, glide: 0.8, partials: bell }),
        note({ at: 0.17, hz: 220, seconds: 0.2, decay: 0.045, glide: 0.8, partials: bell })
    ),
};

const folder = join(import.meta.dirname, "..", "assets", "sounds");
mkdirSync(folder, { recursive: true });
for (const [name, samples] of Object.entries(SOUNDS)) {
    writeFileSync(join(folder, `classic-${name}.wav`), wav(samples));
}
