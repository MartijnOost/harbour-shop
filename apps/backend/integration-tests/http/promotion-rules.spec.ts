import { beforeEach, describe, expect, it, jest } from "@jest/globals"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import jwt from "jsonwebtoken"

jest.setTimeout(120_000)

const inDays = (days: number) => new Date(Date.now() + days * 864e5).toISOString()

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let n = 0
    let headers: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      const user = await container.resolve(Modules.USER).createUsers({ email: "team@harbour.test" })
      const auth = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: user.email }],
        app_metadata: { user_id: user.id },
      })
      const { http } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
      const token = jwt.sign(
        { actor_id: user.id, actor_type: "user", auth_identity_id: auth.id, app_metadata: { user_id: user.id } },
        http.jwtSecret as string,
        { expiresIn: "1h" }
      )
      headers = { authorization: `Bearer ${token}` }
    })

    const post = (path: string, body: object) =>
      api.post(path, body, { headers, validateStatus: () => true })
    const remove = (path: string) => api.delete(path, { headers, validateStatus: () => true })
    const ask = (value: number, over: object = {}, from = -1, to = 2) =>
      post("/admin/promotions", {
        code: `P${++n}`,
        type: "standard",
        status: "active",
        is_automatic: true,
        campaign: { name: `C${n}`, campaign_identifier: `c-${n}`, starts_at: inDays(from), ends_at: inDays(to) },
        application_method: { type: "percentage", value, target_type: "items", allocation: "across" },
        rules: [{ attribute: "sales_channel_id", operator: "in", values: ["sc_fresh"] }],
        ...over,
      })
    const make = async (...args: Parameters<typeof ask>) => {
      const answer = await ask(...args)
      expect(answer.status).toBe(200)
      return answer.data.promotion
    }

    describe("the rules for promotions, on every way in", () => {
      it("holds the maximum together for calls at the same moment", async () => {
        const answers = await Promise.all([20, 20, 20, 20, 20, 20].map((value) => ask(value)))
        expect(answers.map((a) => a.status).sort()).toEqual([200, 400, 400, 400, 400, 400])
      })

      it("goes on after a refused call and a call that is wrong", async () => {
        expect((await ask(20, { nonsense: true })).status).toBe(400)
        expect((await ask(90)).status).toBe(400)
        expect((await post("/admin/promotions/promo_none", { status: "active" })).status).toBe(404)
        await make(20)
      })

      it("holds them when a promotion is changed", async () => {
        const ten = await make(10)
        const draft = await make(25, { status: "draft" })
        const path = `/admin/promotions/${ten.id}`
        expect((await post(path, { application_method: { value: 90 } })).status).toBe(400)
        expect((await post(path, { application_method: { type: "fixed", currency_code: "eur" } })).status).toBe(400)
        expect((await post(path, { campaign_id: null })).status).toBe(400)
        expect((await post(`/admin/promotions/${draft.id}`, { status: "active" })).status).toBe(400)
        expect((await post(path, { application_method: { value: 5 } })).status).toBe(200)
        expect((await post(`/admin/promotions/${draft.id}`, { status: "active" })).status).toBe(200)
        expect((await post(path, { status: "inactive" })).status).toBe(200)
      })

      it("holds them for two changes at the same moment", async () => {
        const drafts = [await make(20, { status: "draft" }), await make(20, { status: "draft" })]
        const answers = await Promise.all(drafts.map((d) => post(`/admin/promotions/${d.id}`, { status: "active" })))
        expect(answers.map((a) => a.status).sort()).toEqual([200, 400])
      })

      it("holds them when it is changed for whom or on what a promotion is", async () => {
        const fresh = await make(20)
        const market = await make(20, {
          rules: [{ attribute: "sales_channel_id", operator: "in", values: ["sc_market"] }],
        })
        const [rule] = market.rules
        const path = `/admin/promotions/${market.id}/rules/batch`
        expect((await post(path, { delete: [rule.id] })).status).toBe(400)
        expect((await post(path, { update: [{ id: rule.id, values: ["sc_market", "sc_fresh"] }] })).status).toBe(400)
        expect((await post(path, { update: [{ id: rule.id, values: ["sc_market", "sc_express"] }] })).status).toBe(200)

        const onProduct = (product: string) => ({
          application_method: {
            type: "percentage",
            value: 20,
            target_type: "items",
            allocation: "across",
            target_rules: [{ attribute: "items.product.id", operator: "in", values: [product] }],
          },
        })
        expect((await remove(`/admin/promotions/${fresh.id}`)).status).toBe(200)
        await make(20, onProduct("prod_milk"))
        const eggs = await make(20, onProduct("prod_eggs"))
        const eggsRule = eggs.application_method.target_rules[0]
        expect((await post(`/admin/promotions/${eggs.id}/target-rules/batch`, { delete: [eggsRule.id] })).status).toBe(400)
      })

      it("holds them when a campaign is changed", async () => {
        const now = await make(20)
        const later = await make(20, {}, 5, 7)
        const path = `/admin/campaigns/${now.campaign.id}`
        expect((await post(path, { ends_at: inDays(300) })).status).toBe(400)
        expect((await post(path, { ends_at: null })).status).toBe(400)
        expect((await post(path, { starts_at: inDays(0) })).status).toBe(400)
        expect((await post(path, { ends_at: inDays(6) })).status).toBe(400)
        expect((await post(path, { ends_at: inDays(4), name: "Longer" })).status).toBe(200)
        expect((await post(`${path}/promotions`, { add: [later.id] })).status).toBe(400)
        expect((await post(`${path}/promotions`, { remove: [now.id] })).status).toBe(400)
        expect((await remove(path)).status).toBe(400)
        expect((await remove(`/admin/promotions/${now.id}`)).status).toBe(200)
        expect((await remove(path)).status).toBe(200)
      })
    })
  },
})
