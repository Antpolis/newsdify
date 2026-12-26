<script setup lang="ts">
import { ref } from "vue";
import { apiFetch, ApiError } from "../api";
import RichTextEditor from "../components/RichTextEditor.vue";

const title = ref("");
const excerpt = ref("");
const bodyHtml = ref("");
const status = ref<"draft" | "published">("draft");
const submitting = ref(false);
const error = ref("");
const created = ref<{ id: string; title: string; status: string } | null>(null);

async function submitQuickArticle() {
  error.value = "";
  created.value = null;
  submitting.value = true;
  try {
    const result = await apiFetch<{ id: string; title: string; status: string }>(
      "/api/admin/contents",
      {
        method: "POST",
        body: JSON.stringify({
          type: "article",
          title: title.value.trim(),
          excerpt: excerpt.value.trim() || undefined,
          bodyText: bodyHtml.value,
          bodyFormat: "html",
          status: status.value
        })
      }
    );
    created.value = result;
    title.value = "";
    excerpt.value = "";
    bodyHtml.value = "";
    status.value = "draft";
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to create article";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div>
    <div class="page-header">
      <h1>Dashboard</h1>
    </div>

    <section class="card">
      <h2 style="margin-top: 0; font-size: 1.15rem;">Quick Article Posting</h2>
      <p class="muted" style="margin-top: -0.35rem;">
        Draft or publish a new article directly from the dashboard.
      </p>

      <div v-if="error" class="alert alert-error">{{ error }}</div>
      <div v-if="created" class="alert alert-success">
        Article <strong>{{ created.title }}</strong> saved as
        <strong>{{ created.status }}</strong>.
        <router-link :to="`/contents/${created.id}`" style="margin-left: 0.4rem;">
          Edit article
        </router-link>
      </div>

      <form @submit.prevent="submitQuickArticle">
        <div class="form-row">
          <div class="form-group">
            <label for="quick-title">Title</label>
            <input id="quick-title" v-model="title" type="text" required placeholder="Article title" />
          </div>
          <div class="form-group" style="max-width: 220px;">
            <label for="quick-status">Status</label>
            <select id="quick-status" v-model="status">
              <option value="draft">Draft</option>
              <option value="published">Published</option>
            </select>
          </div>
        </div>

        <div class="form-group">
          <label for="quick-excerpt">Excerpt (optional)</label>
          <input id="quick-excerpt" v-model="excerpt" type="text" placeholder="Short summary" />
        </div>

        <div class="form-group">
          <label>Body</label>
          <RichTextEditor
            v-model="bodyHtml"
            mode="compact"
            placeholder="<p>Write your article...</p>"
          />
        </div>

        <button type="submit" class="btn btn-primary" :disabled="submitting">
          {{ submitting ? "Saving..." : status === "published" ? "Publish Article" : "Save Draft" }}
        </button>
      </form>
    </section>
  </div>
</template>
