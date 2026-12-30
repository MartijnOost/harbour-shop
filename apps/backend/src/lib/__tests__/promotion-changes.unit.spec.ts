import { describe, expect, it } from "@jest/globals"
import { togetherError, reachOf } from "../harbour-rules"
import {
  campaignChangeError,
  campaignPromotionsError,
  campaignRemovalError,
  promotionChangeError,
  rulesAfter,
} from "../promotion-changes"

const NOW = new Date("2026-12-10T12:00:00Z").getTime()
const running = { id: "c_running", starts_at: "2026-12-05T00:00:00Z", ends_at: "2026-12-15T00:00:00Z" }
const coming = { id: "c_coming", starts_at: "2026-12-20T00:00:00Z", ends_at: "2026-12-25T00:00:00Z" }
const forShop = (shop: string, operator = "in") => [
  { id: `r_${shop}`, attribute: "sales_channel_id", operator, values: [{ value: shop }] },
]
const promo = (id: string, value: number, over: any = {}) => ({
  id,
  code: id.toUpperCase(),
  status: "active",
  campaign_id: (over.campaign ?? running).id,
  campaign: running,
  application_method: { type: "percentage", value, target_rules: [] },
  rules: forShop("sc_fresh"),
  ...over,
})
const give = (p: any, value: number) => ({
  ...p,
  application_method: { ...p.application_method, value },
})

describe("changing a promotion", () => {
  const ten = promo("ten", 10)
  const draft = promo("draft", 20, { status: "draft" })
  const change = (before: any, after: any, active: any[]) =>
    promotionChangeError(before, after, active, NOW)

  it("holds the maximum discount, also for a draft", () => {
    expect(change(ten, give(ten, 30), [ten])).toBeNull()
    expect(change(ten, give(ten, 31), [ten])).toMatch(/at most 30%/)
    expect(change(draft, give(draft, 90), [])).toMatch(/at most 30%/)
    const fixed = { ...ten, application_method: { type: "fixed", value: 5 } }
    expect(change(ten, fixed, [ten])).toMatch(/gives a percentage/)
  })
  it("holds the maximum together, without counting itself", () => {
    const other = promo("other", 15)
    expect(change(ten, give(ten, 15), [ten, other])).toBeNull()
    expect(change(ten, give(ten, 16), [ten, other])).toMatch(/OTHER: 15%/)
  })
  it("holds the rules when a promotion is turned on", () => {
    const on = { ...draft, status: "active" }
    expect(change(draft, on, [ten])).toBeNull()
    expect(change(draft, on, [promo("twenty", 20)])).toMatch(/Together/)
    expect(change(draft, { ...on, campaign_id: null, campaign: null }, [])).toMatch(/must belong/)
    expect(change(give(draft, 90), give(on, 90), [])).toMatch(/at most 30%/)
  })
  it("keeps a promotion that is on in a campaign", () => {
    expect(change(ten, { ...ten, campaign_id: null, campaign: null }, [ten])).toMatch(/must belong/)
  })
  it("looks at whom and what it is for", () => {
    const market = promo("market", 25, { rules: forShop("sc_market") })
    expect(change(ten, give(ten, 30), [ten, market])).toBeNull()
    expect(change(ten, { ...ten, rules: [] }, [ten, market])).toMatch(/Together/)
  })
  it("never keeps somebody from giving less or stopping", () => {
    const old = promo("old", 90, { campaign: null, campaign_id: null })
    const other = promo("other", 30)
    for (const less of [{ ...old, status: "inactive" }, { ...old, code: "NAME" }, give(old, 20)]) {
      expect(change(old, less, [old, other])).toBeNull()
    }
    expect(change(old, give(old, 80), [old, other])).toMatch(/at most 30%/)
  })
})

describe("changing a campaign", () => {
  const change = (before: any, dates: any, active: any[] = []) =>
    campaignChangeError(before, { ...before, ...dates }, active, NOW)

  it("holds the length", () => {
    expect(change(running, { ends_at: "2027-01-05T00:00:00Z" })).toBeNull()
    expect(change(running, { ends_at: "2027-01-06T00:00:00Z" })).toMatch(/at most 31 days/)
    expect(change(running, { ends_at: null })).toMatch(/start and an end/)
    expect(change(running, { ends_at: "2026-12-01T00:00:00Z" })).toMatch(/must end after/)
  })
  it("keeps the start of a campaign that has started", () => {
    expect(change(running, { starts_at: "2026-12-09T00:00:00Z" })).toMatch(/keeps its start date/)
    expect(change(running, { starts_at: "2026-12-05T01:00:00+01:00" })).toBeNull()
    expect(change(coming, { starts_at: "2026-12-21T00:00:00Z" })).toBeNull()
  })
  it("may always be made shorter", () => {
    const long = { ...running, ends_at: "2027-10-01T00:00:00Z" }
    expect(change(long, { ends_at: "2027-03-01T00:00:00Z" })).toBeNull()
  })
  it("holds the maximum together in the new period", () => {
    const now = promo("now", 20)
    const next = promo("next", 20, { campaign: coming })
    expect(change(running, { ends_at: "2026-12-19T00:00:00Z" }, [now, next])).toBeNull()
    expect(change(running, { ends_at: "2026-12-21T00:00:00Z" }, [now, next])).toMatch(/NEXT: 20%/)
  })
  it("holds the rules for the promotions in it", () => {
    const now = promo("now", 20)
    const next = promo("next", 20, { campaign: coming })
    const move = (add: string[], remove: string[] = []) =>
      campaignPromotionsError(running, { add, remove }, [now, next], NOW)
    expect(move(["next"])).toMatch(/Together/)
    expect(move([], ["now"])).toMatch(/must belong/)
    expect(move(["now"])).toBeNull()
    expect(move([], ["a_draft"])).toBeNull()
  })
  it("stays while a promotion in it is on", () => {
    expect(campaignRemovalError("c_running", [promo("now", 20)])).toMatch(/NOW/)
    expect(campaignRemovalError("c_coming", [promo("now", 20)])).toBeNull()
  })
})

describe("the rules a promotion has", () => {
  it("works out what a change leaves", () => {
    const rules = [{ id: "a", attribute: "x", operator: "in" }, { id: "b", attribute: "y" }]
    expect(
      rulesAfter(rules, { delete: ["b"], update: [{ id: "a", values: ["1"] }], create: [{ attribute: "z" }] })
    ).toEqual([{ id: "a", attribute: "x", operator: "in", values: ["1"] }, { attribute: "z" }])
  })
  it("reads 'not this shop' as every other shop", () => {
    const notMarket = reachOf(promo("a", 20, { rules: forShop("sc_market", "ne") }), running)!
    expect(togetherError(notMarket, [reachOf(promo("b", 20), running)!])).toMatch(/Together/)
  })
})
