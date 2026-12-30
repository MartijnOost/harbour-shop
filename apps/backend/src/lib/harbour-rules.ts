/**
 * Harbour Group product rules for the Promotions & Pricing API.
 *
 * These live in the product, not in any caller: every client of the API
 * (admin dashboard, scripts, ATI) gets the same answer.
 *
 * 1. Team rights: what each team may call.
 * 2. Limits: what a promotion or campaign may look like, whoever asks.
 */
import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { countCheck, maxPercentage } from "./confirmed-rules"

export const LIMITS = {
  /**
   * Highest percentage discount a promotion may give. This is the value built
   * into the code: it only counts when the team has confirmed no rule for it
   * in ontology/promotions-pricing.rules.json (see confirmed-rules.ts).
   */
  max_percentage: Number(process.env.HARBOUR_MAX_PERCENTAGE ?? 30),
  /** Longest a campaign may run, in days. */
  max_campaign_days: Number(process.env.HARBOUR_MAX_CAMPAIGN_DAYS ?? 31),
}

type Rule = [method: string, path: RegExp]

/** What each team may call on the Admin API. Anything else is refused. */
export const TEAM_RIGHTS: Record<string, Rule[]> = {
  "promotions-pricing": [
    ["GET", /^\/admin\/users\/me$/],
    ["*", /^\/admin\/promotions(\/.*)?$/],
    ["*", /^\/admin\/campaigns(\/.*)?$/],
    ["*", /^\/admin\/price-lists(\/.*)?$/],
    ["*", /^\/admin\/price-preferences(\/.*)?$/],
    ["GET", /^\/admin\/customer-groups(\/.*)?$/],
    ["GET", /^\/admin\/products(\/.*)?$/],
  ],
  brand: [
    ["GET", /^\/admin\/users\/me$/],
    ["GET", /^\/admin\/promotions(\/[^/]+)?$/],
    ["POST", /^\/admin\/promotions$/],
    ["GET", /^\/admin\/campaigns(\/[^/]+)?$/],
    ["POST", /^\/admin\/campaigns$/],
    ["GET", /^\/admin\/customer-groups(\/[^/]+)?$/],
    ["GET", /^\/admin\/products(\/[^/]+)?$/],
  ],
  partner: [["GET", /^\/admin\/users\/me$/]],
  // Buys the stock and watches the margin: it may look, not change. What it wants changed, it proposes.
  purchasing: [
    ["GET", /^\/admin\/users\/me$/],
    ["GET", /^\/admin\/promotions(\/[^/]+)?$/],
    ["GET", /^\/admin\/campaigns(\/[^/]+)?$/],
    ["GET", /^\/admin\/price-lists(\/[^/]+)?$/],
    ["GET", /^\/admin\/customer-groups(\/[^/]+)?$/],
    ["GET", /^\/admin\/products(\/[^/]+)?$/],
  ],
  // Decides what the shop sells: it may look at the products and add one. It also keeps the
  // collections and categories the shop groups its products by: it may make them, put products
  // in them, and remove a category. Of a product that is there it may change the details a
  // product page shows (PRODUCT_DETAILS below, held by enforceProductChangeLimits), and take it
  // off sale or put it back. It sees the stock, and says per product whether it may still be
  // ordered when none are left (held by enforceVariantChangeLimits). It cannot change anything
  // else of a product or its stock, or remove a product.
  catalogue: [
    ["GET", /^\/admin\/users\/me$/],
    ["GET", /^\/admin\/products(\/[^/]+)?$/],
    ["POST", /^\/admin\/products$/],
    // One product, by its id. Never a word in that place, such as "batch" or "import":
    // those calls change or remove many products at once.
    ["POST", /^\/admin\/products\/prod_[0-9A-Za-z]+$/],
    ["GET", /^\/admin\/products\/prod_[0-9A-Za-z]+\/variants(\/[^/]+)?$/],
    ["POST", /^\/admin\/products\/prod_[0-9A-Za-z]+\/variants\/variant_[0-9A-Za-z]+$/],
    ["GET", /^\/admin\/inventory-items(\/.*)?$/],
    ["GET", /^\/admin\/reservations(\/[^/]+)?$/],
    ["GET", /^\/admin\/stock-locations(\/[^/]+)?$/],
    ["GET", /^\/admin\/sales-channels(\/[^/]+)?$/],
    ["GET", /^\/admin\/collections(\/[^/]+)?$/],
    ["POST", /^\/admin\/collections$/],
    ["POST", /^\/admin\/collections\/[^/]+\/products$/],
    ["GET", /^\/admin\/product-categories(\/[^/]+)?$/],
    ["POST", /^\/admin\/product-categories$/],
    ["DELETE", /^\/admin\/product-categories\/[^/]+$/],
    ["POST", /^\/admin\/product-categories\/[^/]+\/products$/],
  ],
  // Sees that orders are picked, delivered and taken back. It may cancel an order, record what was
  // sent, and take in a return. It sees payments and cannot move money: a refund stays with a person.
  orders: [
    ["GET", /^\/admin\/users\/me$/],
    ["GET", /^\/admin\/orders(\/.*)?$/],
    ["POST", /^\/admin\/orders\/order_[0-9A-Za-z]+\/(cancel|complete|fulfillments)$/],
    ["POST", /^\/admin\/orders\/order_[0-9A-Za-z]+\/fulfillments\/[^/]+\/(cancel|shipments|mark-as-delivered)$/],
    ["GET", /^\/admin\/returns(\/[^/]+)?$/],
    ["POST", /^\/admin\/returns$/],
    ["POST", /^\/admin\/returns\/return_[0-9A-Za-z]+\/(request-items|request|receive|receive-items|receive\/confirm|cancel)$/],
    ["GET", /^\/admin\/(exchanges|claims|payments|reservations|stock-locations|shipping-options|return-reasons|refund-reasons)(\/[^/]+)?$/],
  ],
  // Knows who the customers are and which of them are members. It may correct a customer's name and
  // phone number (held by enforceCustomerChangeLimits) and decide who is a member. It cannot change
  // an e-mail address, which is how a customer signs in, and it cannot remove a customer.
  accounts: [
    ["GET", /^\/admin\/users\/me$/],
    ["GET", /^\/admin\/customers(\/.*)?$/],
    ["POST", /^\/admin\/customers\/cus_[0-9A-Za-z]+$/],
    ["GET", /^\/admin\/customer-groups(\/[^/]+)?$/],
    ["POST", /^\/admin\/customer-groups\/cusgroup_[0-9A-Za-z]+\/customers$/],
  ],
}

