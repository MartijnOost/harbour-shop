/**
 * The Microsoft account of the person who is signed in to the admin screen.
 *
 * Only for a login without a team: the logins of the teams belong to agents, and
 * enforceTeamRights refuses them here like everywhere outside their list.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { MICROSOFT, MICROSOFT_PROVIDER, microsoftIsOn } from "../../../../lib/microsoft-config"
import { BROWSER_HEADER } from "../../../../modules/microsoft-sign-in/service"
import { connectMicrosoftWorkflow } from "../../../../workflows/connect-microsoft"
import { disconnectMicrosoftWorkflow } from "../../../../workflows/disconnect-microsoft"

const isOn = () => microsoftIsOn(process.env.ADMIN_CORS, MICROSOFT.callback_url)

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!isOn()) {
    return res.json({ on: false, connected: false })
  }
  const auth = req.scope.resolve(Modules.AUTH)
  const [login] = await auth.listAuthIdentities({
    app_metadata: { user_id: req.auth_context.actor_id },
    provider_identities: { provider: MICROSOFT_PROVIDER },
  })
  res.json({ on: true, connected: !!login })
}

/** Connects the account Microsoft names in its answer to the login that is used now. */
export async function POST(req: AuthenticatedMedusaRequest<Record<string, unknown>>, res: MedusaResponse) {
  if (!isOn()) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Signing in with Microsoft is not on here.")
  }
  const { state, id_token } = req.body ?? {}
  await connectMicrosoftWorkflow(req.scope).run({
    input: {
      user_id: req.auth_context.actor_id,
      auth_identity_id: req.auth_context.auth_identity_id,
      browser: String(req.headers[BROWSER_HEADER] ?? ""),
      answer: { state, id_token },
    },
  })
  res.json({ on: true, connected: true })
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await disconnectMicrosoftWorkflow(req.scope).run({ input: { user_id: req.auth_context.actor_id } })
  res.json({ on: isOn(), connected: false })
}
