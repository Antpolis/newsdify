import type { CoreModuleContext } from "../../../interfaces/index.js";
import { ModuleRouteError } from "../../../interfaces/index.js";
import type { WorkflowDefinitionDto, WorkflowRunDto } from "../../../dto/workflow-engine.dto.js";
import type {
  CreateWorkflowDefinitionInput,
  UpdateWorkflowDefinitionInput
} from "../../../repo/workflow-definition.repo.js";
import type { CreateWorkflowRunInput } from "../../../repo/workflow-run.repo.js";
import { cloneWorkflowTemplate, WORKFLOW_TEMPLATES } from "./templates.js";
import { validateWorkflowGraph } from "./validator.js";

export interface WorkflowDefinitionRouteRepo {
  create(input: CreateWorkflowDefinitionInput): Promise<WorkflowDefinitionDto>;
  getById(id: string): Promise<WorkflowDefinitionDto | null>;
  getBySlug(slug: string): Promise<WorkflowDefinitionDto | null>;
  list(): Promise<WorkflowDefinitionDto[]>;
  updateById(
    id: string,
    input: UpdateWorkflowDefinitionInput
  ): Promise<WorkflowDefinitionDto | null>;
  deleteById(id: string): Promise<boolean>;
}

export interface WorkflowRunRouteRepo {
  create(input: CreateWorkflowRunInput): Promise<WorkflowRunDto>;
}

export interface WorkflowDefinitionRouteDeps {
  definitionRepo: WorkflowDefinitionRouteRepo | null;
  runRepo: WorkflowRunRouteRepo | null;
}

export function isWorkflowImapConfigured(ctx: CoreModuleContext): boolean {
  const host = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_HOST")?.trim() ?? "";
  const user = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_USER")?.trim() ?? "";
  const pass = ctx.secrets.get("NEWSDIFY_SECRET_IMAP_PASS")?.trim() ?? "";
  return Boolean(host && user && pass);
}

export function isWorkflowOpenAiConfigured(ctx: CoreModuleContext): boolean {
  return Boolean(ctx.secrets.get("NEWSDIFY_SECRET_OPENAI_API_KEY")?.trim());
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

function requireRepo<T>(repo: T | null): T {
  if (!repo) {
    throw new ModuleRouteError(503, "Database is unavailable for workflow module");
  }
  return repo;
}

function buildManualRunContext(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) {
    return {};
  }

  const context: Record<string, unknown> = isPlainObject(body.context)
    ? structuredClone(body.context)
    : {};

  const email: Record<string, unknown> = isPlainObject(context.email)
    ? { ...context.email }
    : isPlainObject(body.email)
      ? structuredClone(body.email)
      : {};

  if (typeof body.from === "string") email.from = body.from;
  if (typeof body.subject === "string") email.subject = body.subject;
  if (typeof body.bodyText === "string") email.bodyText = body.bodyText;
  if (Array.isArray(body.to)) email.to = body.to.filter((v): v is string => typeof v === "string");
  if (Array.isArray(body.urls)) email.urls = body.urls.filter((v): v is string => typeof v === "string");

  if (Object.keys(email).length > 0) {
    context.email = email;
  }

  if (typeof body.instructions === "string" && body.instructions.trim() !== "") {
    context.instructions = body.instructions.trim();
  }

  if (Array.isArray(body.urls) && context.references === undefined) {
    context.references = body.urls.filter((v): v is string => typeof v === "string");
  }

  return context;
}

