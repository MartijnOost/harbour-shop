import { describe, expect, it } from "@jest/globals"
import { reachOf, together } from "../harbour-rules"

const week = { starts_at: "2026-12-20T00:00:00Z", ends_at: "2026-12-27T00:00:00Z" }
const later = { starts_at: "2027-01-10T00:00:00Z", ends_at: "2027-01-15T00:00:00Z" }
const promo = (value: number, over: any = {}, target: any[] = []) => ({
  code: `P${value}`,
  application_method: { type: "percentage", value, target_rules: target },
  rules: [{ attribute: "sales_channel_id", operator: "in", values: ["sc_fresh"] }],
  ...over,
})
const onProduct = (id: string) => [{ attribute: "items.product.id", operator: "in", values: [{ value: id }] }]

describe("promotions that can add up", () => {
  const ten = reachOf(promo(10), week)!

  it("two for the same brand in the same week add up", () => {
    expect(together(reachOf(promo(30), week)!, [ten]).map((r) => r.code)).toEqual(["P10"])
  })
  it("another brand, another period or another product does not add up", () => {
    expect(together(reachOf(promo(30, { rules: [{ attribute: "sales_channel_id", values: ["sc_market"] }] }), week)!, [ten])).toEqual([])
    expect(together(reachOf(promo(30), later)!, [ten])).toEqual([])
    const milk = reachOf(promo(20, {}, onProduct("prod_milk")), week)!
    expect(together(reachOf(promo(30, {}, onProduct("prod_eggs")), week)!, [milk])).toEqual([])
  })
  it("one for every product adds up with one for a single product", () => {
    const milk = reachOf(promo(20, {}, onProduct("prod_milk")), week)!
    expect(together(reachOf(promo(30), week)!, [milk]).length).toBe(1)
  })
  it("a promotion for everyone adds up with one for a customer group", () => {
    const members = reachOf(promo(10, { rules: [{ attribute: "sales_channel_id", values: ["sc_fresh"] }, { attribute: "customer.groups.id", values: ["cg_members"] }] }), week)!
    expect(together(reachOf(promo(30), week)!, [members]).length).toBe(1)
  })
  it("a promotion that gives no percentage is not counted", () => {
    expect(reachOf({ application_method: { type: "fixed", value: 500 } }, week)).toBeNull()
  })
})
