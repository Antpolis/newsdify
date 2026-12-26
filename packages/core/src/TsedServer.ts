import { Configuration } from "@tsed/di";
import "@tsed/platform-express";
import { AuthController } from "./controllers/AuthController.js";
import { HealthController } from "./controllers/HealthController.js";
import { MetaController } from "./controllers/MetaController.js";

@Configuration({
  acceptMimes: ["application/json"],
  mount: {
    "/": [HealthController, AuthController, MetaController]
  },
  middlewares: ["json-parser"],
  logger: {
    level: "off"
  }
})
export class TsedServer {}
