import React from 'react'
import ArrowDown from 'lucide-react/icons/arrow-down'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import ArrowUp from 'lucide-react/icons/arrow-up'
import Bell from 'lucide-react/icons/bell'
import Rss from 'lucide-react/icons/rss'
import Bold from 'lucide-react/icons/bold'
import BookMarked from 'lucide-react/icons/book-marked'
import BookOpenText from 'lucide-react/icons/book-open-text'
import Bookmark from 'lucide-react/icons/bookmark'
import Check from 'lucide-react/icons/check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import ChevronLeft from 'lucide-react/icons/chevron-left'
import ChevronRight from 'lucide-react/icons/chevron-right'
import ChevronUp from 'lucide-react/icons/chevron-up'
import CircleCheck from 'lucide-react/icons/circle-check'
import Info from 'lucide-react/icons/info'
import Code from 'lucide-react/icons/code'
import Compass from 'lucide-react/icons/compass'
import Copy from 'lucide-react/icons/copy'
import CornerDownRight from 'lucide-react/icons/corner-down-right'
import Crop from 'lucide-react/icons/crop'
import Ellipsis from 'lucide-react/icons/ellipsis'
import FileText from 'lucide-react/icons/file-text'
import Flag from 'lucide-react/icons/flag'
import Folder from 'lucide-react/icons/folder'
import GitFork from 'lucide-react/icons/git-fork'
import Rabbit from 'lucide-react/icons/rabbit'
import Globe from 'lucide-react/icons/globe'
import Headphones from 'lucide-react/icons/headphones'
import Telescope from 'lucide-react/icons/telescope'
import GraduationCap from 'lucide-react/icons/graduation-cap'
import Heading from 'lucide-react/icons/heading'
import Heart from 'lucide-react/icons/heart'
import History from 'lucide-react/icons/history'
import House from 'lucide-react/icons/house'
import ImagePlus from 'lucide-react/icons/image-plus'
import Italic from 'lucide-react/icons/italic'
import LayoutGrid from 'lucide-react/icons/layout-grid'
import Link2 from 'lucide-react/icons/link-2'
import List from 'lucide-react/icons/list'
import ListOrdered from 'lucide-react/icons/list-ordered'
import Lock from 'lucide-react/icons/lock'
import MessageSquare from 'lucide-react/icons/message-square'
import Mic from 'lucide-react/icons/mic'
import Square from 'lucide-react/icons/square'
import SwitchCamera from 'lucide-react/icons/switch-camera'
import Minus from 'lucide-react/icons/minus'
import Palette from 'lucide-react/icons/palette'
import Pencil from 'lucide-react/icons/pencil'
import Pin from 'lucide-react/icons/pin'
import Plus from 'lucide-react/icons/plus'
import Play from 'lucide-react/icons/play'
import Pause from 'lucide-react/icons/pause'
import Quote from 'lucide-react/icons/quote'
import Repeat2 from 'lucide-react/icons/repeat-2'
import Reply from 'lucide-react/icons/reply'
import Scale from 'lucide-react/icons/scale'
import Search from 'lucide-react/icons/search'
import Settings from 'lucide-react/icons/settings'
import Share2 from 'lucide-react/icons/share-2'
import Smile from 'lucide-react/icons/smile'
import Star from 'lucide-react/icons/star'
import Trash2 from 'lucide-react/icons/trash-2'
import Trophy from 'lucide-react/icons/trophy'
import Underline from 'lucide-react/icons/underline'
import Video from 'lucide-react/icons/video'
import UserCheck from 'lucide-react/icons/user-check'
import UserPlus from 'lucide-react/icons/user-plus'
import Users from 'lucide-react/icons/users'
import X from 'lucide-react/icons/x'
import Lightbulb from 'lucide-react/icons/lightbulb'
import Rocket from 'lucide-react/icons/rocket'
import ShieldCheck from 'lucide-react/icons/shield-check'
import MessageCircle from 'lucide-react/icons/message-circle'
import Handshake from 'lucide-react/icons/handshake'
import Megaphone from 'lucide-react/icons/megaphone'
import Map from 'lucide-react/icons/map'
import MapPin from 'lucide-react/icons/map-pin'
import Calendar from 'lucide-react/icons/calendar'
import Clock from 'lucide-react/icons/clock'
import Gift from 'lucide-react/icons/gift'
import Coins from 'lucide-react/icons/coins'
import Wallet from 'lucide-react/icons/wallet'
import Zap from 'lucide-react/icons/zap'
import Target from 'lucide-react/icons/target'
import Award from 'lucide-react/icons/award'
import Medal from 'lucide-react/icons/medal'
import Crown from 'lucide-react/icons/crown'
import Sparkles from 'lucide-react/icons/sparkles'
import Puzzle from 'lucide-react/icons/puzzle'
import Tag from 'lucide-react/icons/tag'
import Mail from 'lucide-react/icons/mail'
import Music from 'lucide-react/icons/music'
import Gamepad2 from 'lucide-react/icons/gamepad-2'
import Brain from 'lucide-react/icons/brain'
import FlaskConical from 'lucide-react/icons/flask-conical'
import Leaf from 'lucide-react/icons/leaf'
import Sun from 'lucide-react/icons/sun'
import Eye from 'lucide-react/icons/eye'
import EyeOff from 'lucide-react/icons/eye-off'
import KeyRound from 'lucide-react/icons/key-round'
import HandHeart from 'lucide-react/icons/hand-heart'
import PartyPopper from 'lucide-react/icons/party-popper'
import Library from 'lucide-react/icons/library'
import Newspaper from 'lucide-react/icons/newspaper'
import Wrench from 'lucide-react/icons/wrench'
import BadgeCheck from 'lucide-react/icons/badge-check'
import Layers from 'lucide-react/icons/layers'
import ListChecks from 'lucide-react/icons/list-checks'
import PenLine from 'lucide-react/icons/pen-line'

