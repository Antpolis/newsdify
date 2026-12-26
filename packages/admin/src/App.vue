<script setup lang="ts">
import { useRouter } from "vue-router";
import { authState, logout } from "./auth";

const router = useRouter();

async function handleLogout() {
  await logout();
  router.push({ name: "login" });
}
</script>

<template>
  <div class="app-shell">
    <header v-if="authState.user" class="topbar">
      <div class="actions">
        <router-link to="/" class="topbar-brand">Newsdify Admin</router-link>
        <nav class="topbar-nav">
          <router-link to="/" exact-active-class="router-link-active">Dashboard</router-link>
          <router-link to="/contents">Contents</router-link>
          <router-link to="/terms">Terms</router-link>
          <router-link to="/media">Media</router-link>
          <router-link to="/setup">Setup</router-link>
        </nav>
      </div>
      <div class="topbar-user">
        <span>{{ authState.user.email }} ({{ authState.user.role }})</span>
        <button type="button" class="btn btn-sm" @click="handleLogout">Log out</button>
      </div>
    </header>

    <main :class="authState.user ? 'main-content' : ''">
      <router-view />
    </main>
  </div>
</template>
