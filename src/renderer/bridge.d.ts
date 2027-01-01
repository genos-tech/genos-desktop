import type {
    AppSettings,
    CaptureKind,
    CaptureResult,
    CaptureState,
    FindCount,
    MediaAnswer,
    PageTheme,
    ShortcutChange,
    SoundTest,
} from "../shared/protocol.js";
import type { PickedSound, SoundChoice } from "../shared/sound.js";

declare global {
    interface Window {
        genosLocal: {
            screenPictures(): Promise<string[]>;
            answerScreen(screen: number | null): Promise<void>;
            find(text: string): void;
            findStep(forward: boolean): void;
            findClose(): void;
            onFindShown(callback: (theme: PageTheme | null) => void): void;
            onFindCount(callback: (count: FindCount | null) => void): void;
            onFindTheme(callback: (theme: PageTheme | null) => void): void;
            loadCapture(): Promise<CaptureState>;
            keepDraft(kind: CaptureKind, text: string): Promise<void>;
            save(kind: CaptureKind, text: string): Promise<CaptureResult>;
            hide(): void;
            openGenos(): void;
            onShown(callback: (state: CaptureState) => void): void;
            onLate(callback: (result: CaptureResult, kind: CaptureKind) => void): void;
            settings(): Promise<AppSettings>;
            setShortcut(accelerator: string): Promise<ShortcutChange>;
            setRecording(recording: boolean): Promise<void>;
            resetShortcut(): Promise<ShortcutChange>;
            setNotifications(on: boolean): Promise<AppSettings>;
            setMedia(answer: MediaAnswer): Promise<AppSettings>;
            setStartAtLogin(on: boolean): Promise<AppSettings>;
            setSound(choice: SoundChoice): Promise<AppSettings>;
            chooseSound(): Promise<PickedSound>;
            saveSound(bytes: Uint8Array): Promise<AppSettings & { error?: "not-saved" }>;
            soundData(): Promise<Uint8Array | null>;
            testSound(): Promise<SoundTest>;
        };
    }
}
