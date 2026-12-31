<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { EditorContent, useEditor } from "@tiptap/vue-3";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Underline from "@tiptap/extension-underline";

import AsyncEntityPicker, { type EntityPickerItem } from "./AsyncEntityPicker.vue";
import { apiFetch } from "../api";

interface EditorMediaItem {
  id: string;
  path: string;
  url: string;
  alt: string;
  mimeType: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    mode?: "full" | "compact";
    disabled?: boolean;
    placeholder?: string;
  }>(),
  {
    mode: "full",
    disabled: false,
    placeholder: ""
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
}>();

const activeTab = ref<"visual" | "raw">("visual");
const rawHtml = ref(props.modelValue || "");
const showMediaPicker = ref(false);
const selectedMediaId = ref("");
const mediaResultCache = new Map<string, EditorMediaItem>();

function isImageMime(mime: string): boolean {
  return mime.startsWith("image/");
}

async function fetchMediaOptions(query: string): Promise<EntityPickerItem[]> {
  const params = new URLSearchParams();
  params.set("perPage", "20");
  if (query) params.set("q", query);
  const res = await apiFetch<{ items: EditorMediaItem[] }>(`/api/admin/media?${params.toString()}`);
  const list = res.items ?? [];
  for (const item of list) {
    mediaResultCache.set(item.id, item);
  }
  return list.map((m) => ({
    id: m.id,
    label: m.alt || m.path,
    sublabel: m.mimeType,
    thumbnailUrl: isImageMime(m.mimeType) ? m.url : undefined
  }));
}

const extensions = [
  StarterKit,
  Underline,
  Link.configure({
    openOnClick: false,
    HTMLAttributes: {
      rel: "noopener noreferrer"
    }
  }),
  ...(props.mode === "full" ? [Image] : [])
];

const editor = useEditor({
  content: props.modelValue || "",
  editable: !props.disabled,
  extensions,
  onUpdate({ editor: instance }) {
    const html = instance.getHTML();
    rawHtml.value = html;
    emit("update:modelValue", html);
  }
});

watch(
  () => props.disabled,
  (isDisabled) => {
    editor.value?.setEditable(!isDisabled);
  }
);

watch(
  () => props.modelValue,
  (nextValue) => {
    const normalized = nextValue || "";
    rawHtml.value = normalized;
    if (editor.value && editor.value.getHTML() !== normalized) {
      editor.value.commands.setContent(normalized, false);
    }
  }
);

function switchTab(tab: "visual" | "raw") {
  if (tab === activeTab.value) return;
  if (tab === "raw") {
    rawHtml.value = editor.value ? editor.value.getHTML() : props.modelValue || "";
    showMediaPicker.value = false;
  } else if (editor.value) {
    editor.value.commands.setContent(rawHtml.value, false);
  }
  activeTab.value = tab;
}

function onRawInput(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value;
  rawHtml.value = value;
  emit("update:modelValue", value);
}

function setLink() {
  if (!editor.value || props.disabled) return;
  const previousUrl = editor.value.getAttributes("link").href ?? "";
  const url = window.prompt("Enter link URL (leave empty to remove):", previousUrl);
  if (url === null) return;
  const trimmed = url.trim();
  if (!trimmed) {
    editor.value.chain().focus().extendMarkRange("link").unsetLink().run();
    return;
  }
  editor.value.chain().focus().extendMarkRange("link").setLink({ href: trimmed }).run();
}

function insertSelectedMedia() {
  if (!editor.value || props.disabled || !selectedMediaId.value) return;
  const item = mediaResultCache.get(selectedMediaId.value);
  if (!item) return;
  editor.value
    .chain()
    .focus()
    .setImage({
      src: item.url,
      alt: item.alt || ""
    })
    .run();
  selectedMediaId.value = "";
  showMediaPicker.value = false;
}

function insertImageByUrl() {
  if (!editor.value || props.disabled) return;
  const url = window.prompt("Enter image URL (e.g. /uploads/... or https://...):");
  if (!url || !url.trim()) return;
  const alt = window.prompt("Alt text (optional):") ?? "";
  editor.value.chain().focus().setImage({ src: url.trim(), alt: alt.trim() }).run();
  showMediaPicker.value = false;
}

