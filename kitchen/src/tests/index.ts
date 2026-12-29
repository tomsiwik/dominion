import type { Test } from "../main/harness.ts";
import { app } from "./app.ts";
import { distribution } from "./distribution.ts";
import { menus } from "./menus.ts";
import { system } from "./system.ts";
import { windows } from "./windows.ts";

export const tests: Test[] = [...app, ...distribution, ...menus, ...system, ...windows];
