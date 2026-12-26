import { describe, expect, it } from "@jest/globals"
import {
  TEAM_RIGHTS,
  customerChangeError,
  productChangeError,
  variantChangeError,
} from "../harbour-rules"

const may = (team: string, method: string, path: string) =>
  TEAM_RIGHTS[team].some(([m, pattern]) => (m === "*" || m === method) && pattern.test(path))

describe("what a team may change", () => {
  it("takes a product off sale or puts it back, and nothing together with that", () => {
    expect(productChangeError({ status: "draft" })).toBeNull()
    expect(productChangeError({ status: "published" })).toBeNull()
    expect(productChangeError({ material: "paper", weight: 5 })).toBeNull()
    for (const body of [{}, { status: "rejected" }, { status: "draft", material: "paper" }, { title: "x" }, { variants: [] }]) {
      expect(productChangeError(body)).not.toBeNull()
    }
  })

  it("says of a variant only whether it can be ordered when none are left", () => {
    expect(variantChangeError({ allow_backorder: false })).toBeNull()
    for (const body of [{}, { allow_backorder: "no" }, { allow_backorder: false, prices: [] }, { manage_inventory: false }]) {
      expect(variantChangeError(body)).not.toBeNull()
    }
  })

  it("corrects a customer's name or phone, never the e-mail address", () => {
    expect(customerChangeError({ first_name: "Mia", phone: "1" })).toBeNull()
    for (const body of [{}, { email: "x@example.com" }, { first_name: "Mia", metadata: {} }]) {
      expect(customerChangeError(body)).not.toBeNull()
    }
  })
})

describe("the rights of the teams", () => {
  it("Catalogue and stock sees the stock and does not change it", () => {
    expect(may("catalogue", "GET", "/admin/inventory-items")).toBe(true)
    expect(may("catalogue", "POST", "/admin/products/prod_1/variants/variant_1")).toBe(true)
    for (const [method, path] of [["POST", "/admin/inventory-items/iitem_1"], ["DELETE", "/admin/products/prod_1"], ["POST", "/admin/products/prod_1/variants"], ["POST", "/admin/products/prod_1/variants/batch"], ["POST", "/admin/products/batch"], ["GET", "/admin/orders"]]) {
      expect(may("catalogue", method, path)).toBe(false)
    }
  })

  it("Orders handles orders and moves no money", () => {
    for (const [method, path] of [["GET", "/admin/orders"], ["POST", "/admin/orders/order_1/cancel"], ["POST", "/admin/orders/order_1/fulfillments/ful_1/shipments"], ["POST", "/admin/returns/return_1/receive/confirm"], ["GET", "/admin/payments/pay_1"]]) {
      expect(may("orders", method, path)).toBe(true)
    }
    for (const [method, path] of [["POST", "/admin/payments/pay_1/refund"], ["POST", "/admin/payments/pay_1/capture"], ["POST", "/admin/orders/order_1/credit-lines"], ["POST", "/admin/orders/export"], ["GET", "/admin/customers"], ["POST", "/admin/orders/order_1"]]) {
      expect(may("orders", method, path)).toBe(false)
    }
  })

  it("Customer accounts knows the customers and removes none", () => {
    expect(may("accounts", "GET", "/admin/customers/cus_1/addresses")).toBe(true)
    expect(may("accounts", "POST", "/admin/customer-groups/cusgroup_1/customers")).toBe(true)
    for (const [method, path] of [["DELETE", "/admin/customers/cus_1"], ["POST", "/admin/customers"], ["POST", "/admin/customer-groups"], ["GET", "/admin/orders"], ["POST", "/admin/users"]]) {
      expect(may("accounts", method, path)).toBe(false)
    }
  })
})
