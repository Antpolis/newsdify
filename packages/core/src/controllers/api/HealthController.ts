import { Controller } from "@tsed/di";
import { Get } from "@tsed/schema";
import { Res } from "@tsed/platform-http";
import type { Response } from "express";

export interface RuntimeStatusProvider {
  isReady(): boolean;
  getLoadedPluginIds(): string[];
  checkDatabase?(): Promise<"connected" | "unreachable" | "none">;
}

export const RUNTIME_STATUS = Symbol("RUNTIME_STATUS");

@Controller("/")
export class HealthController {
  private status?: RuntimeStatusProvider;

  setStatusProvider(provider: RuntimeStatusProvider) {
    this.status = provider;
  }

  @Get("/health")
  health() {
    return { status: "ok" };
  }

  @Get("/ready")
  async ready(@Res() res: Response) {
    if (!this.status?.isReady()) {
      return res.status(503).json({ status: "starting" });
    }
    const database = this.status.checkDatabase
      ? await this.status.checkDatabase()
      : "none";
    if (database === "unreachable") {
      return res.status(503).json({ status: "degraded", database: "unreachable" });
    }
    return {
      status: "ready",
      plugins: this.status.getLoadedPluginIds(),
      database
    };
  }
}
