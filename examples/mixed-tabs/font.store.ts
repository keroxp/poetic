import { createStore } from "poetic";
import { fontSizeActions, fontSizeInitial } from "./tabs.model.ts";

export const fontStore = createStore({ initial: fontSizeInitial, actions: fontSizeActions });
