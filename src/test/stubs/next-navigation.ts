/** redirect()/notFound() throw like Next's do, so a test can assert on them. */
export class RedirectError extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`);
  }
}
export function redirect(url: string): never {
  throw new RedirectError(url);
}
export function notFound(): never {
  throw new Error("NEXT_NOT_FOUND");
}
