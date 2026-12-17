import * as oidc from 'openid-client'
import { accountForIdentity, fail, opaqueToken, tokenHash } from './accounts.js'

export const sheriffIssuer = 'https://ukyjfstfoaybvzwplrwx.supabase.co/auth/v1'
export const sheriffAccountUrl = 'https://sheriffcloud.com/howdy/account.html'

export function createOidc(db, env, origin, fetchProvider) {
  const { OIDC_ISSUER: configuredIssuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: secret } = env
  if (!configuredIssuer && !clientId && !secret) return null
  const issuer = configuredIssuer || sheriffIssuer
  if (!clientId || new URL(issuer).protocol !== 'https:') {
    throw new Error('Set OIDC_ISSUER to an HTTPS issuer and provide OIDC_CLIENT_ID')
  }
  const usesSheriff = issuer === sheriffIssuer
  let clientAuth = secret ? oidc.ClientSecretBasic(secret) : oidc.None()
  if (secret && usesSheriff) {
    // Sheriff's Supabase endpoint decodes Basic credentials without URL-decoding each field.
    const authorization = `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`
    clientAuth = (_issuer, _client, _body, headers) => { headers.set('authorization', authorization) }
  }
  const callback = new URL('/auth/callback', origin).href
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
    label: env.OIDC_LABEL || (usesSheriff ? 'Continue with Google via Sheriff' : 'Continue with single sign-on'),
    async begin({ inviteCode = '' } = {}) {
      const config = await configuration()
      const state = opaqueToken()
      const nonce = oidc.randomNonce()
      const verifier = oidc.randomPKCECodeVerifier()
      const challenge = await oidc.calculatePKCECodeChallenge(verifier)
      await db.query('DELETE FROM iveki.authorization_requests WHERE expires_at <= now()')
      await db.query(`
        INSERT INTO iveki.authorization_requests (state_hash, code_verifier, nonce, invite_code, expires_at)
        VALUES ($1, $2, $3, $4, now() + interval '10 minutes')`, [tokenHash(state), verifier, nonce, inviteCode || null])
      return {
        state,
        url: oidc.buildAuthorizationUrl(config, {
          redirect_uri: callback, scope: 'openid email', state, nonce,
          code_challenge: challenge, code_challenge_method: 'S256',
        }).href,
      }
    },
    async finish(requestUrl, state) {
      const url = new URL(requestUrl, origin)
      if (!state || url.searchParams.get('state') !== state) throw fail(400, 'This sign-in session is invalid or expired.')
      const { rows: [request] } = await db.query(`
        DELETE FROM iveki.authorization_requests WHERE state_hash = $1 AND expires_at > now()
        RETURNING code_verifier, nonce, invite_code`, [tokenHash(state)])
      if (!request) throw fail(400, 'This sign-in session is invalid or expired.')
      if (url.searchParams.get('error') === 'access_denied') throw fail(400, 'Sign-in was canceled.')
      const canonicalUrl = new URL(callback)
      canonicalUrl.search = url.search
      const config = await configuration()
      const result = await oidc.authorizationCodeGrant(config, canonicalUrl, {
        pkceCodeVerifier: request.code_verifier, expectedState: state, expectedNonce: request.nonce,
        idTokenExpected: true,
      }).catch(error => {
        if (error.code === 'OAUTH_JWT_CLAIM_COMPARISON_FAILED' || error.code === 'OAUTH_INVALID_RESPONSE') {
          throw fail(400, 'This sign-in could not be verified. Start again from Iveki.')
        }
        throw error
      })
      const identity = result.claims()
      return accountForIdentity(db, identity.iss, identity.sub, {
        email: typeof identity.email === 'string' ? identity.email : '',
        inviteCode: request.invite_code ?? '',
        ignoreInvalidInviteWhenOpen: true,
      })
    },
  }
}
