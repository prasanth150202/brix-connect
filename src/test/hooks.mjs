// Module resolution hook for tests: swap Next's request-scoped modules for stubs.
// Synchronous (module.registerHooks) so it also applies to CommonJS require() from tsx.
const stubs = {
  "next/headers": new URL("./stubs/next-headers.ts", import.meta.url).href,
  "next/navigation": new URL("./stubs/next-navigation.ts", import.meta.url).href,
  "next/cache": new URL("./stubs/next-cache.ts", import.meta.url).href,
};
export function installStubs(registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
}
