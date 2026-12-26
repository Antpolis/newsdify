import { Inject, Service } from "@tsed/di";
import { Logger } from "@tsed/logger";
import { ConfigService } from "./config.service.ts";

export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

const LEVEL_ORDER: LogLevel[] = ["trace", "debug", "info", "warn", "error", "fatal"];

export interface LoggerServiceOptions {
  name?: string;
  level?: LogLevel;
  sentryDsn?: string;
  sentryLevel?: LogLevel;
}

function levelsAtOrAbove(level: LogLevel): LogLevel[] {
  const index = LEVEL_ORDER.indexOf(level);
  return index === -1 ? LEVEL_ORDER : LEVEL_ORDER.slice(index);
}

@Service()
export class LoggerService {
  private readonly logger: Logger;

  constructor(@Inject(ConfigService) private readonly configService?: ConfigService) {
    this.logger = new Logger("newsdify");
    this.logger.appenders.set("console", {
      type: "stdout",
      levels: levelsAtOrAbove("info")
    });
  }

  async init(overrides: LoggerServiceOptions = {}): Promise<this> {
    const level =
      overrides.level ??
      (await this.configService?.get<LogLevel>("CORE", "LOG_LEVEL")) ??
      "info";
    const sentryDsn =
      overrides.sentryDsn ??
      (await this.configService?.get<string>("CORE", "SENTRY_DSN"));
    const sentryLevel =
      overrides.sentryLevel ??
      (await this.configService?.get<LogLevel>("CORE", "SENTRY_LEVEL")) ??
      "error";

    this.logger.appenders.set("console", {
      type: "stdout",
      levels: levelsAtOrAbove(level)
    });

    if (sentryDsn) {
      this.logger.appenders.set("sentry", {
        type: "sentry",
        dsn: sentryDsn,
        levels: levelsAtOrAbove(sentryLevel)
      });
    }

    return this;
  }

  info(message: string, ...args: unknown[]): void {
    this.logger.info(message, ...args);
  }

  warn(message: string, ...args: unknown[]): void {
    this.logger.warn(message, ...args);
  }

  error(message: string, ...args: unknown[]): void {
    this.logger.error(message, ...args);
  }

  debug(message: string, ...args: unknown[]): void {
    this.logger.debug(message, ...args);
  }

  addAppender(name: string, config: Parameters<Logger["appenders"]["set"]>[1]): this {
    this.logger.appenders.set(name, config);
    return this;
  }
}
