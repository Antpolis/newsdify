import type { ThemeContext, ThemeEventEntry, ThemeFilterEntry } from "@newsdify/sdk";

/**
 * Optional theme entry point (metadata + startup setup + declarative hooks).
 * Loaded once by @newsdify/core (not on every request).
 */
export default {
  id: "default",
  name: "Newsdify Default",
  version: "0.1.0",
  events: [] as ThemeEventEntry[],
  filters: [] as ThemeFilterEntry<string[]>[],
  setup(_ctx: ThemeContext) {
    // Runs once when the theme is loaded.
  }
};
