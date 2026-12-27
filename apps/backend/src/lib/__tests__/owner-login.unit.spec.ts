import { describe, expect, it, jest } from "@jest/globals"

const run = jest.fn(async (_: unknown) => ({}))
jest.mock("@medusajs/medusa/core-flows", () => ({ createUserAccountWorkflow: () => ({ run }) }))
// Read after the stand-in above is in place.
const { ensureOwner } = require("../owner-login") as typeof import("../owner-login")

const owner = { account: "a".repeat(64), email: "owner@shop.test", name: "Owner" }
function shop(logins: any[]) {
  const createAuthIdentities = jest.fn(async (_: unknown) => ({ id: "new" }))
  return { createAuthIdentities, container: { resolve: () => ({ listAuthIdentities: async () => logins, createAuthIdentities }) } as any }
}

describe("the owner's login", () => {
  it("is made once, for the one account, without a team", async () => {
    run.mockClear()
    const empty = shop([])
    expect(await ensureOwner(empty.container, owner)).toBe("made")
    expect(empty.createAuthIdentities).toHaveBeenCalledWith({ provider_identities: [{ provider: "microsoft", entity_id: owner.account }] })
    expect(run).toHaveBeenCalledWith({ input: { authIdentityId: "new", userData: { email: owner.email, first_name: owner.name } } })
  })

  it("is left alone when it is there", async () => {
    run.mockClear()
    const there = shop([{ id: "old", app_metadata: { user_id: "user_1" } }])
    expect(await ensureOwner(there.container, owner)).toBe("already there")
    expect(run).not.toHaveBeenCalled()
  })

  it("is finished when an earlier deploy stopped halfway", async () => {
    run.mockClear()
    const half = shop([{ id: "old", app_metadata: null }])
    expect(await ensureOwner(half.container, owner)).toBe("made")
    expect(half.createAuthIdentities).not.toHaveBeenCalled()
    expect(run).toHaveBeenCalledTimes(1)
  })
})
