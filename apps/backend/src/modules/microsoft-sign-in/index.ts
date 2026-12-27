import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { MicrosoftSignInService } from "./service"

export default ModuleProvider(Modules.AUTH, {
  services: [MicrosoftSignInService],
})
