import { join } from "node:path";
import { app } from "electron";

export const fromApp = (...parts: string[]): string => join(app.getAppPath(), ...parts);
