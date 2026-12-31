<script setup lang="ts">
import { ref } from "vue";

const email = ref("");
const accepted = ref(false);
const submitted = ref(false);

function handleSubmit() {
  if (!email.value.trim() || !accepted.value) return;
  submitted.value = true;
  email.value = "";
}
</script>

<template>
  <section class="newsletter-banner" aria-label="Newsletter signup">
    <h2 class="newsletter-title">Stay tuned</h2>
    <p class="newsletter-desc">
      Subscribe to our latest newsletter and never miss our newest stories, folklore, and mysteries.
    </p>
    <form class="newsletter-form" @submit.prevent="handleSubmit">
      <input
        v-model="email"
        type="email"
        required
        placeholder="Your email address"
        aria-label="Email address"
        class="newsletter-input"
      />
      <button type="submit" class="newsletter-btn">Subscribe</button>
    </form>
    <label class="newsletter-consent">
      <input v-model="accepted" type="checkbox" class="checkbox checkbox-xs checkbox-primary" required />
      <span>I've read and accept the <NLink to="/privacy-policy">Privacy Policy</NLink></span>
    </label>
    <p v-if="submitted" class="newsletter-status">
      Thanks for subscribing! We'll keep you posted.
    </p>
  </section>
</template>
