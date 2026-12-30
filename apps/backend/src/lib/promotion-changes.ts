/**
 * The rules for promotions and campaigns, held against what the shop would have after a call.
 *
 * harbour-rules.ts says what the rules are. This file holds them on every call that makes or changes a
 * promotion or a campaign, whoever asks:
 * - the state after the call is worked out first, and refused when it breaks a rule;
 * - such calls go one at a time, so each is checked against what the one before it left.
 *
 * What only makes a discount smaller, shorter or stops it always goes through, also for a promotion from
 * before these checks that breaks a rule today.
 */
import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  NEEDS_CAMPAIGN,
  campaignWindowError,
  percentageError,
  reachOf,
  refuse,
  togetherError,
  type Reach,
} from "./harbour-rules"

type Dates = { starts_at?: unknown; ends_at?: unknown }
type Campaign = Dates & { id?: string }
type Promotion = {
  id?: string
  code?: string
  status?: string
  campaign_id?: string | null
  campaign?: Campaign | null
  application_method?: { type?: string; value?: unknown; target_rules?: any[] } | null
  rules?: any[]
}

const time = (date: unknown) => new Date(date as string).getTime()
const isOn = (promotion: Promotion) => promotion.status === "active"
const reach = (promotion: Promotion) => reachOf(promotion, promotion.campaign)

/** What is running or still to come, without the promotions that are being changed. */
const runningNextTo = (active: Promotion[], now: number, ...changed: Promotion[]) =>
  active
    .filter((p) => !changed.some((c) => c.id && c.id === p.id))
    .map(reach)
    .filter((r): r is Reach => !!r && r.to >= now)

/** Only its name or its height went down: it reaches nobody and nothing it did not reach before. */
function onlyLess(before: Promotion, after: Promotion) {
  const was = reach(before)
  const is = reach(after)
  if (!isOn(before) || !was || !is || is.value > was.value) {
    return false
  }
  const where = ({ channels, groups, products, from, to }: Reach) =>
    JSON.stringify([channels, groups, products, String(from), String(to)])
  return where(was) === where(is)
}

/** What is wrong with a promotion as it would be after a change, or null. `active` are the promotions that are on. */
export function promotionChangeError(
  before: Promotion,
  after: Promotion,
  active: Promotion[],
  now: number = Date.now()
): string | null {
  const was = before.application_method ?? {}
  const is = after.application_method ?? {}
  const turnedOn = isOn(after) && !isOn(before)
  if (turnedOn || is.type !== was.type || Number(is.value) !== Number(was.value)) {
    const wrong = percentageError(is)
    if (wrong) {
      return wrong
    }
  }
  if (!isOn(after)) {
    return null
  }
  if (turnedOn || (after.campaign_id ?? null) !== (before.campaign_id ?? null)) {
    if (!after.campaign) {
      return NEEDS_CAMPAIGN
    }
    const wrong = campaignWindowError(
      after.campaign.starts_at as string,
      after.campaign.ends_at as string
    )
    if (wrong) {
      return wrong
    }
  }
  if (onlyLess(before, after)) {
    return null
  }
  const fresh = reach(after)
  return fresh ? togetherError(fresh, runningNextTo(active, now, after)) : null
}

/** What is wrong with new dates for a campaign, or null. `active` are all promotions that are on. */
export function campaignChangeError(
  before: Campaign,
  after: Campaign,
  active: Promotion[],
  now: number = Date.now()
): string | null {
  const same = (a: unknown, b: unknown) => (a && b ? time(a) === time(b) : !a && !b)
  if (same(before.starts_at, after.starts_at) && same(before.ends_at, after.ends_at)) {
    return null
  }
  // Otherwise a campaign that runs could be moved along, a month at a time, and never end.
  if (before.starts_at && time(before.starts_at) <= now && !same(before.starts_at, after.starts_at)) {
    return "A campaign that has started keeps its start date."
  }
  const shorter =
    before.starts_at && before.ends_at && after.starts_at && after.ends_at &&
    time(after.starts_at) >= time(before.starts_at) &&
    time(after.ends_at) <= time(before.ends_at) &&
    time(after.ends_at) > time(after.starts_at)
  if (shorter) {
    return null
  }
  const wrong = campaignWindowError(after.starts_at as string, after.ends_at as string)
  if (wrong) {
    return wrong
  }
  const then = active.map((p) => (p.campaign_id === before.id ? { ...p, campaign: after } : p))
  return firstTogetherError(then.filter((p) => p.campaign_id === before.id), then, now)
}