function PortalGrid({ size, className, marker: Marker }) {
  // Match the filled four-tile icon supplied in REACTHOME.
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M4 4h7v7H4V4zm0 9h7v7H4v-7zm9-9h7v7h-7V4z" />
    {Marker ? <Marker x={10} y={10} size={13} strokeWidth={3.6} /> : <path d="M13 13h7v7h-7z" />}
  </svg>
}

function QuestionCircle({ size, className, strokeWidth = 1.8 }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <path d="M12 17h.01" />
  </svg>
}

const icons = {
  search: Search, feed: House, rss: Rss, portals: PortalGrid, link: Link2, copy: Copy, notifications: Bell,
  options: Ellipsis, reply: Reply, like: Heart, bookmark: Bookmark, repost: Repeat2, answer: CircleCheck, check: Check,
  follow: UserPlus, following: UserCheck,
  join: (props) => <PortalGrid {...props} marker={Plus} />,
  joined: (props) => <PortalGrid {...props} marker={Check} />,
  history: History, edit: Pencil, settings: Settings, emoji: Smile, info: Info, question: QuestionCircle,
  arrowUp: ArrowUp, arrowDown: ArrowDown, arrowLeft: ArrowLeft,
  chevronUp: ChevronUp, chevronDown: ChevronDown, chevronLeft: ChevronLeft, chevronRight: ChevronRight, replies: MessageSquare,
  continuation: CornerDownRight, close: X, bold: Bold, italic: Italic, underline: Underline,
  heading: Heading, bulletList: List, orderedList: ListOrdered, blockquote: Quote, codeBlock: Code, horizontalRule: Minus,
  image: ImagePlus, microphone: Mic, camera: Video, switchCamera: SwitchCamera, stop: Square, citation: BookOpenText, footnote: FileText, plus: Plus, play: Play, pause: Pause, palette: Palette, star: Star, members: Users,
  fork: GitFork, rabbit: Rabbit, globe: Globe, grid: LayoutGrid, share: Share2, embed: Code, pin: Pin, trophy: Trophy, compass: Compass, crop: Crop,
  notebook: BookMarked, folder: Folder, lock: Lock, trash: Trash2, flag: Flag, scale: Scale, courses: GraduationCap,
  lightbulb: Lightbulb, rocket: Rocket, shield: ShieldCheck, chat: MessageCircle, handshake: Handshake, megaphone: Megaphone, map: Map, place: MapPin, calendar: Calendar, clock: Clock, gift: Gift, coins: Coins, wallet: Wallet, bolt: Zap, target: Target, award: Award, medal: Medal, crown: Crown, sparkles: Sparkles, puzzle: Puzzle, tag: Tag, mail: Mail, music: Music, gamepad: Gamepad2, brain: Brain, science: FlaskConical, leaf: Leaf, sun: Sun, eye: Eye, eyeOff: EyeOff, key: KeyRound, kindness: HandHeart, celebrate: PartyPopper, library: Library, news: Newspaper, tools: Wrench, verified: BadgeCheck, layers: Layers, checklist: ListChecks, write: PenLine,
  headphones: Headphones, telescope: Telescope,
}

