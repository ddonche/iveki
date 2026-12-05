import { randomInt } from 'node:crypto'
import { readdirSync } from 'node:fs'

export const defaultAvatars = readdirSync(new URL('../public/avatars/', import.meta.url))
  .filter(file => /^[0-9]{2}-[a-z][a-z0-9-]*\.png$/.test(file)).sort()

export function randomDefaultAvatar() {
  return defaultAvatars[randomInt(defaultAvatars.length)]
}

export function defaultAvatarFor(user) {
  if (defaultAvatars.includes(user.default_avatar)) return user.default_avatar
  const account = user.account_id ?? user.actor_id ?? user.id ?? ''
  const index = (Number.parseInt(account.slice(0, 8), 16) || 0) % defaultAvatars.length
  return defaultAvatars[index]
}

export const defaultAvatarPath = file => `/assets/avatars/${file}`
