import { createStore } from "poetic";
import { actions, initial } from "./library.model.ts";

export const libraryStore = createStore({ initial, actions });
