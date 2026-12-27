<script setup lang="ts">
import { UseAfterHead, UseBeforeBody, UseUiContext } from "@newsdify/sdk/ui";

const ctx = UseUiContext();

// Example: Google Tag Manager (replace GTM-XXXXXXX with your real container ID)
const gtmId = "GTM-XXXXXXX";

UseAfterHead([
  `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f); })(window,document,'script','dataLayer','${gtmId}');</script>`
]);

UseBeforeBody([
  `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${gtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`
]);
</script>

<template>
  <div class="nd-shell">
    <header class="nd-header">
      <div class="nd-container nd-header-inner">
        <NLink to="/" class="nd-brand">{{ ctx.site.name }}</NLink>
        <nav aria-label="Primary navigation" class="nd-nav">
          <NLink to="/" class="nd-nav-link">Home</NLink>
          <NCategoryList v-if="ctx.categories && ctx.categories.length" :categories="ctx.categories" class="nd-nav-cats" />
        </nav>
      </div>
    </header>

    <main class="nd-main nd-container">
      <slot />
    </main>

    <footer class="nd-footer">
      <div class="nd-container nd-footer-inner">
        <p class="nd-footer-text">&copy; {{ ctx.site.name }} — Powered by Newsdify</p>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.nd-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #1a1d21;
  background: #fafafa;
  line-height: 1.6;
}

.nd-container {
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  padding: 0 1.25rem;
  box-sizing: border-box;
}

.nd-header {
  background: #ffffff;
  border-bottom: 1px solid #e5e7eb;
  position: sticky;
  top: 0;
  z-index: 10;
}

.nd-header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 64px;
  flex-wrap: wrap;
}

.nd-brand {
  font-size: 1.25rem;
  font-weight: 700;
  color: #111827;
  text-decoration: none;
  letter-spacing: -0.02em;
}

.nd-nav {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
}

.nd-nav-link {
  color: #4b5563;
  text-decoration: none;
  font-weight: 500;
  font-size: 0.95rem;
}

.nd-nav-link:hover {
  color: #111827;
}

.nd-nav-cats {
  display: flex;
  gap: 0.75rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

.nd-main {
  flex: 1;
  padding-top: 2rem;
  padding-bottom: 3rem;
}

.nd-footer {
  background: #ffffff;
  border-top: 1px solid #e5e7eb;
  padding: 1.5rem 0;
}

.nd-footer-text {
  margin: 0;
  font-size: 0.875rem;
  color: #6b7280;
  text-align: center;
}
</style>
