<script setup lang="ts">
import { UseSeoMeta } from "@newsdify/sdk/ui";

UseSeoMeta();
</script>

<template>
  <section class="nd-not-found">
    <p class="nd-not-found-code">404</p>
    <h1 class="nd-not-found-title">Page not found</h1>
    <p class="nd-not-found-desc">
      The page you are looking for does not exist or may have been moved.
    </p>
    <NLink to="/" class="nd-not-found-link">Back to home</NLink>
  </section>
</template>

<style scoped>
.nd-not-found {
  text-align: center;
  padding: 4rem 1rem;
}

.nd-not-found-code {
  margin: 0 0 0.5rem;
  font-size: 4rem;
  font-weight: 800;
  color: #d1d5db;
  line-height: 1;
}

.nd-not-found-title {
  margin: 0 0 0.75rem;
  font-size: 1.75rem;
  font-weight: 700;
  color: #111827;
}

.nd-not-found-desc {
  margin: 0 0 1.5rem;
  color: #4b5563;
}

.nd-not-found-link {
  display: inline-block;
  padding: 0.65rem 1.25rem;
  background: #111827;
  color: #ffffff;
  border-radius: 6px;
  text-decoration: none;
  font-weight: 500;
}
</style>
