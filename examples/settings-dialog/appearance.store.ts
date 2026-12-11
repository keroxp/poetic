import { createStore } from "poetic";
import { appearanceActions, appearanceInitial } from "./settings.model.ts";

export const appearanceStore = createStore({ initial: appearanceInitial, actions: appearanceActions });
