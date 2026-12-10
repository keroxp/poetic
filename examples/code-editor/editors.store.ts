// 分割エディタのストア:フォリオが提供し、エディタの一覧・ステータスバー・アウトライン・書式バーが defineStore で読む。型と名前だけ。
import { createStore } from "poetic";
import type { CommandName, EditorsState, Stats } from "./editors.model.ts";

export interface EditorsActions {
  focus(id: string): void;
  report(change: { id: string; stats: Stats }): void;
  commit(change: { id: string; text: string }): void;
  revert(id: string): void;
  replace(change: { id: string; text: string }): void;
  toggleReadOnly(): void;
  run(command: { name: CommandName }): void;
  jump(line: number): void;
  split(): void;
  close(id: string): void;
  moveLeft(id: string): void;
  toggleScratch(): void;
}

export const editorsStore = createStore<EditorsState, EditorsActions>("editors");
