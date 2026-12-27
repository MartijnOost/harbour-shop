import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { MICROSOFT_PROVIDER, microsoftIsOn } from "../../../../../lib/microsoft-config"
import { BROWSER_HEADER, type MicrosoftInput } from "../../../../../modules/microsoft-sign-in/service"

/** Where the browser goes to show which Microsoft account is to be connected. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!microsoftIsOn(process.env.ADMIN_CORS)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Signing in with Microsoft is not on here.")
  }
  const call: MicrosoftInput = {
    browser: String(req.headers[BROWSER_HEADER] ?? ""),
    connect: req.auth_context.actor_id,
  }
  const { location } = await req.scope.resolve(Modules.AUTH).authenticate(MICROSOFT_PROVIDER, call)
  if (!location) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The way to Microsoft could not be made. Try again.")
  }
  res.json({ location })
}
