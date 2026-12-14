/** Test stand-in for next/headers. Tests set the "current request" with `setRequest`. */
type Req = { host: string; cookies: Record<string, string>; headers: Record<string, string> };
const g = globalThis as unknown as { __req?: Req };

export function setRequest(r: Partial<Req> & { host?: string }) {
  g.__req = { host: r.host ?? "localhost", cookies: r.cookies ?? {}, headers: r.headers ?? {} };
}
const req = (): Req => g.__req ?? { host: "localhost", cookies: {}, headers: {} };

export async function headers() {
  const r = req();
  return new Headers({ host: r.host, ...r.headers });
}
export async function cookies() {
  const r = req();
  return {
    get: (name: string) => (r.cookies[name] === undefined ? undefined : { name, value: r.cookies[name] }),
    set: (name: string, value: string) => void (r.cookies[name] = value),
    delete: (name: string) => void delete r.cookies[name],
  };
}
