<template>
  <article class="nd-page">
    <NBreadcrumb
      :items="[
        { label: 'Home', to: '/' },
        { label: page.title }
      ]"
      class="nd-breadcrumb"
    />

    <header class="nd-page-header">
      <h1 class="nd-page-title">{{ page.title }}</h1>
    </header>

    <NRichContent :html="page.body" class="nd-page-body" />
  </article>
</template>

<style scoped>
.nd-page {
  max-width: 720px;
  margin: 0 auto;
}

.nd-breadcrumb {
  margin-bottom: 1.25rem;
  font-size: 0.875rem;
  color: #6b7280;
}

.nd-page-header {
  margin-bottom: 1.75rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #e5e7eb;
}

.nd-page-title {
  margin: 0;
  font-size: 2rem;
  font-weight: 800;
  color: #111827;
}

.nd-page-body {
  font-size: 1.05rem;
  line-height: 1.75;
  color: #1f2937;
}
</style>
