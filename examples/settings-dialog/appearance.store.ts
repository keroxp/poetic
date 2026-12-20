import { createContext, createStore } from "poetic";
import { appearanceActions, appearanceInitial } from "./settings.model.ts";

export const appearanceStore = createStore({ initial: appearanceInitial, actions: appearanceActions });
export const appearanceContext = createContext<typeof appearanceStore.actions>("appearance");
