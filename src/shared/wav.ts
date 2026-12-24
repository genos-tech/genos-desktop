/** The one kind of sound file the app keeps: WAV with plain 16-bit samples. macOS plays it. */
import { MAX_SOUND_SECONDS } from "./sound.js";

const HEADER = 44;

export const encodeWav = (channels: readonly Float32Array[], sampleRate: number): Uint8Array => {
    const count = channels.length;
    const length = channels[0]?.length ?? 0;
    const bytes = new Uint8Array(HEADER + length * count * 2);
    const view = new DataView(bytes.buffer);
    const text = (at: number, value: string) =>
        bytes.set(
            [...value].map((letter) => letter.charCodeAt(0)),
            at
        );

    text(0, "RIFF");
    view.setUint32(4, bytes.length - 8, true);
    text(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // plain samples
    view.setUint16(22, count, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * count * 2, true);
    view.setUint16(32, count * 2, true);
    view.setUint16(34, 16, true);
    text(36, "data");
    view.setUint32(40, length * count * 2, true);
    for (let i = 0; i < length; i++) {
        channels.forEach((samples, channel) => {
            const value = Math.max(-1, Math.min(1, samples[i]!));
            view.setInt16(HEADER + (i * count + channel) * 2, Math.round(value * 32_767), true);
        });
    }
    return bytes;
};

/**
 * True for a file laid out as `encodeWav` (and scripts/make-sounds.mjs) writes it, with sound in
 * it, no longer than allowed. Anything else is not taken.
 */
export const isPlayableWav = (bytes: Uint8Array): boolean => {
    if (bytes.length <= HEADER) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const text = (at: number, length: number) =>
        String.fromCharCode(...bytes.subarray(at, at + length));
    const channels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const data = view.getUint32(40, true);
    return (
        text(0, 4) === "RIFF" &&
        text(8, 8) === "WAVEfmt " &&
        view.getUint32(16, true) === 16 &&
        view.getUint16(20, true) === 1 &&
        (channels === 1 || channels === 2) &&
        sampleRate >= 8000 &&
        sampleRate <= 48_000 &&
        view.getUint16(34, true) === 16 &&
        text(36, 4) === "data" &&
        data > 0 &&
        data === bytes.length - HEADER &&
        data <= MAX_SOUND_SECONDS * sampleRate * channels * 2
    );
};
