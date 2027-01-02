<script setup lang="ts">
import { ref } from "vue";
import { UseAfterHead, UseMenu, UseUiContext } from "@newsdify/sdk/ui";
import "./theme.css";

const ctx = UseUiContext();
const mainMenu = UseMenu("main");

UseAfterHead([
  '<link rel="preconnect" href="https://fonts.googleapis.com">',
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Playfair+Display:ital,wght@0,500..900;1,500..700&family=Source+Sans+3:ital,wght@0,400..700;1,400..700&display=swap">'
]);
const footerEmail = ref("");
const footerSubscribed = ref(false);

function handleFooterSubscribe() {
  if (!footerEmail.value.trim()) return;
  footerSubscribed.value = true;
  footerEmail.value = "";
}

function scrollToTop() {
  if (typeof window !== "undefined") {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}
</script>

<template>
  <div class="nd-shell" data-theme="midnight-folklore">
    <header class="site-header">
      <div class="nd-container header-topbar">
        <NLink to="/" class="header-brand">
          <span class="header-brand-mark" aria-hidden="true">R</span>
          <span>{{ ctx.site.name }}</span>
        </NLink>
        <div class="header-actions">
          <NLink to="/search" class="header-icon-btn" aria-label="Search articles">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 4.5a7.5 7.5 0 0012.15 12.15z" />
            </svg>
          </NLink>
        </div>
      </div>
    </header>

    <nav aria-label="Primary navigation" class="header-navbar">
      <div class="nd-container header-nav-inner">
        <NMenu
          v-if="mainMenu && mainMenu.items.length > 0"
          slug="main"
          class="nd-nav-menu"
        />
        <template v-else>
          <NLink to="/" class="nav-link" :class="{ 'is-active': ctx.requestUrl === '/' || ctx.requestUrl === '' }">
            Home
          </NLink>
          <NCategoryList
            v-if="ctx.categories && ctx.categories.length"
            :categories="ctx.categories"
            class="nd-nav-cats"
          />
        </template>
      </div>
    </nav>

    <main class="nd-main nd-container">
      <slot />
    </main>

    <footer class="site-footer">
      <div class="nd-container">
        <div class="footer-grid">
          <div class="footer-brand-col">
            <NLink to="/" class="text-xl font-extrabold text-base-content no-underline tracking-tight">
              {{ ctx.site.name }}
            </NLink>
            <p class="text-sm text-base-content/65 m-0 max-w-md">
              Stories, urban legends, folklore, ancient mysteries, and late-night reads curated for curious minds.
            </p>
            <form class="flex gap-2 max-w-sm mt-2" @submit.prevent="handleFooterSubscribe">
              <input
                v-model="footerEmail"
                type="email"
                required
                placeholder="Your email address"
                aria-label="Footer newsletter email"
                class="input input-sm flex-1 bg-base-100 border-neutral text-base-content"
              />
              <button type="submit" class="btn btn-sm btn-primary font-bold uppercase">
                Subscribe
              </button>
            </form>
            <p v-if="footerSubscribed" class="text-xs text-secondary m-0">
              Thanks for subscribing!
            </p>
          </div>

          <div class="footer-links-col">
            <h2 class="footer-heading">Explore</h2>
            <ul class="footer-list">
              <li><NLink to="/">Home</NLink></li>
              <li><NLink to="/search">Search</NLink></li>
              <li v-for="cat in (ctx.categories || []).slice(0, 6)" :key="cat.id || cat.slug">
                <NLink :to="`/category/${cat.slug}`">{{ cat.name }}</NLink>
              </li>
            </ul>
          </div>

          <div class="footer-social-col">
            <h2 class="footer-heading">Info</h2>
            <ul class="footer-list">
              <li><NLink to="/about-us">About Us</NLink></li>
              <li><NLink to="/privacy-policy">Privacy Policy</NLink></li>
              <li><NLink to="/terms-of-use">Terms of Use</NLink></li>
            </ul>
          </div>
        </div>

        <div class="footer-bottom">
          <span>&copy; {{ ctx.site.name }}</span>
          <span>Powered by Newsdify</span>
        </div>
      </div>
    </footer>

    <button
      type="button"
      class="scroll-top-btn"
      aria-label="Scroll to top"
      @click="scrollToTop"
    >
      &#8593;
    </button>
  </div>
</template>
