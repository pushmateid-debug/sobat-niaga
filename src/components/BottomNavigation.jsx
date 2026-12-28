import React, { useRef } from 'react';
import { Home, PlayCircle, MessageCircle, User } from 'lucide-react';
import './BottomNavigation.css';

const tabs = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'video', label: 'Video', Icon: PlayCircle },
  { id: 'chat', label: 'Chat', Icon: MessageCircle },
  { id: 'profile', label: 'Profil', Icon: User }
];

/** Controlled mobile navigation. onChange receives home, video, chat or profile. */
export default function BottomNavigation({ activeTab, onChange, dark = false }) {
  const buttons = useRef([]);
  const activeIndex = tabs.findIndex(tab => tab.id === activeTab);

  const handleKeyDown = (event, index) => {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    buttons.current[next]?.focus();
    onChange(tabs[next].id);
  };

  return (
    <nav className={`trengdi-bottom-nav ${dark ? 'trengdi-bottom-nav--dark' : ''}`} aria-label="Navigasi utama">
      <div className="trengdi-bottom-nav__grid">
        <span
          aria-hidden="true"
          className="trengdi-bottom-nav__indicator"
          style={{ transform: `translate3d(${Math.max(0, activeIndex) * 100}%, 0, 0)`, opacity: activeIndex < 0 ? 0 : 1 }}
        />
        {tabs.map(({ id, label, Icon }, index) => (
          <button
            key={id}
            ref={element => { buttons.current[index] = element; }}
            type="button"
            className="trengdi-bottom-nav__button"
            aria-current={activeTab === id ? 'page' : undefined}
            onClick={() => onChange(id)}
            onKeyDown={event => handleKeyDown(event, index)}
          >
            <span className="trengdi-bottom-nav__content">
              <Icon size={23} strokeWidth={activeTab === id ? 2.5 : 2} aria-hidden="true" />
              <span>{label}</span>
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}
