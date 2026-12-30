import { configureStoreSearch, defineMiddlewares } from '@medusajs/framework/http'
import {
  enforceCampaignLimits,
  enforceCustomerChangeLimits,
  enforceProductChangeLimits,
  enforcePromotionLimits,
  enforceTeamRights,
  enforceVariantChangeLimits,
} from '../lib/harbour-rules'
import {
  enforceAudienceChange,
  enforceCampaignChange,
  enforceCampaignPromotions,
  enforceCampaignRemoval,
  enforcePromotionChange,
  enforceTargetChange,
  enforceTogetherLimit,
} from '../lib/promotion-changes'
import { knowThisBrowser } from '../lib/microsoft-browser'

export default defineMiddlewares({
  routes: [
    // The product index declares filterable `status` and `sales_channel_ids`, so
    // the route narrows it to published products in the key's sales channels.
    {
      method: ['POST'],
      matcher: '/store/search',
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    // Harbour: team rights on the whole Admin API, then limits on what may be created or changed.
    {
      matcher: '/admin/*',
      middlewares: [enforceTeamRights],
    },
    // Signing in with Microsoft: the answer counts only in the browser that asked.
    {
      method: ['POST'],
      matcher: '/auth/user/microsoft',
      middlewares: [knowThisBrowser('start')],
    },
    {
      method: ['GET', 'POST'],
      matcher: '/auth/user/microsoft/callback',
      middlewares: [knowThisBrowser('answer')],
    },
    {
      method: ['POST'],
      matcher: '/admin/harbour/microsoft/start',
      middlewares: [knowThisBrowser('start')],
    },
    {
      method: ['POST'],
      matcher: '/admin/harbour/microsoft',
      middlewares: [knowThisBrowser('answer')],
    },
    {
      method: ['POST'],
      matcher: '/admin/campaigns',
      middlewares: [enforceCampaignLimits],
    },
    {
      method: ['POST'],
      matcher: '/admin/promotions',
      middlewares: [enforcePromotionLimits, enforceTogetherLimit],
    },
    // The same limits hold when a promotion or a campaign is changed.
    {
      method: ['POST'],
      matcher: '/admin/promotions/:id',
      middlewares: [enforcePromotionChange],
    },
    {
      method: ['POST'],
      matcher: '/admin/promotions/:id/rules/batch',
      middlewares: [enforceAudienceChange],
    },
    {
      method: ['POST'],
      matcher: '/admin/promotions/:id/target-rules/batch',
      middlewares: [enforceTargetChange],
    },
    {
      method: ['POST'],
      matcher: '/admin/campaigns/:id',
      middlewares: [enforceCampaignChange],
    },
    {
      method: ['POST'],
      matcher: '/admin/campaigns/:id/promotions',
      middlewares: [enforceCampaignPromotions],
    },
    {
      method: ['DELETE'],
      matcher: '/admin/campaigns/:id',
      middlewares: [enforceCampaignRemoval],
    },
    {
      method: ['POST'],
      matcher: '/admin/products/:id',
      middlewares: [enforceProductChangeLimits],
    },
    {
      method: ['POST'],
      matcher: '/admin/products/:id/variants/:variant_id',
      middlewares: [enforceVariantChangeLimits],
    },
    {
      method: ['POST'],
      matcher: '/admin/customers/:id',
      middlewares: [enforceCustomerChangeLimits],
    },
  ],
})
