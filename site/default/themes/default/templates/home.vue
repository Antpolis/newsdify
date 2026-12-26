<template>
  <section class="nd-home">
    <header class="nd-hero">
      <h1 class="nd-hero-title">{{ site.name }}</h1>
      <p class="nd-hero-subtitle">Featured articles and recent publications.</p>
    </header>

    <NArticleList v-if="articles && articles.length" :articles="articles" class="nd-feed" />
    <p v-else class="nd-empty">No articles published yet.</p>

    <NPagination
      v-if="pagination && pagination.totalPages > 1"
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      base-path="/"
      class="nd-pagination"
    />
  </section>
</template>

<style scoped>
.nd-hero {
  margin-bottom: 2rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid #e5e7eb;
}

.nd-hero-title {
  margin: 0 0 0.5rem;
  font-size: 2.25rem;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #111827;
}

.nd-hero-subtitle {
  margin: 0;
  color: #4b5563;
  font-size: 1.1rem;
}

.nd-empty {
  color: #6b7280;
  padding: 2rem 0;
}

.nd-pagination {
  margin-top: 2rem;
}
</style>