function firstTogetherError(changed: Promotion[], active: Promotion[], now: number) {
  for (const promotion of changed) {
    const fresh = reach(promotion)
    const wrong = fresh ? togetherError(fresh, runningNextTo(active, now, promotion)) : null
    if (wrong) {
      return wrong
    }
  }
  return null
}

/** What is wrong with putting promotions in a campaign or taking them out, or null. */
export function campaignPromotionsError(
  campaign: Campaign,
  { add, remove }: { add: string[]; remove: string[] },
  active: Promotion[],
  now: number = Date.now()
): string | null {
  if (active.some((p) => remove.includes(p.id!) && p.campaign_id === campaign.id)) {
    return NEEDS_CAMPAIGN
  }
  const moved = active.filter((p) => add.includes(p.id!) && p.campaign_id !== campaign.id)
  if (!moved.length) {
    return null
  }
  const wrong = campaignWindowError(campaign.starts_at as string, campaign.ends_at as string)
  if (wrong) {
    return wrong
  }
  const then = active.map((p) =>
    moved.includes(p) ? { ...p, campaign_id: campaign.id, campaign } : p
  )
  return firstTogetherError(then.filter((p) => add.includes(p.id!)), then, now)
}

/** What is wrong with removing a campaign, or null: a promotion that is on would stay without an end. */
export function campaignRemovalError(id: string, active: Promotion[]): string | null {
  const left = active.filter((p) => p.campaign_id === id)
  return left.length
    ? `This campaign still has ${left.length === 1 ? "a promotion that is" : "promotions that are"} on (${left.map((p) => p.code).slice(0, 6).join(", ")}). Remove ${left.length === 1 ? "it" : "them"} or turn ${left.length === 1 ? "it" : "them"} off first.`
    : null
}

/** The rules of a promotion as they would be after a call on .../rules/batch or .../target-rules/batch. */
export function rulesAfter(rules: any[], change: { create?: any[]; update?: any[]; delete?: string[] }) {
  const gone = change.delete ?? []
  return rules
    .filter((rule) => !gone.includes(rule.id))
    .map((rule) => {
      const sent = Object.entries((change.update ?? []).find((u) => u.id === rule.id) ?? {})
      return { ...rule, ...Object.fromEntries(sent.filter(([, value]) => value !== undefined)) }
    })
    .concat(change.create ?? [])
}

const RELATIONS = [
  "application_method",
  "application_method.target_rules",
  "application_method.target_rules.values",
  "rules",
  "rules.values",
  "campaign",
]

const shopOf = (req: MedusaRequest) => {
  const promotions = req.scope.resolve(Modules.PROMOTION) as any
  return {
    promotion: async (id: string): Promise<Promotion | undefined> =>
      (await promotions.listPromotions({ id }, { relations: RELATIONS }))[0],
    campaign: async (id: string): Promise<Campaign | undefined> =>
      (await promotions.listCampaigns({ id }))[0],
    active: async (): Promise<Promotion[]> => {
      const all: Promotion[] = []
      for (;;) {
        const page = await promotions.listPromotions(
          { status: "active" },
          { relations: RELATIONS, take: 500, skip: all.length, order: { id: "ASC" } }
        )
        all.push(...page)
        if (page.length < 500) {
          return all
        }
      }
    },
  }
}

const TURN = "harbour-promotion-rules"
/** How long a call waits for its turn, in seconds. */
const WAIT = 20
/** A call that never answers gives up its turn after this many milliseconds. */
const HOLD = 60_000

type Shop = ReturnType<typeof shopOf>
type Check = (body: Record<string, any>, id: string, shop: Shop) => Promise<string | null>

/**
 * Runs a check, and keeps the turn until the shop has answered the call it checked. The turn ends when the
 * answer is given, not when the caller goes away: the shop finishes what it started either way.
 */
