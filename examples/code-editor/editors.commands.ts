// アクティブなエディタへのコマンド。型と名前だけ(ストアやチャネルと同じく、契約をファイルに置く)。
// 書式バーとアウトラインが送り、各エディタが受けて、自分がアクティブなときだけ実行する。コマンドは状態に残らない。
import { createCommand } from "poetic";

export const bold = createCommand("bold");
export const heading = createCommand("heading");
export const undoEdit = createCommand("undo-edit");
/** 指定の行へ移る(アウトラインから) */
export const jump = createCommand<number>("jump");
