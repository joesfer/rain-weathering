/** The number a URL parameter holds, or undefined where it is missing or not a finite number. */
export function numberParam(params: URLSearchParams, name: string): number | undefined {
  const value = Number(params.get(name));
  return params.has(name) && Number.isFinite(value) ? value : undefined;
}

/** `value` if it is one of `choices`, else `fallback`. */
export function pick<T extends string>(value: string | null, choices: readonly T[], fallback: T): T {
  return choices.includes(value as T) ? value as T : fallback;
}

/** `options` without the entries that are undefined, so that spreading it keeps defaults. */
export function given<T extends object>(options: { [K in keyof T]: T[K] | undefined }): Partial<T> {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as Partial<T>;
}
