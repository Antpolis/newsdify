<script setup lang="ts">
import { computed, inject } from "vue";
import { UseMenu } from "../helpers";
import { N_UI_CONTEXT } from "../types";
import NMenuList from "./NMenuList.vue";

defineOptions({ name: "NMenu" });

const props = defineProps<{
  slug: string;
  ariaLabel?: string;
}>();

const uiContext = inject(N_UI_CONTEXT, undefined);
const menu = UseMenu(props.slug);

const normalizedCurrentPath = computed(() => {
  const rawUrl = uiContext?.requestUrl ?? "/";
  const withoutHash = rawUrl.split("#")[0] ?? "/";
  const withoutQuery = withoutHash.split("?")[0] ?? "/";
  let path = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;

  const activeLocale = uiContext?.locale;
  if (activeLocale) {
    if (path === `/${activeLocale}` || path === `/${activeLocale}/`) {
      path = "/";
    } else if (path.startsWith(`/${activeLocale}/`)) {
      path = path.slice(activeLocale.length + 1);
    }
  }

  if (path.length > 1 && path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path || "/";
});
</script>

<template>
  <nav
    v-if="menu && menu.items.length > 0"
    class="n-menu"
    :aria-label="ariaLabel || menu.name"
  >
    <slot :menu="menu" :items="menu.items">
      <NMenuList
        :items="menu.items"
        :depth="1"
        :current-path="normalizedCurrentPath"
      >
        <template v-if="$slots.item" #item="slotProps">
          <slot name="item" v-bind="slotProps" />
        </template>
      </NMenuList>
    </slot>
  </nav>
</template>