type Caller = { team?: string; brand?: string; sales_channel_id?: string }

async function resolveCaller(req: MedusaRequest): Promise<Caller | null> {
  const auth = (req as MedusaRequest & {
    auth_context?: { actor_id?: string; actor_type?: string }
  }).auth_context
  if (!auth?.actor_id || auth.actor_type !== "user") {
    return null
  }
  const users = req.scope.resolve(Modules.USER)
  const user = await users.retrieveUser(auth.actor_id, {
    select: ["id", "metadata"],
  })
  return (user.metadata ?? {}) as Caller
}

/** Refuses calls outside the caller's team rights. Users without a team own the platform. */
export async function enforceTeamRights(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  const caller = await resolveCaller(req)
  if (!caller?.team) {
    return next()
  }
  const path = req.baseUrl + (req.path === "/" ? "" : req.path)
  countCheck("team-rights", "built_in")
  const allowed = (TEAM_RIGHTS[caller.team] ?? []).some(
    ([method, pattern]) =>
      (method === "*" || method === req.method) && pattern.test(path)
  )
  if (!allowed) {
    return next(
      new MedusaError(
        MedusaError.Types.FORBIDDEN,
        `Not allowed for team "${caller.team}": ${req.method} ${path}`
      )
    )
  }
  ;(req as MedusaRequest & { harbour_caller?: Caller }).harbour_caller = caller
  if (
    caller.team === "brand" &&
    req.method === "GET" &&
    /^\/admin\/promotions(\/|$)/.test(path)
  ) {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "promotion",
      fields: ["id", "rules.attribute", "rules.values.value"],
    })
    const own = new Set(
      data
        .filter((p: any) =>
          (p.rules ?? []).some(
            (r: any) =>
              r.attribute === "sales_channel_id" &&
              (r.values ?? []).some((v: any) => v.value === caller.sales_channel_id)
          )
        )
        .map((p: any) => p.id)
    )
    const id = path.split("/")[3]
    if (id) {
      if (!own.has(id)) {
        return next(
          new MedusaError(
            MedusaError.Types.NOT_FOUND,
            `Promotion with id: ${id} was not found`
          )
        )
      }
    } else {
      const json = res.json.bind(res)
      res.json = ((body: any) => {
        if (body && Array.isArray(body.promotions)) {
          body = {
            ...body,
            promotions: body.promotions.filter((p: any) => own.has(p.id)),
          }
          body.count = body.promotions.length
        }
        return json(body)
      }) as typeof res.json
    }
  }
  next()
}

function refuse(message: string) {
  return new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
}

function campaignWindowError(starts?: string | null, ends?: string | null) {
  countCheck("campaign-window", "built_in")
  if (!starts || !ends) {
    return "A campaign needs a start and an end date."
  }
  const days = (new Date(ends).getTime() - new Date(starts).getTime()) / 864e5
  if (!(days > 0)) {
    return "A campaign must end after it starts."
  }
  if (days > LIMITS.max_campaign_days) {
    return `A campaign may run at most ${LIMITS.max_campaign_days} days (asked: ${Math.ceil(days)}).`
  }
  return null
}

