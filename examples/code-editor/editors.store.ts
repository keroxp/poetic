import { createStore } from "poetic";
import { actions, initial } from "./editors.model.ts";

export const editorsStore = createStore({ initial, actions });
