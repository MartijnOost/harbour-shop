import { loadEnv, defineConfig } from '@medusajs/framework/utils'
import { MICROSOFT, MICROSOFT_PROVIDER, microsoftIsOn } from './src/lib/microsoft-config'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

const withMicrosoft = microsoftIsOn(process.env.ADMIN_CORS)

module.exports = defineConfig({
  admin: {
    // The admin dashboard is on unless the setting says otherwise. It asks its own server.
    backendUrl: process.env.ADMIN_BACKEND_URL || '/',
    disable: process.env.DISABLE_MEDUSA_ADMIN === 'true',
  },
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    redisUrl: process.env.REDIS_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
      // Microsoft is for the people of the admin screen, never for customers. It lets in only who has a shop login.
      authMethodsPerActor: {
        user: withMicrosoft ? ['emailpass', MICROSOFT_PROVIDER] : ['emailpass'],
        customer: ['emailpass'],
      },
      requireActorAssociation: { [MICROSOFT_PROVIDER]: true },
    }
  },
  // Naming the providers replaces Medusa's own list, so the password stands here too.
  modules: withMicrosoft
    ? [
        {
          resolve: '@medusajs/medusa/auth',
          options: {
            mfa: { encryption_key: process.env.AUTH_MFA_ENCRYPTION_KEY },
            providers: [
              { resolve: '@medusajs/medusa/auth-emailpass', id: 'emailpass' },
              { resolve: './src/modules/microsoft-sign-in', id: MICROSOFT_PROVIDER, options: MICROSOFT },
            ],
          },
        },
      ]
    : [],
})
