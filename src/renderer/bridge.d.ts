import type {
    AppSettings,
    CaptureKind,
    CaptureResult,
    CaptureState,
    ShortcutChange,
} from "../shared/protocol.js";

declare global {
    interface Window {
        genosLocal: {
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
            setStartAtLogin(on: boolean): Promise<AppSettings>;
        };
    }
}
