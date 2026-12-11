import { createStore } from "poetic";
import { actions, initial } from "./sidebar.model.ts";

export const sidebarStore = createStore({ initial: initial, actions: actions });
