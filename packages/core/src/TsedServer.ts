import { Configuration } from "@tsed/di";
import "@tsed/platform-express";
import { HealthController } from "./controllers/HealthController.js";

@Configuration({
  acceptMimes: ["application/json"],
  mount: {
    "/": [HealthController]
  },
  middlewares: ["json-parser"],
  logger: {
    level: "off"
  }
})
export class TsedServer {}
