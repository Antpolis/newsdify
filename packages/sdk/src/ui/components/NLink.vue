<script setup lang="ts">
import { computed, inject } from "vue";
import { N_UI_CONTEXT } from "../types";
import { SanitizeUrl } from "../utils";

defineOptions({ name: "NLink" });

const RESERVED_PREFIXES = ["/api", "/admin", "/uploads", "/themes"];

const props = withDefaults(
  defineProps<{
    to: string;
    external?: boolean;
    locale?: string | false;
    target?: "_self" | "_blank";
  }>(),
  {
    external: false,
    locale: undefined,
    target: undefined
  }
);

const uiContext = inject(N_UI_CONTEXT, undefined);

function IsReservedPath(path: string): boolean {
  return RESERVED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
}

function HasLocalePrefix(path: string, knownLocales: string[]): boolean {
  if (!path.startsWith("/")) return false;
  const trimmed = path.slice(1);
  const slashIdx = trimmed.indexOf("/");
  const leading = slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx);
  return leading.length > 0 && knownLocales.includes(leading);
}

function ApplyLocalePrefix(rawTo: string): string {
  if (props.locale === false || props.external) {
    return rawTo;
  }
  if (!rawTo || rawTo.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(rawTo) || rawTo.startsWith("//")) {
    return rawTo;
  }
  const normalized = rawTo.startsWith("/") ? rawTo : `/${rawTo}`;
  if (IsReservedPath(normalized)) {
    return normalized;
  }

  const knownLocales = Array.isArray(uiContext?.locales)
    ? uiContext.locales.map((item) => item.code)
    : [];

  if (typeof props.locale === "string" && props.locale.length > 0) {
    const target = props.locale;
    if (HasLocalePrefix(normalized, knownLocales.length > 0 ? knownLocales : [target])) {
      return normalized;
    }
    return normalized === "/" ? `/${target}/` : `/${target}${normalized}`;
  }

  const activeLocale = uiContext?.locale;
  if (!activeLocale) {
    return normalized;
  }

  const requestUrl = uiContext?.requestUrl ?? "";
  const isRequestPrefixed =
    requestUrl === `/${activeLocale}` || requestUrl.startsWith(`/${activeLocale}/`);
  if (!isRequestPrefixed) {
    return normalized;
  }

  if (HasLocalePrefix(normalized, knownLocales.length > 0 ? knownLocales : [activeLocale])) {
    return normalized;
  }
  return normalized === "/" ? `/${activeLocale}/` : `/${activeLocale}${normalized}`;
}

const safeHref = computed(() => SanitizeUrl(ApplyLocalePrefix(props.to)));
const isExternal = computed(
  () => props.external || /^https?:\/\//i.test(safeHref.value)
);
const resolvedTarget = computed(() => {
  if (props.target === "_blank" || isExternal.value) {
    return "_blank";
  }
  if (props.target === "_self") {
    return "_self";
  }
  return undefined;
});
const resolvedRel = computed(() =>
  resolvedTarget.value === "_blank" ? "noopener noreferrer" : undefined
);
</script>

<template>
  <a
    :href="safeHref"
    :target="resolvedTarget"
    :rel="resolvedRel"
    class="n-link"
  >
    <slot />
  </a>
</template>
