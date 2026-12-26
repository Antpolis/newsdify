import { Configuration } from "@tsed/di";
import "@tsed/platform-express";
import { AuthController } from "./controllers/AuthController.js";
import { ContentController } from "./controllers/ContentController.js";
import { HealthController } from "./controllers/HealthController.js";
import { MediaController } from "./controllers/MediaController.js";
import { MetaController } from "./controllers/MetaController.js";
import { TermController } from "./controllers/TermController.js";

@Configuration({
  acceptMimes: ["application/json", "multipart/form-data"],
  mount: {
    "/": [
      HealthController,
      AuthController,
      MetaController,
      MediaController,
      TermController,
      ContentController
    ]
  },
  middlewares: ["json-parser"],
  logger: {
    level: "off"
  }
})
export class TsedServer {}