/**
 * The details of a product a team may change: what a product page shows about it. The rest of a
 * product is not a team's to change here: its name and texts, its variants
 * and prices, its pictures, and the shops, collections and categories it is in.
 */
export const PRODUCT_DETAILS = [
  "material",
  "origin_country",
  "weight",
  "length",
  "width",
  "height",
]

/** What a team may set a product to: on sale, or off sale. */
const ON_SALE = ["published", "draft"]
/** What a team may change of a customer. The e-mail address is how a customer signs in, so it is not here. */
export const CUSTOMER_DETAILS = ["first_name", "last_name", "phone", "company_name"]

type Body = Record<string, unknown>
const bodyOf = (req: MedusaRequest): Body => {
  const body = req.body ?? {}
  return typeof body === "object" && !Array.isArray(body) ? (body as Body) : {}
}

/**
 * What is wrong with a team's change to a product, or null. A change is either details of the product
 * page, or whether it is on sale: a person who agrees to one is not agreeing to the other.
 */
export function productChangeError(body: Body): string | null {
  const fields = Object.keys(body)
  if (fields.length === 1 && fields[0] === "status") {
    return ON_SALE.includes(body.status as string)
      ? null
      : "a product can only be put on sale or taken off sale"
  }
  const other = fields.filter((field) => !PRODUCT_DETAILS.includes(field))
  if (fields.length && !other.length) {
    return null
  }
  return (
    `of a product it may change only ${PRODUCT_DETAILS.join(", ")}, or by itself whether it is on sale` +
    (other.length ? ` (asked: ${other.slice(0, 8).join(", ")})` : "")
  )
}

/** What is wrong with a team's change to a product's variant, or null. */
export function variantChangeError(body: Body): string | null {
  const fields = Object.keys(body)
  return fields.length === 1 && fields[0] === "allow_backorder" && typeof body.allow_backorder === "boolean"
    ? null
    : "of a product's variant it may change only whether it can be ordered when none are left"
}

/** What is wrong with a team's change to a customer, or null. */
export function customerChangeError(body: Body): string | null {
  const fields = Object.keys(body)
  return fields.length && fields.every((field) => CUSTOMER_DETAILS.includes(field))
    ? null
    : `of a customer it may change only ${CUSTOMER_DETAILS.join(", ")}`
}

/** Holds a caller with a team to `wrong`. Users without a team own the platform and are not held to this. */
const limitTeams = (wrong: (body: Body) => string | null) =>
  async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
    // The caller is looked up here too, so this holds in whatever order the checks run.
    const caller =
      (req as MedusaRequest & { harbour_caller?: Caller }).harbour_caller ??
      (await resolveCaller(req))
    const error = caller?.team ? wrong(bodyOf(req)) : null
    next(
      error
        ? new MedusaError(MedusaError.Types.FORBIDDEN, `Not allowed for team "${caller?.team}": ${error}`)
        : undefined
    )
  }

/** Limits on POST /admin/products/:id. */
export const enforceProductChangeLimits = limitTeams(productChangeError)
/** Limits on POST /admin/products/:id/variants/:variant_id. */
export const enforceVariantChangeLimits = limitTeams(variantChangeError)
/** Limits on POST /admin/customers/:id. */
export const enforceCustomerChangeLimits = limitTeams(customerChangeError)

/** Limits on POST /admin/campaigns. */
export function enforceCampaignLimits(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const body = (req.body ?? {}) as Record<string, any>
  const error = campaignWindowError(body.starts_at, body.ends_at)
  next(error ? refuse(error) : undefined)
}

export const NEEDS_CAMPAIGN = "A promotion must belong to a campaign with an end date."

/** What is wrong with the discount a promotion gives, or null. */
export function percentageError(method: { type?: string; value?: unknown }): string | null {
  // The value comes from the rule the team confirmed, when there is one.
  const max = maxPercentage(LIMITS.max_percentage)
  // A discount is a percentage. A fixed amount cannot be held to the percentage limit: five euro off
  // is 50% of a basket of ten. So a promotion of any other kind is refused, whoever asks.
  if (method.type && method.type !== "percentage") {
    countCheck("percentage-only", "built_in")
    return `A promotion gives a percentage. A ${method.type} discount could go past the limit of ${max.value}%, so it is not allowed.`
  }
  if (method.type === "percentage") {
    countCheck("max-percentage", max.source)
    if (Number(method.value) > max.value) {
      return `A promotion may give at most ${max.value}% (asked: ${method.value}%).`
    }
  }
  return null
}

