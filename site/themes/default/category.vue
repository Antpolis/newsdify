<template>
  <section class="nd-category">
    <NBreadcrumb
      :items="[
        { label: 'Home', to: '/' },
        { label: category.name }
      ]"
      class="nd-breadcrumb"
    />

    <header class="nd-category-header">
      <h1 class="nd-category-title">{{ category.name }}</h1>
      <p v-if="category.description" class="nd-category-desc">{{ category.description }}</p>
    </header>

    <NArticleList v-if="articles && articles.length" :articles="articles" />
    <p v-else class="nd-empty">No articles in this category yet.</p>

    <NPagination
      v-if="pagination && pagination.totalPages > 1"
      :page="pagination.page"
      :total-pages="pagination.totalPages"
      :base-path="'/category/' + category.slug"
      class="nd-pagination"
    />
  </section>
</template>

<style scoped>
.nd-breadcrumb {
  margin-bottom: 1rem;
  font-size: 0.875rem;
  color: #6b7280;
}

.nd-category-header {
  margin-bottom: 2rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #e5e7eb;
}

.nd-category-title {
  margin: 0 0 0.5rem;
  font-size: 2rem;
  font-weight: 800;
  color: #111827;
}

.nd-category-desc {
  margin: 0;
  color: #4b5563;
}

.nd-empty {
  color: #6b7280;
  padding: 2rem 0;
}

.nd-pagination {
  margin-top: 2rem;
}
</style>
