export {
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
} from "../hooks/index.js";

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
  hashSessionToken
} from "../ulti/password.ulti.ts";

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
  generateUploadRelativePath,
  resolveSafeUploadPath,
  validateUploadInput,
  MediaRepository,
  type ValidatedUpload,
  type MediaDto,
  type MediaServiceDeps
} from "../repo/media.repo.ts";

export {
  TermService,
  TermServiceError,
  type TermDto,
  type ListTermsQuery,
  type CreateTermInput,
  type UpdateTermInput,
  type TermServiceDeps
} from "../repo/term.repo.ts";

export {
  ContentService,
  ContentServiceError,
  type ContentTermInput,
  type ContentTermDto,
  type ContentMediaInput,
  type ContentMediaDto,
  type ContentDto,
  type ListContentsQuery,
  type CreateContentInput,
  type UpdateContentInput,
  type ContentServiceDeps
} from "../repo/content.repo.ts";
