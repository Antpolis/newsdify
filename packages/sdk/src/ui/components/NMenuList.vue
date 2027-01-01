<script setup lang="ts">
import type { ResolvedMenuItemDto } from "../types";
import NLink from "./NLink.vue";

defineOptions({ name: "NMenuList" });

const MAX_DEPTH = 5;

const props = defineProps<{
  items: ResolvedMenuItemDto[];
  depth: number;
  currentPath: string;
}>();

function NormalizeInternalPath(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(rawUrl) || rawUrl.startsWith("//")) {
    return "";
  }
  const withoutHash = rawUrl.split("#")[0] ?? "";
  const withoutQuery = withoutHash.split("?")[0] ?? "";
  if (!withoutQuery) {
    return "";
  }
  const withLeadingSlash = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")) {
    return withLeadingSlash.slice(0, -1);
  }
  return withLeadingSlash;
}

function IsItemActive(item: ResolvedMenuItemDto): boolean {
  const normalized = NormalizeInternalPath(item.url);
  return normalized.length > 0 && normalized === props.currentPath;
}

function IsItemActiveAncestor(item: ResolvedMenuItemDto): boolean {
  if (!item.children || item.children.length === 0) {
    return false;
  }
  return item.children.some((child) => IsItemActive(child) || IsItemActiveAncestor(child));
}
</script>

<template>
  <ul class="n-menu__list" :class="`n-menu__list--depth-${depth}`">
    <li
      v-for="item in items"
      :key="item.id"
      :class="[
        'n-menu__item',
        item.cssClass,
        {
          'is-active': IsItemActive(item),
          'is-active-ancestor': IsItemActiveAncestor(item),
          'has-children': item.children && item.children.length > 0
        }
      ]"
    >
      <slot
        name="item"
        :item="item"
        :depth="depth"
        :is-active="IsItemActive(item)"
        :is-active-ancestor="IsItemActiveAncestor(item)"
        :has-children="Boolean(item.children && item.children.length > 0)"
      >
        <NLink
          :to="item.url"
          :target="item.target"
          :aria-current="IsItemActive(item) ? 'page' : undefined"
          class="n-menu__link"
        >
          {{ item.label }}
        </NLink>
      </slot>
      <NMenuList
        v-if="item.children && item.children.length > 0 && depth < MAX_DEPTH"
        :items="item.children"
        :depth="depth + 1"
        :current-path="currentPath"
      >
        <template v-if="$slots.item" #item="slotProps">
          <slot name="item" v-bind="slotProps" />
        </template>
      </NMenuList>
    </li>
  </ul>
</template>
