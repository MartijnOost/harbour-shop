import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { MICROSOFT_PROVIDER } from "../lib/microsoft-config"
import type { MicrosoftInput } from "../modules/microsoft-sign-in/service"

type Connect = {
  user_id: string
  auth_identity_id: string
  browser: string
  answer: Record<string, unknown>
}

/** Whose Microsoft account this is, from Microsoft's own signed answer. */
const readMicrosoftAccountStep = createStep("read-microsoft-account", async (input: Connect, { container }) => {
  const auth = container.resolve(Modules.AUTH)
  const call: MicrosoftInput = { body: input.answer as Record<string, string>, browser: input.browser, connect: input.user_id }
  const { success, providerData } = await auth.validateCallback(MICROSOFT_PROVIDER, call)
  const account = providerData?.account
  if (!success || typeof account !== "string") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Microsoft's answer was not accepted, so nothing was connected. Start again from your profile.")
  }
  return new StepResponse(account)
})

/** Adds that account to the login the person is using now. No user and no login is made. */
const connectMicrosoftAccountStep = createStep(
  "connect-microsoft-account",
  async (input: { account: string; user_id: string; auth_identity_id: string }, { container }) => {
    const auth = container.resolve(Modules.AUTH)
    const login = await auth.retrieveAuthIdentity(input.auth_identity_id, { relations: ["provider_identities"] })
    if (login.app_metadata?.user_id !== input.user_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This login does not belong to the user who is signed in.")
    }
    const [taken] = await auth.listProviderIdentities({ provider: MICROSOFT_PROVIDER, entity_id: input.account })
    const mine = login.provider_identities?.filter((p) => p.provider === MICROSOFT_PROVIDER) ?? []
    if (taken && mine.some((p) => p.id === taken.id)) {
      return new StepResponse<boolean, string | null>(true, null)
    }
    if (taken) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This Microsoft account is already connected to another shop login.")
    }
    if (mine.length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Another Microsoft account is connected to your login. Disconnect it first.")
    }
    const made = await auth.createProviderIdentities({
      auth_identity_id: input.auth_identity_id,
      provider: MICROSOFT_PROVIDER,
      entity_id: input.account,
    })
    return new StepResponse<boolean, string | null>(true, made.id)
  },
  async (id: string | null | undefined, { container }) => {
    if (id) {
      await container.resolve(Modules.AUTH).deleteProviderIdentities([id])
    }
  }
)

export const connectMicrosoftWorkflow = createWorkflow("connect-microsoft", (input: Connect) => {
  const account = readMicrosoftAccountStep(input)
  const connected = connectMicrosoftAccountStep({
    account,
    user_id: input.user_id,
    auth_identity_id: input.auth_identity_id,
  })
  return new WorkflowResponse(connected)
})
