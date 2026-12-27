import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createUserAccountWorkflow } from "@medusajs/medusa/core-flows"
import { MICROSOFT_PROVIDER, OWNER } from "./microsoft-config"

/**
 * Gives the owner's Microsoft account a shop login without a team and without a
 * password. This is the only login made for a Microsoft account; signing in makes none.
 * It runs with every deploy and changes nothing when the login is there, or when the
 * owner connected this account to another shop login.
 */
export async function ensureOwner(container: MedusaContainer, owner = OWNER): Promise<"made" | "already there"> {
  const auth = container.resolve(Modules.AUTH)
  const [known] = await auth.listAuthIdentities({
    provider_identities: { provider: MICROSOFT_PROVIDER, entity_id: owner.account },
  })
  if (known?.app_metadata?.user_id) {
    return "already there"
  }
  // A deploy that stopped halfway can have left the first half: that one is used.
  const login =
    known ??
    (await auth.createAuthIdentities({
      provider_identities: [{ provider: MICROSOFT_PROVIDER, entity_id: owner.account }],
    }))
  await createUserAccountWorkflow(container).run({
    input: { authIdentityId: login.id, userData: { email: owner.email, first_name: owner.name } },
  })
  return "made"
}
