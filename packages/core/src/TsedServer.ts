import { Configuration } from "@tsed/di";
import "@tsed/platform-express";
import { AuthController } from "./controllers/api/AuthController.js";
import { ContentController } from "./controllers/api/ContentController.js";
import { HealthController } from "./controllers/api/HealthController.js";
import { MediaController } from "./controllers/api/MediaController.js";
import { MenuController } from "./controllers/api/MenuController.js";
import { MetaController } from "./controllers/api/MetaController.js";
import { ModulesController } from "./controllers/api/ModulesController.js";
import { SettingsController } from "./controllers/api/SettingsController.js";
import { TermController } from "./controllers/api/TermController.js";
import { UserController } from "./controllers/api/UserController.js";

@Configuration({
  acceptMimes: ["application/json", "multipart/form-data"],
  mount: {
    "/": [
      HealthController,
      AuthController,
      MetaController,
      MediaController,
      MenuController,
      TermController,
      ContentController,
      SettingsController,
      UserController,
      ModulesController
    ]
  },
  middlewares: [
    { use: "json-parser", options: { limit: "50mb" } },
    { use: "urlencoded-parser", options: { extended: true, limit: "50mb" } }
  ],
  logger: {
    level: "off"
  }
})
export class TsedServer {}
