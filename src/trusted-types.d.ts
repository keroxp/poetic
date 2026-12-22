// Trusted Types の最小の型宣言。DOM lib にまだ入っていないので、Island の setTrustedHTML が使う分だけ置く。
// 文字列は TrustedHTML に代入できない(toJSON を持たない)ので、型の上でも通ったものと区別できる。
interface TrustedHTML {
  toString(): string;
  toJSON(): string;
}

interface TrustedTypePolicyOptions {
  createHTML?: (input: string, ...args: unknown[]) => string;
}

interface TrustedTypePolicy {
  readonly name: string;
  createHTML(input: string, ...args: unknown[]): TrustedHTML;
}

interface TrustedTypePolicyFactory {
  createPolicy(name: string, options?: TrustedTypePolicyOptions): TrustedTypePolicy;
}

interface Window {
  readonly trustedTypes?: TrustedTypePolicyFactory;
}
