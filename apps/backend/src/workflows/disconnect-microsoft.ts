import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { MICROSOFT_PROVIDER } from "../lib/microsoft-config"

type Removed = { auth_identity_id: string; accounts: string[] }

/** Takes the Microsoft account off a login. The password has to be there, or nobody could sign in with it any more. */
const disconnectMicrosoftAccountStep = createStep(
  "disconnect-microsoft-account",
  async (input: { user_id: string }, { container }) => {
    const auth = container.resolve(Modules.AUTH)
    const [login] = await auth.listAuthIdentities(
      { app_metadata: { user_id: input.user_id }, provider_identities: { provider: MICROSOFT_PROVIDER } },
      {}
    )
    if (!login) {
      return new StepResponse<boolean, Removed | null>(false, null)
    }
    const all = await auth.listProviderIdentities({ auth_identity_id: login.id })
    const mine = all.filter((p) => p.provider === MICROSOFT_PROVIDER)
    if (all.length === mine.length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This login has no password, so Microsoft is its only way in.")
    }
    await auth.deleteProviderIdentities(mine.map((p) => p.id))
    const removed: Removed = { auth_identity_id: login.id, accounts: mine.map((p) => p.entity_id) }
    return new StepResponse<boolean, Removed | null>(true, removed)
  },
  async (removed: Removed | null | undefined, { container }) => {
    if (removed) {
      await container.resolve(Modules.AUTH).createProviderIdentities(
        removed.accounts.map((entity_id) => ({
          auth_identity_id: removed.auth_identity_id,
          provider: MICROSOFT_PROVIDER,
          entity_id,
        }))
      )
    }
  }
)

export const disconnectMicrosoftWorkflow = createWorkflow("disconnect-microsoft", (input: { user_id: string }) => {
  return new WorkflowResponse(disconnectMicrosoftAccountStep(input))
})
