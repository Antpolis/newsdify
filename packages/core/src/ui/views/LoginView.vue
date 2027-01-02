<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { login } from "../auth";
import { ApiError } from "../api";

const route = useRoute();
const router = useRouter();

const email = ref("");
const password = ref("");
const error = ref("");
const submitting = ref(false);

async function onSubmit() {
  error.value = "";
  submitting.value = true;
  try {
    await login(email.value.trim(), password.value);
    const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "/";
    router.replace(redirect.startsWith("/") ? redirect : "/");
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Failed to sign in";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="card w3-auth-card">
      <div class="w3-auth-header">
        <span class="w3-auth-badge">N</span>
        <h1 class="w3-auth-title">Newsdify Admin</h1>
        <p class="muted" style="margin: 0.25rem 0 0;">
          Sign in to manage content, terms, and media.
        </p>
      </div>

      <div v-if="error" class="alert alert-error">{{ error }}</div>

      <form @submit.prevent="onSubmit">
        <div class="form-group">
          <label for="login-email">Email</label>
          <input id="login-email" v-model="email" type="email" required autocomplete="email" />
        </div>

        <div class="form-group">
          <label for="login-password">Password</label>
          <input
            id="login-password"
            v-model="password"
            type="password"
            required
            autocomplete="current-password"
          />
        </div>

        <button type="submit" class="btn btn-primary" style="width: 100%;" :disabled="submitting">
          {{ submitting ? "Signing in..." : "Sign in" }}
        </button>
      </form>

      <p class="muted" style="margin-top: 1rem; margin-bottom: 0; text-align: center;">
        First-time setup? <router-link to="/setup">Setup Wizard (placeholder)</router-link>
      </p>
    </div>
  </div>
</template>