onBeforeUnmount(() => {
  editor.value?.destroy();
});
</script>

<template>
  <div class="wp-editor" :class="{ 'wp-editor-disabled': disabled }">
    <div class="wp-editor-header">
      <div v-if="activeTab === 'visual' && editor" class="wp-toolbar">
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('paragraph') }"
          :disabled="disabled"
          title="Paragraph"
          @click="editor.chain().focus().setParagraph().run()"
        >
          P
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('heading', { level: 2 }) }"
          :disabled="disabled"
          title="Heading 2"
          @click="editor.chain().focus().toggleHeading({ level: 2 }).run()"
        >
          H2
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('heading', { level: 3 }) }"
          :disabled="disabled"
          title="Heading 3"
          @click="editor.chain().focus().toggleHeading({ level: 3 }).run()"
        >
          H3
        </button>
        <span class="wp-sep" />
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('bold') }"
          :disabled="disabled"
          title="Bold"
          @click="editor.chain().focus().toggleBold().run()"
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('italic') }"
          :disabled="disabled"
          title="Italic"
          @click="editor.chain().focus().toggleItalic().run()"
        >
          <em>I</em>
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('underline') }"
          :disabled="disabled"
          title="Underline"
          @click="editor.chain().focus().toggleUnderline().run()"
        >
          <u>U</u>
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('strike') }"
          :disabled="disabled"
          title="Strikethrough"
          @click="editor.chain().focus().toggleStrike().run()"
        >
          <s>S</s>
        </button>
        <span class="wp-sep" />
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('bulletList') }"
          :disabled="disabled"
          title="Bullet List"
          @click="editor.chain().focus().toggleBulletList().run()"
        >
          &bull; List
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('orderedList') }"
          :disabled="disabled"
          title="Numbered List"
          @click="editor.chain().focus().toggleOrderedList().run()"
        >
          1. List
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('blockquote') }"
          :disabled="disabled"
          title="Blockquote"
          @click="editor.chain().focus().toggleBlockquote().run()"
        >
          &ldquo;&rdquo;
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('codeBlock') }"
          :disabled="disabled"
          title="Code Block"
          @click="editor.chain().focus().toggleCodeBlock().run()"
        >
          &lt;/&gt;
        </button>
        <button
          type="button"
          class="wp-btn"
          :class="{ active: editor.isActive('link') }"
          :disabled="disabled"
          title="Insert / Edit Link"
          @click="setLink"
        >
          Link
        </button>
        <button
          type="button"
          class="wp-btn"
          :disabled="disabled"
          title="Horizontal Rule"
          @click="editor.chain().focus().setHorizontalRule().run()"
        >
          &mdash;
        </button>
        <template v-if="mode === 'full'">
          <span class="wp-sep" />
          <button
            type="button"
            class="wp-btn"
            :class="{ active: showMediaPicker }"
            :disabled="disabled"
            title="Insert Media / Image"
            @click="showMediaPicker = !showMediaPicker"
          >
            + Media
          </button>
        </template>
        <span class="wp-sep" />
        <button
          type="button"
          class="wp-btn"
          :disabled="disabled || !editor.can().undo()"
          title="Undo"
          @click="editor.chain().focus().undo().run()"
        >
          Undo
        </button>
        <button
          type="button"
          class="wp-btn"
          :disabled="disabled || !editor.can().redo()"
          title="Redo"
          @click="editor.chain().focus().redo().run()"
        >
          Redo
        </button>
      </div>
      <div v-else class="wp-raw-label">Raw HTML</div>

      <div class="wp-tabs" role="tablist" aria-label="Editor mode">
        <button
          type="button"
          role="tab"
          class="wp-tab"
          :class="{ active: activeTab === 'visual' }"
          :aria-selected="activeTab === 'visual'"
          @click="switchTab('visual')"
        >
          Visual
        </button>
        <button
          type="button"
          role="tab"
          class="wp-tab"
          :class="{ active: activeTab === 'raw' }"
          :aria-selected="activeTab === 'raw'"
          @click="switchTab('raw')"
        >
          HTML
        </button>
      </div>
    </div>

    <div v-if="mode === 'full' && activeTab === 'visual' && showMediaPicker && !disabled" class="wp-media-bar">
      <div style="flex: 1; min-width: 220px; max-width: 340px;">
        <AsyncEntityPicker
          v-model="selectedMediaId"
          :fetch-items="fetchMediaOptions"
          placeholder="Search media library..."
          aria-label="Search media library"
        />
      </div>
      <button type="button" class="btn btn-sm btn-primary" :disabled="!selectedMediaId" @click="insertSelectedMedia">
        Insert
      </button>
      <button type="button" class="btn btn-sm" @click="insertImageByUrl">
        By URL
      </button>
    </div>

    <div v-show="activeTab === 'visual'" class="wp-visual-surface">
      <EditorContent :editor="editor" />
    </div>

    <textarea
      v-show="activeTab === 'raw'"
      class="wp-raw-textarea"
      :value="rawHtml"
      :disabled="disabled"
      :placeholder="placeholder || '<p>Write HTML here...</p>'"
      @input="onRawInput"
    />
  </div>
