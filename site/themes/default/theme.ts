import {
  THEME_FILTER_AFTER_HEADER_SCRIPT,
  THEME_FILTER_BEFORE_BODY,
  type ThemeContext,
  type ThemeEventEntry,
  type ThemeFilterEntry
} from "@newsdify/sdk";

// Replace GTM-XXXXXXX with your real Google Tag Manager container ID
const gtmId = "GTM-XXXXXXX";

/**
 * Optional theme entry point (metadata + startup setup + declarative hooks).
 * Loaded once by @newsdify/core (not on every request).
 */
export default {
  id: "default",
  name: "Newsdify Default",
  version: "0.1.0",
  events: [] as ThemeEventEntry[],
  filters: [
    {
      namespace: THEME_FILTER_AFTER_HEADER_SCRIPT,
      value: (html: string[]) => [
        ...html,
        `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${gtmId}');</script>`
      ]
    },
    {
      namespace: THEME_FILTER_BEFORE_BODY,
      value: (html: string[]) => [
        ...html,
        `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${gtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`
      ]
    }
  ] as ThemeFilterEntry<string[]>[],
  setup(_ctx: ThemeContext) {
    // Runs once when the theme is loaded.
  }
};
