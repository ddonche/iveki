import React from 'react'
import ArrowDown from 'lucide-react/icons/arrow-down'
import ArrowLeft from 'lucide-react/icons/arrow-left'
import ArrowUp from 'lucide-react/icons/arrow-up'
import Bell from 'lucide-react/icons/bell'
import Bold from 'lucide-react/icons/bold'
import BookOpenText from 'lucide-react/icons/book-open-text'
import Bookmark from 'lucide-react/icons/bookmark'
import Check from 'lucide-react/icons/check'
import ChevronDown from 'lucide-react/icons/chevron-down'
import ChevronRight from 'lucide-react/icons/chevron-right'
import ChevronUp from 'lucide-react/icons/chevron-up'
import CircleCheck from 'lucide-react/icons/circle-check'
import Info from 'lucide-react/icons/info'
import Code from 'lucide-react/icons/code'
import Copy from 'lucide-react/icons/copy'
import CornerDownRight from 'lucide-react/icons/corner-down-right'
import Ellipsis from 'lucide-react/icons/ellipsis'
import FileText from 'lucide-react/icons/file-text'
import GitFork from 'lucide-react/icons/git-fork'
import Heading from 'lucide-react/icons/heading'
import Heart from 'lucide-react/icons/heart'
import History from 'lucide-react/icons/history'
import House from 'lucide-react/icons/house'
import ImagePlus from 'lucide-react/icons/image-plus'
import Italic from 'lucide-react/icons/italic'
import Link2 from 'lucide-react/icons/link-2'
import List from 'lucide-react/icons/list'
import ListOrdered from 'lucide-react/icons/list-ordered'
import MessageSquare from 'lucide-react/icons/message-square'
import Minus from 'lucide-react/icons/minus'
import Palette from 'lucide-react/icons/palette'
import Pencil from 'lucide-react/icons/pencil'
import Pin from 'lucide-react/icons/pin'
import Plus from 'lucide-react/icons/plus'
import Play from 'lucide-react/icons/play'
import Quote from 'lucide-react/icons/quote'
import Repeat2 from 'lucide-react/icons/repeat-2'
import Reply from 'lucide-react/icons/reply'
import Search from 'lucide-react/icons/search'
import Settings from 'lucide-react/icons/settings'
import Share2 from 'lucide-react/icons/share-2'
import Smile from 'lucide-react/icons/smile'
import Star from 'lucide-react/icons/star'
import Underline from 'lucide-react/icons/underline'
import UserCheck from 'lucide-react/icons/user-check'
import UserPlus from 'lucide-react/icons/user-plus'
import Users from 'lucide-react/icons/users'
import X from 'lucide-react/icons/x'

function PortalGrid({ size, className, joined = false }) {
  // Match the filled four-tile icon supplied in REACTHOME.
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M4 4h7v7H4V4zm0 9h7v7H4v-7zm9-9h7v7h-7V4z" />
    {joined ? <Check x={11} y={11} size={11} strokeWidth={4} /> : <path d="M13 13h7v7h-7z" />}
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
  search: Search, feed: House, portals: PortalGrid, link: Link2, copy: Copy, notifications: Bell,
  options: Ellipsis, reply: Reply, like: Heart, bookmark: Bookmark, repost: Repeat2, answer: CircleCheck,
  follow: UserPlus, following: UserCheck, join: PortalGrid, joined: (props) => <PortalGrid {...props} joined />,
  history: History, edit: Pencil, settings: Settings, emoji: Smile, info: Info, question: QuestionCircle,
  arrowUp: ArrowUp, arrowDown: ArrowDown, arrowLeft: ArrowLeft,
  chevronUp: ChevronUp, chevronDown: ChevronDown, chevronRight: ChevronRight, replies: MessageSquare,
  continuation: CornerDownRight, close: X, bold: Bold, italic: Italic, underline: Underline,
  heading: Heading, bulletList: List, orderedList: ListOrdered, blockquote: Quote, codeBlock: Code, horizontalRule: Minus,
  image: ImagePlus, citation: BookOpenText, footnote: FileText, plus: Plus, play: Play, palette: Palette, star: Star, members: Users,
  fork: GitFork, share: Share2, pin: Pin,
}

export function Icon({ name, size = 16, className }) {
  const Glyph = icons[name]
  return <Glyph className={className ? `ui-icon ${className}` : 'ui-icon'} size={size} strokeWidth={1.8} aria-hidden="true" />
}
