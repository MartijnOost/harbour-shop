/**
 * Signing in to the admin screen with a Microsoft work account.
 *
 * These numbers only say which organisation and which registration; they are no
 * secret and give no access. Microsoft sends people back only to an address that
 * is registered there, so the button exists only on the shop with that address.
 * A copy of the shop, or a developer's machine, keeps the password alone.
 */
export const MICROSOFT = {
  tenant: "65eba619-ac8b-4073-8a61-a24e0bd1be5f",
  app: "1b9a5a67-87cd-42e0-be12-f5884c1ca0d0",
  /** Where Microsoft sends the browser back to: the admin screen's own sign-in page. */
  callback_url: "https://api.harbour.transformaitive.nl/app/login",
}

/**
 * The one account that has a shop login from the start: the super admin of Harbour,
 * by the same fingerprint as in harbour-pilot (ontology/super-admin.sha256). It says
 * nothing about who that is. No screen changes it; a pull request does.
 */
export const OWNER = {
  account: "9d5b32b1a16733987b45dc67a1368932ede2aab81cf49d4d664973dbeb72fd28",
  email: "owner@harbour.test",
  name: "Owner",
}

/** The id of the provider: it is in the address of its calls, /auth/user/microsoft. */
export const MICROSOFT_PROVIDER = "microsoft"

/** Whether this shop's admin screen stands at the registered address. */
export function microsoftIsOn(adminCors: string | undefined, callbackUrl = MICROSOFT.callback_url) {
  return (adminCors ?? "")
    .split(",")
    .map((address) => address.trim())
    .includes(new URL(callbackUrl).origin)
}