export function registerWorkflowDefinitionRoutes(
  ctx: CoreModuleContext,
  deps: WorkflowDefinitionRouteDeps
): void {
  ctx.adminRoutes.get(
    "/templates",
    async () => {
      return {
        items: WORKFLOW_TEMPLATES.map((template) => structuredClone(template))
      };
    },
    { allowedRoles: ["admin", "editor"] }
  );

  ctx.adminRoutes.get(
    "/definitions",
    async () => {
      const definitionRepo = requireRepo(deps.definitionRepo);
      const items = await definitionRepo.list();
      return {
        items,
        imapConfigured: isWorkflowImapConfigured(ctx),
        openaiConfigured: isWorkflowOpenAiConfigured(ctx)
      };
    },
    { allowedRoles: ["admin", "editor"] }
  );

  ctx.adminRoutes.get(
    "/definitions/:id",
    async (req) => {
      const definitionRepo = requireRepo(deps.definitionRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Definition ID is required", "INVALID_ID");
      }

      const definition = await definitionRepo.getById(id);
      if (!definition) {
        throw new ModuleRouteError(404, "Workflow definition not found", "NOT_FOUND");
      }

      return definition;
    },
    { allowedRoles: ["admin", "editor"] }
  );

  ctx.adminRoutes.post(
    "/definitions",
    async (req) => {
      const definitionRepo = requireRepo(deps.definitionRepo);
      if (!isPlainObject(req.body)) {
        throw new ModuleRouteError(400, "Request body must be a JSON object", "INVALID_BODY");
      }

      const slug = typeof req.body.slug === "string" ? req.body.slug.trim() : "";
      const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
      const description =
        typeof req.body.description === "string" ? req.body.description : "";
      const enabled = typeof req.body.enabled === "boolean" ? req.body.enabled : false;
      const isTemplate =
        typeof req.body.isTemplate === "boolean" ? req.body.isTemplate : false;
      const templateId =
        typeof req.body.templateId === "string" ? req.body.templateId.trim() : "";

      if (!slug) {
        throw new ModuleRouteError(400, "Workflow slug is required", "INVALID_SLUG");
      }
      if (!name) {
        throw new ModuleRouteError(400, "Workflow name is required", "INVALID_NAME");
      }

      let graph: unknown = req.body.graph;
      if (graph === undefined && templateId) {
        const cloned = cloneWorkflowTemplate(templateId);
        if (!cloned) {
          throw new ModuleRouteError(
            400,
            `Workflow template "${templateId}" not found`,
            "TEMPLATE_NOT_FOUND"
          );
        }
        graph = cloned;
      }

      const validation = validateWorkflowGraph(graph);
      if (!validation.valid) {
        const summary = validation.errors.map((err) => err.message).join("; ");
        throw new ModuleRouteError(
          400,
          `Invalid workflow graph: ${summary}`,
          "INVALID_WORKFLOW_GRAPH"
        );
      }

      const existing = await definitionRepo.getBySlug(slug);
      if (existing) {
        throw new ModuleRouteError(
          409,
          `Workflow definition with slug "${slug}" already exists`,
          "DUPLICATE_SLUG"
        );
      }

      try {
        return await definitionRepo.create({
          slug,
          name,
          description,
          enabled,
          isTemplate,
          graph: structuredClone(graph) as Record<string, unknown>,
          createdBy: req.user.id
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ModuleRouteError(
            409,
            `Workflow definition with slug "${slug}" already exists`,
            "DUPLICATE_SLUG"
          );
        }
        throw error;
      }
    },
    { allowedRoles: ["admin"] }
  );

  ctx.adminRoutes.put(
    "/definitions/:id",
    async (req) => {
      const definitionRepo = requireRepo(deps.definitionRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Definition ID is required", "INVALID_ID");
      }
      if (!isPlainObject(req.body)) {
        throw new ModuleRouteError(400, "Request body must be a JSON object", "INVALID_BODY");
      }

      const current = await definitionRepo.getById(id);
      if (!current) {
        throw new ModuleRouteError(404, "Workflow definition not found", "NOT_FOUND");
      }

      const update: UpdateWorkflowDefinitionInput = {};

      if (req.body.slug !== undefined) {
        const slug = typeof req.body.slug === "string" ? req.body.slug.trim() : "";
        if (!slug) {
          throw new ModuleRouteError(400, "Workflow slug cannot be empty", "INVALID_SLUG");
        }
        if (slug !== current.slug) {
          const existing = await definitionRepo.getBySlug(slug);
          if (existing && existing.id !== id) {
            throw new ModuleRouteError(
              409,
              `Workflow definition with slug "${slug}" already exists`,
              "DUPLICATE_SLUG"
            );
          }
        }
        update.slug = slug;
      }

      if (req.body.name !== undefined) {
        const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
        if (!name) {
          throw new ModuleRouteError(400, "Workflow name cannot be empty", "INVALID_NAME");
        }
        update.name = name;
      }

      if (req.body.description !== undefined) {
        update.description = typeof req.body.description === "string" ? req.body.description : "";
      }

      if (req.body.enabled !== undefined) {
        if (typeof req.body.enabled !== "boolean") {
          throw new ModuleRouteError(400, "enabled must be a boolean", "INVALID_ENABLED");
        }
        update.enabled = req.body.enabled;
      }

      if (req.body.isTemplate !== undefined) {
        if (typeof req.body.isTemplate !== "boolean") {
          throw new ModuleRouteError(400, "isTemplate must be a boolean", "INVALID_TEMPLATE_FLAG");
        }
        update.isTemplate = req.body.isTemplate;
      }

      if (req.body.graph !== undefined) {
        const validation = validateWorkflowGraph(req.body.graph);
        if (!validation.valid) {
          const summary = validation.errors.map((err) => err.message).join("; ");
          throw new ModuleRouteError(
            400,
            `Invalid workflow graph: ${summary}`,
            "INVALID_WORKFLOW_GRAPH"
          );
        }
        update.graph = structuredClone(req.body.graph) as Record<string, unknown>;
      }

      try {
        const updated = await definitionRepo.updateById(id, update);
        if (!updated) {
          throw new ModuleRouteError(404, "Workflow definition not found", "NOT_FOUND");
        }
        return updated;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ModuleRouteError(
            409,
            `Workflow definition with slug "${update.slug ?? ""}" already exists`,
            "DUPLICATE_SLUG"
          );
        }
        throw error;
      }
    },
    { allowedRoles: ["admin"] }
  );

  ctx.adminRoutes.delete(
    "/definitions/:id",
    async (req) => {
      const definitionRepo = requireRepo(deps.definitionRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Definition ID is required", "INVALID_ID");
      }

      const deleted = await definitionRepo.deleteById(id);
      if (!deleted) {
        throw new ModuleRouteError(404, "Workflow definition not found", "NOT_FOUND");
      }

      return { deleted: true, id };
    },
    { allowedRoles: ["admin"] }
  );

  ctx.adminRoutes.post(
    "/definitions/:id/run",
    async (req) => {
      const definitionRepo = requireRepo(deps.definitionRepo);
      const runRepo = requireRepo(deps.runRepo);
      const id = req.params.id?.trim();
      if (!id) {
        throw new ModuleRouteError(400, "Definition ID is required", "INVALID_ID");
      }

      const definition = await definitionRepo.getById(id);
      if (!definition) {
        throw new ModuleRouteError(404, "Workflow definition not found", "NOT_FOUND");
      }

      const graphSnapshot = structuredClone(definition.graph) as Record<string, unknown>;
      const entryNodeId =
        typeof graphSnapshot.entryNodeId === "string" ? graphSnapshot.entryNodeId : null;
      const context = buildManualRunContext(req.body);

      return await runRepo.create({
        definitionId: definition.id,
        definitionVersion: definition.version,
        graphSnapshot,
        triggerSource: "manual",
        status: "pending",
        currentNodeId: entryNodeId,
        context
      });
    },
    { allowedRoles: ["admin", "editor"] }
  );
}
