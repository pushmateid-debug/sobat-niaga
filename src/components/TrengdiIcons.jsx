import React from 'react';
import { ReactComponent as Chat } from '../assets/trengdi-icons/chat-bubble.svg';
import { ReactComponent as Support } from '../assets/trengdi-icons/support.svg';
import { ReactComponent as Store } from '../assets/trengdi-icons/store.svg';
import { ReactComponent as Orders } from '../assets/trengdi-icons/orders.svg';
import { ReactComponent as Location } from '../assets/trengdi-icons/location.svg';
import { ReactComponent as Basket } from '../assets/trengdi-icons/basket.svg';

const icons = { chat: Chat, support: Support, store: Store, orders: Orders, location: Location, basket: Basket };

export default function TrengdiIcon({ name, size = 20, ...props }) {
  const Icon = icons[name];
  return Icon ? <Icon width={size} height={size} aria-hidden="true" focusable="false" {...props} /> : null;
}
