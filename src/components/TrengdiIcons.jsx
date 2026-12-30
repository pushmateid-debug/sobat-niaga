import React from 'react';
import { ReactComponent as Chat } from '../assets/trengdi-icons/chat-bubble.svg';
import { ReactComponent as Support } from '../assets/trengdi-icons/support.svg';
import { ReactComponent as Store } from '../assets/trengdi-icons/store.svg';
import { ReactComponent as Orders } from '../assets/trengdi-icons/orders.svg';
import { ReactComponent as Location } from '../assets/trengdi-icons/location.svg';
import { ReactComponent as Basket } from '../assets/trengdi-icons/basket.svg';
import { ReactComponent as Ai } from '../assets/trengdi-icons/ai.svg';
import { ReactComponent as Camera } from '../assets/trengdi-icons/camera.svg';
import { ReactComponent as Gallery } from '../assets/trengdi-icons/gallery.svg';
import { ReactComponent as Admin } from '../assets/trengdi-icons/admin.svg';
import { ReactComponent as Call } from '../assets/trengdi-icons/call.svg';
import { ReactComponent as Share } from '../assets/trengdi-icons/share.svg';
import { ReactComponent as SellerChat } from '../assets/trengdi-icons/sellerChat.svg';
import { ReactComponent as Download } from '../assets/trengdi-icons/download.svg';
import { ReactComponent as Payment } from '../assets/trengdi-icons/payment.svg';
import { ReactComponent as Motor } from '../assets/trengdi-icons/motor.svg';
import { ReactComponent as Car } from '../assets/trengdi-icons/car.svg';
import { ReactComponent as Report } from '../assets/trengdi-icons/report.svg';
import { ReactComponent as Settings } from '../assets/trengdi-icons/settings.svg';
import { ReactComponent as VideoShare } from '../assets/trengdi-icons/video-share.svg';
import { ReactComponent as VideoLike } from '../assets/trengdi-icons/video-like.svg';
import { ReactComponent as VideoComment } from '../assets/trengdi-icons/video-comment.svg';

const icons = { chat: Chat, support: Support, store: Store, orders: Orders, location: Location, basket: Basket,
  ai: Ai, camera: Camera, gallery: Gallery, admin: Admin, call: Call, share: Share, sellerChat: SellerChat,
  download: Download, payment: Payment, motor: Motor, car: Car, report: Report, settings: Settings,
  videoShare: VideoShare, videoLike: VideoLike, videoComment: VideoComment };

export default function TrengdiIcon({ name, size = 20, ...props }) {
  const Icon = icons[name];
  return Icon ? <Icon width={size} height={size} aria-hidden="true" focusable="false" {...props} /> : null;
}
