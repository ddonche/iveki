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
import Palette from 'lucide-react/icons/palette'
import Pencil from 'lucide-react/icons/pencil'
import Plus from 'lucide-react/icons/plus'
import Play from 'lucide-react/icons/play'
import Quote from 'lucide-react/icons/quote'
import Repeat2 from 'lucide-react/icons/repeat-2'
import Reply from 'lucide-react/icons/reply'
import Search from 'lucide-react/icons/search'
import Settings from 'lucide-react/icons/settings'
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

const icons = {
  search: Search, feed: House, portals: PortalGrid, link: Link2, copy: Copy, notifications: Bell,
  options: Ellipsis, reply: Reply, like: Heart, bookmark: Bookmark, repost: Repeat2, answer: CircleCheck,
  follow: UserPlus, following: UserCheck, join: PortalGrid, joined: (props) => <PortalGrid {...props} joined />,
  history: History, edit: Pencil, settings: Settings, emoji: Smile, info: Info,
  arrowUp: ArrowUp, arrowDown: ArrowDown, arrowLeft: ArrowLeft,
  chevronUp: ChevronUp, chevronDown: ChevronDown, chevronRight: ChevronRight, replies: MessageSquare,
  continuation: CornerDownRight, close: X, bold: Bold, italic: Italic, underline: Underline,
  heading: Heading, bulletList: List, orderedList: ListOrdered, blockquote: Quote, codeBlock: Code,
  image: ImagePlus, citation: BookOpenText, footnote: FileText, plus: Plus, play: Play, palette: Palette, star: Star, members: Users,
}

export function Icon({ name, size = 16, className }) {
  const Glyph = icons[name]
  return <Glyph className={className ? `ui-icon ${className}` : 'ui-icon'} size={size} strokeWidth={1.8} aria-hidden="true" />
}

export function IvekiMark({ className }) {
  return <svg className={className} viewBox="0 0 963.89 968.21" fill="currentColor" shapeRendering="geometricPrecision" aria-hidden="true">
    <path d="M269.59,580.12c-31.48,20.54-73.62,46.56-109.08,55-28.69,6.83-56.88,1.28-72.27-24.5-7.8-13.06-11.89-27.14-13.62-42.53-2.79-24.77-1.51-49.19,2.81-73.92,18.16-103.8,80.83-195.91,170.73-250.3,90.64-54.83,201.35-63.02,299.08-21.96,35.94,15.1,69.04,36.02,97.89,63.8l-69.83,59.33c-62.77,53.33-126.68,104.62-192.42,154.39-37.31,27.88-74.41,55.31-113.29,80.68Z" />
    <path d="M536.7,623.33c-32.6-2.99-67.58,10.73-97.26,24.95-68.29,32.73-140.48,83.34-201.24,129.57-51.89,39.48-102.25,79.88-152.41,121.4l-60.73,50.28c-8.39,6.3-15.34,13.85-25.06,18.66,54.16-62.06,109.85-121.06,167.6-179.02l177.65-178.3,119.4-118.66,117.87-117.09,79.06-77.97,53.49-52.47,23.49-22.57,23.46-21.99-14.87,21.6c-11.16,16.21-20.63,32.67-27.87,50.89-16.85,42.37-15.75,87.1.82,129.34,44.88,114.36,29.45,241.82-44.11,340.71-51.87,69.73-134.23,123.17-221.65,135.76,24.95-13.27,47.17-28.9,67.68-47.77l15.65-15.49c32.23-34.09,58.73-80.99,55.72-128.91-2.15-34.28-21.87-59.72-56.67-62.92Z" />
    <path d="M814.13,244.8c14.04-30.89,20.1-62.8-3.65-88.74-24.19-26.42-58.04-23.17-90.08-10-6.98,2.87-14.59,4.4-15.01,1.83l-.56-3.42,17.98-47.07c5.61-8.67,14.42-15.11,24.58-17.45,15.33-3.53,30.35-4.38,46.04-2.88,33.51-24.09,66.95-44.56,105.64-59.47,20.07-7.19,39.85-12.63,60.62-17.58l3.02.75c.81.2,1.03,2.27,1.17,3.44l-9.96,37.3c-8.62,28.19-20.16,54.39-35.11,79.83l-32.64,49.74c1.07,15.16.29,30.07-3.61,45.09-2.67,10.27-9.65,19.07-18.64,24.32l-47.56,17.55-3.65-.16c-1.93-.09-1.76-6.08,1.41-13.06Z" />
  </svg>
}
