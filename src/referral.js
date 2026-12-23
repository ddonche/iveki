import QRCode from 'qrcode'

// A member's permanent invite link and its QR code. The link is the registration page with their referral code, which already
// shows who invited you and carries the code through sign-in with Google.
export async function memberReferral(db, accountId, origin) {
  const { rows: [account] } = await db.query('SELECT a.referral_code, p.display_name FROM iveki.accounts a JOIN iveki.profiles p ON p.account_id = a.id WHERE a.id = $1', [accountId])
  if (!account) return null
  const link = new URL('/register', origin)
  link.searchParams.set('invite', account.referral_code)
  const svg = await QRCode.toString(link.href, { type: 'svg', width: 240, margin: 2, errorCorrectionLevel: 'M' })
  return { code: account.referral_code, name: account.display_name, link: link.href, host: link.host, svg }
}
