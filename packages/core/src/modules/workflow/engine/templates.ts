import type { WorkflowGraph, WorkflowTemplate } from "./types.ts";

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  {
    id: "template-editorial-research-triage",
    slug: "editorial-research-triage",
    name: "Editorial Research & Triage (Default)",
    description:
      "Ingests an email, runs AI research with web search/URL fetching, pauses for human triage, and creates a draft article.",
    isDefault: true,
    graph: {
      entryNodeId: "node-input",
      nodes: [
        {
          id: "node-input",
          type: "input",
          label: "Email Input",
          position: { x: 80, y: 160 },
          config: {
            contentType: "article",
            markSeen: true,
          },
        },
        {
          id: "node-ai-research",
          type: "ai",
          label: "AI Research",
          position: { x: 360, y: 160 },
          config: {
            prompt:
              "Research the emailed topic and summarize key facts with source URLs for the editorial team.",
            generateDraft: false,
            enableWebSearch: true,
            maxUrls: 5,
          },
        },
        {
          id: "node-triage",
          type: "triage",
          label: "Editorial Triage",
          position: { x: 640, y: 160 },
          config: {
            allowedRoles: ["admin", "editor"],
            instructions: "Review the research summary and approve or discard.",
          },
        },
        {
          id: "node-create-article",
          type: "create_article",
          label: "Create Draft Article",
          position: { x: 920, y: 160 },
          config: {
            contentType: "article",
            status: "draft",
          },
        },
      ],
      edges: [
        { id: "edge-input-ai", source: "node-input", target: "node-ai-research" },
        {
          id: "edge-ai-triage",
          source: "node-ai-research",
          target: "node-triage",
        },
        {
          id: "edge-triage-create",
          source: "node-triage",
          target: "node-create-article",
        },
      ],
    },
  },
  {
    id: "template-fast-intake",
    slug: "fast-intake",
    name: "Fast Intake (No AI)",
    description:
      "Routes incoming emails straight to human triage without AI processing, then creates a draft article on approval.",
    graph: {
      entryNodeId: "node-input",
      nodes: [
        {
          id: "node-input",
          type: "input",
          label: "Email Input",
          position: { x: 80, y: 160 },
          config: {
            contentType: "article",
            markSeen: true,
          },
        },
        {
          id: "node-triage",
          type: "triage",
          label: "Editorial Triage",
          position: { x: 380, y: 160 },
          config: {
            allowedRoles: ["admin", "editor"],
            instructions: "Review incoming lead and assign or approve.",
          },
        },
        {
          id: "node-create-article",
          type: "create_article",
          label: "Create Draft Article",
          position: { x: 680, y: 160 },
          config: {
            contentType: "article",
            status: "draft",
          },
        },
      ],
      edges: [
        { id: "edge-input-triage", source: "node-input", target: "node-triage" },
        {
          id: "edge-triage-create",
          source: "node-triage",
          target: "node-create-article",
        },
      ],
    },
  },
  {
    id: "template-smart-auto-draft-routing",
    slug: "smart-auto-draft-routing",
    name: "Smart Auto-Draft with Routing",
    description:
      "Runs AI research and draft generation, then auto-creates a draft for high-confidence leads or routes others to human triage.",
    graph: {
      entryNodeId: "node-input",
      nodes: [
        {
          id: "node-input",
          type: "input",
          label: "Email Input",
          position: { x: 80, y: 200 },
          config: {
            contentType: "article",
            markSeen: true,
          },
        },
        {
          id: "node-ai-draft",
          type: "ai",
          label: "AI Research & Draft",
          position: { x: 340, y: 200 },
          config: {
            prompt:
              "Research the emailed topic, gather references, produce a first draft, and rate confidence from 0 to 1.",
            generateDraft: true,
            enableWebSearch: true,
            maxUrls: 5,
          },
        },
        {
          id: "node-decision",
          type: "decision",
          label: "Confidence Gate",
          position: { x: 620, y: 200 },
          config: {
            rules: [
              {
                field: "ai.confidence",
                operator: "gt",
                value: 0.8,
                branchKey: "high_confidence",
              },
            ],
          },
        },
        {
          id: "node-triage",
          type: "triage",
          label: "Editorial Triage",
          position: { x: 900, y: 310 },
          config: {
            allowedRoles: ["admin", "editor"],
            instructions:
              "Low-confidence lead — review AI research before creating a draft.",
          },
        },
        {
          id: "node-create-article",
          type: "create_article",
          label: "Create Draft Article",
          position: { x: 1180, y: 120 },
          config: {
            contentType: "article",
            status: "draft",
          },
        },
      ],
      edges: [
        { id: "edge-input-ai", source: "node-input", target: "node-ai-draft" },
        {
          id: "edge-ai-decision",
          source: "node-ai-draft",
          target: "node-decision",
        },
        {
          id: "edge-decision-high",
          source: "node-decision",
          target: "node-create-article",
          label: "High Confidence",
          branchKey: "high_confidence",
        },
        {
          id: "edge-decision-default",
          source: "node-decision",
          target: "node-triage",
          label: "Default",
          branchKey: "default",
          isDefault: true,
        },
        {
          id: "edge-triage-create",
          source: "node-triage",
          target: "node-create-article",
        },
      ],
    },
  },
];

export function cloneWorkflowTemplate(
  templateIdOrSlug: string
): WorkflowGraph | null {
  const template = WORKFLOW_TEMPLATES.find(
    (entry) => entry.id === templateIdOrSlug || entry.slug === templateIdOrSlug
  );
  if (!template) {
    return null;
  }
  return structuredClone(template.graph);
}
