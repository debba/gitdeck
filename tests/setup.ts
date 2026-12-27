// Node 25+ defines its own `localStorage` and `sessionStorage` globals. Without
// `--localstorage-file` they resolve to undefined, and because they already exist
// the jsdom environment does not replace them. Point them at the jsdom window.
type JsdomGlobal = typeof globalThis & { jsdom?: { window: Window } };

const dom = (globalThis as JsdomGlobal).jsdom;

if (dom) {
  for (const name of ["localStorage", "sessionStorage"] as const) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      enumerable: true,
      get: () => dom.window[name],
    });
  }
}
