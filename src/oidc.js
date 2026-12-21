import * as oidc from 'openid-client'
import { accountForIdentity, fail, opaqueToken, tokenHash } from './accounts.js'

export const sheriffIssuer = 'https://ukyjfstfoaybvzwplrwx.supabase.co/auth/v1'
export const sheriffAccountUrl = 'https://sheriffcloud.com/howdy/account.html'
export const googleIssuer = 'https://accounts.google.com'

function createOidcProvider(db, { provider, issuer, clientId, secret, label, callbackPath, scope = 'openid email', usesSheriff = false }, origin, fetchProvider) {
  if (!clientId || new URL(issuer).protocol !== 'https:') {
    throw new Error(`Set HTTPS issuer and client ID for ${provider} OIDC`)
  }
  let clientAuth = secret
    ? (provider === 'google' ? oidc.ClientSecretPost(secret) : oidc.ClientSecretBasic(secret))
    : oidc.None()
  if (secret && usesSheriff) {
    // Sheriff's Supabase endpoint decodes Basic credentials without URL-decoding each field.
    const authorization = `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`
    clientAuth = (_issuer, _client, _body, headers) => { headers.set('authorization', authorization) }
  }
  const callback = new URL(callbackPath, origin).href
  let discovered
  function configuration() {
    discovered ??= oidc.discovery(
      new URL(issuer), clientId, secret ? { client_secret: secret } : undefined,
      clientAuth,
      { execute: [oidc.enableNonRepudiationChecks], [oidc.customFetch]: fetchProvider }
    ).catch(error => {
      discovered = undefined
      throw error
    })
    return discovered
  }
  return {
    provider,
    label,
    async begin({ inviteCode = '' } = {}) {
      const config = await configuration()
      const state = opaqueToken()
      const nonce = oidc.randomNonce()
      const verifier = oidc.randomPKCECodeVerifier()
      const challenge = await oidc.calculatePKCECodeChallenge(verifier)
      await db.query('DELETE FROM iveki.authorization_requests WHERE expires_at <= now()')
      await db.query(`
        INSERT INTO iveki.authorization_requests (state_hash, code_verifier, nonce, invite_code, provider, expires_at)
        VALUES ($1, $2, $3, $4, $5, now() + interval '10 minutes')`, [tokenHash(state), verifier, nonce, inviteCode || null, provider])
      return {
        state,
        url: oidc.buildAuthorizationUrl(config, {
          redirect_uri: callback, scope, state, nonce,
          code_challenge: challenge, code_challenge_method: 'S256',
        }).href,
      }
    },
    async finish(requestUrl, state) {
      const url = new URL(requestUrl, origin)
      if (!state || url.searchParams.get('state') !== state) throw fail(400, 'This sign-in session is invalid or expired.')
      const { rows: [request] } = await db.query(`
        DELETE FROM iveki.authorization_requests WHERE state_hash = $1 AND provider = $2 AND expires_at > now()
        RETURNING code_verifier, nonce, invite_code`, [tokenHash(state), provider])
      if (!request) throw fail(400, 'This sign-in session is invalid or expired.')
      if (url.searchParams.get('error') === 'access_denied') throw fail(400, 'Sign-in was canceled.')
      const canonicalUrl = new URL(callback)
      canonicalUrl.search = url.search
      const config = await configuration()
      const result = await oidc.authorizationCodeGrant(config, canonicalUrl, {
        pkceCodeVerifier: request.code_verifier, expectedState: state, expectedNonce: request.nonce,
        idTokenExpected: true,
      }).catch(error => {
        console.error(`OIDC ${provider} token exchange failed:`, error.code ?? error.name, error.error ?? '', error.error_description ?? error.message)
        if (error.code === 'OAUTH_JWT_CLAIM_COMPARISON_FAILED' || error.code === 'OAUTH_INVALID_RESPONSE') {
          throw fail(400, 'This sign-in could not be verified. Start again from Iveki.')
        }
        if (error instanceof oidc.ResponseBodyError || error.code === 'OAUTH_RESPONSE_BODY_ERROR') {
          const reason = error.error ? ` (${error.error})` : ''
          throw fail(400, `Google/SSO sign-in was rejected by the provider${reason}. Check OAuth client credentials and try again.`)
        }
        throw error
      })
      const identity = result.claims()
      const email = typeof identity.email === 'string' ? identity.email : ''
      const emailVerified = identity.email_verified === true || (usesSheriff && identity.email_verified !== false && Boolean(email))
      return accountForIdentity(db, identity.iss, identity.sub, {
        email,
        emailVerified,
        inviteCode: request.invite_code ?? '',
        ignoreInvalidInviteWhenOpen: true,
      })
    },
  }
}

export function createOidc(db, env, origin, fetchProvider) {
  const { OIDC_ISSUER: configuredIssuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: secret } = env
  if (!configuredIssuer && !clientId && !secret) return null
  const issuer = configuredIssuer || sheriffIssuer
  const usesSheriff = issuer === sheriffIssuer
  return createOidcProvider(db, {
    provider: 'oidc',
    issuer,
    clientId,
    secret,
    label: env.OIDC_LABEL || (usesSheriff ? 'Continue with Sheriff' : 'Continue with single sign-on'),
    callbackPath: '/auth/callback',
    scope: 'openid email',
    usesSheriff,
  }, origin, fetchProvider)
}

export function createGoogleOidc(db, env, origin, fetchProvider) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  const secret = env.GOOGLE_CLIENT_SECRET?.trim()
  if (!clientId && !secret) return null
  if (!clientId || !secret) {
    throw new Error('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Google sign-in')
  }
  return createOidcProvider(db, {
    provider: 'google',
    issuer: env.GOOGLE_ISSUER?.trim() || googleIssuer,
    clientId,
    secret,
    label: 'Continue with Google',
    callbackPath: '/auth/google/callback',
    scope: 'openid email profile',
  }, origin, fetchProvider)
}