</template>

<style scoped>
.wp-editor {
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #ffffff;
  overflow: hidden;
}

.wp-editor-disabled {
  background: #f8fafc;
}

.wp-editor-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  padding: 0.4rem 0.55rem;
  background: #f1f5f9;
  border-bottom: 1px solid #cbd5e1;
}

.wp-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
}

.wp-raw-label {
  font-size: 0.8rem;
  font-weight: 600;
  color: #475569;
  padding: 0.2rem 0.35rem;
}

.wp-btn {
  border: 1px solid transparent;
  background: transparent;
  color: #1e293b;
  border-radius: 4px;
  padding: 0.2rem 0.45rem;
  font-size: 0.8rem;
  cursor: pointer;
  line-height: 1.3;
}

.wp-btn:hover:not(:disabled) {
  background: #e2e8f0;
  border-color: #cbd5e1;
}

.wp-btn.active {
  background: #1e293b;
  color: #ffffff;
}

.wp-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.wp-sep {
  width: 1px;
  height: 16px;
  background: #cbd5e1;
  margin: 0 0.15rem;
}

.wp-tabs {
  display: inline-flex;
  border: 1px solid #cbd5e1;
  border-radius: 4px;
  overflow: hidden;
  background: #e2e8f0;
}

.wp-tab {
  border: 0;
  background: transparent;
  color: #334155;
  padding: 0.25rem 0.65rem;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}

.wp-tab.active {
  background: #ffffff;
  color: #0f172a;
}

.wp-media-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 0.6rem;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
}

.wp-visual-surface {
  min-height: 220px;
  padding: 0.75rem 0.9rem;
}

.wp-visual-surface :deep(.ProseMirror) {
  min-height: 196px;
  outline: none;
  line-height: 1.6;
  color: #0f172a;
}

.wp-visual-surface :deep(.ProseMirror p) {
  margin: 0 0 0.75rem;
}

.wp-visual-surface :deep(.ProseMirror h2),
.wp-visual-surface :deep(.ProseMirror h3) {
  margin: 1rem 0 0.5rem;
}

.wp-visual-surface :deep(.ProseMirror ul),
.wp-visual-surface :deep(.ProseMirror ol) {
  padding-left: 1.4rem;
  margin: 0 0 0.75rem;
}

.wp-visual-surface :deep(.ProseMirror blockquote) {
  border-left: 3px solid #94a3b8;
  margin: 0 0 0.75rem;
  padding-left: 0.85rem;
  color: #475569;
}

.wp-visual-surface :deep(.ProseMirror pre) {
  background: #0f172a;
  color: #e2e8f0;
  padding: 0.75rem;
  border-radius: 6px;
  overflow-x: auto;
}

.wp-visual-surface :deep(.ProseMirror img) {
  max-width: 100%;
  height: auto;
  border-radius: 4px;
}

.wp-raw-textarea {
  display: block;
  width: 100%;
  min-height: 220px;
  border: 0;
  border-radius: 0;
  padding: 0.75rem 0.9rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.85rem;
  line-height: 1.5;
  resize: vertical;
  background: #ffffff;
  color: #0f172a;
}

.wp-raw-textarea:focus {
  outline: none;
}
</style>