/** Limits on POST /admin/promotions. */
export function enforcePromotionLimits(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const body = (req.body ?? {}) as Record<string, any>
  const caller = (req as MedusaRequest & { harbour_caller?: Caller })
    .harbour_caller
  const method = body.application_method ?? {}

  const wrong = percentageError(method)
  if (wrong) {
    return next(refuse(wrong))
  }
  countCheck("needs-campaign", "built_in")
  if (!body.campaign_id && !body.campaign) {
    return next(refuse(NEEDS_CAMPAIGN))
  }
  if (body.campaign) {
    const error = campaignWindowError(body.campaign.starts_at, body.campaign.ends_at)
    if (error) {
      return next(refuse(error))
    }
  }
  if (caller?.team === "brand") {
    countCheck("own-brand", "built_in")
    const rule = (body.rules ?? []).find(
      (r: any) => r.attribute === "sales_channel_id"
    )
    const values = rule ? [rule.values].flat() : []
    const ownOnly =
      rule &&
      ["in", "eq"].includes(rule.operator) &&
      values.length === 1 &&
      values[0] === caller.sales_channel_id
    if (!ownOnly) {
      return next(
        refuse(
          `A brand team may only create promotions for its own brand (${caller.brand}).`
        )
      )
    }
  }
  next()
}

/** What a promotion reaches: null means everything (no rule narrows it). */
type Reach = { channels: string[] | null; groups: string[] | null; products: string[] | null; from: number; to: number; value: number; code: string }

const valuesOf = (rules: any[] | undefined, attribute: string): string[] | null => {
  const rule = (rules ?? []).find((r: any) => r?.attribute === attribute)
  if (!rule) return null
  return [rule.values].flat().map((v: any) => (typeof v === "string" ? v : v?.value)).filter((v: any) => typeof v === "string")
}
const meet = (a: string[] | null, b: string[] | null) => a === null || b === null || a.some((v) => b.includes(v))

/** The reach of a promotion as it is sent or as it is stored, or null when it gives no percentage. */
export function reachOf(promotion: any, campaign: any): Reach | null {
  const method = promotion?.application_method ?? {}
  if (method.type !== "percentage" || !(Number(method.value) > 0)) return null
  return {
    channels: valuesOf(promotion.rules, "sales_channel_id"),
    groups: valuesOf(promotion.rules, "customer.groups.id"),
    products: valuesOf(method.target_rules, "items.product.id"),
    from: campaign?.starts_at ? new Date(campaign.starts_at).getTime() : -Infinity,
    to: campaign?.ends_at ? new Date(campaign.ends_at).getTime() : Infinity,
    value: Number(method.value),
    code: String(promotion.code ?? ""),
  }
}

/**
 * Which running promotions can land on the same product for the same customer at the same time as this one.
 * Two promotions for different brands, different products or different customer groups, or in periods that do
 * not touch, never add up, and are left out.
 */
export function together(fresh: Reach, running: Reach[]): Reach[] {
  return running.filter(
    (other) =>
      fresh.from <= other.to &&
      other.from <= fresh.to &&
      meet(fresh.channels, other.channels) &&
      meet(fresh.groups, other.groups) &&
      meet(fresh.products, other.products)
  )
}

/**
 * Promotions together give a customer at most the limit that holds for one promotion (the team's answer of
 * 19 Dec 2026). The team hears it when it makes the promotion: one that could add up with running promotions to
 * more than the limit is refused, with the promotions it would add up with.
 */
export async function enforceTogetherLimit(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) {
  const body = (req.body ?? {}) as Record<string, any>
  if (body.status && body.status !== "active") return next()
  try {
    const promotions = req.scope.resolve(Modules.PROMOTION) as any
    let campaign = body.campaign
    if (!campaign && body.campaign_id) {
      campaign = await promotions.retrieveCampaign(body.campaign_id).catch(() => null)
    }
    const fresh = reachOf(body, campaign)
    if (!fresh) return next()
    const stored = await promotions.listPromotions(
      { status: "active" },
      { relations: ["application_method", "application_method.target_rules", "application_method.target_rules.values", "rules", "rules.values", "campaign"], take: 500 }
    )
    const now = Date.now()
    const running = stored
      .map((p: any) => reachOf(p, p.campaign))
      .filter((r: Reach | null): r is Reach => !!r && r.to >= now)
    const others = together(fresh, running)
    const sum = fresh.value + others.reduce((n: number, o: Reach) => n + o.value, 0)
    const max = maxPercentage(LIMITS.max_percentage)
    countCheck("together-limit", max.source)
    if (others.length && sum > max.value) {
      return next(
        refuse(
          `Together with ${others.length === 1 ? "a promotion" : `${others.length} promotions`} that can apply to the same products for the same customers in that period (${others.map((o) => `${o.code}: ${o.value}%`).slice(0, 6).join(", ")}), this would give ${sum}%. Promotions together may give at most ${max.value}%.`
        )
      )
    }
  } catch (error) {
    return next(error as Error)
  }
  next()
}

