// Loaded before the app on Linux: the app then does what it does on a Mac.
Object.defineProperty(process, "platform", { value: "darwin" });
