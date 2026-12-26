<template>
  <div class="auth-page" style="max-width: 600px;">
    <div class="card">
      <h1 style="margin-top: 0;">Setup Wizard (Placeholder)</h1>
      <div class="alert alert-warn">
        The interactive Setup Wizard is planned for a future release.
      </div>
      <p>
        For the Administrative Page MVP, Newsdify automatically bootstraps a temporary
        <code>admin</code> account when the PostgreSQL <code>users</code> table is empty.
      </p>
      <p class="muted">
        You can override the temporary credentials using the
        <code>NEWSDIFY_SECRET_ADMIN_EMAIL</code> and
        <code>NEWSDIFY_SECRET_ADMIN_PASSWORD</code> environment variables before starting the
        server. Replace these credentials once the interactive Setup Wizard and User Management
        spec ships.
      </p>
      <div class="actions" style="margin-top: 1.25rem;">
        <router-link to="/login" class="btn btn-primary">Go to Login</router-link>
        <router-link to="/" class="btn">Back to Dashboard</router-link>
      </div>
    </div>
  </div>
</template>
