<script setup lang="ts">
import { UseSeoMeta } from "@newsdify/sdk/ui";

UseSeoMeta();
</script>

<template>
  <section class="not-found">
    <p class="not-found-code">404</p>
    <h1 class="header2">Page not found</h1>
    <p class="not-found-desc">
      The page you are looking for does not exist or may have been moved.
    </p>
    <NLink to="/" class="btn btn-primary">Back to home</NLink>
  </section>
</template>
