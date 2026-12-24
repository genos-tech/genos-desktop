/** Sound in the settings window: playing it, and turning a picked file into one the app keeps. */
import { MAX_SOUND_SECONDS, type SoundRefusal } from "../shared/sound.js";
import { encodeWav } from "../shared/wav.js";

export const REFUSALS: Record<SoundRefusal, string> = {
    "too-large": "Too large: 5 MB at most. Nothing changed.",
    "too-long": `Too long: ${MAX_SOUND_SECONDS} seconds at most. Nothing changed.`,
    "not-audio": "This file cannot be read as sound. Nothing changed.",
    "not-saved": "The sound could not be saved. Nothing changed.",
};

const RATE = 44_100;

export const toSoundFile = async (
    source: Uint8Array
): Promise<{ wav: Uint8Array } | { error: SoundRefusal }> => {
    let audio: AudioBuffer;
    try {
        audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(source.slice().buffer);
    } catch {
        return { error: "not-audio" };
    }
    if (!audio.length) return { error: "not-audio" };
    // Compressed files carry a few milliseconds of padding.
    if (audio.duration > MAX_SOUND_SECONDS + 0.1) return { error: "too-long" };
    const frames = Math.min(audio.length, MAX_SOUND_SECONDS * audio.sampleRate);
    const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, index) =>
        audio.getChannelData(index).subarray(0, frames)
    );
    return { wav: encodeWav(channels, audio.sampleRate) };
};

let playing: AudioContext | null = null;

/** Once; a sound that is still playing stops. */
export const playSound = async (bytes: Uint8Array): Promise<void> => {
    void playing?.close();
    const context = (playing = new AudioContext());
    try {
        const source = context.createBufferSource();
        source.buffer = await context.decodeAudioData(bytes.slice().buffer);
        source.connect(context.destination);
        source.start();
    } catch {
        // Replaced by the next one while it was being read.
    }
};
