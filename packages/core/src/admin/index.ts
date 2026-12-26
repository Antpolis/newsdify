export {
  ADMIN_HOOKS,
  type AuthLoggedInPayload,
  type AuthLoggedOutPayload,
  type TermSavePayload,
  type TermMutationEventPayload,
  type TermDeletedEventPayload,
  type MediaBeforeUploadPayload,
  type MediaUploadedEventPayload,
  type MediaDeletedEventPayload,
  type ContentBodyHtmlPayload,
  type ContentSavePayload,
  type ContentMutationEventPayload,
  type ContentDeletedEventPayload
} from "./hooks.js";

export {
  createRegistry,
  contentTypeRegistry,
  contentStatusRegistry,
  termTaxonomyRegistry,
  userRoleRegistry,
  type RegistryEntry,
  type ExtensibleRegistry
} from "./registries.js";

export {
  getRolePermissions,
  canPerform,
  type AdminPermission,
  type AdminUserContext,
  type ResourceOwnerContext
} from "./rbac.js";

export {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashSessionToken,
  parseCookies
} from "./crypto.js";

export {
  slugify,
  sanitizeHtml,
  stripHtmlToText,
  renderMarkdownToHtml,
  renderContentBody
} from "./content-format.js";

export {
  parseImageDimensions,
  validateMediaFile,
  type AllowedMediaMimeType,
  type ImageDimensions,
  type MediaValidationResult
} from "./media-utils.js";

export {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  DEFAULT_BOOTSTRAP_EMAIL,
  ensureBootstrapAdmin,
  LoginRateLimiter,
  isSecureRequest,
  buildSessionCookie,
  buildClearSessionCookie,
  verifyCsrfRequest,
  getClientIp,
  authenticateRequest,
  requireAdminAuth,
  requirePermission,
  type AuthenticatedAdminUser,
  type AuthenticatedSession,
  type BootstrapAdminOptions,
  type LoginRateLimiterOptions
} from "./auth.js";

export {
  MAX_MEDIA_UPLOAD_BYTES,
  MediaError,
  isValidUuid,
  generateUploadRelativePath,
  resolveSafeUploadPath,
  validateUploadInput,
  listMedia,
  getMediaById,
  uploadMedia,
  updateMediaAlt,
  replaceMediaTerms,
  deleteMedia,
  type ValidatedUpload,
  type MediaTermSummary,
  type MediaDto,
  type MediaServiceDeps
} from "./media-service.js";

export {
  TermService,
  TermServiceError,
  type TermRecord,
  type ListTermsQuery,
  type CreateTermInput,
  type UpdateTermInput,
  type TermServiceDeps
} from "./term-service.js";

export {
  ContentService,
  ContentServiceError,
  type ContentTermInput,
  type ContentTermSummary,
  type ContentMediaInput,
  type ContentMediaSummary,
  type ContentRecord,
  type ListContentsQuery,
  type CreateContentInput,
  type UpdateContentInput,
  type ContentServiceDeps
} from "./content-service.js";