export const inTurn =
  (check: Check) =>
  async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const locking = req.scope.resolve(Modules.LOCKING)
    let hadTurn = false
    try {
      await locking.execute(
        TURN,
        async () => {
          hadTurn = true
          const wrong = await check((req.body ?? {}) as Record<string, any>, req.params.id, shopOf(req))
          if (wrong) {
            throw refuse(wrong)
          }
          await new Promise<void>((done) => {
            const late = setTimeout(done, HOLD)
            const end = res.end.bind(res) as (...args: any[]) => any
            res.end = ((...args: any[]) => {
              clearTimeout(late)
              done()
              return end(...args)
            }) as typeof res.end
            next()
          })
        },
        { timeout: WAIT }
      )
    } catch (error) {
      next(
        hadTurn
          ? (error as Error)
          : new MedusaError(
              MedusaError.Types.CONFLICT,
              "Other changes to promotions are still being made. Try again in a moment."
            )
      )
    }
  }

/** POST /admin/promotions, after enforcePromotionLimits. */
export const enforceTogetherLimit = inTurn(async (body, _id, shop) => {
  if (body.status && body.status !== "active") {
    return null
  }
  const campaign = body.campaign ?? (body.campaign_id ? await shop.campaign(body.campaign_id) : null)
  const fresh = reachOf(body, campaign)
  return fresh ? togetherError(fresh, runningNextTo(await shop.active(), Date.now())) : null
})

/** POST /admin/promotions/:id. What is not there is left to the shop's own answer, here and below. */
export const enforcePromotionChange = inTurn(async (body, id, shop) => {
  const before = await shop.promotion(id)
  if (!before) {
    return null
  }
  const after: Promotion = {
    ...before,
    status: body.status ?? before.status,
    application_method: {
      ...before.application_method,
      type: body.application_method?.type ?? before.application_method?.type,
      value: body.application_method?.value ?? before.application_method?.value,
    },
  }
  if (body.campaign_id !== undefined) {
    after.campaign_id = body.campaign_id
    after.campaign = body.campaign_id ? await shop.campaign(body.campaign_id) : null
  }
  return promotionChangeError(before, after, await shop.active())
})

const enforceRulesChange = (where: "rules" | "target_rules") =>
  inTurn(async (body, id, shop) => {
    const before = await shop.promotion(id)
    if (!before) {
      return null
    }
    const after: Promotion =
      where === "rules"
        ? { ...before, rules: rulesAfter(before.rules ?? [], body) }
        : {
            ...before,
            application_method: {
              ...before.application_method,
              target_rules: rulesAfter(before.application_method?.target_rules ?? [], body),
            },
          }
    return promotionChangeError(before, after, await shop.active())
  })

/** POST /admin/promotions/:id/rules/batch: for whom a promotion is. */
export const enforceAudienceChange = enforceRulesChange("rules")
/** POST /admin/promotions/:id/target-rules/batch: on which products it is. */
export const enforceTargetChange = enforceRulesChange("target_rules")

/** POST /admin/campaigns/:id. */
export const enforceCampaignChange = inTurn(async (body, id, shop) => {
  const before = await shop.campaign(id)
  if (!before) {
    return null
  }
  const after = {
    ...before,
    starts_at: body.starts_at === undefined ? before.starts_at : body.starts_at,
    ends_at: body.ends_at === undefined ? before.ends_at : body.ends_at,
  }
  return campaignChangeError(before, after, await shop.active())
})

/** POST /admin/campaigns/:id/promotions. */
export const enforceCampaignPromotions = inTurn(async (body, id, shop) => {
  const campaign = await shop.campaign(id)
  if (!campaign) {
    return null
  }
  const ids = (list: unknown) => (Array.isArray(list) ? list : [])
  return campaignPromotionsError(
    campaign,
    { add: ids(body.add), remove: ids(body.remove) },
    await shop.active()
  )
})

/** DELETE /admin/campaigns/:id. */
export const enforceCampaignRemoval = inTurn(async (_body, id, shop) =>
  campaignRemovalError(id, await shop.active())
)