export function GoogleBrandIcon({ size = 18 }) {
  return <svg className="ui-icon" viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
}

export function SheriffBrandIcon({ size = 18 }) {
  return <img className="ui-icon" src="/assets/sheriff-logo.png" alt="" width={size} height={size} decoding="async" aria-hidden="true" />
}

export function Icon({ name, size = 16, className }) {
  const Glyph = icons[name]
  return <Glyph className={className ? `ui-icon ${className}` : 'ui-icon'} size={size} strokeWidth={1.8} aria-hidden="true" />
}

const subjectGlyphPaths = {
  'art-design-and-architecture': <><circle cx="13.5" cy="6.5" r="1" /><circle cx="17.5" cy="10.5" r="1" /><circle cx="8.5" cy="7.5" r="1" /><circle cx="6.5" cy="12.5" r="1" /><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.7 1.7-1.7h2c3.1 0 5.6-2.5 5.6-5.6C22 6 17.5 2 12 2z" /></>,
  'computing-and-information': <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  'earth-environment-and-agriculture': <><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z" /><path d="M2 21c0-3 1.9-5.5 5.1-6.1C9.5 14.4 12 13 13 12" /></>,
  'economics-business-and-work': <><rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" /></>,
  'education-and-learning': <><path d="M22 10 12 5 2 10l10 5 10-5z" /><path d="M6 12v5c3 2 9 2 12 0v-5" /></>,
  'engineering-industry-and-infrastructure': <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" />,
  'everyday-life-and-practical-skills': <><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>,
  'geography-and-places': <><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" /><circle cx="12" cy="10" r="3" /></>,
  'health-medicine-and-psychology': <><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z" /><path d="M3.2 12h4.3l1.5-3 2 6 1.5-3h8.3" /></>,
  'history-and-archaeology': <path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l9 5H3z" />,
  'language-literature-and-writing': <><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></>,
  'life-sciences': <><path d="M2 15c6.7-6 13.3 0 20-6M2 9c6.7 6 13.3 0 20 6" /><path d="M5 10.5v3M19 10.5v3" /></>,
  'mathematics-and-statistics': <path d="M18 7V4H6l6 8-6 8h12v-3" />,
  'music-performance-and-media': <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>,
  'people-and-biography': <><circle cx="12" cy="8" r="4" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  'philosophy-religion-and-belief': <><path d="M9 18h6M10 22h4" /><path d="M15.1 14c.2-1 .7-1.7 1.4-2.5A4.6 4.6 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" /></>,
  'physical-and-space-sciences': <><circle cx="12" cy="12" r="1" /><ellipse cx="12" cy="12" rx="10" ry="4.2" /><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(60 12 12)" /><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(120 12 12)" /></>,
  'politics-law-and-public-affairs': <><path d="M12 3v18M7 21h10M5 7h14" /><path d="M5 7l-2 7h4zM19 7l-2 7h4z" /></>,
  'society-and-culture': <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>,
  'sports-games-and-recreation': <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.8 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.2.6 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0z" />,
}

export function SubjectGlyph({ slug, size = 18 }) {
  const paths = subjectGlyphPaths[slug]
  return <svg width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths ?? <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>}
  </svg>
}
